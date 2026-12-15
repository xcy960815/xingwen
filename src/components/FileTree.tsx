import { Fragment, memo, useEffect, useState, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
} from 'lucide-react';
import { flattenFiles } from '../services/files';
import { getMessages } from '../i18n';
import type { FileEntry, FileSortBy, Locale, SortOrder } from '../types';
import { useAppStore } from '../store/appStore';
import { openConfirmDialog, openPromptDialog } from './AppDialog';

function formatArticleDate(ms: number, locale: Locale): string {
  if (ms <= 0) return '';
  const date = new Date(ms);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86_400_000;
  if (ms >= startOfToday) return getMessages(locale).today;
  if (ms >= startOfToday - dayMs) return getMessages(locale).yesterday;
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'zh-CN', {
      month: locale === 'en' ? 'short' : 'numeric',
      day: 'numeric',
    });
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function splitFileName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { stem: name, ext: '' };
  return { stem: name.slice(0, dot), ext: name.slice(dot) };
}

function parentFolderName(entryPath: string, rootPath: string | null): string {
  const slash = entryPath.lastIndexOf('/');
  if (slash <= 0) return '';
  const dirPath = entryPath.slice(0, slash);
  const dirName = dirPath.slice(dirPath.lastIndexOf('/') + 1);
  if (dirName) return dirName;
  return rootPath ? rootPath.slice(rootPath.lastIndexOf('/') + 1) : '';
}

function compareEntries(a: FileEntry, b: FileEntry, by: FileSortBy, order: SortOrder): number {
  const raw = by === 'name' ? a.name.localeCompare(b.name) : a.modifiedMs - b.modifiedMs;
  return order === 'asc' ? raw : -raw;
}

function sortTreeLevel(entries: FileEntry[], by: FileSortBy, order: SortOrder): FileEntry[] {
  return [...entries].sort(
    (a, b) => Number(b.isDir) - Number(a.isDir) || compareEntries(a, b, by, order),
  );
}

function ancestorDirs(filePath: string | null, folderPath: string | null): string[] {
  if (filePath === null || folderPath === null) return [];
  const prefix = folderPath + '/';
  if (!filePath.startsWith(prefix)) return [];
  const dirs: string[] = [];
  let cursor = folderPath.length;
  while (true) {
    const slash = filePath.indexOf('/', cursor + 1);
    if (slash < 0) break;
    dirs.push(filePath.slice(0, slash));
    cursor = slash;
  }
  return dirs;
}

export const FileTree = memo(function FileTree() {
  const folderPath = useAppStore((state) => state.folderPath);
  const fileTree = useAppStore((state) => state.fileTree);
  const filePath = useAppStore((state) => state.filePath);
  const fileViewMode = useAppStore((state) => state.fileViewMode);
  const fileSortBy = useAppStore((state) => state.fileSortBy);
  const fileSortOrder = useAppStore((state) => state.fileSortOrder);
  const recentFiles = useAppStore((state) => state.recentFiles);
  const recentFolders = useAppStore((state) => state.recentFolders);
  const openFile = useAppStore((state) => state.openFile);
  const openFolder = useAppStore((state) => state.openFolder);
  const openFolderDialog = useAppStore((state) => state.openFolderDialog);
  const createWorkspaceFile = useAppStore((state) => state.createWorkspaceFile);
  const createWorkspaceDir = useAppStore((state) => state.createWorkspaceDir);
  const renameWorkspacePath = useAppStore((state) => state.renameWorkspacePath);
  const deleteWorkspacePath = useAppStore((state) => state.deleteWorkspacePath);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [expanded, setExpanded] = useState(
    () =>
      new Set([
        ...fileTree.filter((entry) => entry.isDir).map((entry) => entry.path),
        ...ancestorDirs(filePath, folderPath),
      ]),
  );
  const [seededPath, setSeededPath] = useState(folderPath);
  const [seededFile, setSeededFile] = useState(filePath);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  if (folderPath !== seededPath || filePath !== seededFile) {
    const folderChanged = folderPath !== seededPath;
    setSeededPath(folderPath);
    setSeededFile(filePath);
    setExpanded((prev) => {
      const next = folderChanged
        ? new Set(fileTree.filter((entry) => entry.isDir).map((entry) => entry.path))
        : new Set(prev);
      for (const dir of ancestorDirs(filePath, folderPath)) next.add(dir);
      return next;
    });
  }

  useEffect(() => {
    if (filePath === null) return;
    document
      .querySelector('#typora-sidebar [data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [filePath, fileTree, fileViewMode]);

  if (folderPath === null && fileTree.length === 0) {
    return (
      <div className="flex flex-col items-center pt-12 px-4 pb-5 gap-2.5 text-xs text-muted text-center">
        <FolderOpen size={28} strokeWidth={1.5} className="text-muted opacity-45" />
        <p className="m-0 text-[13px] text-muted">{m.noFolderOpened}</p>
        <button
          type="button"
          className="mt-1 h-7.5 px-3.5 rounded-md text-[12.5px] font-medium text-fg bg-panel border border-border shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,color,background] duration-150 hover:border-accent hover:text-accent active:bg-hover"
          onClick={() => void openFolderDialog()}
        >
          {m.openFolderEllipsis}
        </button>
        {recentFolders.length > 0 || recentFiles.length > 0 ? (
          <div className="w-full mt-5.5 pt-3 border-t border-border text-left">
            {[
              {
                paths: recentFolders,
                label: m.recentFolders,
                Icon: Folder,
                open: openFolder,
                suffix: '/',
              },
              { paths: recentFiles, label: m.recentFiles, Icon: File, open: openFile, suffix: '' },
            ].map(
              ({ paths, label, Icon, open, suffix }) =>
                paths.length > 0 && (
                  <Fragment key={label}>
                    <div className="mt-2 mb-1 px-2 text-[11px] font-medium text-muted">{label}</div>
                    {paths.map((path) => (
                      <button
                        key={path}
                        type="button"
                        className="flex items-center gap-1.75 w-full h-7 px-2 rounded-md text-[12.5px] text-left text-fg hover:bg-hover"
                        title={path}
                        onClick={() => void open(path)}
                      >
                        <Icon size={13} className="shrink-0 text-muted" />
                        <span className="flex-1 min-w-0 truncate">
                          {path.slice(path.lastIndexOf('/') + 1)}
                          {suffix}
                        </span>
                      </button>
                    ))}
                  </Fragment>
                ),
            )}
          </div>
        ) : null}
      </div>
    );
  }

  const renameInput =
    'w-full min-w-0 text-[13px] bg-panel border border-accent rounded py-px px-1 outline-none';
  const rowIconBtn =
    'inline-flex items-center justify-center size-5 rounded hover:text-fg hover:bg-hover';

  const startRename = (entry: FileEntry) => {
    setRenamingPath(entry.path);
    setRenameValue(entry.name);
  };

  const commitRename = (path: string) => {
    const name = renameValue.trim();
    setRenamingPath(null);
    if (!name) return;
    void renameWorkspacePath(path, name);
  };

  const renderRename = (path: string) => (
    <input
      className={renameInput}
      value={renameValue}
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setRenameValue(e.target.value)}
      onBlur={() => setRenamingPath(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commitRename(path);
        else if (e.key === 'Escape') setRenamingPath(null);
      }}
    />
  );

  const renderActions = (entry: FileEntry) => {
    const list = fileViewMode === 'list';
    const button = (title: string, Icon: typeof Pencil, action: () => void) => (
      <button
        type="button"
        className={rowIconBtn}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          action();
        }}
      >
        <Icon size={list ? 13 : 14} />
      </button>
    );
    const create = async (prompt: string, createEntry: typeof createWorkspaceFile) => {
      const name = (await openPromptDialog(prompt))?.trim();
      if (name) void createEntry(entry.path, name);
    };
    return (
      <span
        className={
          list
            ? 'absolute top-2 right-2.5 hidden group-hover:flex items-center gap-0.5 py-0.5 px-1 rounded-[5px] bg-sidebar shadow-[0_1px_4px_rgba(0,0,0,0.08)] text-muted group-data-active:bg-active-bg'
            : 'absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 pl-3.5 bg-[linear-gradient(90deg,transparent,var(--side-bar-bg-color)_30%)] text-muted group-data-active:bg-[linear-gradient(90deg,transparent,var(--active-file-bg-color)_30%)]'
        }
      >
        {entry.isDir && (
          <>
            {button(m.newFile, FilePlus, () => create(m.promptFileName, createWorkspaceFile))}
            {button(m.newFolder, FolderPlus, () => create(m.promptFolderName, createWorkspaceDir))}
          </>
        )}
        {button(m.rename, Pencil, () => startRename(entry))}
        {button(m.delete, Trash2, async () => {
          if (await openConfirmDialog(m.confirmDelete(entry.name)))
            void deleteWorkspacePath(entry.path);
        })}
      </span>
    );
  };

  const rowEvents = (entry: FileEntry) => ({
    onMouseDown(e: MouseEvent) {
      if (e.button === 1) e.preventDefault();
    },
    onAuxClick(e: MouseEvent) {
      if (e.button === 1 && renamingPath !== entry.path && !entry.isDir) {
        void openFile(entry.path, { inNewTab: true });
      }
    },
    onClick(e: MouseEvent) {
      if (renamingPath === entry.path) return;
      if (!entry.isDir) {
        void openFile(entry.path, { inNewTab: e.metaKey || e.ctrlKey });
        return;
      }
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(entry.path)) next.delete(entry.path);
        else next.add(entry.path);
        return next;
      });
    },
  });

  const renderRow = (entry: FileEntry, paddingLeft: number) => {
    const renaming = renamingPath === entry.path;
    const active = filePath === entry.path;
    return (
      <div
        data-active={active || undefined}
        className="group relative flex items-center gap-1.75 w-full h-7 px-2 rounded-md text-[13px] leading-[1.35] text-fg text-left whitespace-nowrap overflow-hidden cursor-pointer hover:bg-hover data-active:bg-active-bg data-active:text-accent data-active:font-medium data-active:hover:bg-active-bg [&>svg]:shrink-0 [&>svg]:text-muted data-active:[&>svg]:text-accent"
        style={{ paddingLeft }}
        {...rowEvents(entry)}
      >
        {entry.isDir ? (
          expanded.has(entry.path) ? (
            <>
              <ChevronDown size={14} />
              <FolderOpen size={14} />
            </>
          ) : (
            <>
              <ChevronRight size={14} />
              <Folder size={14} />
            </>
          )
        ) : (
          <File size={14} />
        )}
        {renaming ? (
          renderRename(entry.path)
        ) : (
          <>
            <span className="flex-1 min-w-0 truncate">{entry.name}</span>
            {renderActions(entry)}
          </>
        )}
      </div>
    );
  };

  const renderTree = (entries: FileEntry[], depth: number) =>
    sortTreeLevel(entries, fileSortBy, fileSortOrder).map((entry) => (
      <div key={entry.path} className="select-none">
        {renderRow(entry, 8 + depth * 14)}
        {entry.isDir && expanded.has(entry.path)
          ? renderTree(entry.children ?? [], depth + 1)
          : null}
      </div>
    ));

  if (fileViewMode === 'list') {
    const files = flattenFiles(fileTree).sort((a, b) =>
      compareEntries(a, b, fileSortBy, fileSortOrder),
    );
    return (
      <div className="-m-1.5">
        {files.map((entry) => {
          const renaming = renamingPath === entry.path;
          const active = filePath === entry.path;
          const { stem, ext } = splitFileName(entry.name);
          const folder = parentFolderName(entry.path, folderPath);
          const date = formatArticleDate(entry.modifiedMs, locale);
          return (
            <div
              key={entry.path}
              data-active={active || undefined}
              className="group relative pt-2.75 px-4 pb-3 border-b border-border cursor-pointer select-none hover:bg-hover data-active:bg-active-bg data-active:hover:bg-active-bg"
              {...rowEvents(entry)}
            >
              <div className="flex items-center justify-between gap-2 mb-0.75 text-[11px] leading-[1.3] text-muted opacity-[0.78]">
                <span className="min-w-0 truncate">{folder}</span>
                <span className="shrink-0 tabular-nums">{date}</span>
              </div>
              {renaming ? (
                renderRename(entry.path)
              ) : (
                <div className="text-[13.5px] font-semibold leading-[1.4] text-fg truncate mb-0.75">
                  <span>{stem}</span>
                  {ext ? <span className="font-normal opacity-35">{ext}</span> : null}
                </div>
              )}
              {entry.excerpt ? (
                <div className="text-xs leading-[1.48] text-muted line-clamp-2 whitespace-pre-line wrap-break-word">
                  {entry.excerpt}
                </div>
              ) : null}
              {!renaming && renderActions(entry)}
            </div>
          );
        })}
      </div>
    );
  }

  return <>{renderTree(fileTree, 0)}</>;
});
