import { useMemo, useState } from 'react';
import { getMessages } from '../i18n';
import { flattenFiles } from '../services/files';
import { useAppStore } from '../store/appStore';
import { Modal } from './ui/Dialog';

export function QuickOpenModal() {
  const quickOpenVisible = useAppStore((state) => state.quickOpenVisible);
  const setQuickOpenVisible = useAppStore((state) => state.setQuickOpenVisible);
  const fileTree = useAppStore((state) => state.fileTree);
  const recentFiles = useAppStore((state) => state.recentFiles);
  const openFile = useAppStore((state) => state.openFile);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const paths = useMemo(() => {
    if (!quickOpenVisible) return [];
    const files = flattenFiles(fileTree).map((file) => file.path);
    return [...new Set([...files, ...recentFiles])];
  }, [quickOpenVisible, fileTree, recentFiles]);
  const needle = query.toLowerCase();
  const items = paths.filter((path) => path.toLowerCase().includes(needle)).slice(0, 50);

  const openSelected = (path: string) => {
    void openFile(path);
    setQuery('');
    setSelectedIndex(0);
    setQuickOpenVisible(false);
  };

  return (
    <Modal
      open={quickOpenVisible}
      onOpenChange={(open) => {
        if (!open) {
          setQuery('');
          setSelectedIndex(0);
        }
        setQuickOpenVisible(open);
      }}
      title={m.quickOpenPlaceholder}
      visuallyHiddenTitle
      align="top"
      contentClassName="flex flex-col w-full max-w-140 max-h-[60vh] overflow-hidden"
    >
      <input
        autoFocus
        value={query}
        placeholder={m.quickOpenPlaceholder}
        className="text-sm py-3 px-3.5 bg-transparent border-b border-border outline-none"
        onChange={(e) => {
          setQuery(e.target.value);
          setSelectedIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length === 0) return;
            const delta = e.key === 'ArrowDown' ? 1 : -1;
            setSelectedIndex((index) => (index + delta + items.length) % items.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const path = items[selectedIndex];
            if (path === undefined) return;
            openSelected(path);
          }
        }}
      />
      <div className="flex-1 min-h-0 overflow-y-auto p-1">
        {items.map((path, index) => (
          <button
            type="button"
            key={path}
            className={`flex flex-col gap-px w-full py-1.5 px-2.5 rounded-md text-left text-[13px] text-fg${index === selectedIndex ? ' bg-active-bg' : ''}`}
            onClick={() => openSelected(path)}
          >
            <span>{path.slice(path.lastIndexOf('/') + 1)}</span>
            <span className="text-[11px] text-muted truncate">{path}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
