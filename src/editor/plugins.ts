import { DOMParser as PMDOMParser, Slice, type Node } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { parseMarkdown } from '../markdown/parser';
import { cleanPastedHtml, looksLikeMarkdown } from '../markdown/paste';
import { markdownSchema } from '../markdown/schema';
import { fsBridge } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import type { FindOptions, FindStatus } from '../types';

export const focusModePluginKey = new PluginKey<boolean>('focusMode');

export function createFocusModePlugin(initialEnabled = false): Plugin {
  return new Plugin<boolean>({
    key: focusModePluginKey,
    state: {
      init: () => initialEnabled,
      apply(tr, value) {
        const meta: unknown = tr.getMeta(focusModePluginKey);
        return typeof meta === 'boolean' ? meta : value;
      },
    },
    props: {
      decorations(state) {
        if (!focusModePluginKey.getState(state)) return null;
        const $from = state.selection.$from;
        const active = $from.depth > 0 ? $from.before(1) : $from.pos;
        const decorations: Decoration[] = [];
        state.doc.forEach((node, offset) => {
          if (offset === active) return;
          decorations.push(
            Decoration.node(offset, offset + node.nodeSize, { class: 'ty-focus-dim' }),
          );
        });
        return decorations.length === 0 ? null : DecorationSet.create(state.doc, decorations);
      },
    },
  });
}

export interface FindPluginState {
  options: FindOptions | null;
  matches: Array<{ from: number; to: number }>;
  activeIndex: number;
}

export const findPluginKey = new PluginKey<FindPluginState>('findReplace');

export function compileFind(options: FindOptions): RegExp | null {
  if (!options.query) return null;
  const source = options.useRegex
    ? options.query
    : options.query.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const body = options.wholeWord ? `\\b(?:${source})\\b` : source;
  try {
    return new RegExp(body, options.caseSensitive ? 'g' : 'gi');
  } catch {
    return null;
  }
}

function findMatches(doc: Node, options: FindOptions): Array<{ from: number; to: number }> {
  const pattern = compileFind(options);
  if (!pattern) return [];
  const matches: Array<{ from: number; to: number }> = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const text = node.textBetween(0, node.content.size, '', '\ufffc');
    pattern.lastIndex = 0;
    let found = pattern.exec(text);
    while (found) {
      if (found[0].length === 0) pattern.lastIndex = found.index + 1;
      else
        matches.push({ from: pos + 1 + found.index, to: pos + 1 + found.index + found[0].length });
      found = pattern.exec(text);
    }
    return false;
  });
  return matches;
}

export function findStatus(pluginState: {
  matches: readonly unknown[];
  activeIndex: number;
}): FindStatus {
  return {
    current: pluginState.matches.length === 0 ? 0 : pluginState.activeIndex + 1,
    total: pluginState.matches.length,
  };
}

function scrollMatchIntoView(view: EditorView): void {
  view.dom
    .querySelector('.ty-find-match-active')
    ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function revealFind(view: EditorView, pluginState: FindPluginState): void {
  const match = pluginState.matches[pluginState.activeIndex];
  const tr = view.state.tr.setMeta(findPluginKey, pluginState);
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
  view.dispatch(tr);
  if (match) scrollMatchIntoView(view);
}

export function createFindPlugin(): Plugin {
  return new Plugin<FindPluginState>({
    key: findPluginKey,
    state: {
      init: (): FindPluginState => ({ options: null, matches: [], activeIndex: 0 }),
      apply(tr, prev) {
        const meta: FindPluginState | undefined = tr.getMeta(findPluginKey);
        if (meta !== undefined) return meta;
        if (!tr.docChanged || !prev.options) return prev;
        const matches = findMatches(tr.doc, prev.options);
        return {
          options: prev.options,
          matches,
          activeIndex: matches.length === 0 ? 0 : Math.min(prev.activeIndex, matches.length - 1),
        };
      },
    },
    props: {
      decorations(state) {
        const pluginState = findPluginKey.getState(state);
        if (!pluginState || pluginState.matches.length === 0) return null;
        return DecorationSet.create(
          state.doc,
          pluginState.matches.map((match, index) =>
            Decoration.inline(match.from, match.to, {
              class:
                index === pluginState.activeIndex
                  ? 'ty-find-match ty-find-match-active'
                  : 'ty-find-match',
            }),
          ),
        );
      },
    },
  });
}

export function runFindInView(view: EditorView, options: FindOptions): FindStatus {
  const next: FindPluginState = {
    options,
    matches: findMatches(view.state.doc, options),
    activeIndex: 0,
  };
  revealFind(view, next);
  return findStatus(next);
}

export function stepFindInView(view: EditorView, delta: 1 | -1): FindStatus {
  const prev = findPluginKey.getState(view.state);
  if (!prev || prev.matches.length === 0) return { current: 0, total: 0 };
  const next: FindPluginState = {
    ...prev,
    activeIndex: (prev.activeIndex + delta + prev.matches.length) % prev.matches.length,
  };
  revealFind(view, next);
  return findStatus(next);
}

export function replaceCurrentInView(view: EditorView, replacement: string): FindStatus {
  const prev = findPluginKey.getState(view.state);
  if (!prev?.options || prev.matches.length === 0) return { current: 0, total: 0 };
  const current = prev.matches[prev.activeIndex];
  if (!current) return findStatus(prev);
  const tr = view.state.tr.insertText(replacement, current.from, current.to);
  const matches = findMatches(tr.doc, prev.options);
  const next: FindPluginState = {
    options: prev.options,
    matches,
    activeIndex: matches.length === 0 ? 0 : Math.min(prev.activeIndex, matches.length - 1),
  };
  const active = next.matches[next.activeIndex];
  if (active) tr.setSelection(TextSelection.create(tr.doc, active.from, active.to));
  tr.setMeta(findPluginKey, next);
  view.dispatch(tr);
  if (active) scrollMatchIntoView(view);
  return findStatus(next);
}

export function replaceAllInView(view: EditorView, replacement: string): number {
  const prev = findPluginKey.getState(view.state);
  if (!prev || prev.matches.length === 0) return 0;
  const tr = view.state.tr;
  for (let index = prev.matches.length - 1; index >= 0; index -= 1) {
    const match = prev.matches[index];
    if (!match) continue;
    tr.insertText(replacement, match.from, match.to);
  }
  const matches = prev.options ? findMatches(tr.doc, prev.options) : [];
  tr.setMeta(findPluginKey, { options: prev.options, matches, activeIndex: 0 });
  view.dispatch(tr);
  return prev.matches.length;
}

export function clearFindInView(view: EditorView): void {
  view.dispatch(
    view.state.tr.setMeta(findPluginKey, { options: null, matches: [], activeIndex: 0 }),
  );
}

function taskItemElement(event: Event): HTMLLIElement | null {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return null;
  const item = target.parentElement;
  return item instanceof HTMLLIElement && item.dataset.taskItem === 'true' ? item : null;
}

function toggleTaskCheckbox(view: EditorView, item: HTMLLIElement): void {
  const taskItem = markdownSchema.nodes.task_item;
  const pos = view.posAtDOM(item, 0);
  const $pos = view.state.doc.resolve(pos);
  let node = $pos.nodeAfter;
  let nodePos = pos;
  if (node?.type !== taskItem) {
    node = null;
    for (let depth = $pos.depth; depth > 0; depth -= 1) {
      if ($pos.node(depth).type !== taskItem) continue;
      node = $pos.node(depth);
      nodePos = $pos.before(depth);
      break;
    }
  }
  if (!node || node.type !== taskItem) return;
  view.dispatch(
    view.state.tr.setNodeMarkup(nodePos, undefined, {
      ...node.attrs,
      checked: !node.attrs.checked,
    }),
  );
}

function insertImageFiles(view: EditorView, files: File[], dropPos?: number): void {
  void (async () => {
    const { filePath, preferences, locale, showToast } = useAppStore.getState();
    const options = {
      docPath: filePath,
      action: preferences.imageInsertAction,
      customFolder: preferences.imageCustomFolder,
      useRelativePath: preferences.imageUseRelativePath,
      addDotSlash: preferences.imageAddDotSlash,
    };
    let pos = dropPos;
    try {
      for (const file of files) {
        const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const name = file.name || `image.${ext}`;
        const src = await fsBridge.saveImageAsset(
          options,
          name,
          new Uint8Array(await file.arrayBuffer()),
        );
        const image = markdownSchema.nodes.image.create({ src });
        if (pos === undefined) {
          view.dispatch(view.state.tr.replaceSelectionWith(image).scrollIntoView());
        } else {
          view.dispatch(view.state.tr.insert(pos, image).scrollIntoView());
          pos += image.nodeSize;
        }
      }
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : String(error);
      showToast(
        raw === 'Please save the document first.' ? getMessages(locale).imageSaveDocFirst : raw,
      );
    }
  })();
}

let nextPastePlain = false;

function insertClipboardText(
  view: EditorView,
  plain: string,
  html: string,
  forcePlain: boolean,
): void {
  const hasHtml = /<[a-z!/]/i.test(html);
  if (!forcePlain && plain !== '' && !hasHtml && looksLikeMarkdown(plain)) {
    const parsed = parseMarkdown(plain);
    const only = parsed.childCount === 1 ? parsed.firstChild : null;
    const content = only !== null && only.type.name === 'paragraph' ? only.content : parsed.content;
    view.dispatch(view.state.tr.replaceSelection(new Slice(content, 0, 0)).scrollIntoView());
    return;
  }
  if (!forcePlain && hasHtml) {
    const body = new DOMParser().parseFromString(cleanPastedHtml(html), 'text/html').body;
    const slice = PMDOMParser.fromSchema(markdownSchema).parseSlice(body);
    view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
    return;
  }
  if (plain === '') return;
  view.dispatch(view.state.tr.insertText(plain).scrollIntoView());
}

async function readClipboard(forcePlain: boolean): Promise<{ plain: string; html: string }> {
  if (forcePlain) return { plain: await navigator.clipboard.readText(), html: '' };
  try {
    const items = await navigator.clipboard.read();
    let plain = '';
    let html = '';
    for (const item of items) {
      if (item.types.includes('text/plain')) {
        plain = await (await item.getType('text/plain')).text();
      }
      if (item.types.includes('text/html')) {
        html = await (await item.getType('text/html')).text();
      }
    }
    return { plain, html };
  } catch {
    return { plain: await navigator.clipboard.readText(), html: '' };
  }
}

export function createEditorInteractionPlugin(): Plugin {
  return new Plugin({
    view(editorView) {
      const onPaste = (event: Event) => {
        const forcePlain = event.type === 'ty-paste-plain';
        void readClipboard(forcePlain).then(({ plain, html }) => {
          insertClipboardText(editorView, plain, html, forcePlain);
          editorView.focus();
        });
      };
      editorView.dom.addEventListener('ty-paste-plain', onPaste);
      editorView.dom.addEventListener('ty-paste', onPaste);
      return {
        destroy() {
          editorView.dom.removeEventListener('ty-paste-plain', onPaste);
          editorView.dom.removeEventListener('ty-paste', onPaste);
        },
      };
    },
    props: {
      transformPastedHTML: cleanPastedHtml,
      handleKeyDown(_view, event) {
        if (event.key.toLowerCase() === 'v' && (event.metaKey || event.ctrlKey) && event.shiftKey) {
          nextPastePlain = true;
        }
        return false;
      },
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (data?.items) {
          const files: File[] = [];
          for (const item of data.items) {
            if (!item.type.startsWith('image/')) continue;
            const file = item.getAsFile();
            if (file) files.push(file);
          }
          if (files.length > 0) {
            nextPastePlain = false;
            event.preventDefault();
            insertImageFiles(view, files);
            return true;
          }
        }
        const plain = data?.getData('text/plain') ?? '';
        if (nextPastePlain) {
          nextPastePlain = false;
          event.preventDefault();
          insertClipboardText(view, plain, '', true);
          return true;
        }
        const html = data?.getData('text/html') ?? '';
        if (plain !== '' && !/<[a-z!/]/i.test(html) && looksLikeMarkdown(plain)) {
          event.preventDefault();
          insertClipboardText(view, plain, '', false);
          return true;
        }
        return false;
      },
      handleDrop(view, event) {
        const dropped = event.dataTransfer?.files;
        if (!dropped || dropped.length === 0) return false;
        const files = [...dropped].filter((file) => file.type.startsWith('image/'));
        if (files.length === 0) return false;
        event.preventDefault();
        const pos =
          view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ??
          view.state.selection.from;
        insertImageFiles(view, files, pos);
        return true;
      },
      handleDOMEvents: {
        mousedown(_view, event) {
          if (!taskItemElement(event)) return false;
          event.preventDefault();
          return true;
        },
        click(view, event) {
          const item = taskItemElement(event);
          if (item) {
            event.preventDefault();
            toggleTaskCheckbox(view, item);
            return true;
          }
          if (!event.metaKey && !event.ctrlKey) return false;
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const href = target.closest('a[href]')?.getAttribute('href');
          if (!href) return false;
          event.preventDefault();
          void fsBridge.openExternalUrl(href);
          return true;
        },
      },
    },
  });
}
