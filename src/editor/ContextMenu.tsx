import { useEffect, useState } from 'react';
import { menuItemClass, PopupMenu } from '../components/PopupMenu';
import { ChevronRight } from 'lucide-react';
import { DOMSerializer, type Node as ProseMirrorNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { markdownSchema } from '../markdown/schema';
import { serializeMarkdown } from '../markdown/serializer';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import {
  tableActions,
  type EditorAction,
  executeMenuAction,
  findLinkMark,
  getActiveTableInfo,
} from './commands';

type MenuModel = {
  x: number;
  y: number;
  link: { href: string; from: number; to: number } | null;
  image: { pos: number; src: string } | null;
  table: boolean;
};

function imageAround(doc: ProseMirrorNode, pos: number): { pos: number; src: string } | null {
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
    if (at) return at;
  }
  const { from, to } = view.state.selection;
  if (from === to) return null;
  let found: { href: string; from: number; to: number } | null = null;
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    if (found || !node.isText || !markdownSchema.marks.link.isInSet(node.marks)) return;
    found = findLinkMark(view.state.doc, pos);
  });
  return found;
}

export function ContextMenu({ view }: { view: EditorView | null }) {
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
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

  if (!view || !menu) return null;
  const { link, image } = menu;
  const divider = <div className="h-px my-1 mx-0.5 bg-border" />;
  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => useAppStore.getState().showToast(m.copied));
  };

  const blocks: { action: EditorAction; label: string }[] = [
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
  const formats: typeof blocks = [
    { action: 'fmt:strong', label: m.bold },
    { action: 'fmt:em', label: m.italic },
    { action: 'fmt:underline', label: m.underline },
    { action: 'fmt:code', label: m.inlineCode },
    { action: 'fmt:strike', label: m.strike },
    { action: 'fmt:highlight', label: m.highlight },
    { action: 'fmt:clear', label: m.clearFormatting },
  ];

  return (
    <PopupMenu x={menu.x} y={menu.y} close={() => setMenu(null)}>
      {(item, flipSubmenu) => {
        const submenu = (label: string, entries: typeof blocks) => (
          <div className="group relative">
            <div className={`${menuItemClass} group-hover:bg-hover`}>
              {label}
              <ChevronRight size={14} />
            </div>
            <div
              className={`hidden group-hover:block absolute top-0 ${flipSubmenu ? 'right-full' : 'left-full'} max-h-[70vh] overflow-y-auto min-w-42 p-1 bg-panel border border-border rounded-lg shadow-panel`}
            >
              {entries.map(({ action, label }) =>
                item(label, () => executeMenuAction(view, action), action),
              )}
            </div>
          </div>
        );
        return (
          <>
            {(['cut', 'copy', 'paste'] as const).map((command) =>
              item(
                m[command],
                () => {
                  view.focus();
                  if (!document.execCommand(command) && command === 'paste') {
                    view.dom.dispatchEvent(new CustomEvent('ty-paste'));
                  }
                },
                command,
              ),
            )}
            {item(m.pastePlain, () => {
              view.focus();
              view.dom.dispatchEvent(new CustomEvent('ty-paste-plain'));
            })}
            {item(m.copyMarkdown, () => {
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
            {item(m.copyHtml, () => {
              const holder = document.createElement('div');
              holder.appendChild(
                DOMSerializer.fromSchema(markdownSchema).serializeFragment(
                  view.state.selection.content().content,
                ),
              );
              void navigator.clipboard.writeText(holder.innerHTML);
            })}
            {divider}
            {submenu(m.menuParagraph, blocks)}
            {submenu(m.menuFormat, formats)}
            {link && (
              <>
                {divider}
                {item(m.openLink, () => void fsBridge.openExternalUrl(link.href))}
                {item(m.copyLinkAddress, () => copyText(link.href))}
                {item(m.editLink, () =>
                  view.dom.dispatchEvent(new CustomEvent('ty-open-link-popover')),
                )}
                {item(m.removeLink, () =>
                  view.dispatch(
                    view.state.tr
                      .removeMark(link.from, link.to, markdownSchema.marks.link)
                      .scrollIntoView(),
                  ),
                )}
              </>
            )}
            {image && (
              <>
                {divider}
                {[25, 50, 75, 100].map((percent) =>
                  item(
                    `${m.imageZoom} ${percent}%`,
                    () => {
                      const node = view.state.doc.nodeAt(image.pos);
                      if (node?.type.name !== 'image') return;
                      view.dispatch(
                        view.state.tr
                          .setNodeMarkup(image.pos, undefined, {
                            ...node.attrs,
                            zoom: percent === 100 ? null : percent,
                          })
                          .scrollIntoView(),
                      );
                    },
                    percent,
                  ),
                )}
                {item(m.copyImagePath, () => copyText(image.src))}
                {item(m.deleteImage, () => {
                  const node = view.state.doc.nodeAt(image.pos);
                  if (node?.type.name !== 'image') return;
                  view.dispatch(
                    view.state.tr.delete(image.pos, image.pos + node.nodeSize).scrollIntoView(),
                  );
                })}
              </>
            )}
            {menu.table && (
              <>
                {divider}
                {tableActions.map(({ label, command }) =>
                  item(m[label], () => command(view.state, view.dispatch), label),
                )}
              </>
            )}
            {divider}
          </>
        );
      }}
    </PopupMenu>
  );
}
