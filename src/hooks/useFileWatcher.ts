import { useEffect } from 'react';
import { getMessages } from '../i18n';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';

export function useFileWatcher(): void {
  const autoSave = useAppStore((state) => state.preferences.autoSave);
  const filePath = useAppStore((state) => state.filePath);
  const isDirty = useAppStore((state) => state.isDirty);
  const content = useAppStore((state) => state.content);

  useEffect(() => {
    if (!autoSave || filePath === null || !isDirty) return;
    const timer = setTimeout(() => {
      void useAppStore.getState().saveFile({ silent: true });
    }, 1500);
    return () => clearTimeout(timer);
  }, [autoSave, filePath, isDirty, content]);

  useEffect(() => {
    if (!fsBridge.isTauri() || filePath === null) return;
    const path = filePath;
    const check = () => {
      void fsBridge.getFileMtime(path).then((mtime) => {
        const state = useAppStore.getState();
        if (
          state.filePath !== path ||
          mtime === null ||
          state.lastKnownMtime === null ||
          mtime === state.lastKnownMtime
        ) {
          return;
        }
        if (!state.isDirty && state.preferences.autoReload) {
          void state.reloadCurrentFile().then(() => {
            const latest = useAppStore.getState();
            latest.showToast(getMessages(latest.locale).reloadFile);
          });
          return;
        }
        if (state.externalChangePending) return;
        useAppStore.setState((current) => ({
          externalChangePending: true,
          tabs: current.tabs.map((tab) =>
            tab.id === current.activeTabId ? { ...tab, externalChangePending: true } : tab,
          ),
        }));
      });
    };
    window.addEventListener('focus', check);
    const timer = setInterval(check, 2000);
    return () => {
      window.removeEventListener('focus', check);
      clearInterval(timer);
    };
  }, [filePath]);
}
