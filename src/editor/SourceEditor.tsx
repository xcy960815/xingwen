import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, StateEffect, StateField } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { Decoration, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { extractOutlineFromMarkdown } from '../markdown/outline';
import { computeDocumentStats } from '../markdown/stats';
import { useAppStore } from '../store/appStore';
import type { EditorHandle, FindOptions, FindStatus, MenuAction } from '../types';
import { compileFind, findStatus } from './plugins';

interface SourceFind {
  options: FindOptions | null;
  matches: { from: number; to: number }[];
  activeIndex: number;
}

const setFind = StateEffect.define<SourceFind>();

function sourceMatches(text: string, options: FindOptions): { from: number; to: number }[] {
  const pattern = compileFind(options);
  if (!pattern) return [];
  const matches: { from: number; to: number }[] = [];
  let found = pattern.exec(text);
  while (found) {
    if (found[0].length === 0) pattern.lastIndex = found.index + 1;
    else matches.push({ from: found.index, to: found.index + found[0].length });
    found = pattern.exec(text);
  }
  return matches;
}

const findField = StateField.define<SourceFind>({
  create: () => ({ options: null, matches: [], activeIndex: 0 }),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFind)) return effect.value;
    }
    if (!tr.docChanged || !value.options) return value;
    const matches = sourceMatches(tr.newDoc.toString(), value.options);
    return {
      options: value.options,
      matches,
      activeIndex: matches.length === 0 ? 0 : Math.min(value.activeIndex, matches.length - 1),
    };
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value) => {
      if (value.matches.length === 0) return Decoration.none;
      return Decoration.set(
        value.matches.map((match, index) =>
          Decoration.mark({
            class:
              index === value.activeIndex ? 'ty-find-match ty-find-match-active' : 'ty-find-match',
          }).range(match.from, match.to),
        ),
      );
    }),
});

function revealFind(view: EditorView, next: SourceFind): FindStatus {
  const match = next.matches[next.activeIndex];
  view.dispatch({
    effects: match
      ? [setFind.of(next), EditorView.scrollIntoView(match.from, { y: 'center' })]
      : setFind.of(next),
    selection: match ? { anchor: match.from, head: match.to } : undefined,
  });
  return findStatus(next);
}

function runSourceFind(view: EditorView, options: FindOptions): FindStatus {
  return revealFind(view, {
    options,
    matches: sourceMatches(view.state.doc.toString(), options),
    activeIndex: 0,
  });
}

function stepSourceFind(view: EditorView, delta: 1 | -1): FindStatus {
  const prev = view.state.field(findField);
  if (prev.matches.length === 0) return { current: 0, total: 0 };
  return revealFind(view, {
    ...prev,
    activeIndex: (prev.activeIndex + delta + prev.matches.length) % prev.matches.length,
  });
}

function replaceSourceCurrent(view: EditorView, replacement: string): FindStatus {
  const prev = view.state.field(findField);
  const current = prev.matches[prev.activeIndex];
  if (!prev.options || !current) return findStatus(prev);
  const nextText =
    view.state.doc.sliceString(0, current.from) +
    replacement +
    view.state.doc.sliceString(current.to);
  const matches = sourceMatches(nextText, prev.options);
  const activeIndex = matches.length === 0 ? 0 : Math.min(prev.activeIndex, matches.length - 1);
  const next: SourceFind = { options: prev.options, matches, activeIndex };
  const active = matches[activeIndex];
  view.dispatch({
    changes: { from: current.from, to: current.to, insert: replacement },
    effects: active
      ? [setFind.of(next), EditorView.scrollIntoView(active.from, { y: 'center' })]
      : setFind.of(next),
    selection: active ? { anchor: active.from, head: active.to } : undefined,
  });
  return findStatus(next);
}

function replaceSourceAll(view: EditorView, replacement: string): number {
  const prev = view.state.field(findField);
  if (!prev.options || prev.matches.length === 0) return 0;
  let text = view.state.doc.toString();
  const changes: { from: number; to: number; insert: string }[] = [];
  for (let index = prev.matches.length - 1; index >= 0; index -= 1) {
    const match = prev.matches[index]!;
    changes.push({ from: match.from, to: match.to, insert: replacement });
    text = text.slice(0, match.from) + replacement + text.slice(match.to);
  }
  view.dispatch({
    changes,
    effects: setFind.of({
      options: prev.options,
      matches: sourceMatches(text, prev.options),
      activeIndex: 0,
    }),
  });
  return prev.matches.length;
}

function clearSourceFind(view: EditorView): void {
  view.dispatch({ effects: setFind.of({ options: null, matches: [], activeIndex: 0 }) });
}

function toggleWrap(view: EditorView, open: string, close: string): boolean {
  const doc = view.state.doc;
  const { from, to } = view.state.selection.main;
  const selected = doc.sliceString(from, to);
  const around =
    from >= open.length &&
    to + close.length <= doc.length &&
    doc.sliceString(from - open.length, from) === open &&
    doc.sliceString(to, to + close.length) === close &&
    (open !== '*' ||
      ((from === open.length ||
        doc.sliceString(from - open.length - 1, from - open.length) !== '*') &&
        doc.sliceString(to + close.length, to + close.length + 1) !== '*'));
  if (around) {
    view.dispatch({
      changes: { from: from - open.length, to: to + close.length, insert: selected },
      selection: { anchor: from - open.length, head: from - open.length + selected.length },
    });
    return true;
  }
  if (
    selected.startsWith(open) &&
    selected.endsWith(close) &&
    selected.length >= open.length + close.length &&
    (open !== '*' || !(selected.startsWith('**') && selected.endsWith('**')))
  ) {
    const inner = selected.slice(open.length, selected.length - close.length);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length },
    });
    return true;
  }
  view.dispatch({
    changes: { from, to, insert: open + selected + close },
    selection: { anchor: from + open.length, head: to + open.length },
  });
  return true;
}

function toggleHeading(view: EditorView, level: 1 | 2 | 3 | 4 | 5 | 6): boolean {
  const doc = view.state.doc;
  const { from, to } = view.state.selection.main;
  const start = doc.lineAt(from);
  const end = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to);
  const changes: { from: number; to?: number; insert: string }[] = [];
  for (let number = start.number; number <= end.number; number += 1) {
    const line = doc.line(number);
    const match = /^(#{1,6})(\s+)/.exec(line.text);
    if (match) {
      changes.push({
        from: line.from,
        to: line.from + match[1]!.length + match[2]!.length,
        insert: match[1]!.length === level ? '' : `${'#'.repeat(level)} `,
      });
    } else {
      changes.push({ from: line.from, insert: `${'#'.repeat(level)} ` });
    }
  }
  view.dispatch({ changes });
  return true;
}

function runSourceCommand(view: EditorView, action: MenuAction): boolean {
  switch (action) {
    case 'edit:undo':
      return undo(view);
    case 'edit:redo':
      return redo(view);
    case 'fmt:strong':
      return toggleWrap(view, '**', '**');
    case 'fmt:em':
      return toggleWrap(view, '*', '*');
    case 'fmt:code':
      return toggleWrap(view, '`', '`');
    case 'fmt:strike':
      return toggleWrap(view, '~~', '~~');
    case 'fmt:highlight':
      return toggleWrap(view, '==', '==');
    case 'fmt:underline':
      return toggleWrap(view, '<u>', '</u>');
    case 'para:h1':
      return toggleHeading(view, 1);
    case 'para:h2':
      return toggleHeading(view, 2);
    case 'para:h3':
      return toggleHeading(view, 3);
    case 'para:h4':
      return toggleHeading(view, 4);
    case 'para:h5':
      return toggleHeading(view, 5);
    case 'para:h6':
      return toggleHeading(view, 6);
    default:
      return false;
  }
}

export const SourceEditor = forwardRef<EditorHandle>(function SourceEditor(_props, ref) {
  const docVersion = useAppStore((state) => state.docVersion);
  const theme = useAppStore((state) => state.theme);
  const mountRef = useRef<HTMLDivElement>(null);
  const cmRef = useRef<EditorView | null>(null);
  const updating = useRef(false);
  const themeCompartment = useRef(new Compartment());
  const skipDocSync = useRef(true);
  const cancelPendingSyncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    let dirtyDocPending = false;
    const cm = new EditorView({
      parent: mount,
      doc: useAppStore.getState().content,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        themeCompartment.current.of(useAppStore.getState().theme === 'night' ? oneDark : []),
        findField,
        EditorView.updateListener.of((update) => {
          if (updating.current) return;
          const store = useAppStore.getState();
          if (update.docChanged) {
            store.markDirty();
            dirtyDocPending = true;
            if (syncTimer !== undefined) clearTimeout(syncTimer);
            syncTimer = setTimeout(flushSync, 150);
          } else if (update.selectionSet) {
            const sel = update.state.selection.main;
            store.updateSelectionStats(
              sel.empty ? '' : update.state.doc.sliceString(sel.from, sel.to),
            );
          }
        }),
      ],
    });
    const flushSync = () => {
      if (syncTimer !== undefined) {
        clearTimeout(syncTimer);
        syncTimer = undefined;
      }
      if (!dirtyDocPending) return;
      dirtyDocPending = false;
      const text = cm.state.doc.toString();
      const sel = cm.state.selection.main;
      const selectionText = sel.empty ? '' : cm.state.doc.sliceString(sel.from, sel.to);
      useAppStore
        .getState()
        .updateDocumentContent(
          text,
          extractOutlineFromMarkdown(text),
          computeDocumentStats(text, selectionText),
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
    cmRef.current = cm;
    return () => {
      window.removeEventListener('beforeunload', flushSync);
      flushSync();
      useAppStore.getState().registerEditorFlush(null);
      cancelPendingSyncRef.current = null;
      cm.destroy();
      cmRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (skipDocSync.current) {
      skipDocSync.current = false;
      return;
    }
    cancelPendingSyncRef.current?.();
    const cm = cmRef.current;
    if (!cm) return;
    const content = useAppStore.getState().content;
    if (content === cm.state.doc.toString()) return;
    updating.current = true;
    cm.dispatch({
      changes: { from: 0, to: cm.state.doc.length, insert: content },
      selection: { anchor: 0 },
      scrollIntoView: true,
    });
    updating.current = false;
  }, [docVersion]);

  useEffect(() => {
    const cm = cmRef.current;
    if (!cm) return;
    cm.dispatch({
      effects: themeCompartment.current.reconfigure(theme === 'night' ? oneDark : []),
    });
  }, [theme]);

  useImperativeHandle(
    ref,
    () => ({
      runCommand(action) {
        const cm = cmRef.current;
        return cm ? runSourceCommand(cm, action) : false;
      },
      scrollToHeading(heading) {
        const cm = cmRef.current;
        if (!cm) return;
        const line = cm.state.doc.line(Math.min(cm.state.doc.lines, Math.max(1, heading.line)));
        cm.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: 'start' }),
        });
      },
      find(options) {
        const cm = cmRef.current;
        return cm ? runSourceFind(cm, options) : { current: 0, total: 0 };
      },
      findNext() {
        const cm = cmRef.current;
        return cm ? stepSourceFind(cm, 1) : { current: 0, total: 0 };
      },
      findPrev() {
        const cm = cmRef.current;
        return cm ? stepSourceFind(cm, -1) : { current: 0, total: 0 };
      },
      replaceCurrent(replacement) {
        const cm = cmRef.current;
        return cm ? replaceSourceCurrent(cm, replacement) : { current: 0, total: 0 };
      },
      replaceAll(replacement) {
        const cm = cmRef.current;
        return cm ? replaceSourceAll(cm, replacement) : 0;
      },
      clearFind() {
        const cm = cmRef.current;
        if (cm) clearSourceFind(cm);
      },
      focus() {
        cmRef.current?.focus();
      },
    }),
    [],
  );

  return <div id="typora-source" ref={mountRef} />;
});
