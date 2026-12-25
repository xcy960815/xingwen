use reqwest::Method;
use std::collections::HashSet;
use std::time::Duration;
use url::Url;

use super::protocol::{
    check_dav_status, dav_status_error, normalized_segments, url_from_segments, PROPFIND_BODY,
};
use super::{WebDavConfig, MAX_FILE_BYTES};

pub(super) struct Fetched {
    pub bytes: Vec<u8>,
    pub etag: String,
    pub modified: String,
}

pub(super) fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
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

pub(super) async fn propfind(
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

pub(super) async fn ensure_parents(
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
        head_etag,
        if modified.is_empty() {
            head_modified
        } else {
            modified
        },
    ))
}

pub(super) async fn put_file_raw(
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

pub(super) async fn put_file(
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

pub(super) async fn get_file(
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

pub(super) async fn delete_remote(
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
