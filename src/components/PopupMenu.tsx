import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';

export const menuItemClass =
  'flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover';

type MenuItem = (label: string, action: () => void, key?: string | number) => ReactNode;

export function PopupMenu({
  x,
  y,
  close,
  children,
}: {
  x: number;
  y: number;
  close: () => void;
  children?: (item: MenuItem, flipSubmenu: boolean) => ReactNode;
}) {
  const m = getMessages(useAppStore((state) => state.locale));
  const webdavUrl = useAppStore((state) => state.webdav.url);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y, flipSubmenu: false });

  useLayoutEffect(() => {
    const rect = menuRef.current!.getBoundingClientRect();
    const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
    const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4));
    setPosition({ left, top, flipSubmenu: left + rect.width + 176 > window.innerWidth });
  }, [x, y]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onPointer = (event: MouseEvent) => {
      const root = menuRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('scroll', close, true);
    };
  }, [close]);

  const item: MenuItem = (label, action, key) => (
    <button
      key={key}
      type="button"
      className={menuItemClass}
      onMouseDown={(event) => {
        event.preventDefault();
        close();
        action();
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      ref={menuRef}
      className="fixed z-80 min-w-47 p-1 bg-panel border border-border rounded-lg shadow-panel print:hidden"
      style={{ left: position.left, top: position.top }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {children?.(item, position.flipSubmenu)}
      {item(m.webdavConfig, () => useAppStore.getState().setWebdavModalOpen(true))}
      {webdavUrl.trim() !== '' &&
        item(m.webdavSyncNow, () => void useAppStore.getState().syncWebdav())}
    </div>
  );
}
