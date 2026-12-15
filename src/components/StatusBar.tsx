import { useEffect, useState } from 'react';
import { Cloud, PanelLeft, Settings } from 'lucide-react';
import { getMessages } from '../i18n';
import { fsBridge } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import type { ThemeName } from '../types';

const THEMES: readonly ThemeName[] = ['github', 'night', 'newsprint', 'gothic', 'pixyll', 'whitey'];

export function StatusBar() {
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const editorMode = useAppStore((state) => state.editorMode);
  const focusMode = useAppStore((state) => state.focusMode);
  const typewriterMode = useAppStore((state) => state.typewriterMode);
  const theme = useAppStore((state) => state.theme);
  const locale = useAppStore((state) => state.locale);
  const zoom = useAppStore((state) => state.zoom);
  const stats = useAppStore((state) => state.stats);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const setEditorMode = useAppStore((state) => state.setEditorMode);
  const setTheme = useAppStore((state) => state.setTheme);
  const setLocale = useAppStore((state) => state.setLocale);
  const setZoom = useAppStore((state) => state.setZoom);
  const setPreferencesOpen = useAppStore((state) => state.setPreferencesOpen);
  const webdavSyncing = useAppStore((state) => state.webdavSyncing);
  const setWebdavModalOpen = useAppStore((state) => state.setWebdavModalOpen);
  const updateInfo = useAppStore((state) => state.updateInfo);
  const updateChecking = useAppStore((state) => state.updateChecking);
  const checkForUpdates = useAppStore((state) => state.checkForUpdates);
  const setUpdateModalOpen = useAppStore((state) => state.setUpdateModalOpen);
  const m = getMessages(locale);
  const [statsOpen, setStatsOpen] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fsBridge.getAppVersion().then((version) => {
      if (!cancelled) setAppVersion(version);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const themeNames: Record<ThemeName, string> = {
    github: m.themeGithub,
    night: m.themeNight,
    newsprint: m.themeNewsprint,
    gothic: m.themeGothic,
    pixyll: m.themePixyll,
    whitey: m.themeWhitey,
  };

  return (
    <footer className="relative flex items-center justify-between h-7 px-2.5 text-[11px] text-muted bg-sidebar border-t border-border select-none print:hidden">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          title={m.toggleSidebar}
          aria-pressed={sidebarOpen}
          onClick={toggleSidebar}
        >
          <PanelLeft size={14} />
        </button>
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          title={m.sourceCodeMode}
          onClick={() => setEditorMode(editorMode === 'wysiwyg' ? 'source' : 'wysiwyg')}
        >
          {'</>'}
        </button>
        {focusMode ? (
          <span className="px-2 py-px border border-border rounded-full text-[11px]">
            {m.focusMode}
          </span>
        ) : null}
        {typewriterMode ? (
          <span className="px-2 py-px border border-border rounded-full text-[11px]">
            {m.typewriterMode}
          </span>
        ) : null}
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          title={m.preferences}
          onClick={() => setPreferencesOpen(true)}
        >
          <Settings size={14} />
        </button>
        <button
          type="button"
          className={`flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg${webdavSyncing ? ' text-accent' : ''}`}
          title={m.webdavConfig}
          onClick={() => setWebdavModalOpen(true)}
        >
          <Cloud size={14} className={webdavSyncing ? 'animate-spin' : undefined} />
        </button>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}
        >
          {themeNames[theme]}
        </button>
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          title={m.switchLanguage}
          onClick={() => setLocale(locale === 'zh-CN' ? 'en' : 'zh-CN')}
        >
          {m.langLabel}
        </button>
        {zoom !== 100 ? (
          <button
            type="button"
            className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
            title={m.resetZoom}
            onClick={() => setZoom(100)}
          >
            {`${zoom}%`}
          </button>
        ) : null}
        <button
          type="button"
          className="flex items-center gap-0.75 py-0.5 px-1.5 rounded hover:bg-hover hover:text-fg"
          onClick={() => setStatsOpen(!statsOpen)}
        >
          {m.wordCountBadge(stats.words)}
        </button>
        {appVersion !== null ? (
          <button
            type="button"
            className="flex items-center gap-1 py-0.5 px-1.5 rounded tabular-nums hover:bg-hover hover:text-fg"
            title={
              updateChecking
                ? m.checkingUpdates
                : updateInfo?.hasUpdate
                  ? m.updateAvailableBanner(updateInfo.latestVersion, updateInfo.currentVersion)
                  : m.checkForUpdates
            }
            onClick={() => {
              if (updateInfo?.hasUpdate) setUpdateModalOpen(true);
              else void checkForUpdates({ silent: false });
            }}
          >
            {`v${appVersion}`}
            {updateInfo?.hasUpdate ? (
              <span className="size-1.5 rounded-full bg-accent shrink-0" />
            ) : null}
          </button>
        ) : null}
      </div>
      {statsOpen ? (
        <div className="absolute bottom-8 right-2.5 z-50 flex flex-col gap-1 min-w-45 py-2.5 px-3 bg-panel border border-border rounded-lg shadow-panel text-xs text-fg [&_span:last-child]:text-accent">
          <div className="flex justify-between gap-4">
            <span>{m.words}</span>
            <span>{stats.words}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span>{m.chars}</span>
            <span>{stats.chars}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span>{m.charsNoSpaces}</span>
            <span>{stats.charsNoSpaces}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span>{m.lines}</span>
            <span>{stats.lines}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span>{m.readingTime}</span>
            <span>{m.minutes(stats.readingMinutes)}</span>
          </div>
          {stats.selectionWords > 0 || stats.selectionChars > 0 ? (
            <>
              <div className="flex justify-between gap-4">
                <span>{m.selectionWords}</span>
                <span>{stats.selectionWords}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span>{m.selectionChars}</span>
                <span>{stats.selectionChars}</span>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </footer>
  );
}
