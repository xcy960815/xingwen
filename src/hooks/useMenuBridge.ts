import { useEffect, type RefObject } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getMessages } from '../i18n';
import type { EditorHandle, SidebarTab } from '../types';
import { editorCommands, type EditorAction } from '../editor/commands';
import { exportHtmlFile, exportPdfFile } from '../services/exporter';
import { useAppStore } from '../store/appStore';
import * as fsBridge from '../services/fsBridge';

type Store = ReturnType<typeof useAppStore.getState>;

function showSidebar(store: Store, tab: SidebarTab) {
  if (!store.sidebarOpen) store.toggleSidebar();
  store.setSidebarTab(tab);
}

const actions = {
  'file:new': (store) => store.newFile(),
  'file:new-tab': (store) => store.newTab(),
  'file:close-tab': (store) => store.closeTab(store.activeTabId),
  'file:new-window': fsBridge.createNewWindow,
  'file:export-html': async (store) => {
    store.flushEditorSync();
    const latest = useAppStore.getState();
    if (await exportHtmlFile(latest.fileName, latest.content, latest.theme)) {
      latest.showToast(getMessages(useAppStore.getState().locale).exportedHtml);
    }
  },
  'file:export-pdf': exportPdfFile,
  'recent:clear': (store) => store.clearRecentHistory(),
  'file:open': (store) => store.openFileDialog(),
  'file:open-folder': (store) => store.openFolderDialog(),
  'file:save': (store) => store.saveFile(),
  'file:save-as': (store) => store.saveFile({ saveAs: true }),
  'file:quick-open': (store) => store.setQuickOpenVisible(true),
  'edit:find': (store) => store.openFind(false),
  'edit:find-replace': (store) => store.openFind(true),
  'view:toggle-sidebar': (store) => store.toggleSidebar(),
  'view:outline': (store) => showSidebar(store, 'outline'),
  'view:files': (store) => showSidebar(store, 'files'),
  'view:search': (store) => showSidebar(store, 'search'),
  'view:source-mode': (store) =>
    store.setEditorMode(store.editorMode === 'wysiwyg' ? 'source' : 'wysiwyg'),
  'view:focus-mode': (store) => store.toggleFocusMode(),
  'view:typewriter-mode': (store) => store.toggleTypewriterMode(),
  'view:zoom-in': (store) => store.setZoom(store.zoom + 10),
  'view:zoom-out': (store) => store.setZoom(store.zoom - 10),
  'view:zoom-reset': (store) => store.setZoom(100),
  'theme:github': (store) => store.setTheme('github'),
  'theme:night': (store) => store.setTheme('night'),
  'theme:newsprint': (store) => store.setTheme('newsprint'),
  'theme:gothic': (store) => store.setTheme('gothic'),
  'theme:pixyll': (store) => store.setTheme('pixyll'),
  'theme:whitey': (store) => store.setTheme('whitey'),
  'app:preferences': (store) => store.setPreferencesOpen(true),
  'app:check-update': (store) => store.checkForUpdates({ silent: false }),
  'webdav:config': (store) => store.setWebdavModalOpen(true),
  'webdav:sync': (store) => store.syncWebdav(),
  'lang:zh-CN': (store) => store.setLocale('zh-CN'),
  'lang:en': (store) => store.setLocale('en'),
} satisfies Record<string, (store: Store) => void>;

function isAppAction(action: string): action is keyof typeof actions {
  return Object.hasOwn(actions, action);
}

function isEditorAction(action: string): action is EditorAction {
  return Object.hasOwn(editorCommands, action);
}

export function useMenuBridge(editorRef: RefObject<EditorHandle | null>): void {
  useEffect(() => {
    const dispatchMenuAction = (action: string): void => {
      const store = useAppStore.getState();
      if (action.startsWith('recent:file:')) {
        const path = store.recentFiles[Number(action.slice('recent:file:'.length))];
        if (path !== undefined) void store.openFile(path);
        return;
      }
      if (action.startsWith('recent:folder:')) {
        const path = store.recentFolders[Number(action.slice('recent:folder:'.length))];
        if (path !== undefined) void store.openFolder(path);
        return;
      }
      if (isEditorAction(action)) editorRef.current?.runCommand(action);
      else if (isAppAction(action)) void actions[action](store);
    };

    // Tauri 下原生菜单已绑定加速键，重复监听 keydown 会双发命令
    if (fsBridge.isTauri()) {
      const unlisten = listen<string>('menu-action', (event) => dispatchMenuAction(event.payload));
      return () => void unlisten.then((stop) => stop());
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        dispatchMenuAction('view:focus-mode');
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        dispatchMenuAction('view:typewriter-mode');
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      let action: keyof typeof actions | undefined;
      if (e.code === 'KeyS') action = e.shiftKey ? 'file:save-as' : 'file:save';
      else if (e.code === 'KeyO') action = e.shiftKey ? 'file:open-folder' : 'file:open';
      else if (e.code === 'KeyN') action = e.shiftKey ? 'file:new-window' : 'file:new';
      else if (e.code === 'KeyT') action = 'file:new-tab';
      else if (e.code === 'KeyW') action = 'file:close-tab';
      else if (e.code === 'KeyP') action = 'file:quick-open';
      else if (e.code === 'KeyF') action = e.altKey ? 'edit:find-replace' : 'edit:find';
      else if (e.code === 'KeyL' && e.shiftKey) action = 'view:toggle-sidebar';
      else if (e.key === '/') action = 'view:source-mode';
      else if (e.key === ',') action = 'app:preferences';
      if (action === undefined) return;
      e.preventDefault();
      dispatchMenuAction(action);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorRef]);
}
