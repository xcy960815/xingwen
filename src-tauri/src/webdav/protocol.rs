use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use quick_xml::escape::resolve_predefined_entity;
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::BTreeSet;
use url::Url;

const NON_ALPHANUMERIC_PATH: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');

pub(super) const PROPFIND_BODY: &str = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\
<d:propfind xmlns:d=\"DAV:\">\
<d:prop><d:resourcetype/><d:getetag/><d:getlastmodified/></d:prop>\
</d:propfind>";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteEntry {
    pub path: String,
    pub is_dir: bool,
    pub etag: String,
    pub last_modified: String,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TextField {
    Href,
    Status,
    Etag,
    Modified,
}

#[derive(Default)]
struct ResponseAcc {
    href: String,
    etag: String,
    last_modified: String,
    is_dir: bool,
}

#[derive(Default)]
struct PropAcc {
    status: String,
    etag: String,
    modified: String,
    is_dir: bool,
}

enum HrefMatch {
    Outside,
    Ignored,
    Entry(String),
}

pub(super) fn normalized_segments(path: &str) -> Vec<String> {
    let mut segments = Vec::new();
    for segment in path.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            segments.pop();
            continue;
        }
        segments.push(segment.to_string());
    }
    segments
}

pub(super) fn parse_http_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|err| err.to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("only http and https are supported".to_string());
    }
    Ok(url)
}

pub(super) fn url_from_segments(base: &Url, segments: &[String], dir: bool) -> Url {
    let mut path = base.path().trim_end_matches('/').to_string();
    for segment in segments {
        path.push('/');
        path.push_str(&utf8_percent_encode(segment, NON_ALPHANUMERIC_PATH).to_string());
    }
    if path.is_empty() || (dir && !path.ends_with('/')) {
        path.push('/');
    }
    if !dir && path.ends_with('/') && path.len() > 1 {
        path.pop();
    }
    let mut url = base.clone();
    url.set_path(&path);
    url
}

pub(super) fn remote_file_url(base: &Url, remote_path: &str, rel: &str) -> Url {
    let mut segments = normalized_segments(remote_path);
    segments.extend(normalized_segments(rel));
    url_from_segments(base, &segments, false)
}

pub(super) fn is_skipped_entry(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "target" || name == "dist"
}

pub(super) fn dav_status_error(code: u16, op: &str, path: &str) -> String {
    match code {
        401 => format!(
            "WebDAV authentication failed (401) on {op} {path}: check your account email and app password"
        ),
        403 => format!(
            "WebDAV permission denied or quota exceeded (403) on {op} {path}: ensure the remote folder exists and check your monthly traffic quota"
        ),
        429 | 503 => format!(
            "WebDAV rate limited ({code}) on {op} {path}: too many requests, please try again later"
        ),
        _ => format!("{op} {path} failed ({code})"),
    }
}

pub(super) fn check_dav_status(code: u16, op: &str, path: &str) -> Result<(), String> {
    if (200..300).contains(&code) {
        Ok(())
    } else {
        Err(dav_status_error(code, op, path))
    }
}

fn text_field(name: &str) -> Option<TextField> {
    if name.eq_ignore_ascii_case("href") {
        Some(TextField::Href)
    } else if name.eq_ignore_ascii_case("status") {
        Some(TextField::Status)
    } else if name.eq_ignore_ascii_case("getetag") {
        Some(TextField::Etag)
    } else if name.eq_ignore_ascii_case("getlastmodified") {
        Some(TextField::Modified)
    } else {
        None
    }
}

fn rel_from_href(href: &str, base_dir_path: &str) -> HrefMatch {
    let trimmed = href.trim();
    let end = trimmed.find(['?', '#']).unwrap_or(trimmed.len());
    let cut = &trimmed[..end];
    let absolute = cut.contains("://") || cut.starts_with('/');
    let raw_path = if let Some(index) = cut.find("://") {
        let rest = &cut[index + 3..];
        match rest.find('/') {
            Some(slash) => &rest[slash..],
            None => "",
        }
    } else {
        cut
    };
    let decoded = percent_decode_str(raw_path).decode_utf8_lossy();
    let norm_path = normalized_segments(&decoded).join("/");
    let base_decoded = percent_decode_str(base_dir_path.trim()).decode_utf8_lossy();
    let norm_base = normalized_segments(&base_decoded).join("/");
    let rel = if absolute {
        if norm_base.is_empty() {
            norm_path
        } else if norm_path == norm_base {
            return HrefMatch::Ignored;
        } else if let Some(stripped) = norm_path.strip_prefix(&format!("{norm_base}/")) {
            stripped.to_string()
        } else {
            return HrefMatch::Outside;
        }
    } else if norm_path.is_empty() || norm_path == norm_base {
        return HrefMatch::Ignored;
    } else {
        norm_path
    };
    if rel.is_empty() || rel.split('/').any(|segment| segment.starts_with('.')) {
        HrefMatch::Ignored
    } else {
        HrefMatch::Entry(rel)
    }
}

pub fn parse_propfind_xml(xml: &str, base_dir_path: &str) -> Result<Vec<RemoteEntry>, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);
    let mut entries = Vec::new();
    let mut response: Option<ResponseAcc> = None;
    let mut propstat: Option<PropAcc> = None;
    let mut field: Option<TextField> = None;
    let mut text = String::new();
    let mut saw_multistatus = false;
    let mut response_count = 0usize;
    let mut matched_base = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => {
                let local = event.local_name();
                let name = local.as_ref();
                if name.eq_ignore_ascii_case("multistatus") {
                    saw_multistatus = true;
                } else if name.eq_ignore_ascii_case("response") {
                    response = Some(ResponseAcc::default());
                    propstat = None;
                    field = None;
                } else if name.eq_ignore_ascii_case("propstat") {
                    propstat = Some(PropAcc::default());
                    field = None;
                } else if name.eq_ignore_ascii_case("collection") {
                    if let Some(prop) = propstat.as_mut() {
                        prop.is_dir = true;
                    }
                } else if let Some(next) = text_field(name) {
                    field = Some(next);
                    text.clear();
                }
            }
            Ok(Event::Empty(event)) => {
                let local = event.local_name();
                let name = local.as_ref();
                if name.eq_ignore_ascii_case("multistatus") {
                    saw_multistatus = true;
                } else if name.eq_ignore_ascii_case("collection") {
                    if let Some(prop) = propstat.as_mut() {
                        prop.is_dir = true;
                    }
                }
            }
            Ok(Event::Text(event)) => {
                if field.is_some() {
                    text.push_str(&event.xml10_content());
                }
            }
            Ok(Event::GeneralRef(event)) => {
                if field.is_some() {
                    if let Some(ch) = event.resolve_char_ref().map_err(|err| err.to_string())? {
                        text.push(ch);
                    } else {
                        let name = event.xml10_content();
                        if let Some(resolved) = resolve_predefined_entity(&name) {
                            text.push_str(resolved);
                        } else {
                            text.push('&');
                            text.push_str(&name);
                            text.push(';');
                        }
                    }
                }
            }
            Ok(Event::CData(event)) => {
                if field.is_some() {
                    text.push_str(&event.xml10_content());
                }
            }
            Ok(Event::End(event)) => {
                let local = event.local_name();
                let name = local.as_ref();
                if field.is_some() && text_field(name) == field {
                    let value = std::mem::take(&mut text);
                    let value = value.trim().to_string();
                    match field.take() {
                        Some(TextField::Href) => {
                            if let Some(current) = response.as_mut() {
                                current.href = value;
                            }
                        }
                        Some(TextField::Status) => {
                            if let Some(prop) = propstat.as_mut() {
                                prop.status = value;
                            }
                        }
                        Some(TextField::Etag) => {
                            if let Some(prop) = propstat.as_mut() {
                                prop.etag = value;
                            }
                        }
                        Some(TextField::Modified) => {
                            if let Some(prop) = propstat.as_mut() {
                                prop.modified = value;
                            }
                        }
                        None => {}
                    }
                } else if name.eq_ignore_ascii_case("propstat") {
                    if let (Some(current), Some(prop)) = (response.as_mut(), propstat.take()) {
                        if prop.status.split_whitespace().nth(1) == Some("200") {
                            if !prop.etag.is_empty() {
                                current.etag = prop.etag;
                            }
                            if !prop.modified.is_empty() {
                                current.last_modified = prop.modified;
                            }
                            if prop.is_dir {
                                current.is_dir = true;
                            }
                        }
                    }
                } else if name.eq_ignore_ascii_case("response") {
                    if let Some(current) = response.take() {
                        response_count += 1;
                        match rel_from_href(&current.href, base_dir_path) {
                            HrefMatch::Outside => {}
                            HrefMatch::Ignored => {
                                matched_base = true;
                            }
                            HrefMatch::Entry(path) => {
                                matched_base = true;
                                entries.push(RemoteEntry {
                                    path,
                                    is_dir: current.is_dir,
                                    etag: current.etag,
                                    last_modified: current.last_modified,
                                });
                            }
                        }
                    }
                    propstat = None;
                    field = None;
                }
            }
            Ok(Event::Eof) => break,
            Err(err) => return Err(err.to_string()),
            _ => {}
        }
    }
    if !saw_multistatus {
        return Err("invalid WebDAV PROPFIND response".to_string());
    }
    if response_count > 0 && !matched_base {
        return Err(format!("WebDAV PROPFIND paths did not match {base_dir_path}"));
    }
    Ok(entries)
}

pub(super) fn list_root_folders(xml: &str, base_dir_path: &str) -> Vec<String> {
    let mut names = BTreeSet::new();
    for entry in parse_propfind_xml(xml, base_dir_path).unwrap_or_default() {
        if !entry.is_dir {
            continue;
        }
        let trimmed = entry.path.trim_matches('/');
        if trimmed.is_empty() || is_skipped_entry(trimmed) {
            continue;
        }
        names.insert(trimmed.to_string());
    }
    let mut dirs = vec!["/".to_string()];
    dirs.extend(names.into_iter().take(49).map(|name| format!("/{name}")));
    dirs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_propfind_xml_namespaces_status_and_paths() {
        let dav = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/dav/Typora/</d:href>
    <d:propstat>
      <d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Typora/note.md</d:href>
    <d:propstat>
      <d:prop><d:getetag>"drop"</d:getetag></d:prop>
      <d:status>HTTP/1.1 404 Not Found</d:status>
    </d:propstat>
    <d:propstat>
      <d:prop>
        <d:resourcetype/>
        <d:getetag>"keep"</d:getetag>
        <d:getlastmodified>Wed, 01 Jan 2020 00:00:00 GMT</d:getlastmodified>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Typora/.secret.md</d:href>
    <d:propstat>
      <d:prop><d:getetag>"hide"</d:getetag></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Typora/docs/</d:href>
    <d:propstat>
      <d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Typora/%E7%AC%94%E8%AE%B0/%E4%BD%A0%E5%A5%BD.md</d:href>
    <d:propstat>
      <d:prop><d:getetag>"cn"</d:getetag></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>"#;
        let parsed = parse_propfind_xml(dav, "/dav/Typora/").unwrap();
        assert_eq!(
            parsed,
            vec![
                RemoteEntry {
                    path: "note.md".to_string(),
                    is_dir: false,
                    etag: "\"keep\"".to_string(),
                    last_modified: "Wed, 01 Jan 2020 00:00:00 GMT".to_string(),
                },
                RemoteEntry {
                    path: "docs".to_string(),
                    is_dir: true,
                    etag: String::new(),
                    last_modified: String::new(),
                },
                RemoteEntry {
                    path: "笔记/你好.md".to_string(),
                    is_dir: false,
                    etag: "\"cn\"".to_string(),
                    last_modified: String::new(),
                },
            ]
        );

        let upper = r#"<?xml version="1.0"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>https://dav.example.com/dav/Typora/Upper.md</D:href>
    <D:propstat>
      <D:prop><D:getetag>"D"</D:getetag></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>"#;
        let parsed = parse_propfind_xml(upper, "/dav/Typora/").unwrap();
        assert_eq!(parsed[0].path, "Upper.md");
        assert_eq!(parsed[0].etag, "\"D\"");

        let plain = r#"<?xml version="1.0"?>
<multistatus xmlns="DAV:">
  <response>
    <href>/dav/Typora/plain.md</href>
    <propstat>
      <prop><getetag>"plain"</getetag></prop>
      <status>HTTP/1.1 200 OK</status>
    </propstat>
  </response>
</multistatus>"#;
        let parsed = parse_propfind_xml(plain, "/dav/Typora").unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].path, "plain.md");
        assert_eq!(parsed[0].etag, "\"plain\"");
    }

    #[test]
    fn parse_propfind_xml_decodes_entities_and_special_href_chars() {
        let dav = r#"<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/Typora/alp&amp;%E5%8A%A0%E7%8F%AD.md</D:href>
    <D:propstat>
      <D:prop><D:getetag>&#34;18ee1dbaa2311a55ed9&#34;</D:getetag></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
  <D:response>
    <D:href>/Typora/it&#39;s%20%231%3F.md</D:href>
    <D:propstat>
      <D:prop><D:getetag>&quot;etag-2&quot;</D:getetag></D:prop>
      <D:status>HTTP/2 200</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>"#;
        let parsed = parse_propfind_xml(dav, "/Typora").unwrap();
        assert_eq!(
            parsed,
            vec![
                RemoteEntry {
                    path: "alp&加班.md".to_string(),
                    is_dir: false,
                    etag: "\"18ee1dbaa2311a55ed9\"".to_string(),
                    last_modified: String::new(),
                },
                RemoteEntry {
                    path: "it's #1?.md".to_string(),
                    is_dir: false,
                    etag: "\"etag-2\"".to_string(),
                    last_modified: String::new(),
                },
            ]
        );
        let base = parse_http_url("http://xuchongyu.dns.army:6086").unwrap();
        assert_eq!(
            remote_file_url(&base, "/Typora", &parsed[0].path).path(),
            "/Typora/alp%26%E5%8A%A0%E7%8F%AD.md"
        );
        assert_eq!(
            remote_file_url(&base, "/Typora", &parsed[1].path).path(),
            "/Typora/it%27s%20%231%3F.md"
        );
    }

    #[test]
    fn parse_propfind_xml_rejects_invalid_and_mismatched_responses() {
        assert!(parse_propfind_xml("<html><body>error</body></html>", "/Typora").is_err());
        assert!(parse_propfind_xml("", "/Typora").is_err());

        let mismatched = r#"<?xml version="1.0"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/other/a.md</D:href>
    <D:propstat>
      <D:prop><D:getetag>"1"</D:getetag></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>"#;
        assert!(parse_propfind_xml(mismatched, "/Typora").is_err());

        let self_and_hidden = r#"<?xml version="1.0"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/Typora/</D:href>
    <D:propstat>
      <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
  <D:response>
    <D:href>/Typora/.DS_Store</D:href>
    <D:propstat>
      <D:prop><D:getetag>"ds"</D:getetag></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>"#;
        assert_eq!(parse_propfind_xml(self_and_hidden, "/Typora").unwrap(), vec![]);

        let empty_multistatus = r#"<?xml version="1.0"?><D:multistatus xmlns:D="DAV:"/>"#;
        assert_eq!(parse_propfind_xml(empty_multistatus, "/Typora").unwrap(), vec![]);
    }

    #[test]
    fn dav_status_error_messages() {
        let err401 = dav_status_error(401, "PUT", "/a.md");
        assert!(err401.contains("401") && err401.contains("PUT") && err401.contains("/a.md"));
        let err403 = dav_status_error(403, "MKCOL", "/dav/Typora/");
        assert!(
            err403.contains("403")
                && err403.contains("MKCOL")
                && err403.contains("/dav/Typora/")
        );
        let err429 = dav_status_error(429, "PROPFIND", "/");
        assert!(err429.contains("429") && err429.contains("PROPFIND"));
        let err503 = dav_status_error(503, "GET", "/a.md");
        assert!(err503.contains("503") && err503.contains("GET") && err503.contains("/a.md"));
        assert_eq!(dav_status_error(500, "PUT", "/a.md"), "PUT /a.md failed (500)");
    }

    #[test]
    fn list_root_folders_extracts_sorted_directories() {
        let dav = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/dav/</d:href>
    <d:propstat>
      <d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/readme.md</d:href>
    <d:propstat>
      <d:prop><d:resourcetype/></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Notes/</d:href>
    <d:propstat>
      <d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/Xingwen/</d:href>
    <d:propstat>
      <d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>"#;
        assert_eq!(list_root_folders(dav, "/dav/"), vec!["/", "/Notes", "/Xingwen"]);
        assert_eq!(list_root_folders("invalid xml", "/dav/"), vec!["/"]);
    }
}
