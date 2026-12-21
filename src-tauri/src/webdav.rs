use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use quick_xml::escape::resolve_predefined_entity;
use quick_xml::events::Event;
use quick_xml::Reader;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;
use url::Url;
use walkdir::WalkDir;

const NON_ALPHANUMERIC_PATH: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');

const PROPFIND_BODY: &str = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\
<d:propfind xmlns:d=\"DAV:\">\
<d:prop><d:resourcetype/><d:getetag/><d:getlastmodified/></d:prop>\
</d:propfind>";

const SYNC_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mmd", "mdown", "mkd", "mdwn", "mdtxt", "mdtext", "rmarkdown", "rmd", "apib",
    "qmd", "mdx", "txt", "text", "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif",
];

const MAX_DEPTH: usize = 10;
const MAX_FILE_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebDavConfig {
    pub url: String,
    pub username: String,
    pub password: String,
    pub remote_path: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebDavSyncSummary {
    pub uploaded: usize,
    pub downloaded: usize,
    pub deleted_remote: usize,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebDavSyncPreview {
    pub is_first_sync: bool,
    pub to_upload: usize,
    pub to_download: usize,
    pub to_delete_remote: usize,
    pub conflicts: usize,
    pub download_dirs: Vec<String>,
    pub upload_dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ManifestEntry {
    local_sha256: String,
    remote_etag: String,
    remote_modified: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteEntry {
    pub path: String,
    pub is_dir: bool,
    pub etag: String,
    pub last_modified: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SyncAction {
    Skip,
    Upload,
    Download,
    DeleteRemote,
    ConflictOrMerge,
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

struct LocalFile {
    path: PathBuf,
    sha256: String,
}

struct RemoteFile {
    etag: String,
    modified: String,
}

struct Fetched {
    bytes: Vec<u8>,
    etag: String,
    modified: String,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

fn normalized_segments(path: &str) -> Vec<String> {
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

fn parse_http_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|err| err.to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("only http and https are supported".to_string());
    }
    Ok(url)
}

fn url_from_segments(base: &Url, segments: &[String], dir: bool) -> Url {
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

fn remote_file_url(base: &Url, remote_path: &str, rel: &str) -> Url {
    let mut segments = normalized_segments(remote_path);
    segments.extend(normalized_segments(rel));
    url_from_segments(base, &segments, false)
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| err.to_string())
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

enum HrefMatch {
    Outside,
    Ignored,
    Entry(String),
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

fn remote_same(remote: (&str, &str), prev: &ManifestEntry) -> bool {
    if !prev.remote_etag.is_empty() {
        remote.0 == prev.remote_etag
    } else {
        remote.1 == prev.remote_modified
    }
}

fn decide_sync_action(
    local_sha: Option<&str>,
    remote: Option<(&str, &str)>,
    prev: Option<&ManifestEntry>,
) -> SyncAction {
    match (local_sha, remote) {
        (Some(_), None) => SyncAction::Upload,
        (None, Some(remote_fp)) => {
            if prev.is_some_and(|entry| remote_same(remote_fp, entry)) {
                SyncAction::DeleteRemote
            } else {
                SyncAction::Download
            }
        }
        (Some(sha), Some(remote_fp)) => match prev {
            None => SyncAction::ConflictOrMerge,
            Some(entry) => match (entry.local_sha256 == sha, remote_same(remote_fp, entry)) {
                (true, true) => SyncAction::Skip,
                (false, true) => SyncAction::Upload,
                (true, false) => SyncAction::Download,
                (false, false) => SyncAction::ConflictOrMerge,
            },
        },
        (None, None) => SyncAction::Skip,
    }
}

fn conflict_file_path(rel: &str, unix_secs: u64) -> String {
    let slash = rel.rfind('/').map(|index| index + 1).unwrap_or(0);
    let (dir, name) = rel.split_at(slash);
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => (stem, Some(ext)),
        _ => (name, None),
    };
    match ext {
        Some(ext) => format!("{dir}{stem}.conflict-{unix_secs}.{ext}"),
        None => format!("{dir}{stem}.conflict-{unix_secs}"),
    }
}

fn is_sync_ext(name: &str) -> bool {
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    SYNC_EXTENSIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(ext))
}

fn is_skipped_entry(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "target" || name == "dist"
}

fn rel_posix(root: &Path, path: &Path) -> Result<String, String> {
    let rel = path.strip_prefix(root).map_err(|err| err.to_string())?;
    Ok(rel
        .components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/"))
}

fn collect_local(root: &Path) -> Result<(BTreeMap<String, LocalFile>, HashSet<String>), String> {
    if !root.is_dir() {
        return Err(format!("not a directory: {}", root.display()));
    }
    let mut files = BTreeMap::new();
    let mut oversized = HashSet::new();
    let walker = WalkDir::new(root)
        .max_depth(MAX_DEPTH)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0 || !is_skipped_entry(&entry.file_name().to_string_lossy())
        });
    for entry in walker {
        let entry = entry.map_err(|err| err.to_string())?;
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if !is_sync_ext(&name) {
            continue;
        }
        let rel = rel_posix(root, entry.path())?;
        let meta = entry.metadata().map_err(|err| err.to_string())?;
        if meta.len() > MAX_FILE_BYTES {
            oversized.insert(rel);
            continue;
        }
        let bytes = fs::read(entry.path()).map_err(|err| err.to_string())?;
        files.insert(
            rel,
            LocalFile {
                path: entry.path().to_path_buf(),
                sha256: sha256_hex(&bytes),
            },
        );
    }
    Ok((files, oversized))
}

fn manifest_path(
    app: &tauri::AppHandle,
    local_root: &str,
    base_url: &str,
    remote_path: &str,
) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let name = sha256_hex(format!("{local_root}|{base_url}|{remote_path}").as_bytes());
    Ok(dir.join("webdav-manifests").join(format!("{name}.json")))
}

fn load_manifest(path: &Path) -> Result<BTreeMap<String, ManifestEntry>, String> {
    if !path.exists() {
        return Ok(BTreeMap::new());
    }
    let text = fs::read_to_string(path).map_err(|err| err.to_string())?;
    serde_json::from_str(&text).map_err(|err| err.to_string())
}

fn save_manifest(path: &Path, manifest: &BTreeMap<String, ManifestEntry>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let text = serde_json::to_string(manifest).map_err(|err| err.to_string())?;
    fs::write(path, text).map_err(|err| err.to_string())
}

fn abs_rel(root: &Path, rel: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    for segment in rel.split('/') {
        if !segment.is_empty() {
            path.push(segment);
        }
    }
    path
}

fn write_rel(root: &Path, rel: &str, bytes: &[u8]) -> Result<(), String> {
    let path = abs_rel(root, rel);
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    fs::write(path, bytes).map_err(|err| err.to_string())
}

fn unix_secs() -> Result<u64, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .map_err(|err| err.to_string())
}

fn header_value(response: &reqwest::Response, name: &str) -> String {
    response
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .unwrap_or("")
        .to_string()
}

fn auth_user(config: &WebDavConfig) -> &str {
    config.username.trim()
}

async fn propfind(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
    depth: &str,
) -> Result<(u16, Url, String), String> {
    let method = Method::from_bytes(b"PROPFIND").map_err(|err| err.to_string())?;
    let response = client
        .request(method, url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .header("Depth", depth)
        .header("Content-Type", "application/xml; charset=utf-8")
        .body(PROPFIND_BODY)
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let status = response.status().as_u16();
    let final_url = response.url().clone();
    let body = response.text().await.map_err(|err| err.to_string())?;
    Ok((status, final_url, body))
}

async fn mkcol(client: &reqwest::Client, config: &WebDavConfig, url: &Url) -> Result<(), String> {
    let method = Method::from_bytes(b"MKCOL").map_err(|err| err.to_string())?;
    let response = client
        .request(method, url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let code = response.status().as_u16();
    if (200..300).contains(&code) || code == 301 || code == 405 || code == 409 {
        return Ok(());
    }
    if code == 403 {
        if let Ok((probe_status, _, _)) = propfind(client, config, url, "0").await {
            if probe_status == 207 || probe_status == 200 {
                return Ok(());
            }
        }
    }
    Err(dav_status_error(code, "MKCOL", url.path()))
}

async fn ensure_parents(
    client: &reqwest::Client,
    config: &WebDavConfig,
    base: &Url,
    remote_path: &str,
    rel: &str,
    made: &mut HashSet<String>,
) -> Result<(), String> {
    let root_segments = normalized_segments(remote_path);
    let mut segments = root_segments.clone();
    let file_segments = normalized_segments(rel);
    if file_segments.len() > 1 {
        segments.extend(file_segments[..file_segments.len() - 1].iter().cloned());
    }
    let start = root_segments.len().min(segments.len());
    for depth in start..=segments.len() {
        let key = segments[..depth].join("/");
        if !made.insert(key) {
            continue;
        }
        mkcol(
            client,
            config,
            &url_from_segments(base, &segments[..depth], true),
        )
        .await?;
    }
    Ok(())
}

fn dav_status_error(code: u16, op: &str, path: &str) -> String {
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

fn check_dav_status(code: u16, op: &str, path: &str) -> Result<(), String> {
    if (200..300).contains(&code) {
        Ok(())
    } else {
        Err(dav_status_error(code, op, path))
    }
}

async fn fill_fingerprint(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
    etag: String,
    modified: String,
) -> Result<(String, String), String> {
    // remote_same 优先比对 ETag，已有 ETag 时无需再额外发 HEAD 请求。
    if !etag.is_empty() {
        return Ok((etag, modified));
    }
    let response = client
        .head(url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .send()
        .await
        .map_err(|err| err.to_string())?;
    check_dav_status(response.status().as_u16(), "HEAD", url.path())?;
    let head_etag = header_value(&response, "etag");
    let head_modified = header_value(&response, "last-modified");
    Ok((
        if etag.is_empty() { head_etag } else { etag },
        if modified.is_empty() {
            head_modified
        } else {
            modified
        },
    ))
}

async fn put_file_raw(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
    bytes: Vec<u8>,
) -> Result<Result<(String, String), u16>, String> {
    let response = client
        .put(url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .body(bytes)
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let code = response.status().as_u16();
    if !(200..300).contains(&code) {
        return Ok(Err(code));
    }
    let etag = header_value(&response, "etag");
    let modified = header_value(&response, "last-modified");
    Ok(Ok(fill_fingerprint(client, config, url, etag, modified).await?))
}

async fn put_file(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
    bytes: Vec<u8>,
) -> Result<(String, String), String> {
    match put_file_raw(client, config, url, bytes).await? {
        Ok(fp) => Ok(fp),
        Err(code) => Err(dav_status_error(code, "PUT", url.path())),
    }
}

fn resolve_relative_sync_path(root: &Path, file_path: &Path) -> Result<Option<String>, String> {
    if !root.is_dir() {
        return Err(format!("not a directory: {}", root.display()));
    }
    if !file_path.is_file() {
        return Ok(None);
    }
    let canon_root = fs::canonicalize(root).map_err(|err| err.to_string())?;
    let canon_file = fs::canonicalize(file_path).map_err(|err| err.to_string())?;
    let Ok(rel_path) = canon_file.strip_prefix(&canon_root) else {
        return Ok(None);
    };
    let mut parts = Vec::new();
    for component in rel_path.components() {
        let name = component.as_os_str().to_string_lossy();
        if is_skipped_entry(&name) {
            return Ok(None);
        }
        parts.push(name.into_owned());
    }
    if parts.is_empty() || parts.len() > MAX_DEPTH {
        return Ok(None);
    }
    if !is_sync_ext(parts.last().unwrap()) {
        return Ok(None);
    }
    Ok(Some(parts.join("/")))
}

async fn get_file(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
) -> Result<Option<Fetched>, String> {
    let response = client
        .get(url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .send()
        .await
        .map_err(|err| err.to_string())?;
    check_dav_status(response.status().as_u16(), "GET", url.path())?;
    if response
        .content_length()
        .is_some_and(|len| len > MAX_FILE_BYTES)
    {
        return Ok(None);
    }
    let etag = header_value(&response, "etag");
    let modified = header_value(&response, "last-modified");
    let bytes = response
        .bytes()
        .await
        .map_err(|err| err.to_string())?
        .to_vec();
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Ok(None);
    }
    let (etag, modified) = fill_fingerprint(client, config, url, etag, modified).await?;
    Ok(Some(Fetched {
        bytes,
        etag,
        modified,
    }))
}

async fn delete_remote(
    client: &reqwest::Client,
    config: &WebDavConfig,
    url: &Url,
) -> Result<(), String> {
    let response = client
        .delete(url.as_str())
        .basic_auth(auth_user(config), Some(&config.password))
        .send()
        .await
        .map_err(|err| err.to_string())?;
    check_dav_status(response.status().as_u16(), "DELETE", url.path())
}

fn list_root_folders(xml: &str, base_dir_path: &str) -> Vec<String> {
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

fn suggest_root_folders(xml: &str, base_dir_path: &str) -> Vec<String> {
    list_root_folders(xml, base_dir_path)
        .into_iter()
        .filter(|path| path != "/")
        .map(|path| path.trim_start_matches('/').to_string())
        .take(5)
        .collect()
}

fn parent_dir_label(rel: &str) -> String {
    match rel.rsplit_once('/') {
        Some((dir, _)) if !dir.is_empty() => dir.to_string(),
        _ => "/".to_string(),
    }
}

fn plan_sync_preview(
    local: &BTreeMap<String, LocalFile>,
    oversized: &HashSet<String>,
    remote: &BTreeMap<String, RemoteFile>,
    manifest: &BTreeMap<String, ManifestEntry>,
) -> WebDavSyncPreview {
    let mut keys: Vec<String> = local.keys().cloned().chain(remote.keys().cloned()).collect();
    keys.sort();
    keys.dedup();
    let mut to_upload = 0usize;
    let mut to_download = 0usize;
    let mut to_delete_remote = 0usize;
    let mut conflicts = 0usize;
    let mut download_dirs = BTreeSet::new();
    let mut upload_dirs = BTreeSet::new();
    for key in keys {
        if oversized.contains(&key) {
            continue;
        }
        let local_sha = local.get(&key).map(|file| file.sha256.as_str());
        let remote_fp = remote
            .get(&key)
            .map(|file| (file.etag.as_str(), file.modified.as_str()));
        let prev = manifest.get(&key);
        match decide_sync_action(local_sha, remote_fp, prev) {
            SyncAction::Skip => {}
            SyncAction::Upload => {
                to_upload += 1;
                upload_dirs.insert(parent_dir_label(&key));
            }
            SyncAction::Download => {
                to_download += 1;
                download_dirs.insert(parent_dir_label(&key));
            }
            SyncAction::DeleteRemote => {
                to_delete_remote += 1;
            }
            SyncAction::ConflictOrMerge => {
                conflicts += 1;
                download_dirs.insert(parent_dir_label(&key));
            }
        }
    }
    WebDavSyncPreview {
        is_first_sync: manifest.is_empty(),
        to_upload,
        to_download,
        to_delete_remote,
        conflicts,
        download_dirs: download_dirs.into_iter().take(6).collect(),
        upload_dirs: upload_dirs.into_iter().take(6).collect(),
    }
}

#[tauri::command]
pub async fn webdav_list_remote_dirs(config: WebDavConfig) -> Result<Vec<String>, String> {
    let base = parse_http_url(&config.url)?;
    let client = build_client()?;
    let root = url_from_segments(&base, &[], true);
    let (status, final_url, xml) = propfind(&client, &config, &root, "1").await?;
    if status != 200 && status != 207 {
        return Err(dav_status_error(status, "PROPFIND", root.path()));
    }
    Ok(list_root_folders(&xml, final_url.path()))
}

#[tauri::command]
pub async fn webdav_preview_sync(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
) -> Result<WebDavSyncPreview, String> {
    let base = parse_http_url(&config.url)?;
    let manifest_file = manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let manifest = load_manifest(&manifest_file)?;
    if !manifest.is_empty() {
        return Ok(WebDavSyncPreview {
            is_first_sync: false,
            to_upload: 0,
            to_download: 0,
            to_delete_remote: 0,
            conflicts: 0,
            download_dirs: Vec::new(),
            upload_dirs: Vec::new(),
        });
    }
    let root = PathBuf::from(&local_root);
    let (files, oversized) = collect_local(&root)?;
    let client = build_client()?;
    let remote_root = url_from_segments(&base, &normalized_segments(&config.remote_path), true);
    let mut remote = BTreeMap::new();
    let mut existing_dirs = HashSet::new();
    list_remote(
        &client,
        &config,
        &remote_root,
        true,
        &mut remote,
        &mut existing_dirs,
    )
    .await?;
    Ok(plan_sync_preview(&files, &oversized, &remote, &manifest))
}

async fn list_remote(
    client: &reqwest::Client,
    config: &WebDavConfig,
    root_url: &Url,
    allow_missing_root: bool,
    files: &mut BTreeMap<String, RemoteFile>,
    existing_dirs: &mut HashSet<String>,
) -> Result<(), String> {
    let root_segments = normalized_segments(&config.remote_path);
    let root_key = root_segments.join("/");
    // 坚果云对 Depth: infinity 直接 403。
    let mut stack = vec![(root_url.clone(), String::new(), 1usize)];
    while let Some((dir_url, prefix, depth)) = stack.pop() {
        let (status, final_url, xml) = propfind(client, config, &dir_url, "1").await?;
        if matches!(status, 401 | 403 | 429 | 503) {
            return Err(dav_status_error(status, "PROPFIND", dir_url.path()));
        }
        if status == 404 {
            if depth == 1 && allow_missing_root {
                return Ok(());
            }
            return Err(format!("WebDAV remote path not found (404): {}", dir_url.path()));
        }
        if status != 207 && status != 200 {
            return Err(dav_status_error(status, "PROPFIND", dir_url.path()));
        }
        if depth == 1 && !root_key.is_empty() {
            existing_dirs.insert(root_key.clone());
        }
        for entry in parse_propfind_xml(&xml, final_url.path())? {
            let rel = if prefix.is_empty() {
                entry.path.clone()
            } else {
                format!("{prefix}/{}", entry.path)
            };
            if entry.is_dir {
                let mut dir_segments = root_segments.clone();
                dir_segments.extend(normalized_segments(&rel));
                existing_dirs.insert(dir_segments.join("/"));
                let name = entry.path.rsplit('/').next().unwrap_or(entry.path.as_str());
                if depth < MAX_DEPTH && !is_skipped_entry(name) {
                    stack.push((
                        url_from_segments(&final_url, &normalized_segments(&entry.path), true),
                        rel,
                        depth + 1,
                    ));
                }
            } else if is_sync_ext(entry.path.rsplit('/').next().unwrap_or(entry.path.as_str())) {
                files.insert(
                    rel,
                    RemoteFile {
                        etag: entry.etag,
                        modified: entry.last_modified,
                    },
                );
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn webdav_test_connection(config: WebDavConfig) -> Result<(), String> {
    let base = parse_http_url(&config.url)?;
    let client = build_client()?;
    let remote = url_from_segments(&base, &normalized_segments(&config.remote_path), true);
    let (status, _, _) = propfind(&client, &config, &remote, "0").await?;
    if matches!(status, 401 | 403 | 429 | 503) {
        return Err(dav_status_error(status, "PROPFIND", remote.path()));
    }
    if status == 207 || status == 200 {
        return Ok(());
    }
    if status == 404 {
        let root = url_from_segments(&base, &[], true);
        let (base_status, root_final_url, root_xml) = propfind(&client, &config, &root, "1").await?;
        if matches!(base_status, 401 | 403 | 429 | 503) {
            return Err(dav_status_error(base_status, "PROPFIND", root.path()));
        }
        if base_status != 207 && base_status != 200 {
            return Err(dav_status_error(base_status, "PROPFIND", root.path()));
        }
        if normalized_segments(&config.remote_path).is_empty() {
            return Ok(());
        }
        let mut made = HashSet::new();
        if ensure_parents(&client, &config, &base, &config.remote_path, "", &mut made)
            .await
            .is_ok()
        {
            return Ok(());
        }
        let folders = suggest_root_folders(&root_xml, root_final_url.path());
        if folders.is_empty() {
            return Err(format!(
                "Remote folder \"{}\" does not exist and cannot be auto-created (403). Please create it on the web portal first.",
                config.remote_path.trim()
            ));
        }
        return Err(format!(
            "Remote folder \"{}\" does not exist and cannot be auto-created (403). Use an existing folder (e.g. {}) or create it on the web portal first.",
            config.remote_path.trim(),
            folders.iter().map(|name| format!("/{name}")).collect::<Vec<_>>().join(", ")
        ));
    }
    Err(dav_status_error(status, "PROPFIND", remote.path()))
}

#[tauri::command]
pub async fn webdav_sync_file(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
    file_path: String,
) -> Result<WebDavSyncSummary, String> {
    let base = parse_http_url(&config.url)?;
    let empty_summary = WebDavSyncSummary {
        uploaded: 0,
        downloaded: 0,
        deleted_remote: 0,
        conflicts: Vec::new(),
    };
    let root = PathBuf::from(&local_root);
    let target = PathBuf::from(&file_path);
    let Some(rel) = resolve_relative_sync_path(&root, &target)? else {
        return Ok(empty_summary);
    };
    let meta = fs::metadata(&target).map_err(|err| err.to_string())?;
    if meta.len() > MAX_FILE_BYTES {
        return Ok(empty_summary);
    }
    let bytes = fs::read(&target).map_err(|err| err.to_string())?;
    let sha = sha256_hex(&bytes);
    let manifest_file = manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let mut manifest = load_manifest(&manifest_file)?;
    if manifest
        .get(&rel)
        .is_some_and(|entry| entry.local_sha256 == sha)
    {
        return Ok(empty_summary);
    }
    let client = build_client()?;
    let file_url = remote_file_url(&base, &config.remote_path, &rel);
    let (etag, modified) = match put_file_raw(&client, &config, &file_url, bytes.clone()).await? {
        Ok(fp) => fp,
        Err(404 | 409) => {
            let mut made = HashSet::new();
            ensure_parents(&client, &config, &base, &config.remote_path, &rel, &mut made).await?;
            put_file(&client, &config, &file_url, bytes).await?
        }
        Err(code) => return Err(dav_status_error(code, "PUT", file_url.path())),
    };
    manifest.insert(
        rel,
        ManifestEntry {
            local_sha256: sha,
            remote_etag: etag,
            remote_modified: modified,
        },
    );
    save_manifest(&manifest_file, &manifest)?;
    Ok(WebDavSyncSummary {
        uploaded: 1,
        downloaded: 0,
        deleted_remote: 0,
        conflicts: Vec::new(),
    })
}

#[tauri::command]
pub async fn webdav_sync_folder(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
) -> Result<WebDavSyncSummary, String> {
    let base = parse_http_url(&config.url)?;
    let root = PathBuf::from(&local_root);
    let (files, oversized) = collect_local(&root)?;
    let manifest_file = manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let mut manifest = load_manifest(&manifest_file)?;
    let client = build_client()?;
    let remote_root = url_from_segments(&base, &normalized_segments(&config.remote_path), true);
    let mut remote = BTreeMap::new();
    let mut made = HashSet::new();
    list_remote(
        &client,
        &config,
        &remote_root,
        manifest.is_empty(),
        &mut remote,
        &mut made,
    )
    .await?;
    manifest.retain(|path, _| files.contains_key(path) || remote.contains_key(path));
    let mut summary = WebDavSyncSummary {
        uploaded: 0,
        downloaded: 0,
        deleted_remote: 0,
        conflicts: Vec::new(),
    };
    let mut keys: Vec<String> = files.keys().cloned().chain(remote.keys().cloned()).collect();
    keys.sort();
    keys.dedup();
    let mut failed: Option<String> = None;
    for key in keys {
        if oversized.contains(&key) {
            continue;
        }
        let local_info = files
            .get(&key)
            .map(|file| (file.path.clone(), file.sha256.clone()));
        let remote_info = remote
            .get(&key)
            .map(|file| (file.etag.clone(), file.modified.clone()));
        let prev = manifest.get(&key).cloned();
        let action = decide_sync_action(
            local_info.as_ref().map(|(_, sha)| sha.as_str()),
            remote_info
                .as_ref()
                .map(|(etag, modified)| (etag.as_str(), modified.as_str())),
            prev.as_ref(),
        );
        let step = async {
            match action {
                SyncAction::Skip => {}
                SyncAction::Upload => {
                    let (path, sha) = local_info.unwrap();
                    let bytes = fs::read(&path).map_err(|err| err.to_string())?;
                    ensure_parents(
                        &client,
                        &config,
                        &base,
                        &config.remote_path,
                        &key,
                        &mut made,
                    )
                    .await?;
                    let file_url = remote_file_url(&base, &config.remote_path, &key);
                    let (etag, modified) = put_file(&client, &config, &file_url, bytes).await?;
                    manifest.insert(
                        key,
                        ManifestEntry {
                            local_sha256: sha,
                            remote_etag: etag,
                            remote_modified: modified,
                        },
                    );
                    summary.uploaded += 1;
                }
                SyncAction::Download => {
                    let file_url = remote_file_url(&base, &config.remote_path, &key);
                    if let Some(fetched) = get_file(&client, &config, &file_url).await? {
                        write_rel(&root, &key, &fetched.bytes)?;
                        manifest.insert(
                            key,
                            ManifestEntry {
                                local_sha256: sha256_hex(&fetched.bytes),
                                remote_etag: fetched.etag,
                                remote_modified: fetched.modified,
                            },
                        );
                        summary.downloaded += 1;
                    }
                }
                SyncAction::DeleteRemote => {
                    let file_url = remote_file_url(&base, &config.remote_path, &key);
                    delete_remote(&client, &config, &file_url).await?;
                    manifest.remove(&key);
                    summary.deleted_remote += 1;
                }
                SyncAction::ConflictOrMerge => {
                    let (_, sha) = local_info.unwrap();
                    let file_url = remote_file_url(&base, &config.remote_path, &key);
                    if let Some(fetched) = get_file(&client, &config, &file_url).await? {
                        if sha256_hex(&fetched.bytes) != sha {
                            let rel = conflict_file_path(&key, unix_secs()?);
                            write_rel(&root, &rel, &fetched.bytes)?;
                            summary.conflicts.push(rel);
                        }
                        manifest.insert(
                            key,
                            ManifestEntry {
                                local_sha256: sha,
                                remote_etag: fetched.etag,
                                remote_modified: fetched.modified,
                            },
                        );
                    }
                }
            }
            Ok(())
        };
        if let Err(err) = step.await {
            failed = Some(err);
            break;
        }
    }
    match (failed, save_manifest(&manifest_file, &manifest)) {
        (Some(err), Ok(())) => Err(err),
        (Some(err), Err(save_err)) => Err(format!("{err}; {save_err}")),
        (None, result) => result.map(|()| summary),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(local: &str, etag: &str, modified: &str) -> ManifestEntry {
        ManifestEntry {
            local_sha256: local.to_string(),
            remote_etag: etag.to_string(),
            remote_modified: modified.to_string(),
        }
    }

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
    fn decide_sync_action_branches() {
        let prev = entry("sha-old", "etag-old", "mod-old");
        assert_eq!(
            decide_sync_action(Some("sha-old"), None, Some(&prev)),
            SyncAction::Upload
        );
        assert_eq!(
            decide_sync_action(Some("sha-new"), None, Some(&prev)),
            SyncAction::Upload
        );
        assert_eq!(
            decide_sync_action(Some("sha-new"), None, None),
            SyncAction::Upload
        );
        assert_eq!(
            decide_sync_action(None, Some(("etag-old", "mod-new")), Some(&prev)),
            SyncAction::DeleteRemote
        );
        assert_eq!(
            decide_sync_action(None, Some(("etag-new", "mod-new")), Some(&prev)),
            SyncAction::Download
        );
        assert_eq!(
            decide_sync_action(None, Some(("etag-new", "mod-new")), None),
            SyncAction::Download
        );
        assert_eq!(
            decide_sync_action(Some("sha-old"), Some(("etag-old", "mod-old")), Some(&prev)),
            SyncAction::Skip
        );
        assert_eq!(
            decide_sync_action(Some("sha-new"), Some(("etag-old", "mod-x")), Some(&prev)),
            SyncAction::Upload
        );
        assert_eq!(
            decide_sync_action(Some("sha-old"), Some(("etag-new", "mod-new")), Some(&prev)),
            SyncAction::Download
        );
        assert_eq!(
            decide_sync_action(Some("sha-new"), Some(("etag-new", "mod-new")), Some(&prev)),
            SyncAction::ConflictOrMerge
        );
        assert_eq!(
            decide_sync_action(Some("sha"), Some(("etag", "mod")), None),
            SyncAction::ConflictOrMerge
        );
        let by_modified = entry("sha-old", "", "mod-old");
        assert_eq!(
            decide_sync_action(None, Some(("", "mod-old")), Some(&by_modified)),
            SyncAction::DeleteRemote
        );
        assert_eq!(
            decide_sync_action(
                Some("sha-old"),
                Some(("etag", "mod-new")),
                Some(&by_modified),
            ),
            SyncAction::Download
        );
    }

    #[test]
    fn conflict_file_path_names() {
        assert_eq!(
            conflict_file_path("note.md", 1_700_000_000),
            "note.conflict-1700000000.md"
        );
        assert_eq!(
            conflict_file_path("dir/note.md", 42),
            "dir/note.conflict-42.md"
        );
        assert_eq!(conflict_file_path("readme", 7), "readme.conflict-7");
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
    fn suggest_root_folders_extracts_directories() {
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
        assert_eq!(suggest_root_folders(dav, "/dav/"), vec!["Notes", "Xingwen"]);
        assert_eq!(suggest_root_folders("invalid xml", "/dav/"), Vec::<String>::new());
        assert_eq!(list_root_folders(dav, "/dav/"), vec!["/", "/Notes", "/Xingwen"]);
        assert_eq!(list_root_folders("invalid xml", "/dav/"), vec!["/"]);
    }

    #[test]
    fn plan_sync_preview_counts_and_groups_dirs() {
        let mut local = BTreeMap::new();
        local.insert(
            "note/a.md".to_string(),
            LocalFile {
                path: PathBuf::from("note/a.md"),
                sha256: "sha-a".to_string(),
            },
        );
        local.insert(
            "root.md".to_string(),
            LocalFile {
                path: PathBuf::from("root.md"),
                sha256: "sha-r".to_string(),
            },
        );
        let mut remote = BTreeMap::new();
        remote.insert(
            "Typora/note/b.md".to_string(),
            RemoteFile {
                etag: "e-b".to_string(),
                modified: String::new(),
            },
        );
        remote.insert(
            "Typora/note/c.md".to_string(),
            RemoteFile {
                etag: "e-c".to_string(),
                modified: String::new(),
            },
        );
        remote.insert(
            "note/a.md".to_string(),
            RemoteFile {
                etag: "e-a".to_string(),
                modified: String::new(),
            },
        );
        let manifest = BTreeMap::new();
        let preview = plan_sync_preview(&local, &HashSet::new(), &remote, &manifest);
        assert_eq!(
            preview,
            WebDavSyncPreview {
                is_first_sync: true,
                to_upload: 1,
                to_download: 2,
                to_delete_remote: 0,
                conflicts: 1,
                download_dirs: vec!["Typora/note".to_string(), "note".to_string()],
                upload_dirs: vec!["/".to_string()],
            }
        );
    }

    #[test]
    fn resolve_relative_sync_path_filters_entries() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let note = root.path().join("notes").join("hello.md");
        fs::create_dir_all(note.parent().unwrap()).unwrap();
        fs::write(&note, "# hi").unwrap();
        let hidden = root.path().join(".git").join("config.md");
        fs::create_dir_all(hidden.parent().unwrap()).unwrap();
        fs::write(&hidden, "x").unwrap();
        let binary = root.path().join("data.bin");
        fs::write(&binary, b"bin").unwrap();
        let external = outside.path().join("ext.md");
        fs::write(&external, "ext").unwrap();

        assert_eq!(
            resolve_relative_sync_path(root.path(), &note).unwrap(),
            Some("notes/hello.md".to_string())
        );
        assert_eq!(resolve_relative_sync_path(root.path(), &hidden).unwrap(), None);
        assert_eq!(resolve_relative_sync_path(root.path(), &binary).unwrap(), None);
        assert_eq!(resolve_relative_sync_path(root.path(), &external).unwrap(), None);
    }
}
