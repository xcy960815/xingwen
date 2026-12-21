import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as dialogs from '../../components/AppDialog';
import { readTextFile } from '../../services/fsBridge';
import { getMessages, WELCOME_MARKDOWN } from '../../i18n';
import { extractOutlineFromMarkdown } from '../../markdown/outline';
import { computeDocumentStats } from '../../markdown/stats';
import { DEFAULT_WEBDAV_REMOTE_PATH, isWebdavReady, JIANGUOYUN_WEBDAV_URL } from '../../types';
import { useAppStore } from '../appStore';

const PREFS_KEY = 'typora_prefs_v2';

function resetStore() {
  localStorage.clear();
  const locale = 'zh-CN';
  const welcome = WELCOME_MARKDOWN[locale];
  const fileName = getMessages(locale).untitled;
  const tab = {
    id: 'tab-test-1',
    filePath: null,
    fileName,
    content: welcome,
    savedContent: welcome,
    isDirty: false,
    outline: extractOutlineFromMarkdown(welcome),
    stats: computeDocumentStats(welcome),
    lastKnownMtime: null,
    externalChangePending: false,
  };
  useAppStore.setState({
    tabs: [tab],
    activeTabId: tab.id,
    filePath: null,
    fileName: tab.fileName,
    content: welcome,
    savedContent: welcome,
    isDirty: false,
    outline: tab.outline,
    stats: tab.stats,
    lastKnownMtime: null,
    externalChangePending: false,
    docVersion: 0,
    scrollPositions: {},
    pendingScrollTop: null,
    lastFilePath: null,
    locale,
  });
}

describe('appStore scroll position', () => {
  beforeEach(() => {
    resetStore();
  });

  it('restores saved scroll position per file across openFile, switchTab, and closeTab', async () => {
    await useAppStore.getState().openFile('/Welcome.md');
    useAppStore.getState().clearPendingScrollTop();
    useAppStore.getState().setFileScrollTop('/Welcome.md', 240);

    await useAppStore.getState().openFile('/Notes/Quick Start.md', { inNewTab: true });
    expect(useAppStore.getState().pendingScrollTop).toBe(0);
    useAppStore.getState().clearPendingScrollTop();
    useAppStore.getState().setFileScrollTop('/Notes/Quick Start.md', 480);

    const { tabs } = useAppStore.getState();
    const welcomeTab = tabs.find((tab) => tab.filePath === '/Welcome.md');
    if (welcomeTab === undefined) {
      expect.fail('missing welcome tab');
      return;
    }

    useAppStore.getState().switchTab(welcomeTab.id);
    expect(useAppStore.getState().pendingScrollTop).toBe(240);

    const quickTab = useAppStore
      .getState()
      .tabs.find((tab) => tab.filePath === '/Notes/Quick Start.md');
    if (quickTab === undefined) {
      expect.fail('missing quick start tab');
      return;
    }
    useAppStore.getState().switchTab(quickTab.id);
    expect(useAppStore.getState().pendingScrollTop).toBe(480);

    await useAppStore.getState().closeTab(quickTab.id);
    expect(useAppStore.getState().pendingScrollTop).toBe(240);

    useAppStore.getState().newTab();
    expect(useAppStore.getState().pendingScrollTop).toBe(0);

    await useAppStore.getState().newFile();
    expect(useAppStore.getState().pendingScrollTop).toBe(0);
  });

  it('setFileScrollTop ignores active file while pendingScrollTop is set, still flushes outgoing file', async () => {
    await useAppStore.getState().openFile('/Welcome.md');
    useAppStore.setState({ pendingScrollTop: 80 });
    useAppStore.getState().setFileScrollTop('/Welcome.md', 120);
    expect(useAppStore.getState().scrollPositions['/Welcome.md']).toBeUndefined();

    useAppStore.getState().setFileScrollTop('/Notes/Quick Start.md', 360);
    expect(useAppStore.getState().scrollPositions['/Notes/Quick Start.md']).toBe(360);

    useAppStore.getState().clearPendingScrollTop();
    useAppStore.getState().setFileScrollTop('/Welcome.md', 120);
    expect(useAppStore.getState().scrollPositions['/Welcome.md']).toBe(120);

    const raw = localStorage.getItem(PREFS_KEY);
    expect(raw).not.toBeNull();
    if (raw === null) return;
    expect(JSON.parse(raw)).toMatchObject({
      scrollPositions: { '/Notes/Quick Start.md': 360, '/Welcome.md': 120 },
    });
  });
});

describe('document lifecycle', () => {
  beforeEach(resetStore);

  it('reuses the last tab as an empty document when it closes', async () => {
    const { activeTabId, openFile, closeTab } = useAppStore.getState();
    await openFile('/Welcome.md');
    await closeTab(activeTabId);
    const { tabs, ...state } = useAppStore.getState();
    const empty = { filePath: null, content: '', savedContent: '', outline: [], isDirty: false };
    expect(tabs).toEqual([expect.objectContaining({ id: activeTabId, ...empty })]);
    expect(state).toMatchObject({ ...empty, activeTabId, lastFilePath: null, pendingScrollTop: 0 });
  });

  it('keeps unsaved edits on cancelled Save As and saves subsequent changes to the chosen path', async () => {
    const { saveFile, updateDocumentContent } = useAppStore.getState();
    updateDocumentContent('draft', [], computeDocumentStats('draft'));
    const prompt = vi
      .spyOn(dialogs, 'openPromptDialog')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/Notes/Copy.md');
    try {
      await saveFile({ saveAs: true });
      expect(useAppStore.getState()).toMatchObject({
        isDirty: true,
        content: 'draft',
        filePath: null,
      });
      await saveFile({ saveAs: true });
      expect(await readTextFile('/Notes/Copy.md')).toBe('draft');
      updateDocumentContent('final', [], computeDocumentStats('final'));
      await saveFile({ silent: true });
      expect(await readTextFile('/Notes/Copy.md')).toBe('final');
      expect(useAppStore.getState().tabs[0]).toMatchObject({
        fileName: 'Copy.md',
        savedContent: 'final',
        isDirty: false,
      });
      expect(prompt).toHaveBeenCalledTimes(2);
    } finally {
      prompt.mockRestore();
    }
  });
});

describe('webdav provider config', () => {
  beforeEach(() => {
    resetStore();
    useAppStore.setState({
      webdavModalOpen: false,
      webdavSyncing: false,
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
    });
  });

  it('requires email and app password for jianguoyun and only url for custom', () => {
    const base = useAppStore.getState().webdav;
    expect(isWebdavReady(base)).toBe(false);
    expect(isWebdavReady({ ...base, username: 'user@example.com' })).toBe(false);
    expect(isWebdavReady({ ...base, password: 'app-password' })).toBe(false);
    expect(isWebdavReady({ ...base, username: 'user@example.com', password: 'app-password' })).toBe(
      true,
    );
    expect(
      isWebdavReady({ ...base, provider: 'custom', url: 'https://dav.example.com/dav/' }),
    ).toBe(true);
    expect(isWebdavReady({ ...base, provider: 'custom', url: '   ' })).toBe(false);
  });

  it('persists provider updates and opens the modal when syncing incomplete config', async () => {
    await useAppStore.getState().syncWebdav();
    expect(useAppStore.getState().webdavModalOpen).toBe(true);

    useAppStore
      .getState()
      .updateWebdavConfig({ provider: 'custom', url: 'https://dav.example.com' });
    const raw = localStorage.getItem(PREFS_KEY);
    expect(raw).not.toBeNull();
    if (raw === null) return;
    expect(JSON.parse(raw)).toMatchObject({
      webdav: { provider: 'custom', url: 'https://dav.example.com' },
    });
  });
});

describe('update check preferences', () => {
  beforeEach(resetStore);

  it('defaults updateCheckIntervalHours to 4 and persists changes', () => {
    expect(useAppStore.getState().preferences.updateCheckIntervalHours).toBe(4);
    useAppStore.getState().updatePreferences({ updateCheckIntervalHours: 12 });
    const raw = localStorage.getItem(PREFS_KEY);
    expect(raw).not.toBeNull();
    if (raw === null) return;
    expect(JSON.parse(raw)).toMatchObject({
      preferences: { updateCheckIntervalHours: 12 },
    });
    useAppStore.getState().updatePreferences({ updateCheckIntervalHours: 4 });
  });
});
