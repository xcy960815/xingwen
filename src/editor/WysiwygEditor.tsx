import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { baseKeymap } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { extractOutlineFromDoc } from '../markdown/outline';
import { parseMarkdown } from '../markdown/parser';
import { serializeMarkdown } from '../markdown/serializer';
import { computeDocumentStats } from '../markdown/stats';
import { useAppStore } from '../store/appStore';
import type { EditorHandle } from '../types';
import { CodeBlockView } from './CodeBlockView';
import { ContextMenu } from './ContextMenu';
import { FloatingPopover } from './FloatingPopover';
import { ImageNodeView } from './ImageNodeView';
import { executeMenuAction, getActiveTableInfo, type ActiveTableInfo } from './commands';
import { buildInputRules } from './inputRules';
import { buildKeymap, createImeGuardPlugin } from './keymap';
import {
  clearFindInView,
  createEditorInteractionPlugin,
  createFindPlugin,
  createFocusModePlugin,
  focusModePluginKey,
  replaceAllInView,
  replaceCurrentInView,
  runFindInView,
  stepFindInView,
} from './plugins';
import { TableToolbar } from './TableToolbar';

function createPlugins(focusMode: boolean): Plugin[] {
  return [
    createImeGuardPlugin(),
    buildInputRules(),
    buildKeymap(),
    keymap(baseKeymap),
    tableEditing(),
    history(),
    dropCursor(),
    gapCursor(),
    createFocusModePlugin(focusMode),
    createFindPlugin(),
    createEditorInteractionPlugin(),
  ];
}

export const WysiwygEditor = forwardRef<
  EditorHandle,
  { paneRef: RefObject<HTMLDivElement | null> }
>(function WysiwygEditor({ paneRef }, ref) {
  const docVersion = useAppStore((state) => state.docVersion);
  const focusMode = useAppStore((state) => state.focusMode);
  const typewriterMode = useAppStore((state) => state.typewriterMode);
  const theme = useAppStore((state) => state.theme);
  const locale = useAppStore((state) => state.locale);
  const filePath = useAppStore((state) => state.filePath);
  const mountRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeRef = useRef(theme);
  const typewriterRef = useRef(typewriterMode);
  const codeViews = useRef(new Set<CodeBlockView>());
  const imageViews = useRef(new Set<ImageNodeView>());
  const skipDocSync = useRef(true);
  const cancelPendingSyncRef = useRef<(() => void) | null>(null);
  const [viewState, setViewState] = useState<EditorView | null>(null);
  const [activeTable, setActiveTable] = useState<ActiveTableInfo | null>(null);
  const [selectionTick, setSelectionTick] = useState(0);
  themeRef.current = theme;
  typewriterRef.current = typewriterMode;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let typewriterFrame = 0;
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    let dirtyDocPending = false;
    const view = new EditorView(mount, {
      state: EditorState.create({
        doc: parseMarkdown(useAppStore.getState().content),
        plugins: createPlugins(useAppStore.getState().focusMode),
      }),
      nodeViews: {
        code_block(node, editorView, getPos) {
          const block = new CodeBlockView(node, editorView, getPos, themeRef.current);
          codeViews.current.add(block);
          const destroy = block.destroy.bind(block);
          block.destroy = () => {
            codeViews.current.delete(block);
            destroy();
          };
          return block;
        },
        image(node) {
          const imageView = new ImageNodeView(node);
          imageViews.current.add(imageView);
          const destroy = imageView.destroy.bind(imageView);
          imageView.destroy = () => {
            imageViews.current.delete(imageView);
            destroy();
          };
          return imageView;
        },
      },
      dispatchTransaction(this: EditorView, tr: Transaction) {
        const nextState = this.state.apply(tr);
        this.updateState(nextState);
        if (!tr.docChanged && !tr.selectionSet) return;
        setSelectionTick((tick) => tick + 1);
        const { from, to } = nextState.selection;
        const selectionText = from === to ? '' : nextState.doc.textBetween(from, to, '\n');
        if (tr.docChanged) {
          useAppStore.getState().markDirty();
          dirtyDocPending = true;
          if (syncTimer !== undefined) clearTimeout(syncTimer);
          syncTimer = setTimeout(flushSync, 150);
        } else {
          useAppStore.getState().updateSelectionStats(selectionText);
        }
        setActiveTable((prev) => {
          const next = getActiveTableInfo(nextState);
          if (prev?.pos === next?.pos && prev?.align === next?.align) return prev;
          return next;
        });
        if (!typewriterRef.current) return;
        const head = nextState.selection.head;
        window.cancelAnimationFrame(typewriterFrame);
        typewriterFrame = window.requestAnimationFrame(() => {
          const pane = paneRef.current;
          if (!pane) return;
          const coords = this.coordsAtPos(head);
          const paneRect = pane.getBoundingClientRect();
          pane.scrollTop += coords.top - paneRect.top - pane.clientHeight / 2;
        });
      },
    });
    const flushSync = () => {
      if (syncTimer !== undefined) {
        clearTimeout(syncTimer);
        syncTimer = undefined;
      }
      if (!dirtyDocPending) return;
      dirtyDocPending = false;
      const { doc, selection } = view.state;
      const selectionText =
        selection.from === selection.to ? '' : doc.textBetween(selection.from, selection.to, '\n');
      const md = serializeMarkdown(doc);
      useAppStore
        .getState()
        .updateDocumentContent(
          md,
          extractOutlineFromDoc(doc),
          computeDocumentStats(md, selectionText),
        );
    };
    cancelPendingSyncRef.current = () => {
      if (syncTimer !== undefined) {
        clearTimeout(syncTimer);
        syncTimer = undefined;
      }
      dirtyDocPending = false;
    };
    useAppStore.getState().registerEditorFlush(flushSync);
    window.addEventListener('beforeunload', flushSync);
    viewRef.current = view;
    setViewState(view);
    setActiveTable(getActiveTableInfo(view.state));
    return () => {
      window.removeEventListener('beforeunload', flushSync);
      flushSync();
      useAppStore.getState().registerEditorFlush(null);
      cancelPendingSyncRef.current = null;
      window.cancelAnimationFrame(typewriterFrame);
      view.destroy();
      viewRef.current = null;
    };
  }, [paneRef]);

  useEffect(() => {
    if (skipDocSync.current) {
      skipDocSync.current = false;
      return;
    }
    const view = viewRef.current;
    if (!view) return;
    cancelPendingSyncRef.current?.();
    const pane = paneRef.current;
    const pending = useAppStore.getState().pendingScrollTop;
    // Reset before shrinking the DOM so macOS WKWebView never strands the viewport past the new content height.
    if (pane && pending !== null && pending < pane.scrollTop) pane.scrollTop = pending;
    view.updateState(
      EditorState.create({
        doc: parseMarkdown(useAppStore.getState().content),
        plugins: createPlugins(useAppStore.getState().focusMode),
      }),
    );
    if (pane) {
      const maxScroll = Math.max(0, pane.scrollHeight - pane.clientHeight);
      if (pending !== null) pane.scrollTop = Math.min(pending, maxScroll);
      else if (pane.scrollTop > maxScroll) pane.scrollTop = maxScroll;
    }
    setActiveTable(null);
    setSelectionTick((tick) => tick + 1);
  }, [docVersion, paneRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || focusModePluginKey.getState(view.state) === focusMode) return;
    view.dispatch(view.state.tr.setMeta(focusModePluginKey, focusMode));
  }, [focusMode]);

  useEffect(() => {
    for (const block of codeViews.current) block.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    for (const block of codeViews.current)
      block.setPlaceholder(getMessages(locale).codeLanguagePlaceholder);
  }, [locale]);

  useEffect(() => {
    for (const image of imageViews.current) image.refreshSrc(filePath);
  }, [filePath]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let frame = 0;
    let current: string | null | undefined;
    const sync = () => {
      frame = 0;
      const paneRect = pane.getBoundingClientRect();
      const nodes = pane.querySelectorAll(
        '#write h1, #write h2, #write h3, #write h4, #write h5, #write h6',
      );
      let index = -1;
      let ordinal = 0;
      for (const node of nodes) {
        if (node.getBoundingClientRect().top <= paneRect.top + 60) index = ordinal;
        ordinal += 1;
      }
      if (index < 0 && nodes.length > 0) index = 0;
      const id = index < 0 ? null : (useAppStore.getState().outline[index]?.id ?? null);
      if (id === current) return;
      current = id;
      useAppStore.getState().setActiveHeadingId(id);
    };
    const onScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(sync);
    };
    pane.addEventListener('scroll', onScroll);
    sync();
    return () => {
      pane.removeEventListener('scroll', onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, [paneRef, docVersion]);

  useImperativeHandle(
    ref,
    (): EditorHandle => ({
      runCommand(action) {
        const view = viewRef.current;
        return view ? executeMenuAction(view, action) : false;
      },
      scrollToHeading(heading) {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc;
        let pos: number | null =
          heading.pos > 0 && heading.pos <= doc.content.size ? heading.pos : null;
        if (pos === null) {
          const ordinal = useAppStore
            .getState()
            .outline.findIndex((item) => item.id === heading.id);
          let seen = 0;
          doc.descendants((node, nodePos) => {
            if (node.type.name !== 'heading') return;
            if (seen === ordinal) pos = nodePos;
            seen += 1;
          });
        }
        if (pos === null) return;
        view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(pos))));
        const dom = view.nodeDOM(pos);
        if (dom instanceof HTMLElement) dom.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      find(options) {
        const view = viewRef.current;
        return view ? runFindInView(view, options) : { current: 0, total: 0 };
      },
      findNext() {
        const view = viewRef.current;
        return view ? stepFindInView(view, 1) : { current: 0, total: 0 };
      },
      findPrev() {
        const view = viewRef.current;
        return view ? stepFindInView(view, -1) : { current: 0, total: 0 };
      },
      replaceCurrent(replacement) {
        const view = viewRef.current;
        return view ? replaceCurrentInView(view, replacement) : { current: 0, total: 0 };
      },
      replaceAll(replacement) {
        const view = viewRef.current;
        return view ? replaceAllInView(view, replacement) : 0;
      },
      clearFind() {
        const view = viewRef.current;
        if (view) clearFindInView(view);
      },
      focus() {
        viewRef.current?.focus();
      },
    }),
    [],
  );

  const writeClass = [focusMode ? 'ty-focus-mode' : '', typewriterMode ? 'ty-typewriter-mode' : '']
    .filter((name) => name !== '')
    .join(' ');

  return (
    <>
      <div id="write" ref={mountRef} className={writeClass === '' ? undefined : writeClass} />
      <TableToolbar view={viewState} tableInfo={activeTable} />
      <FloatingPopover view={viewState} paneRef={paneRef} selectionTick={selectionTick} />
      <ContextMenu view={viewState} />
    </>
  );
});
