import { create } from 'zustand';
import { getMessages, WELCOME_MARKDOWN } from '../i18n';
import { isWebdavReady } from '../types';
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
import * as fsBridge from '../services/fsBridge';
import { extractOutlineFromMarkdown } from '../markdown/outline';
import { computeDocumentStats } from '../markdown/stats';
import { openConfirmDialog, openPromptDialog } from '../components/AppDialog';
import {
  clampSidebarWidth,
  loadPrefs,
  persistPrefs,
  recordScrollPosition,
  type StoredPrefs,
} from './prefs';
import {
  activateTabState,
  applyWorkspaceDelete,
  applyWorkspaceRename,
  createDocumentContent,
  fileNameOf,
  joinUnder,
  openDocumentState,
  syncActiveTab,
  type TabContent,
} from './tabState';

let pendingEditorFlush: (() => void) | null = null;

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

let tabSeq = 0;
let sessionRestored = false;

const prefs = loadPrefs();
const initialContent = createDocumentContent(
  getMessages(prefs.locale).untitled,
  WELCOME_MARKDOWN[prefs.locale],
);
const initialTab = { id: `tab-${++tabSeq}`, ...initialContent };

let toastTimer: ReturnType<typeof setTimeout> | undefined;

interface AppState extends StoredPrefs, TabContent {
  docVersion: number;
  tabs: DocumentTab[];
  activeTabId: string;
  folderPath: string | null;
  fileTree: FileEntry[];
  editorMode: EditorMode;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  zoom: number;
  findOpen: boolean;
  findReplaceMode: boolean;
  findInitialQuery: string;
  quickOpenVisible: boolean;
  activeHeadingId: string | null;
  toast: string | null;
  preferencesOpen: boolean;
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
  saveFile: (opts?: { silent?: boolean; saveAs?: boolean }) => Promise<void>;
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
  webdavModalOpen: boolean;
  webdavSyncing: boolean;
  webdavLastSyncAt: number | null;
  webdavLastSummary: WebDavSyncSummary | null;
  webdavLastError: string | null;
  setWebdavModalOpen: (open: boolean) => void;
  updateWebdavConfig: (patch: Partial<WebDavConfig>) => void;
  syncWebdav: (opts?: { silent?: boolean }) => Promise<void>;
  syncWebdavFile: (filePath: string) => Promise<void>;
  updateInfo: UpdateInfo | null;
  updateModalOpen: boolean;
  updateChecking: boolean;
  updateInstalling: boolean;
  lastUpdateCheckedAt: number | null;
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
  ...prefs,
  ...initialContent,
  docVersion: 0,
  tabs: [initialTab],
  activeTabId: initialTab.id,
  folderPath: null,
  fileTree: [],
  editorMode: 'wysiwyg',
  sidebarOpen: true,
  sidebarTab: 'files',
  zoom: 100,
  findOpen: false,
  findReplaceMode: false,
  findInitialQuery: '',
  quickOpenVisible: false,
  activeHeadingId: null,
  toast: null,
  preferencesOpen: false,
  webdavModalOpen: false,
  webdavSyncing: false,
  webdavLastSyncAt: null,
  webdavLastSummary: null,
  webdavLastError: null,
  updateInfo: null,
  updateModalOpen: false,
  updateChecking: false,
  updateInstalling: false,
  lastUpdateCheckedAt: null,
  updateStage: 'idle',
  updateProgress: null,
  updateBannerDismissed: false,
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
    const loaded = createDocumentContent(fileNameOf(path), content, path, lastKnownMtime);
    set((state) => ({
      ...openDocumentState(state, loaded, opts?.inNewTab ? `tab-${++tabSeq}` : undefined),
      recentFiles,
    }));
    persistPrefs(get());
    fsBridge.syncMenu(get());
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
    fsBridge.syncMenu(get());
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
    set((state) =>
      openDocumentState(state, createDocumentContent(getMessages(state.locale).untitled)),
    );
    persistPrefs(get());
  },

  newTab: () => {
    get().flushEditorSync();
    set((state) =>
      openDocumentState(
        state,
        createDocumentContent(getMessages(state.locale).untitled),
        `tab-${++tabSeq}`,
      ),
    );
    persistPrefs(get());
  },

  switchTab: (id) => {
    get().flushEditorSync();
    const tab = get().tabs.find((item) => item.id === id);
    if (tab === undefined || tab.id === get().activeTabId) return;
    set((state) => activateTabState(state, tab));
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
      set((current) =>
        openDocumentState(current, createDocumentContent(getMessages(state.locale).untitled)),
      );
      persistPrefs(get());
      return;
    }
    const tabs = state.tabs.filter((tab) => tab.id !== id);
    if (id !== state.activeTabId) {
      set({ tabs });
      return;
    }
    const next = tabs[Math.min(index, tabs.length - 1)]!;
    set((current) => activateTabState(current, next, tabs));
    persistPrefs(get());
  },

  saveFile: async ({ silent, saveAs } = {}) => {
    get().flushEditorSync();
    const { filePath, fileName, content, locale } = get();
    const defaultName = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
    const choosePath = saveAs || (filePath === null && fsBridge.isTauri());
    let path = filePath ?? `/${defaultName}`;
    if (choosePath) {
      const selected = fsBridge.isTauri()
        ? await fsBridge.saveFileDialog(defaultName)
        : await openPromptDialog(getMessages(locale).saveAs, defaultName);
      if (selected === null) return;
      path = selected;
    }
    await fsBridge.writeTextFile(path, content);
    const lastKnownMtime = await fsBridge.getFileMtime(path);
    const rememberPath = choosePath || get().filePath !== path;
    set((state) => ({
      ...syncActiveTab(state, {
        filePath: path,
        fileName: choosePath ? fileNameOf(path) : filePath === null ? defaultName : fileName,
        savedContent: content,
        isDirty: false,
        lastKnownMtime,
        externalChangePending: false,
      }),
      ...(rememberPath ? { lastFilePath: path } : {}),
    }));
    if (rememberPath) persistPrefs(get());
    if (!silent) get().showToast(getMessages(get().locale).saved);
    if (saveAs || filePath === null) await get().refreshFolder();
    const state = get();
    if (state.webdav.autoSyncOnSave && isWebdavReady(state.webdav) && state.folderPath !== null) {
      void state.syncWebdavFile(path);
    }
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
    fsBridge.syncMenu(get());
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
    set((state) => applyWorkspaceRename(state, oldPath, newPath, newName));
    persistPrefs(get());
    await get().refreshFolder();
  },

  deleteWorkspacePath: async (path) => {
    await fsBridge.deletePath(path);
    const untitled = getMessages(get().locale).untitled;
    set((state) => applyWorkspaceDelete(state, path, untitled));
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
    set({ sidebarWidth: clampSidebarWidth(width) });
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
    fsBridge.syncMenu(get());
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
    if (!isWebdavReady(get().webdav)) {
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
      const preview = await fsBridge.previewWebdavSync(get().webdav, folderPath);
      if (
        preview.isFirstSync &&
        (preview.toUpload > 0 || preview.toDownload > 0 || preview.conflicts > 0)
      ) {
        if (silent) {
          set({ webdavSyncing: false });
          return;
        }
        const ok = await openConfirmDialog(
          getMessages(get().locale).webdavFirstSyncConfirm(
            fileNameOf(folderPath),
            get().webdav.remotePath.trim() || '/',
            preview,
          ),
        );
        if (!ok) {
          set({ webdavSyncing: false });
          return;
        }
      }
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
  syncWebdavFile: async (filePath) => {
    if (get().webdavSyncing || !isWebdavReady(get().webdav)) return;
    const folderPath = get().folderPath;
    if (folderPath === null) return;
    set({ webdavSyncing: true, webdavLastError: null });
    try {
      const summary = await fsBridge.syncWebdavFile(get().webdav, folderPath, filePath);
      if (summary.uploaded > 0) {
        set({ webdavLastSyncAt: Date.now(), webdavLastSummary: summary, webdavLastError: null });
      }
    } catch (error: unknown) {
      const message = errMsg(error);
      set({ webdavLastError: message });
      get().showToast(message);
    } finally {
      set({ webdavSyncing: false });
    }
  },
  checkForUpdates: async (opts) => {
    const silent = opts?.silent === true;
    if (get().updateChecking || get().updateInstalling) return;
    if (!fsBridge.isTauri()) {
      if (!silent) get().showToast(getMessages(get().locale).updateDesktopOnly);
      return;
    }
    set({ updateChecking: true });
    try {
      const info = await fsBridge.checkForAppUpdate();
      const checkedAt = Date.now();
      if (info.hasUpdate) {
        if (silent && get().ignoredUpdateVersion === info.latestVersion) {
          set({ updateChecking: false, lastUpdateCheckedAt: checkedAt });
          return;
        }
        const keepDismissed =
          silent &&
          get().updateBannerDismissed &&
          get().updateInfo?.latestVersion === info.latestVersion;
        set({
          updateChecking: false,
          lastUpdateCheckedAt: checkedAt,
          updateInfo: info,
          updateBannerDismissed: keepDismissed,
          ...(silent ? {} : { updateModalOpen: true }),
        });
      } else {
        set({ updateChecking: false, lastUpdateCheckedAt: checkedAt, updateInfo: info });
        if (!silent) get().showToast(getMessages(get().locale).updateUpToDate(info.currentVersion));
      }
    } catch (error: unknown) {
      set({ updateChecking: false, lastUpdateCheckedAt: Date.now() });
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
    const scrollPositions = recordScrollPosition(get().scrollPositions, path, scrollTop);
    if (scrollPositions === null) return;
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
