import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { getMessages, WELCOME_MARKDOWN } from '../i18n';
import type {
  AppPreferences,
  DocumentStats,
  DocumentTab,
  EditorMode,
  FileEntry,
  FileSortBy,
  FileViewMode,
  Locale,
  OutlineHeading,
  SidebarTab,
  SortOrder,
  ThemeName,
  UpdateInfo,
  WebDavConfig,
  WebDavSyncSummary,
} from '../types';
import { fsBridge } from '../services/fsBridge';
import { extractOutlineFromMarkdown } from '../markdown/outline';
import { computeDocumentStats } from '../markdown/stats';
import { openConfirmDialog, openPromptDialog } from '../components/AppDialog';

const PREFS_KEY = 'typora_prefs_v2';
const WEBDAV_INTERVAL_OPTIONS = new Set([0, 5, 15, 30, 60]);
const DAILY_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_SCROLL_POSITIONS = 100;

let pendingEditorFlush: (() => void) | null = null;

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

interface StoredPrefs {
  theme: ThemeName;
  sidebarWidth: number;
  fileViewMode: FileViewMode;
  fileSortBy: FileSortBy;
  fileSortOrder: SortOrder;
  recentFiles: string[];
  recentFolders: string[];
  locale: Locale;
  focusMode: boolean;
  typewriterMode: boolean;
  preferences: AppPreferences;
  lastFolderPath: string | null;
  lastFilePath: string | null;
  scrollPositions: Record<string, number>;
  webdav: WebDavConfig;
  ignoredUpdateVersion: string;
}

const DEFAULT_PREFS: StoredPrefs = {
  theme: 'github',
  sidebarWidth: 260,
  fileViewMode: 'list',
  fileSortBy: 'modified',
  fileSortOrder: 'desc',
  recentFiles: [],
  recentFolders: [],
  locale: 'zh-CN',
  focusMode: false,
  typewriterMode: false,
  preferences: {
    fontSize: 0,
    editorMaxWidth: 860,
    autoSave: false,
    autoReload: true,
    checkUpdatesOnStartup: true,
    followSystemTheme: false,
    lightTheme: 'github',
    darkTheme: 'night',
    imageInsertAction: 'copy-assets',
    imageCustomFolder: './${filename}.assets',
    imageUseRelativePath: true,
    imageAddDotSlash: true,
  },
  lastFolderPath: null,
  lastFilePath: null,
  scrollPositions: {},
  webdav: {
    url: '',
    username: '',
    password: '',
    remotePath: '/Typora',
    autoSyncOnSave: false,
    syncIntervalMinutes: 0,
    syncDailyTime: '',
  },
  ignoredUpdateVersion: '',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseTheme(value: unknown, fallback: ThemeName): ThemeName {
  return value === 'github' ||
    value === 'night' ||
    value === 'newsprint' ||
    value === 'gothic' ||
    value === 'pixyll' ||
    value === 'whitey'
    ? value
    : fallback;
}

const finiteNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const strOr = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);

function readScrollPositions(
  raw: unknown,
  legacyFilePath: string | null,
  legacyScrollTop: unknown,
): Record<string, number> {
  const result: Record<string, number> = {};
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw).slice(-MAX_SCROLL_POSITIONS)) {
      const n = finiteNum(value);
      if (key !== '' && n !== null && n > 0) result[key] = Math.round(n);
    }
    return result;
  }
  const legacyTop = finiteNum(legacyScrollTop);
  if (legacyFilePath !== null && legacyTop !== null && legacyTop > 0) {
    result[legacyFilePath] = Math.round(legacyTop);
  }
  return result;
}

function loadPrefs(): StoredPrefs {
  const raw = localStorage.getItem(PREFS_KEY);
  if (raw === null) return DEFAULT_PREFS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFS;
  }
  if (!isRecord(parsed)) return DEFAULT_PREFS;
  const p = isRecord(parsed.preferences) ? parsed.preferences : {};
  const w = isRecord(parsed.webdav) ? parsed.webdav : {};
  const width = finiteNum(parsed.sidebarWidth);
  const fontSize = finiteNum(p.fontSize);
  const editorMaxWidth = finiteNum(p.editorMaxWidth);
  const lastFilePath =
    typeof parsed.lastFilePath === 'string' && parsed.lastFilePath !== ''
      ? parsed.lastFilePath
      : null;
  const recentFiles = Array.isArray(parsed.recentFiles)
    ? parsed.recentFiles.filter((path): path is string => typeof path === 'string').slice(0, 15)
    : [];
  const recentFolders = Array.isArray(parsed.recentFolders)
    ? parsed.recentFolders.filter((path): path is string => typeof path === 'string').slice(0, 6)
    : [];
  return {
    theme: parseTheme(parsed.theme, 'github'),
    sidebarWidth: width !== null ? Math.min(480, Math.max(180, width)) : 260,
    fileViewMode: parsed.fileViewMode === 'tree' ? 'tree' : 'list',
    fileSortBy: parsed.fileSortBy === 'name' ? 'name' : 'modified',
    fileSortOrder: parsed.fileSortOrder === 'asc' ? 'asc' : 'desc',
    recentFiles,
    recentFolders,
    locale: parsed.locale === 'en' ? 'en' : 'zh-CN',
    focusMode: parsed.focusMode === true,
    typewriterMode: parsed.typewriterMode === true,
    preferences: {
      fontSize:
        fontSize !== null
          ? fontSize === 0
            ? 0
            : Math.min(24, Math.max(12, Math.round(fontSize)))
          : 0,
      editorMaxWidth: editorMaxWidth !== null ? Math.min(1200, Math.max(680, editorMaxWidth)) : 860,
      autoSave: p.autoSave === true,
      autoReload: p.autoReload !== false,
      checkUpdatesOnStartup: p.checkUpdatesOnStartup !== false,
      followSystemTheme: p.followSystemTheme === true,
      lightTheme: parseTheme(p.lightTheme, 'github'),
      darkTheme: parseTheme(p.darkTheme, 'night'),
      imageInsertAction:
        p.imageInsertAction === 'none' ||
        p.imageInsertAction === 'copy-current' ||
        p.imageInsertAction === 'copy-assets' ||
        p.imageInsertAction === 'copy-filename-assets' ||
        p.imageInsertAction === 'copy-custom'
          ? p.imageInsertAction
          : 'copy-assets',
      imageCustomFolder:
        typeof p.imageCustomFolder === 'string' && p.imageCustomFolder !== ''
          ? p.imageCustomFolder
          : './${filename}.assets',
      imageUseRelativePath: p.imageUseRelativePath !== false,
      imageAddDotSlash: p.imageAddDotSlash !== false,
    },
    lastFolderPath:
      typeof parsed.lastFolderPath === 'string' && parsed.lastFolderPath !== ''
        ? parsed.lastFolderPath
        : null,
    lastFilePath,
    scrollPositions: readScrollPositions(
      parsed.scrollPositions,
      lastFilePath,
      parsed.lastScrollTop,
    ),
    webdav: {
      url: strOr(w.url, ''),
      username: strOr(w.username, ''),
      password: strOr(w.password, ''),
      remotePath:
        typeof w.remotePath === 'string' && w.remotePath.trim() !== '' ? w.remotePath : '/Typora',
      autoSyncOnSave: w.autoSyncOnSave === true,
      syncIntervalMinutes:
        typeof w.syncIntervalMinutes === 'number' &&
        WEBDAV_INTERVAL_OPTIONS.has(w.syncIntervalMinutes)
          ? w.syncIntervalMinutes
          : 0,
      syncDailyTime:
        typeof w.syncDailyTime === 'string' && DAILY_TIME_RE.test(w.syncDailyTime)
          ? w.syncDailyTime
          : '',
    },
    ignoredUpdateVersion: strOr(parsed.ignoredUpdateVersion, ''),
  };
}

function persistPrefs(state: StoredPrefs): void {
  localStorage.setItem(
    PREFS_KEY,
    JSON.stringify({
      theme: state.theme,
      sidebarWidth: state.sidebarWidth,
      fileViewMode: state.fileViewMode,
      fileSortBy: state.fileSortBy,
      fileSortOrder: state.fileSortOrder,
      recentFiles: state.recentFiles,
      recentFolders: state.recentFolders,
      locale: state.locale,
      focusMode: state.focusMode,
      typewriterMode: state.typewriterMode,
      preferences: state.preferences,
      lastFolderPath: state.lastFolderPath,
      lastFilePath: state.lastFilePath,
      scrollPositions: state.scrollPositions,
      webdav: state.webdav,
      ignoredUpdateVersion: state.ignoredUpdateVersion,
    }),
  );
}

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function joinUnder(dirPath: string, name: string): string {
  return dirPath === '/' ? `/${name}` : `${dirPath}/${name}`;
}

function tabFields(tab: DocumentTab): Omit<DocumentTab, 'id'> {
  return {
    filePath: tab.filePath,
    fileName: tab.fileName,
    content: tab.content,
    savedContent: tab.savedContent,
    isDirty: tab.isDirty,
    outline: tab.outline,
    stats: tab.stats,
    lastKnownMtime: tab.lastKnownMtime,
    externalChangePending: tab.externalChangePending,
  };
}

function syncActiveTab(
  state: { activeTabId: string; tabs: DocumentTab[] },
  patch: Partial<DocumentTab>,
): Partial<DocumentTab> & { tabs: DocumentTab[] } {
  return {
    ...patch,
    tabs: state.tabs.map((tab) => (tab.id === state.activeTabId ? { ...tab, ...patch } : tab)),
  };
}

function syncMenu(locale: Locale, recentFiles: string[], recentFolders: string[]): void {
  if (!fsBridge.isTauri()) return;
  void invoke('sync_menu', { locale, recentFiles, recentFolders });
}

let tabSeq = 0;
let sessionRestored = false;

function createTab(fileName: string, content: string): DocumentTab {
  tabSeq += 1;
  return {
    id: `tab-${tabSeq}`,
    filePath: null,
    fileName,
    content,
    savedContent: content,
    isDirty: false,
    outline: extractOutlineFromMarkdown(content),
    stats: computeDocumentStats(content),
    lastKnownMtime: null,
    externalChangePending: false,
  };
}

const prefs = loadPrefs();
const welcome = WELCOME_MARKDOWN[prefs.locale];
const initialTab = createTab(getMessages(prefs.locale).untitled, welcome);

let toastTimer: ReturnType<typeof setTimeout> | undefined;

interface AppState {
  filePath: string | null;
  fileName: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  lastKnownMtime: number | null;
  externalChangePending: boolean;
  docVersion: number;
  tabs: DocumentTab[];
  activeTabId: string;
  folderPath: string | null;
  fileTree: FileEntry[];
  recentFiles: string[];
  recentFolders: string[];
  editorMode: EditorMode;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  sidebarWidth: number;
  fileViewMode: FileViewMode;
  fileSortBy: FileSortBy;
  fileSortOrder: SortOrder;
  focusMode: boolean;
  typewriterMode: boolean;
  theme: ThemeName;
  locale: Locale;
  zoom: number;
  findOpen: boolean;
  findReplaceMode: boolean;
  findInitialQuery: string;
  quickOpenVisible: boolean;
  outline: OutlineHeading[];
  activeHeadingId: string | null;
  stats: DocumentStats;
  toast: string | null;
  preferences: AppPreferences;
  preferencesOpen: boolean;
  lastFolderPath: string | null;
  lastFilePath: string | null;
  scrollPositions: Record<string, number>;
  pendingScrollTop: number | null;
  setFileScrollTop: (path: string, scrollTop: number) => void;
  clearPendingScrollTop: () => void;
  restoreSession: () => Promise<void>;
  openExternalFiles: (paths: string[]) => Promise<void>;
  markDirty: () => void;
  registerEditorFlush: (fn: (() => void) | null) => void;
  flushEditorSync: () => void;
  updateDocumentContent: (content: string, outline: OutlineHeading[], stats: DocumentStats) => void;
  updateSelectionStats: (selectionText: string) => void;
  setActiveHeadingId: (id: string | null) => void;
  openFile: (path: string, opts?: { inNewTab?: boolean }) => Promise<void>;
  openFileDialog: () => Promise<void>;
  openFolder: (path: string) => Promise<void>;
  openFolderDialog: () => Promise<void>;
  newFile: () => Promise<void>;
  newTab: () => void;
  switchTab: (id: string) => void;
  closeTab: (id: string) => Promise<void>;
  saveFile: (opts?: { silent?: boolean }) => Promise<void>;
  saveFileAs: (opts?: { silent?: boolean }) => Promise<void>;
  reloadCurrentFile: () => Promise<void>;
  dismissExternalChange: () => Promise<void>;
  clearRecentHistory: () => void;
  refreshFolder: () => Promise<void>;
  createWorkspaceFile: (dirPath: string, name: string) => Promise<void>;
  createWorkspaceDir: (dirPath: string, name: string) => Promise<void>;
  renameWorkspacePath: (oldPath: string, newName: string) => Promise<void>;
  deleteWorkspacePath: (path: string) => Promise<void>;
  setEditorMode: (mode: EditorMode) => void;
  toggleSidebar: () => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setSidebarWidth: (width: number) => void;
  setFileViewMode: (mode: FileViewMode) => void;
  setFileSort: (by: FileSortBy, order: SortOrder) => void;
  toggleFocusMode: () => void;
  toggleTypewriterMode: () => void;
  setTheme: (theme: ThemeName) => void;
  applySystemTheme: (theme: ThemeName) => void;
  setLocale: (locale: Locale) => void;
  setZoom: (zoom: number) => void;
  openFind: (replaceMode: boolean, initialQuery?: string) => void;
  closeFind: () => void;
  setQuickOpenVisible: (visible: boolean) => void;
  setPreferencesOpen: (open: boolean) => void;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  webdav: WebDavConfig;
  webdavModalOpen: boolean;
  webdavSyncing: boolean;
  webdavLastSyncAt: number | null;
  webdavLastSummary: WebDavSyncSummary | null;
  webdavLastError: string | null;
  setWebdavModalOpen: (open: boolean) => void;
  updateWebdavConfig: (patch: Partial<WebDavConfig>) => void;
  syncWebdav: (opts?: { silent?: boolean }) => Promise<void>;
  ignoredUpdateVersion: string;
  updateInfo: UpdateInfo | null;
  updateModalOpen: boolean;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateStage: 'idle' | 'downloading' | 'restarting';
  updateProgress: number | null;
  updateBannerDismissed: boolean;
  checkForUpdates: (opts?: { silent?: boolean }) => Promise<void>;
  installUpdate: () => Promise<void>;
  setUpdateModalOpen: (open: boolean) => void;
  dismissUpdateBanner: () => void;
  ignoreUpdateVersion: (version: string) => void;
  showToast: (message: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  filePath: initialTab.filePath,
  fileName: initialTab.fileName,
  content: initialTab.content,
  savedContent: initialTab.savedContent,
  isDirty: initialTab.isDirty,
  lastKnownMtime: initialTab.lastKnownMtime,
  externalChangePending: initialTab.externalChangePending,
  docVersion: 0,
  tabs: [initialTab],
  activeTabId: initialTab.id,
  folderPath: null,
  fileTree: [],
  recentFiles: prefs.recentFiles,
  recentFolders: prefs.recentFolders,
  editorMode: 'wysiwyg',
  sidebarOpen: true,
  sidebarTab: 'files',
  sidebarWidth: prefs.sidebarWidth,
  fileViewMode: prefs.fileViewMode,
  fileSortBy: prefs.fileSortBy,
  fileSortOrder: prefs.fileSortOrder,
  focusMode: prefs.focusMode,
  typewriterMode: prefs.typewriterMode,
  theme: prefs.theme,
  locale: prefs.locale,
  zoom: 100,
  findOpen: false,
  findReplaceMode: false,
  findInitialQuery: '',
  quickOpenVisible: false,
  outline: extractOutlineFromMarkdown(welcome),
  activeHeadingId: null,
  stats: computeDocumentStats(welcome),
  toast: null,
  preferences: prefs.preferences,
  preferencesOpen: false,
  webdav: prefs.webdav,
  webdavModalOpen: false,
  webdavSyncing: false,
  webdavLastSyncAt: null,
  webdavLastSummary: null,
  webdavLastError: null,
  ignoredUpdateVersion: prefs.ignoredUpdateVersion,
  updateInfo: null,
  updateModalOpen: false,
  updateChecking: false,
  updateInstalling: false,
  updateStage: 'idle',
  updateProgress: null,
  updateBannerDismissed: false,
  lastFolderPath: prefs.lastFolderPath,
  lastFilePath: prefs.lastFilePath,
  scrollPositions: prefs.scrollPositions,
  pendingScrollTop: null,

  markDirty: () => {
    if (get().isDirty) return;
    set((state) => syncActiveTab(state, { isDirty: true }));
  },

  registerEditorFlush: (fn) => {
    pendingEditorFlush = fn;
  },

  flushEditorSync: () => {
    pendingEditorFlush?.();
  },

  updateDocumentContent: (content, outline, stats) =>
    set((state) =>
      syncActiveTab(state, {
        content,
        outline,
        stats,
        isDirty: content !== state.savedContent,
      }),
    ),

  updateSelectionStats: (selectionText) => {
    const counted = computeDocumentStats(selectionText);
    set((state) =>
      syncActiveTab(state, {
        stats: {
          ...state.stats,
          selectionWords: counted.words,
          selectionChars: counted.chars,
        },
      }),
    );
  },

  setActiveHeadingId: (id) => set({ activeHeadingId: id }),

  openFile: async (path, opts) => {
    get().flushEditorSync();
    const opened = get().tabs.find((tab) => tab.filePath === path);
    if (opened !== undefined) {
      get().switchTab(opened.id);
      return;
    }
    if (
      opts?.inNewTab !== true &&
      get().isDirty &&
      !(await openConfirmDialog(getMessages(get().locale).discardChanges))
    ) {
      return;
    }
    const content = await fsBridge.readTextFile(path);
    const lastKnownMtime = await fsBridge.getFileMtime(path);
    const recentFiles = [path, ...get().recentFiles.filter((item) => item !== path)].slice(0, 15);
    const pendingScrollTop = get().scrollPositions[path] ?? 0;
    const loaded = {
      filePath: path,
      fileName: fileNameOf(path),
      content,
      savedContent: content,
      isDirty: false,
      outline: extractOutlineFromMarkdown(content),
      stats: computeDocumentStats(content),
      lastKnownMtime,
      externalChangePending: false,
    };
    const inNewTab = opts?.inNewTab === true;
    set((state) => {
      const nextTabs = inNewTab
        ? {
            tabs: [...state.tabs, { id: `tab-${(tabSeq += 1)}`, ...loaded }],
            activeTabId: `tab-${tabSeq}`,
            ...loaded,
          }
        : syncActiveTab(state, loaded);
      return {
        ...nextTabs,
        recentFiles,
        docVersion: state.docVersion + 1,
        activeHeadingId: null,
        lastFilePath: path,
        pendingScrollTop,
      };
    });
    persistPrefs(get());
    syncMenu(get().locale, get().recentFiles, get().recentFolders);
  },

  openFileDialog: async () => {
    const path = await fsBridge.openFileDialog();
    if (path === null) return;
    await get().openFile(path);
  },

  openFolder: async (path) => {
    const fileTree = await fsBridge.listDirectoryTree(path);
    const recentFolders = [path, ...get().recentFolders.filter((item) => item !== path)].slice(
      0,
      6,
    );
    set({
      folderPath: path,
      fileTree,
      sidebarOpen: true,
      sidebarTab: 'files',
      recentFolders,
      lastFolderPath: path,
    });
    persistPrefs(get());
    syncMenu(get().locale, get().recentFiles, recentFolders);
  },

  openFolderDialog: async () => {
    const path = await fsBridge.openFolderDialog();
    if (path === null) return;
    await get().openFolder(path);
  },

  newFile: async () => {
    get().flushEditorSync();
    if (get().isDirty && !(await openConfirmDialog(getMessages(get().locale).discardChanges)))
      return;
    const fileName = getMessages(get().locale).untitled;
    set((state) => ({
      docVersion: state.docVersion + 1,
      activeHeadingId: null,
      lastFilePath: null,
      pendingScrollTop: 0,
      ...syncActiveTab(state, {
        filePath: null,
        fileName,
        content: '',
        savedContent: '',
        isDirty: false,
        outline: [],
        stats: computeDocumentStats(''),
        lastKnownMtime: null,
        externalChangePending: false,
      }),
    }));
    persistPrefs(get());
  },

  newTab: () => {
    get().flushEditorSync();
    const tab = createTab(getMessages(get().locale).untitled, '');
    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tab.id,
      ...tabFields(tab),
      docVersion: state.docVersion + 1,
      activeHeadingId: null,
      lastFilePath: tab.filePath,
      pendingScrollTop: 0,
    }));
    persistPrefs(get());
  },

  switchTab: (id) => {
    get().flushEditorSync();
    const tab = get().tabs.find((item) => item.id === id);
    if (tab === undefined || tab.id === get().activeTabId) return;
    set((state) => ({
      activeTabId: tab.id,
      ...tabFields(tab),
      docVersion: state.docVersion + 1,
      activeHeadingId: null,
      lastFilePath: tab.filePath,
      pendingScrollTop: tab.filePath !== null ? (state.scrollPositions[tab.filePath] ?? 0) : 0,
    }));
    persistPrefs(get());
  },

  closeTab: async (id) => {
    get().flushEditorSync();
    const state = get();
    const index = state.tabs.findIndex((tab) => tab.id === id);
    const target = state.tabs[index];
    if (target === undefined) return;
    if (target.isDirty && !(await openConfirmDialog(getMessages(state.locale).discardChanges)))
      return;
    if (state.tabs.length === 1) {
      const fileName = getMessages(state.locale).untitled;
      set((current) => ({
        docVersion: current.docVersion + 1,
        activeHeadingId: null,
        lastFilePath: null,
        pendingScrollTop: 0,
        ...syncActiveTab(current, {
          filePath: null,
          fileName,
          content: '',
          savedContent: '',
          isDirty: false,
          outline: [],
          stats: computeDocumentStats(''),
          lastKnownMtime: null,
          externalChangePending: false,
        }),
      }));
      persistPrefs(get());
      return;
    }
    const tabs = state.tabs.filter((tab) => tab.id !== id);
    if (id !== state.activeTabId) {
      set({ tabs });
      return;
    }
    const next = tabs[Math.min(index, tabs.length - 1)]!;
    set((current) => ({
      tabs,
      activeTabId: next.id,
      ...tabFields(next),
      docVersion: current.docVersion + 1,
      activeHeadingId: null,
      lastFilePath: next.filePath,
      pendingScrollTop: next.filePath !== null ? (current.scrollPositions[next.filePath] ?? 0) : 0,
    }));
    persistPrefs(get());
  },

  saveFile: async (opts) => {
    get().flushEditorSync();
    const { filePath, content, fileName } = get();
    const silent = opts?.silent === true;
    const commit = async (path: string, name: string) => {
      const lastKnownMtime = await fsBridge.getFileMtime(path);
      const pathChanged = get().filePath !== path;
      set((state) => ({
        ...syncActiveTab(state, {
          filePath: path,
          fileName: name,
          savedContent: content,
          isDirty: false,
          lastKnownMtime,
          externalChangePending: false,
        }),
        ...(pathChanged ? { lastFilePath: path } : {}),
      }));
      if (pathChanged) persistPrefs(get());
      if (!silent) get().showToast(getMessages(get().locale).saved);
    };
    if (filePath !== null) {
      await fsBridge.writeTextFile(filePath, content);
      await commit(filePath, fileName);
      syncWebdavAfterSave();
      return;
    }
    if (fsBridge.isTauri()) {
      await get().saveFileAs(opts);
      return;
    }
    const name = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
    const path = `/${name}`;
    await fsBridge.writeTextFile(path, content);
    await commit(path, name);
    await get().refreshFolder();
    syncWebdavAfterSave();
  },

  saveFileAs: async (opts) => {
    get().flushEditorSync();
    const { content, fileName } = get();
    const silent = opts?.silent === true;
    const defaultName = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
    const path = fsBridge.isTauri()
      ? await fsBridge.saveFileDialog(defaultName)
      : await openPromptDialog(getMessages(get().locale).saveAs, defaultName);
    if (path === null) return;
    await fsBridge.writeTextFile(path, content);
    const lastKnownMtime = await fsBridge.getFileMtime(path);
    set((state) => ({
      ...syncActiveTab(state, {
        filePath: path,
        fileName: fileNameOf(path),
        savedContent: content,
        isDirty: false,
        lastKnownMtime,
        externalChangePending: false,
      }),
      lastFilePath: path,
    }));
    persistPrefs(get());
    if (!silent) get().showToast(getMessages(get().locale).saved);
    await get().refreshFolder();
    syncWebdavAfterSave();
  },

  reloadCurrentFile: async () => {
    const { filePath } = get();
    if (filePath === null) return;
    const content = await fsBridge.readTextFile(filePath);
    const lastKnownMtime = await fsBridge.getFileMtime(filePath);
    set((state) => ({
      docVersion: state.docVersion + 1,
      activeHeadingId: null,
      ...syncActiveTab(state, {
        content,
        savedContent: content,
        isDirty: false,
        outline: extractOutlineFromMarkdown(content),
        stats: computeDocumentStats(content),
        lastKnownMtime,
        externalChangePending: false,
      }),
    }));
  },

  dismissExternalChange: async () => {
    const { filePath } = get();
    const mtime = filePath === null ? null : await fsBridge.getFileMtime(filePath);
    set((state) =>
      syncActiveTab(state, {
        externalChangePending: false,
        ...(mtime === null ? {} : { lastKnownMtime: mtime }),
      }),
    );
  },

  clearRecentHistory: () => {
    set({ recentFiles: [], recentFolders: [] });
    persistPrefs(get());
    syncMenu(get().locale, [], []);
  },

  refreshFolder: async () => {
    const { folderPath } = get();
    if (folderPath === null) return;
    set({ fileTree: await fsBridge.listDirectoryTree(folderPath) });
  },

  createWorkspaceFile: async (dirPath, name) => {
    await fsBridge.createFile(joinUnder(dirPath, name));
    await get().refreshFolder();
  },

  createWorkspaceDir: async (dirPath, name) => {
    await fsBridge.createDirectory(joinUnder(dirPath, name));
    await get().refreshFolder();
  },

  renameWorkspacePath: async (oldPath, newName) => {
    const slash = oldPath.lastIndexOf('/');
    const newPath = joinUnder(slash <= 0 ? '/' : oldPath.slice(0, slash), newName);
    await fsBridge.renamePath(oldPath, newPath);
    set((state) => {
      const tabs = state.tabs.map((tab) => {
        if (tab.filePath === oldPath) return { ...tab, filePath: newPath, fileName: newName };
        if (tab.filePath !== null && tab.filePath.startsWith(oldPath + '/')) {
          return { ...tab, filePath: newPath + tab.filePath.slice(oldPath.length) };
        }
        return tab;
      });
      const scrollPositions: Record<string, number> = {};
      for (const [key, value] of Object.entries(state.scrollPositions)) {
        if (key === oldPath) scrollPositions[newPath] = value;
        else if (key.startsWith(oldPath + '/')) {
          scrollPositions[newPath + key.slice(oldPath.length)] = value;
        } else {
          scrollPositions[key] = value;
        }
      }
      const active = tabs.find((tab) => tab.id === state.activeTabId)!;
      return {
        tabs,
        scrollPositions,
        filePath: active.filePath,
        fileName: active.fileName,
        ...(active.filePath !== state.filePath ? { lastFilePath: active.filePath } : {}),
      };
    });
    persistPrefs(get());
    await get().refreshFolder();
  },

  deleteWorkspacePath: async (path) => {
    await fsBridge.deletePath(path);
    const untitled = getMessages(get().locale).untitled;
    set((state) => {
      const tabs = state.tabs.map((tab) => {
        if (
          tab.filePath === path ||
          (tab.filePath !== null && tab.filePath.startsWith(path + '/'))
        ) {
          return { ...tab, filePath: null, fileName: untitled };
        }
        return tab;
      });
      const scrollPositions: Record<string, number> = {};
      for (const [key, value] of Object.entries(state.scrollPositions)) {
        if (key !== path && !key.startsWith(path + '/')) scrollPositions[key] = value;
      }
      const active = tabs.find((tab) => tab.id === state.activeTabId)!;
      return {
        tabs,
        scrollPositions,
        filePath: active.filePath,
        fileName: active.fileName,
        ...(active.filePath !== state.filePath ? { lastFilePath: active.filePath } : {}),
      };
    });
    persistPrefs(get());
    await get().refreshFolder();
  },

  setEditorMode: (mode) => {
    get().flushEditorSync();
    set((state) => ({
      editorMode: mode,
      docVersion: state.docVersion + 1,
      pendingScrollTop:
        state.filePath !== null ? (state.scrollPositions[state.filePath] ?? null) : null,
      ...syncActiveTab(state, { outline: extractOutlineFromMarkdown(state.content) }),
    }));
  },

  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  setSidebarWidth: (width) => {
    set({ sidebarWidth: Math.min(480, Math.max(180, width)) });
    persistPrefs(get());
  },
  setFileViewMode: (mode) => {
    set({ fileViewMode: mode });
    persistPrefs(get());
  },
  setFileSort: (by, order) => {
    set({ fileSortBy: by, fileSortOrder: order });
    persistPrefs(get());
  },
  toggleFocusMode: () => {
    set((state) => ({ focusMode: !state.focusMode }));
    persistPrefs(get());
  },
  toggleTypewriterMode: () => {
    set((state) => ({ typewriterMode: !state.typewriterMode }));
    persistPrefs(get());
  },
  setTheme: (theme) => {
    set((state) => ({
      theme,
      ...(state.preferences.followSystemTheme
        ? { preferences: { ...state.preferences, followSystemTheme: false } }
        : {}),
    }));
    persistPrefs(get());
  },
  applySystemTheme: (theme) => {
    if (get().theme === theme) return;
    set({ theme });
    persistPrefs(get());
  },
  setLocale: (locale) => {
    const { locale: prevLocale, filePath, isDirty, content } = get();
    if (filePath === null && !isDirty && content === WELCOME_MARKDOWN[prevLocale]) {
      const next = WELCOME_MARKDOWN[locale];
      set((state) => ({
        locale,
        docVersion: state.docVersion + 1,
        ...syncActiveTab(state, {
          fileName: getMessages(locale).untitled,
          content: next,
          savedContent: next,
          outline: extractOutlineFromMarkdown(next),
          stats: computeDocumentStats(next),
        }),
      }));
    } else if (filePath === null) {
      set((state) => ({
        locale,
        ...syncActiveTab(state, { fileName: getMessages(locale).untitled }),
      }));
    } else {
      set({ locale });
    }
    persistPrefs(get());
    syncMenu(locale, get().recentFiles, get().recentFolders);
  },
  setZoom: (zoom) => set({ zoom: Math.min(200, Math.max(60, zoom)) }),
  openFind: (replaceMode, initialQuery = '') =>
    set({ findOpen: true, findReplaceMode: replaceMode, findInitialQuery: initialQuery }),
  closeFind: () => set({ findOpen: false, findReplaceMode: false, findInitialQuery: '' }),
  setQuickOpenVisible: (visible) => set({ quickOpenVisible: visible }),
  setPreferencesOpen: (open) => set({ preferencesOpen: open }),
  updatePreferences: (patch) => {
    set((state) => ({ preferences: { ...state.preferences, ...patch } }));
    persistPrefs(get());
  },
  setWebdavModalOpen: (open) => set({ webdavModalOpen: open }),
  updateWebdavConfig: (patch) => {
    set((state) => ({ webdav: { ...state.webdav, ...patch } }));
    persistPrefs(get());
  },
  syncWebdav: async (opts) => {
    const silent = opts?.silent === true;
    if (get().webdavSyncing) return;
    if (get().webdav.url.trim() === '') {
      if (!silent) set({ webdavModalOpen: true });
      return;
    }
    const folderPath = get().folderPath;
    if (folderPath === null) {
      if (!silent) get().showToast(getMessages(get().locale).webdavOpenFolderFirst);
      return;
    }
    set({ webdavSyncing: true, webdavLastError: null });
    try {
      const summary = await fsBridge.syncWebdavFolder(get().webdav, folderPath);
      await get().refreshFolder();
      const filePath = get().filePath;
      if (filePath !== null && !get().isDirty) {
        const mtime = await fsBridge.getFileMtime(filePath);
        if (mtime !== null && mtime !== get().lastKnownMtime) await get().reloadCurrentFile();
      }
      const messages = getMessages(get().locale);
      set({
        webdavSyncing: false,
        webdavLastSyncAt: Date.now(),
        webdavLastSummary: summary,
      });
      const changed =
        summary.uploaded + summary.downloaded + summary.deletedRemote > 0 ||
        summary.conflicts.length > 0;
      if (!silent || changed) {
        get().showToast(
          summary.conflicts.length > 0
            ? messages.webdavConflicts(summary.conflicts)
            : messages.webdavSummary(summary),
        );
      }
    } catch (error: unknown) {
      const message = errMsg(error);
      set({ webdavSyncing: false, webdavLastError: message });
      get().showToast(message);
    }
  },
  checkForUpdates: async (opts) => {
    const silent = opts?.silent === true;
    if (get().updateChecking) return;
    if (!fsBridge.isTauri()) {
      if (!silent) get().showToast(getMessages(get().locale).updateDesktopOnly);
      return;
    }
    set({ updateChecking: true });
    try {
      const info = await fsBridge.checkForAppUpdate();
      if (info.hasUpdate) {
        if (silent && get().ignoredUpdateVersion === info.latestVersion) {
          set({ updateChecking: false });
          return;
        }
        set({
          updateChecking: false,
          updateInfo: info,
          updateBannerDismissed: false,
          ...(silent ? {} : { updateModalOpen: true }),
        });
      } else {
        set({ updateChecking: false, updateInfo: info });
        if (!silent) get().showToast(getMessages(get().locale).updateUpToDate(info.currentVersion));
      }
    } catch (error: unknown) {
      set({ updateChecking: false });
      if (!silent) get().showToast(getMessages(get().locale).updateCheckFailed(errMsg(error)));
    }
  },
  installUpdate: async () => {
    if (get().updateInstalling || !get().updateInfo?.hasUpdate) return;
    if (
      get().tabs.some((tab) => tab.isDirty) &&
      !(await openConfirmDialog(getMessages(get().locale).updateUnsavedConfirm))
    ) {
      return;
    }
    set({
      updateInstalling: true,
      updateStage: 'downloading',
      updateProgress: 0,
      updateModalOpen: true,
    });
    try {
      await fsBridge.installPendingUpdate((downloaded, total) => {
        if (total !== null && total > 0) {
          const percent = Math.min(100, Math.round((downloaded / total) * 100));
          set({
            updateProgress: percent,
            updateStage: downloaded >= total ? 'restarting' : 'downloading',
          });
        } else {
          set({ updateProgress: null });
        }
      });
    } catch (error: unknown) {
      set({ updateInstalling: false, updateStage: 'idle', updateProgress: null });
      get().showToast(getMessages(get().locale).updateInstallFailed(errMsg(error)));
    }
  },
  setUpdateModalOpen: (open) => set({ updateModalOpen: open }),
  dismissUpdateBanner: () => set({ updateBannerDismissed: true, updateModalOpen: false }),
  ignoreUpdateVersion: (version) => {
    set({ ignoredUpdateVersion: version, updateBannerDismissed: true, updateModalOpen: false });
    persistPrefs(get());
  },
  showToast: (message) => {
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    set({ toast: message });
    toastTimer = setTimeout(() => {
      set({ toast: null });
      toastTimer = undefined;
    }, 2500);
  },

  setFileScrollTop: (path, scrollTop) => {
    if (path === get().filePath && get().pendingScrollTop !== null) return;
    const rounded = Math.max(0, Math.round(scrollTop));
    const prev = get().scrollPositions;
    if (prev[path] === rounded) return;
    const entries = Object.entries(prev).filter(([key]) => key !== path);
    entries.push([path, rounded]);
    const scrollPositions = Object.fromEntries(entries.slice(-MAX_SCROLL_POSITIONS));
    set({ scrollPositions });
    persistPrefs(get());
  },

  clearPendingScrollTop: () => set({ pendingScrollTop: null }),

  openExternalFiles: async (paths) => {
    if (paths.length === 0) return;
    for (let i = 0; i < paths.length; i += 1) {
      const path = paths[i]!;
      const state = get();
      const canReuseCurrent =
        i === 0 &&
        state.filePath === null &&
        !state.isDirty &&
        (state.content === '' || state.content === WELCOME_MARKDOWN[state.locale]);
      await get().openFile(path, { inNewTab: !canReuseCurrent });
    }
  },

  restoreSession: async () => {
    if (sessionRestored) return;
    sessionRestored = true;
    const { lastFolderPath, lastFilePath } = get();
    if (lastFolderPath !== null) {
      try {
        await get().openFolder(lastFolderPath);
      } catch {
        set({ lastFolderPath: null });
        persistPrefs(get());
      }
    }
    const pendingOpen = await fsBridge.takePendingOpenFiles();
    if (pendingOpen.length > 0) {
      await get().openExternalFiles(pendingOpen);
      return;
    }
    if (lastFilePath !== null) {
      try {
        await get().openFile(lastFilePath);
      } catch {
        set({ lastFilePath: null });
        persistPrefs(get());
      }
    }
  },
}));

function syncWebdavAfterSave(): void {
  const state = useAppStore.getState();
  if (state.webdav.autoSyncOnSave && state.webdav.url.trim() !== '' && state.folderPath !== null) {
    void state.syncWebdav();
  }
}
