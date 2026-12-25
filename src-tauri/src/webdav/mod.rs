use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;

mod client;
mod protocol;
mod sync;

#[allow(unused_imports)]
pub use protocol::{parse_propfind_xml, RemoteEntry};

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

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebDavSyncSummary {
    pub uploaded: usize,
    pub downloaded: usize,
    pub deleted_remote: usize,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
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

#[tauri::command]
pub async fn webdav_list_remote_dirs(config: WebDavConfig) -> Result<Vec<String>, String> {
    let base = protocol::parse_http_url(&config.url)?;
    let client = client::build_client()?;
    let root = protocol::url_from_segments(&base, &[], true);
    let (status, final_url, xml) = client::propfind(&client, &config, &root, "1").await?;
    if status != 200 && status != 207 {
        return Err(protocol::dav_status_error(status, "PROPFIND", root.path()));
    }
    Ok(protocol::list_root_folders(&xml, final_url.path()))
}

#[tauri::command]
pub async fn webdav_preview_sync(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
) -> Result<WebDavSyncPreview, String> {
    let base = protocol::parse_http_url(&config.url)?;
    let manifest_file =
        sync::manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let manifest = sync::load_manifest(&manifest_file)?;
    if !manifest.is_empty() {
        return Ok(WebDavSyncPreview::default());
    }
    let root = PathBuf::from(&local_root);
    let (files, oversized) = sync::collect_local(&root)?;
    let client = client::build_client()?;
    let remote_root = protocol::url_from_segments(
        &base,
        &protocol::normalized_segments(&config.remote_path),
        true,
    );
    let mut remote = BTreeMap::new();
    let mut existing_dirs = HashSet::new();
    sync::list_remote(
        &client,
        &config,
        &remote_root,
        true,
        &mut remote,
        &mut existing_dirs,
    )
    .await?;
    Ok(sync::plan_sync_preview(&files, &oversized, &remote, &manifest))
}

#[tauri::command]
pub async fn webdav_test_connection(config: WebDavConfig) -> Result<(), String> {
    let base = protocol::parse_http_url(&config.url)?;
    let client = client::build_client()?;
    let remote = protocol::url_from_segments(
        &base,
        &protocol::normalized_segments(&config.remote_path),
        true,
    );
    let (status, _, _) = client::propfind(&client, &config, &remote, "0").await?;
    if status == 207 || status == 200 {
        return Ok(());
    }
    if status == 404 {
        let root = protocol::url_from_segments(&base, &[], true);
        let (base_status, root_final_url, root_xml) =
            client::propfind(&client, &config, &root, "1").await?;
        if base_status != 207 && base_status != 200 {
            return Err(protocol::dav_status_error(
                base_status,
                "PROPFIND",
                root.path(),
            ));
        }
        if protocol::normalized_segments(&config.remote_path).is_empty() {
            return Ok(());
        }
        let mut made = HashSet::new();
        if client::ensure_parents(&client, &config, &base, &config.remote_path, "", &mut made)
            .await
            .is_ok()
        {
            return Ok(());
        }
        let folders: Vec<String> = protocol::list_root_folders(&root_xml, root_final_url.path())
            .into_iter()
            .filter(|path| path != "/")
            .take(5)
            .collect();
        if folders.is_empty() {
            return Err(format!(
                "Remote folder \"{}\" does not exist and cannot be auto-created (403). Please create it on the web portal first.",
                config.remote_path.trim()
            ));
        }
        return Err(format!(
            "Remote folder \"{}\" does not exist and cannot be auto-created (403). Use an existing folder (e.g. {}) or create it on the web portal first.",
            config.remote_path.trim(),
            folders.join(", ")
        ));
    }
    Err(protocol::dav_status_error(
        status,
        "PROPFIND",
        remote.path(),
    ))
}

#[tauri::command]
pub async fn webdav_sync_file(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
    file_path: String,
) -> Result<WebDavSyncSummary, String> {
    let base = protocol::parse_http_url(&config.url)?;
    let root = PathBuf::from(&local_root);
    let target = PathBuf::from(&file_path);
    let Some(rel) = sync::resolve_relative_sync_path(&root, &target)? else {
        return Ok(WebDavSyncSummary::default());
    };
    let meta = fs::metadata(&target).map_err(|err| err.to_string())?;
    if meta.len() > MAX_FILE_BYTES {
        return Ok(WebDavSyncSummary::default());
    }
    let bytes = fs::read(&target).map_err(|err| err.to_string())?;
    let sha = sync::sha256_hex(&bytes);
    let manifest_file =
        sync::manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let mut manifest = sync::load_manifest(&manifest_file)?;
    if manifest
        .get(&rel)
        .is_some_and(|entry| entry.local_sha256 == sha)
    {
        return Ok(WebDavSyncSummary::default());
    }
    let client = client::build_client()?;
    let file_url = protocol::remote_file_url(&base, &config.remote_path, &rel);
    let (etag, modified) =
        match client::put_file_raw(&client, &config, &file_url, bytes.clone()).await? {
            Ok(fp) => fp,
            Err(404 | 409) => {
                let mut made = HashSet::new();
                client::ensure_parents(
                    &client,
                    &config,
                    &base,
                    &config.remote_path,
                    &rel,
                    &mut made,
                )
                .await?;
                client::put_file(&client, &config, &file_url, bytes).await?
            }
            Err(code) => return Err(protocol::dav_status_error(code, "PUT", file_url.path())),
        };
    manifest.insert(
        rel,
        sync::ManifestEntry {
            local_sha256: sha,
            remote_etag: etag,
            remote_modified: modified,
        },
    );
    sync::save_manifest(&manifest_file, &manifest)?;
    Ok(WebDavSyncSummary {
        uploaded: 1,
        ..WebDavSyncSummary::default()
    })
}

#[tauri::command]
pub async fn webdav_sync_folder(
    app: tauri::AppHandle,
    config: WebDavConfig,
    local_root: String,
) -> Result<WebDavSyncSummary, String> {
    let base = protocol::parse_http_url(&config.url)?;
    let root = PathBuf::from(&local_root);
    let (files, oversized) = sync::collect_local(&root)?;
    let manifest_file =
        sync::manifest_path(&app, &local_root, config.url.trim(), &config.remote_path)?;
    let mut manifest = sync::load_manifest(&manifest_file)?;
    let client = client::build_client()?;
    let remote_root = protocol::url_from_segments(
        &base,
        &protocol::normalized_segments(&config.remote_path),
        true,
    );
    let mut remote = BTreeMap::new();
    let mut made = HashSet::new();
    sync::list_remote(
        &client,
        &config,
        &remote_root,
        manifest.is_empty(),
        &mut remote,
        &mut made,
    )
    .await?;
    manifest.retain(|path, _| files.contains_key(path) || remote.contains_key(path));
    let mut summary = WebDavSyncSummary::default();
    let mut failed: Option<String> = None;
    for key in sync::merged_sync_keys(&files, &remote, &oversized) {
        let local_info = files
            .get(&key)
            .map(|file| (file.path.clone(), file.sha256.clone()));
        let remote_info = remote
            .get(&key)
            .map(|file| (file.etag.clone(), file.modified.clone()));
        let prev = manifest.get(&key).cloned();
        let action = sync::decide_sync_action(
            local_info.as_ref().map(|(_, sha)| sha.as_str()),
            remote_info
                .as_ref()
                .map(|(etag, modified)| (etag.as_str(), modified.as_str())),
            prev.as_ref(),
        );
        let step = async {
            match action {
                sync::SyncAction::Skip => {}
                sync::SyncAction::Upload => {
                    let (path, sha) = local_info.unwrap();
                    let bytes = fs::read(&path).map_err(|err| err.to_string())?;
                    client::ensure_parents(
                        &client,
                        &config,
                        &base,
                        &config.remote_path,
                        &key,
                        &mut made,
                    )
                    .await?;
                    let file_url = protocol::remote_file_url(&base, &config.remote_path, &key);
                    let (etag, modified) =
                        client::put_file(&client, &config, &file_url, bytes).await?;
                    manifest.insert(
                        key,
                        sync::ManifestEntry {
                            local_sha256: sha,
                            remote_etag: etag,
                            remote_modified: modified,
                        },
                    );
                    summary.uploaded += 1;
                }
                sync::SyncAction::Download => {
                    let file_url = protocol::remote_file_url(&base, &config.remote_path, &key);
                    if let Some(fetched) = client::get_file(&client, &config, &file_url).await? {
                        sync::write_rel(&root, &key, &fetched.bytes)?;
                        manifest.insert(
                            key,
                            sync::ManifestEntry {
                                local_sha256: sync::sha256_hex(&fetched.bytes),
                                remote_etag: fetched.etag,
                                remote_modified: fetched.modified,
                            },
                        );
                        summary.downloaded += 1;
                    }
                }
                sync::SyncAction::DeleteRemote => {
                    let file_url = protocol::remote_file_url(&base, &config.remote_path, &key);
                    client::delete_remote(&client, &config, &file_url).await?;
                    manifest.remove(&key);
                    summary.deleted_remote += 1;
                }
                sync::SyncAction::ConflictOrMerge => {
                    let (_, sha) = local_info.unwrap();
                    let file_url = protocol::remote_file_url(&base, &config.remote_path, &key);
                    if let Some(fetched) = client::get_file(&client, &config, &file_url).await? {
                        if sync::sha256_hex(&fetched.bytes) != sha {
                            let rel = sync::conflict_file_path(&key, sync::unix_secs()?);
                            sync::write_rel(&root, &rel, &fetched.bytes)?;
                            summary.conflicts.push(rel);
                        }
                        manifest.insert(
                            key,
                            sync::ManifestEntry {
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
    match (failed, sync::save_manifest(&manifest_file, &manifest)) {
        (Some(err), Ok(())) => Err(err),
        (Some(err), Err(save_err)) => Err(format!("{err}; {save_err}")),
        (None, result) => result.map(|()| summary),
    }
}
