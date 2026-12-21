import { getVersion } from '@tauri-apps/api/app';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { compileFind } from '../search';
import type {
  FileEntry,
  FindOptions,
  ImageAssetOptions,
  Locale,
  UpdateInfo,
  WebDavConfig,
  WebDavSyncPreview,
  WebDavSyncSummary,
  WorkspaceSearchMatch,
  WorkspaceSearchResult,
} from '../types';

const MARKDOWN_FILTER = { name: 'Markdown', extensions: ['md', 'markdown', 'txt'] };

export const isTauri = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const getAppVersion = (): Promise<string | null> =>
  isTauri() ? getVersion() : Promise.resolve(null);

export const openFileDialog = (): Promise<string | null> =>
  isTauri() ? open({ multiple: false, filters: [MARKDOWN_FILTER] }) : Promise.resolve(null);

export const openFolderDialog = (): Promise<string | null> =>
  isTauri() ? open({ directory: true, multiple: false }) : Promise.resolve(null);

export const saveFileDialog = (defaultName: string): Promise<string | null> =>
  isTauri()
    ? save({ defaultPath: defaultName, filters: [MARKDOWN_FILTER] })
    : Promise.resolve(null);

export const saveHtmlDialog = (defaultName: string): Promise<string | null> =>
  isTauri()
    ? save({ defaultPath: defaultName, filters: [{ name: 'HTML', extensions: ['html'] }] })
    : Promise.resolve(null);

export const getFileMtime = (path: string): Promise<number | null> =>
  isTauri() ? invoke<number>('get_file_mtime', { path }).catch(() => null) : Promise.resolve(null);

export const createNewWindow = (): Promise<void> => {
  if (isTauri()) return invoke<void>('create_new_window');
  window.open(window.location.href, '_blank', 'noopener');
  return Promise.resolve();
};

export const readTextFile = (path: string): Promise<string> =>
  isTauri() ? invoke<string>('read_text_file', { path }) : Promise.resolve(virtualRead(path));

export const writeTextFile = (path: string, content: string): Promise<void> =>
  isTauri()
    ? invoke<void>('write_text_file', { path, content })
    : Promise.resolve(virtualWrite(path, content));

export const listDirectoryTree = (root: string): Promise<FileEntry[]> =>
  isTauri()
    ? invoke<FileEntry[]>('list_directory_tree', { root })
    : Promise.resolve(cloneTree(virtualRoot));

export const createFile = (path: string): Promise<FileEntry> =>
  isTauri()
    ? invoke<FileEntry>('create_file', { path })
    : Promise.resolve(virtualCreate(path, false));

export const createDirectory = (path: string): Promise<FileEntry> =>
  isTauri()
    ? invoke<FileEntry>('create_directory', { path })
    : Promise.resolve(virtualCreate(path, true));

export const renamePath = (oldPath: string, newPath: string): Promise<FileEntry> =>
  isTauri()
    ? invoke<FileEntry>('rename_path', { oldPath, newPath })
    : Promise.resolve(virtualRename(oldPath, newPath));

export const deletePath = (path: string): Promise<void> =>
  isTauri() ? invoke<void>('delete_path', { path }) : Promise.resolve(virtualDelete(path));

export const searchWorkspace = (
  root: string,
  options: FindOptions,
): Promise<WorkspaceSearchResult[]> =>
  isTauri()
    ? invoke<WorkspaceSearchResult[]>('search_workspace', { root, ...options })
    : Promise.resolve(virtualSearch(root, options));

export const openExternalUrl = (url: string): Promise<void> => {
  if (isTauri()) return openUrl(url);
  window.open(url, '_blank', 'noopener,noreferrer');
  return Promise.resolve();
};

export const openImageDialog = (): Promise<string | null> =>
  isTauri()
    ? open({
        multiple: false,
        filters: [
          {
            name: 'Images',
            extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'],
          },
        ],
      })
    : Promise.resolve(null);

export const saveImageAsset = (
  options: ImageAssetOptions,
  fileName: string,
  bytes: Uint8Array,
): Promise<string> => {
  if (isTauri()) {
    return invoke<string>('save_image_asset', { options, fileName, bytes: Array.from(bytes) });
  }
  const src = `/virtual-images/${String(virtualImages.size)}/${fileName}`;
  virtualImages.set(src, URL.createObjectURL(new Blob([new Uint8Array(bytes)])));
  return Promise.resolve(src);
};

export const copyImageAsset = (options: ImageAssetOptions, sourcePath: string): Promise<string> =>
  isTauri()
    ? invoke<string>('copy_image_asset', { options, sourcePath })
    : Promise.resolve(sourcePath);

const WEBDAV_DESKTOP_ONLY = 'WebDAV sync is only available in the desktop app';

export const testWebdavConnection = (config: WebDavConfig): Promise<void> =>
  isTauri()
    ? invoke<void>('webdav_test_connection', { config })
    : Promise.reject(new Error(WEBDAV_DESKTOP_ONLY));

export const listWebdavRemoteDirs = (config: WebDavConfig): Promise<string[]> =>
  isTauri()
    ? invoke<string[]>('webdav_list_remote_dirs', { config })
    : Promise.reject(new Error(WEBDAV_DESKTOP_ONLY));

export const previewWebdavSync = (
  config: WebDavConfig,
  localRoot: string,
): Promise<WebDavSyncPreview> =>
  isTauri()
    ? invoke<WebDavSyncPreview>('webdav_preview_sync', { config, localRoot })
    : Promise.reject(new Error(WEBDAV_DESKTOP_ONLY));

export const syncWebdavFolder = (
  config: WebDavConfig,
  localRoot: string,
): Promise<WebDavSyncSummary> =>
  isTauri()
    ? invoke<WebDavSyncSummary>('webdav_sync_folder', { config, localRoot })
    : Promise.reject(new Error(WEBDAV_DESKTOP_ONLY));

export const syncWebdavFile = (
  config: WebDavConfig,
  localRoot: string,
  filePath: string,
): Promise<WebDavSyncSummary> =>
  isTauri()
    ? invoke<WebDavSyncSummary>('webdav_sync_file', { config, localRoot, filePath })
    : Promise.reject(new Error(WEBDAV_DESKTOP_ONLY));

let pendingUpdate: Update | null = null;

export const checkForAppUpdate = async (): Promise<UpdateInfo> => {
  if (pendingUpdate !== null) {
    await pendingUpdate.close().catch(() => undefined);
    pendingUpdate = null;
  }
  const update = await check();
  if (update === null) {
    const currentVersion = await getVersion();
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: 'https://github.com/xcy960815/xingwen/releases',
      notes: '',
      publishedAt: '',
    };
  }
  pendingUpdate = update;
  const latestVersion = update.version.replace(/^v/i, '');
  return {
    currentVersion: update.currentVersion,
    latestVersion,
    hasUpdate: true,
    releaseUrl: `https://github.com/xcy960815/xingwen/releases/tag/v${latestVersion}`,
    notes: update.body ?? '',
    publishedAt: update.date ?? '',
  };
};

export const installPendingUpdate = async (
  onProgress: (downloaded: number, total: number | null) => void,
): Promise<void> => {
  if (!isTauri() || pendingUpdate === null) throw new Error('No pending update available');
  let downloaded = 0;
  let total: number | null = null;
  await pendingUpdate.downloadAndInstall((event) => {
    switch (event.event) {
      case 'Started':
        total = event.data.contentLength ?? null;
        onProgress(0, total);
        break;
      case 'Progress':
        downloaded += event.data.chunkLength;
        onProgress(downloaded, total);
        break;
      case 'Finished':
        onProgress(total ?? downloaded, total);
        break;
    }
  });
  pendingUpdate = null;
  await relaunch();
};

export const resolveImageSrc = (src: string, docPath: string | null): string => {
  if (/^(?:https?:|data:|blob:|asset:)/i.test(src)) return src;
  if (!isTauri()) return virtualImages.get(src) ?? src;
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    decoded = src;
  }
  if (decoded.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(decoded)) {
    return convertFileSrc(decoded);
  }
  if (docPath === null) return src;
  const slash = docPath.includes('\\') ? '\\' : '/';
  const cut = Math.max(docPath.lastIndexOf('/'), docPath.lastIndexOf('\\'));
  const segments = (cut < 0 ? docPath : docPath.slice(0, cut)).split(/[\\/]/);
  for (const segment of decoded.split(/[\\/]/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length > 1) segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return convertFileSrc(segments.join(slash));
};

export const takePendingOpenFiles = (): Promise<string[]> =>
  isTauri() ? invoke<string[]>('take_pending_open_files') : Promise.resolve([]);

export function syncMenu({
  locale,
  recentFiles,
  recentFolders,
}: {
  locale: Locale;
  recentFiles: string[];
  recentFolders: string[];
}) {
  if (isTauri()) void invoke('sync_menu', { locale, recentFiles, recentFolders });
}

// Browser preview mode: an in-memory workspace so every core flow works without Tauri.

interface VirtualNode {
  name: string;
  path: string;
  isDir: boolean;
  modifiedMs: number;
  children: VirtualNode[];
}

const virtualRoot: VirtualNode[] = [];
const virtualFiles = new Map<string, string>();
const virtualImages = new Map<string, string>();

function normalizePath(path: string): string {
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return '/' + segments.join('/');
}

function segmentsOf(path: string): string[] {
  return normalizePath(path).split('/').slice(1);
}

function nodeAt(path: string): VirtualNode | undefined {
  let nodes = virtualRoot;
  let node: VirtualNode | undefined;
  for (const segment of segmentsOf(path)) {
    node = nodes.find((candidate) => candidate.name === segment);
    if (!node) return undefined;
    nodes = node.children;
  }
  return node;
}

function parentChildren(path: string): VirtualNode[] {
  const segments = segmentsOf(path);
  if (segments.length === 1) return virtualRoot;
  const parent = nodeAt('/' + segments.slice(0, -1).join('/'));
  if (!parent?.isDir) throw new Error(`not a directory: ${path}`);
  return parent.children;
}

function ensureDir(path: string): void {
  const segments = segmentsOf(path);
  if (segments.length === 0) return;
  let nodes = virtualRoot;
  let current = '';
  for (const segment of segments) {
    current += `/${segment}`;
    let existing = nodes.find((candidate) => candidate.name === segment);
    if (!existing) {
      existing = {
        name: segment,
        path: current,
        isDir: true,
        modifiedMs: Date.now(),
        children: [],
      };
      nodes.push(existing);
    } else if (!existing.isDir) {
      throw new Error(`not a directory: ${current}`);
    }
    nodes = existing.children;
  }
}

function repath(node: VirtualNode, parentPath: string): void {
  node.path = parentPath === '/' ? `/${node.name}` : `${parentPath}/${node.name}`;
  for (const child of node.children) repath(child, node.path);
}

function virtualExcerpt(path: string): string | undefined {
  const raw = virtualFiles.get(path);
  if (!raw) return undefined;
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:#+|>|- \[[ xX]\]|[-*+]|\d+\.)\s*/, '').trim())
    .filter((l) => l.length > 0 && l !== '---')
    .slice(0, 2)
    .map((l) => l.slice(0, 80));
  return lines.length > 0 ? lines.join('\n') : undefined;
}

function cloneTree(nodes: VirtualNode[]): FileEntry[] {
  return nodes.map((node) => ({
    name: node.name,
    path: node.path,
    isDir: node.isDir,
    modifiedMs: node.modifiedMs,
    ...(node.isDir
      ? { children: cloneTree(node.children) }
      : { excerpt: virtualExcerpt(node.path) }),
  }));
}

function eachFile(nodes: VirtualNode[], visit: (node: VirtualNode) => void): void {
  for (const node of nodes) {
    if (node.isDir) eachFile(node.children, visit);
    else visit(node);
  }
}

function requireNode(path: string): VirtualNode {
  const node = nodeAt(path);
  if (!node) throw new Error(`not found: ${path}`);
  return node;
}

function virtualRead(path: string): string {
  const normalized = normalizePath(path);
  const content = virtualFiles.get(normalized);
  if (content === undefined) throw new Error(`not found: ${normalized}`);
  return content;
}

function virtualWrite(path: string, content: string): void {
  const normalized = normalizePath(path);
  const node = nodeAt(normalized);
  if (node?.isDir) throw new Error(`not a file: ${normalized}`);
  if (!node) virtualCreate(normalized, false);
  else node.modifiedMs = Date.now();
  virtualFiles.set(normalized, content);
}

function virtualCreate(path: string, isDir: boolean): FileEntry {
  const normalized = normalizePath(path);
  if (nodeAt(normalized)) throw new Error(`already exists: ${normalized}`);
  const segments = segmentsOf(normalized);
  if (!isDir) ensureDir('/' + segments.slice(0, -1).join('/'));
  const node: VirtualNode = {
    name: segments[segments.length - 1] ?? '',
    path: normalized,
    isDir,
    modifiedMs: Date.now(),
    children: [],
  };
  parentChildren(normalized).push(node);
  if (!isDir) virtualFiles.set(normalized, '');
  return { name: node.name, path: node.path, isDir, modifiedMs: node.modifiedMs };
}

function virtualRename(oldPath: string, newPath: string): FileEntry {
  const oldNormalized = normalizePath(oldPath);
  const newNormalized = normalizePath(newPath);
  const node = requireNode(oldNormalized);
  if (nodeAt(newNormalized)) throw new Error(`already exists: ${newNormalized}`);
  const oldFileKeys = [...virtualFiles.keys()].filter(
    (key) => key === oldNormalized || key.startsWith(oldNormalized + '/'),
  );
  parentChildren(oldNormalized).splice(parentChildren(oldNormalized).indexOf(node), 1);
  const segments = segmentsOf(newNormalized);
  const parent = '/' + segments.slice(0, -1).join('/');
  ensureDir(parent);
  node.name = segments[segments.length - 1] ?? node.name;
  parentChildren(newNormalized).push(node);
  repath(node, parent);
  for (const key of oldFileKeys) {
    virtualFiles.set(key.replace(oldNormalized, newNormalized), virtualFiles.get(key) ?? '');
    virtualFiles.delete(key);
  }
  return { name: node.name, path: node.path, isDir: node.isDir, modifiedMs: node.modifiedMs };
}

function virtualDelete(path: string): void {
  const normalized = normalizePath(path);
  const node = requireNode(normalized);
  const siblings = parentChildren(normalized);
  siblings.splice(siblings.indexOf(node), 1);
  for (const key of [...virtualFiles.keys()]) {
    if (key === normalized || key.startsWith(normalized + '/')) virtualFiles.delete(key);
  }
}

function virtualSearch(root: string, options: FindOptions): WorkspaceSearchResult[] {
  const regex = compileFind(options);
  if (!regex) return [];
  const startNode = root === '/' ? undefined : requireNode(root);
  const files: VirtualNode[] = [];
  eachFile(startNode ? [startNode] : virtualRoot, (file) => files.push(file));
  const results: WorkspaceSearchResult[] = [];
  for (const file of files) {
    const content = virtualFiles.get(file.path) ?? '';
    const matches: WorkspaceSearchMatch[] = [];
    for (const [index, line] of content.split(/\r?\n/).entries()) {
      regex.lastIndex = 0;
      let match = regex.exec(line);
      while (match) {
        matches.push({
          line: index + 1,
          column: [...line.slice(0, match.index)].length + 1,
          lineText: line,
          matchText: match[0],
        });
        if (match[0] === '') break;
        match = regex.exec(line);
      }
    }
    if (matches.length > 0) {
      results.push({ path: file.path, name: file.name, matches });
    }
  }
  return results;
}

for (const [path, content] of Object.entries({
  '/Welcome.md': `# Welcome\n\nThis is a browser preview. Open a real folder in the desktop app for full filesystem access.\n`,
  '/Notes/Quick Start.md': `## Quick Start\n\n- Type **Markdown**, get rich text\n- Press \`Cmd/Ctrl+S\` to save\n`,
})) {
  ensureDir('/' + segmentsOf(path).slice(0, -1).join('/'));
  virtualCreate(path, false);
  virtualFiles.set(normalizePath(path), content);
}
