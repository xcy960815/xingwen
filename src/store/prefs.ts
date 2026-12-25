import {
  DEFAULT_WEBDAV_REMOTE_PATH,
  IMAGE_ACTIONS,
  JIANGUOYUN_WEBDAV_URL,
  THEMES,
  UPDATE_CHECK_INTERVAL_OPTIONS,
  WEBDAV_PROVIDERS,
} from '../types';
import type {
  AppPreferences,
  FileSortBy,
  FileViewMode,
  Locale,
  SortOrder,
  ThemeName,
  WebDavConfig,
} from '../types';

const PREFS_KEY = 'typora_prefs_v2';
const WEBDAV_INTERVAL_OPTIONS = new Set([0, 5, 15, 30, 60]);
const UPDATE_INTERVAL_OPTIONS: ReadonlySet<number> = new Set(UPDATE_CHECK_INTERVAL_OPTIONS);
const DAILY_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_SCROLL_POSITIONS = 100;

export interface StoredPrefs {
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

export const DEFAULT_PREFS: StoredPrefs = {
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
    updateCheckIntervalHours: 4,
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
    provider: 'jianguoyun',
    url: JIANGUOYUN_WEBDAV_URL,
    username: '',
    password: '',
    remotePath: DEFAULT_WEBDAV_REMOTE_PATH,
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
  return THEMES.find((theme) => theme === value) ?? fallback;
}

const finiteNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const strOr = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);

export function clampSidebarWidth(width: number): number {
  return Math.min(480, Math.max(180, width));
}

export function recordScrollPosition(
  prev: Record<string, number>,
  path: string,
  scrollTop: number,
): Record<string, number> | null {
  const rounded = Math.max(0, Math.round(scrollTop));
  if (prev[path] === rounded) return null;
  const entries = Object.entries(prev).filter(([key]) => key !== path);
  entries.push([path, rounded]);
  return Object.fromEntries(entries.slice(-MAX_SCROLL_POSITIONS));
}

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

function readWebdavPrefs(w: Record<string, unknown>): WebDavConfig {
  const rawUrl = strOr(w.url, '');
  const trimmedUrl = rawUrl.trim();
  const provider =
    WEBDAV_PROVIDERS.find((item) => item === w.provider) ??
    (trimmedUrl === '' || trimmedUrl.toLowerCase().startsWith('https://dav.jianguoyun.com')
      ? 'jianguoyun'
      : 'custom');
  return {
    provider,
    url: provider === 'jianguoyun' && trimmedUrl === '' ? JIANGUOYUN_WEBDAV_URL : rawUrl,
    username: strOr(w.username, ''),
    password: strOr(w.password, ''),
    remotePath:
      typeof w.remotePath === 'string' && w.remotePath.trim() !== ''
        ? w.remotePath
        : DEFAULT_WEBDAV_REMOTE_PATH,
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
  };
}

export function loadPrefs(): StoredPrefs {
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
    sidebarWidth: width !== null ? clampSidebarWidth(width) : 260,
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
      updateCheckIntervalHours:
        typeof p.updateCheckIntervalHours === 'number' &&
        UPDATE_INTERVAL_OPTIONS.has(p.updateCheckIntervalHours)
          ? p.updateCheckIntervalHours
          : 4,
      followSystemTheme: p.followSystemTheme === true,
      lightTheme: parseTheme(p.lightTheme, 'github'),
      darkTheme: parseTheme(p.darkTheme, 'night'),
      imageInsertAction:
        IMAGE_ACTIONS.find((action) => action === p.imageInsertAction) ?? 'copy-assets',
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
    webdav: readWebdavPrefs(w),
    ignoredUpdateVersion: strOr(parsed.ignoredUpdateVersion, ''),
  };
}

export function persistPrefs(state: StoredPrefs): void {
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
