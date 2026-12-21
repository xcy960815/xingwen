import type { EditorAction } from './editor/commands';

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  modifiedMs: number;
  excerpt?: string;
  children?: FileEntry[];
}

export interface WorkspaceSearchMatch {
  line: number;
  column: number;
  lineText: string;
  matchText: string;
}

export interface WorkspaceSearchResult {
  path: string;
  name: string;
  matches: WorkspaceSearchMatch[];
}

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  pos: number;
  line: number;
}

export interface DocumentStats {
  words: number;
  chars: number;
  charsNoSpaces: number;
  lines: number;
  readingMinutes: number;
  selectionWords: number;
  selectionChars: number;
}

export interface DocumentTab {
  id: string;
  filePath: string | null;
  fileName: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  outline: OutlineHeading[];
  stats: DocumentStats;
  lastKnownMtime: number | null;
  externalChangePending: boolean;
}

export type EditorMode = 'wysiwyg' | 'source';
export type SidebarTab = 'files' | 'outline' | 'search';
export type FileViewMode = 'tree' | 'list';
export type FileSortBy = 'name' | 'modified';
export type SortOrder = 'asc' | 'desc';
export const THEMES = ['github', 'night', 'newsprint', 'gothic', 'pixyll', 'whitey'] as const;
export type ThemeName = (typeof THEMES)[number];
export type Locale = 'zh-CN' | 'en';
export const IMAGE_ACTIONS = [
  'none',
  'copy-current',
  'copy-assets',
  'copy-filename-assets',
  'copy-custom',
] as const;
export type ImageInsertAction = (typeof IMAGE_ACTIONS)[number];
export const UPDATE_CHECK_INTERVAL_OPTIONS = [0, 4, 12, 24] as const;

export interface ImageAssetOptions {
  docPath: string | null;
  action: ImageInsertAction;
  customFolder: string;
  useRelativePath: boolean;
  addDotSlash: boolean;
}

export const WEBDAV_PROVIDERS = ['jianguoyun', 'custom'] as const;
export type WebDavProvider = (typeof WEBDAV_PROVIDERS)[number];
export const JIANGUOYUN_WEBDAV_URL = 'https://dav.jianguoyun.com/dav/';
export const JIANGUOYUN_SAFETY_URL = 'https://www.jianguoyun.com/d/home#/safety';
export const DEFAULT_WEBDAV_REMOTE_PATH = '/Xingwen';

export interface WebDavConfig {
  provider: WebDavProvider;
  url: string;
  username: string;
  password: string;
  remotePath: string;
  autoSyncOnSave: boolean;
  syncIntervalMinutes: number;
  syncDailyTime: string;
}

export function isWebdavReady(config: WebDavConfig): boolean {
  return (
    config.url.trim() !== '' &&
    (config.provider !== 'jianguoyun' || (config.username.trim() !== '' && config.password !== ''))
  );
}

export interface WebDavSyncSummary {
  uploaded: number;
  downloaded: number;
  deletedRemote: number;
  conflicts: string[];
}

export interface WebDavSyncPreview {
  isFirstSync: boolean;
  toUpload: number;
  toDownload: number;
  toDeleteRemote: number;
  conflicts: number;
  downloadDirs: string[];
  uploadDirs: string[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  notes: string;
  publishedAt: string;
}

export interface AppPreferences {
  fontSize: number; // 0 = theme default, otherwise 12..24
  editorMaxWidth: number; // 680..1200, default 860
  autoSave: boolean;
  autoReload: boolean;
  checkUpdatesOnStartup: boolean;
  updateCheckIntervalHours: number;
  followSystemTheme: boolean;
  lightTheme: ThemeName;
  darkTheme: ThemeName;
  imageInsertAction: ImageInsertAction;
  imageCustomFolder: string;
  imageUseRelativePath: boolean;
  imageAddDotSlash: boolean;
}

export interface FindOptions {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
}

export interface FindStatus {
  current: number;
  total: number;
}

export interface EditorHandle {
  runCommand(action: EditorAction): boolean;
  scrollToHeading(heading: OutlineHeading): void;
  find(options: FindOptions): FindStatus;
  findNext(): FindStatus;
  findPrev(): FindStatus;
  replaceCurrent(replacement: string): FindStatus;
  replaceAll(replacement: string): number;
  clearFind(): void;
  focus(): void;
}
