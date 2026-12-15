import { beforeEach, describe, expect, it } from 'vitest';
import { getMessages, WELCOME_MARKDOWN } from '../../i18n';
import { extractOutlineFromMarkdown } from '../../markdown/outline';
import { computeDocumentStats } from '../../markdown/stats';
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
