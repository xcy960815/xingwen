import { useEffect, useState } from 'react';
import { FilePlus, Files, FolderOpen, List, ListTree, RefreshCw, Search } from 'lucide-react';
import { getMessages } from '../i18n';
import type { OutlineHeading } from '../types';
import { useAppStore } from '../store/appStore';
import { openPromptDialog } from './AppDialog';
import { FileTree } from './FileTree';
import { PopupMenu } from './PopupMenu';
import { OutlinePanel } from './OutlinePanel';
import { Select } from './ui/Select';
import { WorkspaceSearch } from './WorkspaceSearch';

export function Sidebar({
  onSelectHeading,
}: {
  onSelectHeading: (heading: OutlineHeading) => void;
}) {
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const sidebarTab = useAppStore((state) => state.sidebarTab);
  const sidebarWidth = useAppStore((state) => state.sidebarWidth);
  const folderPath = useAppStore((state) => state.folderPath);
  const fileViewMode = useAppStore((state) => state.fileViewMode);
  const fileSortBy = useAppStore((state) => state.fileSortBy);
  const fileSortOrder = useAppStore((state) => state.fileSortOrder);
  const setSidebarTab = useAppStore((state) => state.setSidebarTab);
  const setSidebarWidth = useAppStore((state) => state.setSidebarWidth);
  const openFolderDialog = useAppStore((state) => state.openFolderDialog);
  const createWorkspaceFile = useAppStore((state) => state.createWorkspaceFile);
  const refreshFolder = useAppStore((state) => state.refreshFolder);
  const setFileViewMode = useAppStore((state) => state.setFileViewMode);
  const setFileSort = useAppStore((state) => state.setFileSort);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!sidebarOpen) setMenu(null);
  }, [sidebarOpen]);

  if (!sidebarOpen) return null;

  const tabBtn = 'flex-1 flex items-center justify-center gap-1.25 py-1.25 px-2 rounded-md text-xs';
  const footerIconBtn =
    'inline-flex items-center justify-center size-6 rounded-[5px] text-muted hover:bg-hover hover:text-fg';
  return (
    <>
      <aside
        id="typora-sidebar"
        className="flex flex-col min-w-45 max-w-[60vw] bg-sidebar border-r border-border overflow-hidden print:hidden"
        style={{ width: sidebarWidth }}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        <div className="flex gap-0.5 py-1.5 px-2 border-b border-border">
          {(
            [
              { tab: 'files', icon: Files, label: m.tabFiles },
              { tab: 'outline', icon: ListTree, label: m.tabOutline },
              { tab: 'search', icon: Search, label: m.tabSearch },
            ] as const
          ).map(({ tab, icon: Icon, label }) => (
            <button
              key={tab}
              type="button"
              className={`${tabBtn} ${sidebarTab === tab ? 'bg-active-bg text-accent' : 'text-muted hover:bg-hover hover:text-fg'}`}
              onClick={() => setSidebarTab(tab)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-1.5">
          {sidebarTab === 'files' ? (
            <FileTree />
          ) : sidebarTab === 'outline' ? (
            <OutlinePanel onSelectHeading={onSelectHeading} />
          ) : (
            <WorkspaceSearch />
          )}
        </div>
        {sidebarTab === 'files' ? (
          <div className="flex items-center justify-between gap-1.5 h-8.5 py-1.25 px-2 border-t border-border">
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                className={footerIconBtn}
                title={m.openFolder}
                onClick={() => void openFolderDialog()}
              >
                <FolderOpen size={14} />
              </button>
              <button
                type="button"
                className={footerIconBtn}
                title={m.newFile}
                onClick={() => {
                  if (folderPath === null) return;
                  void (async () => {
                    const name = (await openPromptDialog(m.promptFileName))?.trim();
                    if (!name) return;
                    void createWorkspaceFile(folderPath, name);
                  })();
                }}
              >
                <FilePlus size={14} />
              </button>
              <button
                type="button"
                className={footerIconBtn}
                title={m.refresh}
                onClick={() => void refreshFolder()}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className={footerIconBtn}
                title={fileViewMode === 'tree' ? m.treeView : m.listView}
                onClick={() => setFileViewMode(fileViewMode === 'tree' ? 'list' : 'tree')}
              >
                {fileViewMode === 'tree' ? <ListTree size={14} /> : <List size={14} />}
              </button>
            </div>
            <Select
              compact
              value={`${fileSortBy}:${fileSortOrder}`}
              onValueChange={(value) => {
                if (value === 'name:asc') setFileSort('name', 'asc');
                else if (value === 'name:desc') setFileSort('name', 'desc');
                else if (value === 'modified:desc') setFileSort('modified', 'desc');
                else if (value === 'modified:asc') setFileSort('modified', 'asc');
              }}
              options={[
                { value: 'name:asc', label: m.sortNameAsc },
                { value: 'name:desc', label: m.sortNameDesc },
                { value: 'modified:desc', label: m.sortModDesc },
                { value: 'modified:asc', label: m.sortModAsc },
              ]}
            />
          </div>
        ) : null}
      </aside>
      <div
        className={`w-1 shrink-0 cursor-col-resize print:hidden ${dragging ? 'bg-accent' : 'bg-transparent hover:bg-accent'}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setDragging(true);
          const onMove = (ev: MouseEvent) => setSidebarWidth(ev.clientX);
          const onUp = () => {
            setDragging(false);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
          };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        }}
      />
      {menu && <PopupMenu {...menu} close={() => setMenu(null)} />}
    </>
  );
}
