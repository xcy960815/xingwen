import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AppDialog } from './components/AppDialog';
import { FindReplaceBar } from './components/FindReplaceBar';
import { PreferencesModal } from './components/PreferencesModal';
import { QuickOpenModal } from './components/QuickOpenModal';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { TabBar } from './components/TabBar';
import { UpdateModal } from './components/UpdateModal';
import { WebDavModal } from './components/WebDavModal';
import { SourceEditor } from './editor/SourceEditor';
import { WysiwygEditor } from './editor/WysiwygEditor';
import { useFileWatcher } from './hooks/useFileWatcher';
import { useWebdavScheduler } from './hooks/useWebdavScheduler';
import { useMenuBridge } from './hooks/useMenuBridge';
import { getMessages } from './i18n';
import { fsBridge } from './services/fsBridge';
import { useAppStore } from './store/appStore';
import type { EditorHandle, ThemeName } from './types';

const THEME_BG: Record<ThemeName, string> = {
  github: '#ffffff',
  night: '#282c34',
  newsprint: '#f3f2ee',
  gothic: '#fcfcfc',
  pixyll: '#ffffff',
  whitey: '#fafaf8',
};

export function App() {
  const theme = useAppStore((state) => state.theme);
  const locale = useAppStore((state) => state.locale);
  const fileName = useAppStore((state) => state.fileName);
  const isDirty = useAppStore((state) => state.isDirty);
  const editorMode = useAppStore((state) => state.editorMode);
  const docVersion = useAppStore((state) => state.docVersion);
  const pendingScrollTop = useAppStore((state) => state.pendingScrollTop);
  const clearPendingScrollTop = useAppStore((state) => state.clearPendingScrollTop);
  const zoom = useAppStore((state) => state.zoom);
  const toast = useAppStore((state) => state.toast);
  const preferences = useAppStore((state) => state.preferences);
  const externalChangePending = useAppStore((state) => state.externalChangePending);
  const reloadCurrentFile = useAppStore((state) => state.reloadCurrentFile);
  const dismissExternalChange = useAppStore((state) => state.dismissExternalChange);
  const updateInfo = useAppStore((state) => state.updateInfo);
  const updateInstalling = useAppStore((state) => state.updateInstalling);
  const updateStage = useAppStore((state) => state.updateStage);
  const updateProgress = useAppStore((state) => state.updateProgress);
  const updateBannerDismissed = useAppStore((state) => state.updateBannerDismissed);
  const installUpdate = useAppStore((state) => state.installUpdate);
  const dismissUpdateBanner = useAppStore((state) => state.dismissUpdateBanner);
  const setUpdateModalOpen = useAppStore((state) => state.setUpdateModalOpen);
  const ignoreUpdateVersion = useAppStore((state) => state.ignoreUpdateVersion);
  const editorRef = useRef<EditorHandle>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const m = getMessages(locale);

  useMenuBridge(editorRef);
  useFileWatcher();
  useWebdavScheduler();

  useEffect(() => {
    if (!preferences.followSystemTheme) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      useAppStore
        .getState()
        .applySystemTheme(mq.matches ? preferences.darkTheme : preferences.lightTheme);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [preferences.followSystemTheme, preferences.lightTheme, preferences.darkTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (fsBridge.isTauri()) {
      const win = getCurrentWindow();
      void win.setTheme(theme === 'night' ? 'dark' : 'light');
      void win.setBackgroundColor(THEME_BG[theme]);
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    document.title = `${fileName}${isDirty ? ' •' : ''} — Xingwen`;
    if (fsBridge.isTauri()) void getCurrentWindow().setTitle(`${fileName}${isDirty ? ' •' : ''}`);
  }, [fileName, isDirty]);

  useEffect(() => {
    if (fsBridge.isTauri()) {
      const { locale: initialLocale, recentFiles, recentFolders } = useAppStore.getState();
      void invoke('sync_menu', { locale: initialLocale, recentFiles, recentFolders });
    }
    if (!fsBridge.isTauri() || getCurrentWindow().label === 'main') {
      void useAppStore.getState().restoreSession();
    }
    if (!fsBridge.isTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<string[]>('open-files', (event) => {
      void fsBridge.takePendingOpenFiles().then((queued) => {
        const paths = queued.length > 0 ? queued : event.payload;
        if (paths.length > 0) void useAppStore.getState().openExternalFiles(paths);
      });
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!fsBridge.isTauri() || getCurrentWindow().label !== 'main') return;
    if (!useAppStore.getState().preferences.checkUpdatesOnStartup) return;
    const timer = setTimeout(() => {
      void useAppStore.getState().checkForUpdates({ silent: true });
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const pane = paneRef.current;
    if (pane === null) return;
    pane.style.setProperty('--editor-max-width', `${preferences.editorMaxWidth}px`);
    if (preferences.fontSize === 0) pane.style.removeProperty('--editor-font-size');
    else pane.style.setProperty('--editor-font-size', `${preferences.fontSize}px`);
  }, [preferences.editorMaxWidth, preferences.fontSize]);

  useEffect(() => {
    const pane = paneRef.current;
    if (pane === null) return;
    const activePath = useAppStore.getState().filePath;
    const scroller = () =>
      editorMode === 'source' ? (pane.querySelector('.cm-scroller') ?? pane) : pane;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latestTop: number | null = null;
    const onScroll = () => {
      if (activePath === null || useAppStore.getState().pendingScrollTop !== null) return;
      latestTop = scroller().scrollTop;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        if (latestTop !== null) useAppStore.getState().setFileScrollTop(activePath, latestTop);
      }, 250);
    };
    const flush = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (activePath !== null && latestTop !== null) {
        useAppStore.getState().setFileScrollTop(activePath, latestTop);
      }
    };
    pane.addEventListener('scroll', onScroll, true);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      pane.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [editorMode, docVersion]);

  useEffect(() => {
    if (pendingScrollTop === null) return;
    const pane = paneRef.current;
    if (pane === null) return;
    const apply = () => {
      const scroller =
        editorMode === 'source' ? (pane.querySelector('.cm-scroller') ?? pane) : pane;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.min(pendingScrollTop, maxScroll);
    };
    if (pendingScrollTop === 0) apply();
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        apply();
        clearPendingScrollTop();
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [docVersion, pendingScrollTop, editorMode, clearPendingScrollTop]);

  return (
    <div className="flex flex-col h-screen print:block print:h-auto print:overflow-visible print:bg-white">
      <div className="flex flex-1 min-h-0 overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white">
        <Sidebar onSelectHeading={(heading) => editorRef.current?.scrollToHeading(heading)} />
        <div className="flex flex-col flex-1 min-w-0 min-h-0 print:block print:h-auto print:overflow-visible print:bg-white">
          <TabBar />
          {updateInfo !== null && updateInfo.hasUpdate && !updateBannerDismissed ? (
            <div className="flex items-center justify-between gap-2.5 h-7 px-3 text-xs bg-active-bg border-b border-border text-fg shrink-0 print:hidden">
              <span>
                {m.updateAvailableBanner(updateInfo.latestVersion, updateInfo.currentVersion)}
              </span>
              {updateInstalling ? (
                <span className="text-accent text-xs shrink-0">
                  {updateStage === 'restarting'
                    ? m.updateRestarting
                    : m.updateDownloading(updateProgress)}
                </span>
              ) : (
                <span className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    className="text-accent text-xs font-medium hover:underline"
                    onClick={() => void installUpdate()}
                  >
                    {m.updateInstallNow}
                  </button>
                  <button
                    type="button"
                    className="text-accent text-xs hover:underline"
                    onClick={() => setUpdateModalOpen(true)}
                  >
                    {m.updateDetails}
                  </button>
                  <button
                    type="button"
                    className="text-accent text-xs hover:underline"
                    onClick={() => ignoreUpdateVersion(updateInfo.latestVersion)}
                  >
                    {m.updateIgnore}
                  </button>
                  <button
                    type="button"
                    className="text-accent text-xs hover:underline"
                    onClick={dismissUpdateBanner}
                  >
                    {m.dismiss}
                  </button>
                </span>
              )}
            </div>
          ) : null}
          {externalChangePending ? (
            <div className="flex items-center gap-2.5 h-7 px-3 text-xs bg-highlight text-fg shrink-0 print:hidden">
              <span>{m.externalChangeNotice}</span>
              <button
                type="button"
                className="text-accent text-xs hover:underline"
                onClick={() => void reloadCurrentFile()}
              >
                {m.reloadFile}
              </button>
              <button
                type="button"
                className="text-accent text-xs hover:underline"
                onClick={() => void dismissExternalChange()}
              >
                {m.dismiss}
              </button>
            </div>
          ) : null}
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col print:block print:h-auto print:overflow-visible print:bg-white">
            <FindReplaceBar editorRef={editorRef} />
            <main
              id="editor-pane"
              ref={paneRef}
              className="flex-1 min-w-0 min-h-0 overflow-y-auto relative bg-bg print:block print:h-auto print:overflow-visible print:bg-white"
              style={zoom === 100 ? undefined : { zoom: zoom / 100 }}
            >
              {editorMode === 'wysiwyg' ? (
                <WysiwygEditor ref={editorRef} paneRef={paneRef} />
              ) : (
                <SourceEditor ref={editorRef} />
              )}
            </main>
          </div>
        </div>
      </div>
      <StatusBar />
      <QuickOpenModal />
      <PreferencesModal />
      <WebDavModal />
      <UpdateModal />
      <AppDialog />
      {toast !== null ? (
        <div className="fixed bottom-11 left-1/2 -translate-x-1/2 z-70 py-1.75 px-4 bg-panel border border-border rounded-full shadow-panel text-xs text-fg pointer-events-none print:hidden">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
