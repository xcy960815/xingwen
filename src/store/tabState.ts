import { extractOutlineFromMarkdown } from '../markdown/outline';
import { computeDocumentStats } from '../markdown/stats';
import type { DocumentTab } from '../types';

export type TabContent = Omit<DocumentTab, 'id'>;

export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function joinUnder(dirPath: string, name: string): string {
  return dirPath === '/' ? `/${name}` : `${dirPath}/${name}`;
}

export function createDocumentContent(
  fileName: string,
  content = '',
  filePath: string | null = null,
  lastKnownMtime: number | null = null,
): TabContent {
  return {
    filePath,
    fileName,
    content,
    savedContent: content,
    isDirty: false,
    outline: extractOutlineFromMarkdown(content),
    stats: computeDocumentStats(content),
    lastKnownMtime,
    externalChangePending: false,
  };
}

export function activateTabState(
  state: { docVersion: number; scrollPositions: Record<string, number>; tabs: DocumentTab[] },
  { id, ...content }: DocumentTab,
  tabs = state.tabs,
) {
  return {
    ...content,
    tabs,
    activeTabId: id,
    docVersion: state.docVersion + 1,
    activeHeadingId: null,
    lastFilePath: content.filePath,
    pendingScrollTop:
      content.filePath === null ? 0 : (state.scrollPositions[content.filePath] ?? 0),
  };
}

export function openDocumentState(
  state: {
    activeTabId: string;
    docVersion: number;
    scrollPositions: Record<string, number>;
    tabs: DocumentTab[];
  },
  content: TabContent,
  newTabId?: string,
) {
  const tab = { ...content, id: newTabId ?? state.activeTabId };
  const tabs =
    newTabId !== undefined
      ? [...state.tabs, tab]
      : state.tabs.map((current) => (current.id === tab.id ? tab : current));
  return activateTabState(state, tab, tabs);
}

export function syncActiveTab(
  state: { activeTabId: string; tabs: DocumentTab[] },
  patch: Partial<TabContent>,
): Partial<TabContent> & { tabs: DocumentTab[] } {
  return {
    ...patch,
    tabs: state.tabs.map((tab) => (tab.id === state.activeTabId ? { ...tab, ...patch } : tab)),
  };
}

interface WorkspacePathState {
  tabs: DocumentTab[];
  scrollPositions: Record<string, number>;
  activeTabId: string;
  filePath: string | null;
}

export function applyWorkspaceRename(
  state: WorkspacePathState,
  oldPath: string,
  newPath: string,
  newName: string,
) {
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
}

export function applyWorkspaceDelete(state: WorkspacePathState, path: string, untitled: string) {
  const tabs = state.tabs.map((tab) => {
    if (tab.filePath === path || (tab.filePath !== null && tab.filePath.startsWith(path + '/'))) {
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
}
