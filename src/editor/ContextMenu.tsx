import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { ChevronRight } from 'lucide-react';
import { DOMSerializer, type Node as ProseMirrorNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { markdownSchema } from '../markdown/schema';
import { serializeMarkdown } from '../markdown/serializer';
import { fsBridge } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import type { MenuAction } from '../types';
import {
  addTableColAfter,
  addTableRowAfter,
  deleteTableCmd,
  deleteTableCol,
  deleteTableRow,
  executeMenuAction,
  findLinkMark,
  getActiveTableInfo,
} from './commands';

type MenuModel = {
  x: number;
  y: number;
  flipSubmenu: boolean;
  link: { href: string; from: number; to: number } | null;
  image: { pos: number; src: string } | null;
  table: boolean;
};

function imageAround(doc: ProseMirrorNode, pos: number): { pos: number; src: string } | null {
  const direct = doc.nodeAt(pos);
  if (direct?.type.name === 'image') return { pos, src: String(direct.attrs.src) };
  const $pos = doc.resolve(pos);
  const after = $pos.nodeAfter;
  if (after?.type.name === 'image') return { pos: $pos.pos, src: String(after.attrs.src) };
  const before = $pos.nodeBefore;
  if (before?.type.name === 'image') {
    return { pos: $pos.pos - before.nodeSize, src: String(before.attrs.src) };
  }
  return null;
}

function linkContext(
  view: EditorView,
  clickPos: number | null,
): { href: string; from: number; to: number } | null {
  if (clickPos !== null) {
    const at = findLinkMark(view.state.doc, clickPos);
    if (at) return { href: at.href, from: at.from, to: at.to };
  }
  const { from, to } = view.state.selection;
  if (from === to) return null;
  let found: { href: string; from: number; to: number } | null = null;
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    if (found || !node.isText || !markdownSchema.marks.link.isInSet(node.marks)) return;
    const at = findLinkMark(view.state.doc, pos);
    if (at) found = { href: at.href, from: at.from, to: at.to };
  });
  return found;
}

export function ContextMenu({ view }: { view: EditorView | null }) {
  const locale = useAppStore((state) => state.locale);
  const webdavUrl = useAppStore((state) => state.webdav.url);
  const setWebdavModalOpen = useAppStore((state) => state.setWebdavModalOpen);
  const syncWebdav = useAppStore((state) => state.syncWebdav);
  const m = getMessages(locale);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuModel | null>(null);

  useEffect(() => {
    if (!view) return;
    const onMenu = (event: MouseEvent) => {
      event.preventDefault();
      const clickPos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null;
      if (clickPos !== null) {
        const { from, to } = view.state.selection;
        if (clickPos < from || clickPos > to) {
          view.dispatch(
            view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(clickPos))),
          );
        }
      }
      const target = event.target;
      let image: MenuModel['image'] = null;
      if (target instanceof Element) {
        const wrap = target.closest('.ty-image-wrap');
        if (wrap instanceof HTMLElement && view.dom.contains(wrap)) {
          image = imageAround(view.state.doc, view.posAtDOM(wrap, 0));
        }
      }
      if (image === null && clickPos !== null) image = imageAround(view.state.doc, clickPos);
      setMenu({
        x: event.clientX,
        y: event.clientY,
        flipSubmenu: false,
        link: linkContext(view, clickPos),
        image,
        table:
          getActiveTableInfo(view.state) !== null ||
          (target instanceof Element && target.closest('table') !== null),
      });
    };
    view.dom.addEventListener('contextmenu', onMenu);
    return () => view.dom.removeEventListener('contextmenu', onMenu);
  }, [view]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !menu) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(4, Math.min(menu.x, window.innerWidth - rect.width - 4));
    const y = Math.max(4, Math.min(menu.y, window.innerHeight - rect.height - 4));
    const flipSubmenu = x + rect.width + 176 > window.innerWidth;
    if (x !== menu.x || y !== menu.y || flipSubmenu !== menu.flipSubmenu)
      setMenu({ ...menu, x, y, flipSubmenu });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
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
  }, [menu]);

  if (!view || !menu) return null;

  const run = (action: () => void) => (event: ReactMouseEvent) => {
    event.preventDefault();
    setMenu(null);
    action();
  };

  const blocks: { action: MenuAction; label: string }[] = [
    { action: 'para:h1', label: m.heading1 },
    { action: 'para:h2', label: m.heading2 },
    { action: 'para:h3', label: m.heading3 },
    { action: 'para:h4', label: m.heading4 },
    { action: 'para:h5', label: m.heading5 },
    { action: 'para:h6', label: m.heading6 },
    { action: 'para:paragraph', label: m.paragraph },
    { action: 'para:blockquote', label: m.blockquote },
    { action: 'para:code-block', label: m.codeBlock },
    { action: 'para:bullet-list', label: m.bulletList },
    { action: 'para:ordered-list', label: m.orderedList },
    { action: 'para:task-list', label: m.taskList },
    { action: 'para:table', label: m.insertTable },
    { action: 'para:hr', label: m.horizontalRule },
  ];
  const formats: { action: MenuAction; label: string }[] = [
    { action: 'fmt:strong', label: m.bold },
    { action: 'fmt:em', label: m.italic },
    { action: 'fmt:underline', label: m.underline },
    { action: 'fmt:code', label: m.inlineCode },
    { action: 'fmt:strike', label: m.strike },
    { action: 'fmt:highlight', label: m.highlight },
    { action: 'fmt:clear', label: m.clearFormatting },
  ];

  const submenu = (label: string, entries: { action: MenuAction; label: string }[]) => (
    <div className="group relative">
      <div className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover group-hover:bg-hover">
        {label}
        <ChevronRight size={14} />
      </div>
      <div
        className={`hidden group-hover:block absolute top-0 ${menu.flipSubmenu ? 'right-full' : 'left-full'} max-h-[70vh] overflow-y-auto min-w-42 p-1 bg-panel border border-border rounded-lg shadow-panel`}
      >
        {entries.map((entry) => (
          <button
            key={entry.action}
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => executeMenuAction(view, entry.action))}
          >
            {entry.label}
          </button>
        ))}
      </div>
    </div>
  );

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      useAppStore.getState().showToast(m.copied);
    });
  };

  return (
    <div
      ref={menuRef}
      className="fixed z-80 min-w-47 p-1 bg-panel border border-border rounded-lg shadow-panel print:hidden"
      style={{ left: menu.x, top: menu.y }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          view.focus();
          document.execCommand('cut');
        })}
      >
        {m.cut}
      </button>
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          view.focus();
          document.execCommand('copy');
        })}
      >
        {m.copy}
      </button>
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          view.focus();
          if (!document.execCommand('paste')) view.dom.dispatchEvent(new CustomEvent('ty-paste'));
        })}
      >
        {m.paste}
      </button>
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          view.focus();
          view.dom.dispatchEvent(new CustomEvent('ty-paste-plain'));
        })}
      >
        {m.pastePlain}
      </button>
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          if (view.state.selection.empty) {
            void navigator.clipboard.writeText('');
            return;
          }
          const slice = view.state.selection.content();
          const seed = markdownSchema.nodes.doc.create(
            null,
            markdownSchema.nodes.paragraph.create(),
          );
          void navigator.clipboard.writeText(
            serializeMarkdown(seed.replace(0, seed.content.size, slice)),
          );
        })}
      >
        {m.copyMarkdown}
      </button>
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => {
          const holder = document.createElement('div');
          holder.appendChild(
            DOMSerializer.fromSchema(markdownSchema).serializeFragment(
              view.state.selection.content().content,
            ),
          );
          void navigator.clipboard.writeText(holder.innerHTML);
        })}
      >
        {m.copyHtml}
      </button>
      <div className="h-px my-1 mx-0.5 bg-border" />
      {submenu(m.menuParagraph, blocks)}
      {submenu(m.menuFormat, formats)}
      {menu.link
        ? (() => {
            const activeLink = menu.link;
            return (
              <>
                <div className="h-px my-1 mx-0.5 bg-border" />
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => {
                    void fsBridge.openExternalUrl(activeLink.href);
                  })}
                >
                  {m.openLink}
                </button>
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => copyText(activeLink.href))}
                >
                  {m.copyLinkAddress}
                </button>
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => {
                    view.dom.dispatchEvent(new CustomEvent('ty-open-link-popover'));
                  })}
                >
                  {m.editLink}
                </button>
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => {
                    view.dispatch(
                      view.state.tr
                        .removeMark(activeLink.from, activeLink.to, markdownSchema.marks.link)
                        .scrollIntoView(),
                    );
                  })}
                >
                  {m.removeLink}
                </button>
              </>
            );
          })()
        : null}
      {menu.image
        ? (() => {
            const activeImage = menu.image;
            return (
              <>
                <div className="h-px my-1 mx-0.5 bg-border" />
                {[25, 50, 75, 100].map((percent) => (
                  <button
                    key={percent}
                    type="button"
                    className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                    onMouseDown={run(() => {
                      const node = view.state.doc.nodeAt(activeImage.pos);
                      if (node?.type.name !== 'image') return;
                      view.dispatch(
                        view.state.tr
                          .setNodeMarkup(activeImage.pos, undefined, {
                            ...node.attrs,
                            zoom: percent === 100 ? null : percent,
                          })
                          .scrollIntoView(),
                      );
                    })}
                  >
                    {`${m.imageZoom} ${percent}%`}
                  </button>
                ))}
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => copyText(activeImage.src))}
                >
                  {m.copyImagePath}
                </button>
                <button
                  type="button"
                  className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
                  onMouseDown={run(() => {
                    const node = view.state.doc.nodeAt(activeImage.pos);
                    if (node?.type.name !== 'image') return;
                    view.dispatch(
                      view.state.tr
                        .delete(activeImage.pos, activeImage.pos + node.nodeSize)
                        .scrollIntoView(),
                    );
                  })}
                >
                  {m.deleteImage}
                </button>
              </>
            );
          })()
        : null}
      {menu.table ? (
        <>
          <div className="h-px my-1 mx-0.5 bg-border" />
          <button
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => addTableRowAfter(view.state, view.dispatch))}
          >
            {m.addRow}
          </button>
          <button
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => deleteTableRow(view.state, view.dispatch))}
          >
            {m.deleteRow}
          </button>
          <button
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => addTableColAfter(view.state, view.dispatch))}
          >
            {m.addCol}
          </button>
          <button
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => deleteTableCol(view.state, view.dispatch))}
          >
            {m.deleteCol}
          </button>
          <button
            type="button"
            className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
            onMouseDown={run(() => deleteTableCmd(view.state, view.dispatch))}
          >
            {m.deleteTable}
          </button>
        </>
      ) : null}
      <div className="h-px my-1 mx-0.5 bg-border" />
      <button
        type="button"
        className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
        onMouseDown={run(() => setWebdavModalOpen(true))}
      >
        {m.webdavConfig}
      </button>
      {webdavUrl.trim() !== '' ? (
        <button
          type="button"
          className="flex items-center justify-between gap-4 w-full py-1.25 px-2 rounded-[5px] text-[13px] text-left text-fg hover:bg-hover"
          onMouseDown={run(() => void syncWebdav())}
        >
          {m.webdavSyncNow}
        </button>
      ) : null}
    </div>
  );
}
