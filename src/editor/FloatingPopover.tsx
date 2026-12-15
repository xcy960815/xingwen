import { useEffect, useRef, useState, type RefObject } from 'react';
import { Copy, ExternalLink, Trash2, Unlink } from 'lucide-react';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { markdownSchema } from '../markdown/schema';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import { findLinkMark } from './commands';

const IMAGE_ZOOMS = [25, 50, 75, 100, 150];

function panePoint(pane: HTMLElement, left: number, bottom: number): { top: number; left: number } {
  const paneRect = pane.getBoundingClientRect();
  const rawLeft = Math.max(8, left - paneRect.left);
  return {
    top: bottom - paneRect.top + pane.scrollTop + 8,
    left: Math.min(rawLeft, Math.max(8, pane.clientWidth - 288)),
  };
}

export function FloatingPopover({
  view,
  paneRef,
  selectionTick,
}: {
  view: EditorView | null;
  paneRef: RefObject<HTMLDivElement | null>;
  selectionTick: number;
}) {
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [forced, setForced] = useState(false);
  const [seenTick, setSeenTick] = useState(selectionTick);
  const [focusNonce, setFocusNonce] = useState(0);
  const [draft, setDraft] = useState({ key: '', href: '', src: '', alt: '' });
  const hrefRef = useRef<HTMLInputElement>(null);

  if (seenTick !== selectionTick) {
    setSeenTick(selectionTick);
    setForced(false);
  }

  useEffect(() => {
    const dom = view?.dom;
    if (!dom) return;
    const open = () => {
      setForced(true);
      setFocusNonce((nonce) => nonce + 1);
    };
    dom.addEventListener('ty-open-link-popover', open);
    return () => dom.removeEventListener('ty-open-link-popover', open);
  }, [view]);

  useEffect(() => {
    if (focusNonce === 0) return;
    hrefRef.current?.focus();
    hrefRef.current?.select();
  }, [focusNonce]);

  useEffect(() => {
    if (!forced) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setForced(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [forced]);

  const selection = view?.state.selection;
  const image =
    view && selection instanceof NodeSelection && selection.node.type.name === 'image'
      ? {
          pos: selection.from,
          src: String(selection.node.attrs.src),
          alt: typeof selection.node.attrs.alt === 'string' ? selection.node.attrs.alt : '',
          zoom: typeof selection.node.attrs.zoom === 'number' ? selection.node.attrs.zoom : null,
        }
      : null;
  const link =
    view && image === null ? findLinkMark(view.state.doc, view.state.selection.head) : null;
  const showLink = image === null && (link !== null || forced);
  const targetKey = image
    ? `image:${String(image.pos)}`
    : showLink
      ? link
        ? `link:${String(link.from)}:${String(link.to)}`
        : 'link:new'
      : '';
  if (draft.key !== targetKey) {
    setDraft({
      key: targetKey,
      href: link?.href ?? '',
      src: image?.src ?? '',
      alt: image?.alt ?? '',
    });
  }

  const pane = paneRef.current;
  if (!view || !pane || (image === null && !showLink)) return null;
  const imageDom = image ? view.nodeDOM(image.pos) : null;
  if (image && !(imageDom instanceof HTMLElement)) return null;
  const anchorBox =
    imageDom instanceof HTMLElement
      ? imageDom.getBoundingClientRect()
      : view.coordsAtPos(view.state.selection.to);
  const anchor = panePoint(pane, anchorBox.left, anchorBox.bottom);

  const applyLink = () => {
    const href = draft.href.trim();
    if (href === '') return;
    const type = markdownSchema.marks.link;
    const state = view.state;
    if (link && state.selection.from >= link.from && state.selection.to <= link.to) {
      const mark = type.create({ href, title: link.title });
      view.dispatch(
        state.tr
          .removeMark(link.from, link.to, type)
          .addMark(link.from, link.to, mark)
          .scrollIntoView(),
      );
      return;
    }
    if (!state.selection.empty) {
      view.dispatch(
        state.tr
          .removeMark(state.selection.from, state.selection.to, type)
          .addMark(state.selection.from, state.selection.to, type.create({ href }))
          .scrollIntoView(),
      );
      return;
    }
    view.dispatch(
      state.tr
        .replaceSelectionWith(state.schema.text(href, [type.create({ href })]), false)
        .scrollIntoView(),
    );
  };

  const patchImage = (
    pos: number,
    patch: { src?: string; alt?: string | null; zoom?: number | null },
  ) => {
    const node = view.state.doc.nodeAt(pos);
    if (node?.type.name !== 'image') return;
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch }).scrollIntoView(),
    );
  };

  return (
    <div
      className="absolute z-36 flex flex-col gap-1.5 w-70 p-2 bg-panel border border-border rounded-lg shadow-panel print:hidden"
      style={{ top: anchor.top, left: anchor.left }}
      onMouseDown={(event) => {
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
      }}
    >
      {image ? (
        <>
          <input
            className="w-full text-[13px] py-1 px-1.5 border border-border rounded bg-bg outline-none focus:border-accent"
            value={draft.src}
            placeholder={m.imagePath}
            onChange={(event) => setDraft((prev) => ({ ...prev, src: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              patchImage(image.pos, { src: draft.src, alt: draft.alt === '' ? null : draft.alt });
            }}
          />
          <input
            className="w-full text-[13px] py-1 px-1.5 border border-border rounded bg-bg outline-none focus:border-accent"
            value={draft.alt}
            placeholder={m.imageAlt}
            onChange={(event) => setDraft((prev) => ({ ...prev, alt: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              patchImage(image.pos, { src: draft.src, alt: draft.alt === '' ? null : draft.alt });
            }}
          />
          <div className="flex items-center gap-0.5">
            {IMAGE_ZOOMS.map((percent) => (
              <button
                key={percent}
                type="button"
                title={m.imageZoom}
                className={
                  (image.zoom === null ? percent === 100 : image.zoom === percent)
                    ? 'flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-accent bg-active-bg'
                    : 'flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover'
                }
                onClick={() => patchImage(image.pos, { zoom: percent === 100 ? null : percent })}
              >
                {`${percent}%`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
              onClick={() =>
                patchImage(image.pos, { src: draft.src, alt: draft.alt === '' ? null : draft.alt })
              }
            >
              {m.apply}
            </button>
            <button
              type="button"
              title={m.deleteImage}
              className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
              onClick={() => {
                const node = view.state.doc.nodeAt(image.pos);
                if (node?.type.name !== 'image') return;
                view.dispatch(
                  view.state.tr.delete(image.pos, image.pos + node.nodeSize).scrollIntoView(),
                );
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </>
      ) : (
        <>
          <input
            ref={hrefRef}
            className="w-full text-[13px] py-1 px-1.5 border border-border rounded bg-bg outline-none focus:border-accent"
            value={draft.href}
            placeholder={m.linkUrl}
            onChange={(event) => setDraft((prev) => ({ ...prev, href: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              applyLink();
            }}
          />
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title={m.openLink}
              className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
              onClick={() => {
                const href = draft.href.trim();
                if (href === '') return;
                void fsBridge.openExternalUrl(href);
              }}
            >
              <ExternalLink size={14} />
            </button>
            <button
              type="button"
              title={m.copyLink}
              className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
              onClick={() => {
                const href = draft.href.trim();
                if (href === '') return;
                void navigator.clipboard.writeText(href).then(() => {
                  useAppStore.getState().showToast(m.copied);
                });
              }}
            >
              <Copy size={14} />
            </button>
            {link ? (
              <button
                type="button"
                title={m.removeLink}
                className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
                onClick={() => {
                  view.dispatch(
                    view.state.tr
                      .removeMark(link.from, link.to, markdownSchema.marks.link)
                      .scrollIntoView(),
                  );
                }}
              >
                <Unlink size={14} />
              </button>
            ) : null}
            <button
              type="button"
              className="flex items-center gap-1 py-1 px-1.5 rounded-[5px] text-xs text-muted hover:text-fg hover:bg-hover"
              onClick={applyLink}
            >
              {m.apply}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
