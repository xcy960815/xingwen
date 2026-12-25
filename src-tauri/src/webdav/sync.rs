use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;
use url::Url;
use walkdir::WalkDir;

use super::client::propfind;
use super::protocol::{
    dav_status_error, is_skipped_entry, normalized_segments, parse_propfind_xml, url_from_segments,
};
use super::{WebDavConfig, WebDavSyncPreview, MAX_DEPTH, MAX_FILE_BYTES};

const SYNC_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mmd", "mdown", "mkd", "mdwn", "mdtxt", "mdtext", "rmarkdown", "rmd", "apib",
    "qmd", "mdx", "txt", "text", "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ManifestEntry {
    pub local_sha256: String,
    pub remote_etag: String,
    pub remote_modified: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum SyncAction {
    Skip,
    Upload,
    Download,
    DeleteRemote,
    ConflictOrMerge,
}

pub(super) struct LocalFile {
    pub path: PathBuf,
    pub sha256: String,
}

pub(super) struct RemoteFile {
    pub etag: String,
    pub modified: String,
}

pub(super) fn sha256_hex(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

fn remote_same(remote: (&str, &str), prev: &ManifestEntry) -> bool {
    if !prev.remote_etag.is_empty() {
        remote.0 == prev.remote_etag
    } else {
        remote.1 == prev.remote_modified
    }
}

pub(super) fn decide_sync_action(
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

pub(super) fn conflict_file_path(rel: &str, unix_secs: u64) -> String {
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

fn rel_posix(root: &Path, path: &Path) -> Result<String, String> {
    let rel = path.strip_prefix(root).map_err(|err| err.to_string())?;
    Ok(rel
        .components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/"))
}

pub(super) fn collect_local(
    root: &Path,
) -> Result<(BTreeMap<String, LocalFile>, HashSet<String>), String> {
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

pub(super) fn manifest_path(
    app: &tauri::AppHandle,
    local_root: &str,
    base_url: &str,
    remote_path: &str,
) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let name = sha256_hex(format!("{local_root}|{base_url}|{remote_path}").as_bytes());
    Ok(dir.join("webdav-manifests").join(format!("{name}.json")))
}

pub(super) fn load_manifest(path: &Path) -> Result<BTreeMap<String, ManifestEntry>, String> {
    if !path.exists() {
        return Ok(BTreeMap::new());
    }
    let text = fs::read_to_string(path).map_err(|err| err.to_string())?;
    serde_json::from_str(&text).map_err(|err| err.to_string())
}

pub(super) fn save_manifest(
    path: &Path,
    manifest: &BTreeMap<String, ManifestEntry>,
) -> Result<(), String> {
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

pub(super) fn write_rel(root: &Path, rel: &str, bytes: &[u8]) -> Result<(), String> {
    let path = abs_rel(root, rel);
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    fs::write(path, bytes).map_err(|err| err.to_string())
}

pub(super) fn unix_secs() -> Result<u64, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .map_err(|err| err.to_string())
}

pub(super) fn resolve_relative_sync_path(
    root: &Path,
    file_path: &Path,
) -> Result<Option<String>, String> {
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

pub(super) fn merged_sync_keys(
    local: &BTreeMap<String, LocalFile>,
    remote: &BTreeMap<String, RemoteFile>,
    oversized: &HashSet<String>,
) -> Vec<String> {
    let mut keys: Vec<String> = local
        .keys()
        .chain(remote.keys())
        .filter(|key| !oversized.contains(*key))
        .cloned()
        .collect();
    keys.sort();
    keys.dedup();
    keys
}

fn parent_dir_label(rel: &str) -> String {
    match rel.rsplit_once('/') {
        Some((dir, _)) if !dir.is_empty() => dir.to_string(),
        _ => "/".to_string(),
    }
}

pub(super) fn plan_sync_preview(
    local: &BTreeMap<String, LocalFile>,
    oversized: &HashSet<String>,
    remote: &BTreeMap<String, RemoteFile>,
    manifest: &BTreeMap<String, ManifestEntry>,
) -> WebDavSyncPreview {
    let mut to_upload = 0usize;
    let mut to_download = 0usize;
    let mut to_delete_remote = 0usize;
    let mut conflicts = 0usize;
    let mut download_dirs = BTreeSet::new();
    let mut upload_dirs = BTreeSet::new();
    for key in merged_sync_keys(local, remote, oversized) {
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

pub(super) async fn list_remote(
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
            let name = entry.path.rsplit('/').next().unwrap_or(entry.path.as_str());
            if entry.is_dir {
                let mut dir_segments = root_segments.clone();
                dir_segments.extend(normalized_segments(&rel));
                existing_dirs.insert(dir_segments.join("/"));
                if depth < MAX_DEPTH && !is_skipped_entry(name) {
                    stack.push((
                        url_from_segments(&final_url, &normalized_segments(&entry.path), true),
                        rel,
                        depth + 1,
                    ));
                }
            } else if is_sync_ext(name) {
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
