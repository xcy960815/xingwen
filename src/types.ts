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
export type ThemeName = 'github' | 'night' | 'newsprint' | 'gothic' | 'pixyll' | 'whitey';
export type Locale = 'zh-CN' | 'en';
export type ImageInsertAction =
  'none' | 'copy-current' | 'copy-assets' | 'copy-filename-assets' | 'copy-custom';

export interface ImageAssetOptions {
  docPath: string | null;
  action: ImageInsertAction;
  customFolder: string;
  useRelativePath: boolean;
  addDotSlash: boolean;
}

export interface WebDavConfig {
  url: string;
  username: string;
  password: string;
  remotePath: string;
  autoSyncOnSave: boolean;
  syncIntervalMinutes: number;
  syncDailyTime: string;
}

export interface WebDavSyncSummary {
  uploaded: number;
  downloaded: number;
  deletedRemote: number;
  conflicts: string[];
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
  replaceText: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
}

export interface FindStatus {
  current: number;
  total: number;
}

export type MenuAction =
  | 'file:new'
  | 'file:new-tab'
  | 'file:close-tab'
  | 'file:new-window'
  | 'file:open'
  | 'file:open-folder'
  | 'file:save'
  | 'file:save-as'
  | 'file:quick-open'
  | 'file:export-html'
  | 'file:export-pdf'
  | 'recent:clear'
  | `recent:file:${number}`
  | `recent:folder:${number}`
  | 'edit:undo'
  | 'edit:redo'
  | 'edit:find'
  | 'edit:find-replace'
  | 'para:h1'
  | 'para:h2'
  | 'para:h3'
  | 'para:h4'
  | 'para:h5'
  | 'para:h6'
  | 'para:paragraph'
  | 'para:heading-up'
  | 'para:heading-down'
  | 'para:blockquote'
  | 'para:bullet-list'
  | 'para:ordered-list'
  | 'para:task-list'
  | 'para:code-block'
  | 'para:table'
  | 'para:hr'
  | 'fmt:strong'
  | 'fmt:em'
  | 'fmt:underline'
  | 'fmt:code'
  | 'fmt:strike'
  | 'fmt:highlight'
  | 'fmt:link'
  | 'fmt:image'
  | 'fmt:clear'
  | 'view:toggle-sidebar'
  | 'view:outline'
  | 'view:files'
  | 'view:search'
  | 'view:source-mode'
  | 'view:focus-mode'
  | 'view:typewriter-mode'
  | 'view:zoom-in'
  | 'view:zoom-out'
  | 'view:zoom-reset'
  | 'theme:github'
  | 'theme:night'
  | 'theme:newsprint'
  | 'theme:gothic'
  | 'theme:pixyll'
  | 'theme:whitey'
  | 'app:preferences'
  | 'app:check-update'
  | 'webdav:config'
  | 'webdav:sync'
  | 'lang:zh-CN'
  | 'lang:en';

export interface EditorHandle {
  runCommand(action: MenuAction): boolean;
  scrollToHeading(heading: OutlineHeading): void;
  find(options: FindOptions): FindStatus;
  findNext(): FindStatus;
  findPrev(): FindStatus;
  replaceCurrent(replacement: string): FindStatus;
  replaceAll(replacement: string): number;
  clearFind(): void;
  focus(): void;
}
