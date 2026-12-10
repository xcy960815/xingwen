import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { sql } from '@codemirror/lang-sql';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { defaultKeymap } from '@codemirror/commands';
import { redo, undo } from 'prosemirror-history';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { drawSelection, EditorView as CmView, keymap } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';
import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { Selection, TextSelection } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { markdownSchema } from '../markdown/schema';
import { useAppStore } from '../store/appStore';
import type { ThemeName } from '../types';

function languageSupport(language: string): Extension {
  switch (language.toLowerCase()) {
    case 'js':
    case 'javascript':
    case 'jsx':
    case 'ts':
    case 'typescript':
    case 'tsx':
      return javascript();
    case 'py':
    case 'python':
      return python();
    case 'rs':
    case 'rust':
      return rust();
    case 'json':
      return json();
    case 'css':
      return css();
    case 'html':
      return html();
    case 'md':
    case 'markdown':
      return markdown();
    case 'sql':
      return sql();
    default:
      return [];
  }
}

function themeExtension(theme: ThemeName): Extension {
  return theme === 'night' ? oneDark : [];
}

export class CodeBlockView implements NodeView {
  readonly dom: HTMLElement;
  private readonly cm: CmView;
  private readonly langInput: HTMLInputElement;
  private readonly langCompartment = new Compartment();
  private readonly themeCompartment = new Compartment();
  private node: ProseMirrorNode;
  private language: string;
  private updating = false;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    initialTheme: ThemeName,
  ) {
    this.node = node;
    this.language = String(node.attrs.language ?? '');
    this.dom = document.createElement('div');
    this.dom.className = 'ty-code-block';
    this.langInput = document.createElement('input');
    this.langInput.className = 'ty-code-lang-input';
    this.langInput.placeholder = getMessages(useAppStore.getState().locale).codeLanguagePlaceholder;
    this.langInput.value = this.language;
    this.langInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      this.commitLanguage();
      this.cm.focus();
    });
    this.langInput.addEventListener('blur', () => {
      this.commitLanguage();
    });
    this.cm = new CmView({
      parent: this.dom,
      state: EditorState.create({
        doc: node.textContent,
        extensions: [
          Prec.high(
            keymap.of([
              { key: 'ArrowUp', run: () => this.leave(-1) },
              { key: 'ArrowDown', run: () => this.leave(1) },
              { key: 'Backspace', run: () => this.breakOut() },
              { key: 'Mod-Enter', run: () => this.exitBelow() },
              { key: 'Mod-z', run: () => this.runHistory(false) },
              { key: 'Mod-Shift-z', run: () => this.runHistory(true) },
            ]),
          ),
          keymap.of(defaultKeymap),
          drawSelection(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          this.langCompartment.of(languageSupport(this.language)),
          this.themeCompartment.of(themeExtension(initialTheme)),
          CmView.updateListener.of((update) => {
            if (!update.docChanged || this.updating) return;
            this.syncFromCodeMirror();
          }),
        ],
      }),
    });
    this.dom.append(this.langInput);
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    const language = String(node.attrs.language ?? '');
    const effects = [];
    if (language !== this.language) {
      this.language = language;
      if (document.activeElement !== this.langInput) this.langInput.value = language;
      effects.push(this.langCompartment.reconfigure(languageSupport(language)));
    }
    const text = node.textContent;
    const changes =
      text === this.cm.state.doc.toString()
        ? undefined
        : { from: 0, to: this.cm.state.doc.length, insert: text };
    if (effects.length === 0 && !changes) return true;
    this.updating = true;
    this.cm.dispatch({ changes, effects });
    this.updating = false;
    return true;
  }

  setSelection(anchor: number, head: number): void {
    const limit = this.cm.state.doc.length;
    const clamp = (offset: number) => Math.min(limit, Math.max(0, offset));
    this.cm.focus();
    this.cm.dispatch({ selection: { anchor: clamp(anchor), head: clamp(head) } });
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
    this.cm.focus();
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    return (
      target instanceof globalThis.Node &&
      (this.cm.dom.contains(target) || this.langInput.contains(target))
    );
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.cm.destroy();
  }

  setTheme(theme: ThemeName): void {
    this.cm.dispatch({ effects: this.themeCompartment.reconfigure(themeExtension(theme)) });
  }

  setPlaceholder(text: string): void {
    this.langInput.placeholder = text;
  }

  private commitLanguage(): void {
    const pos = this.getPos();
    if (pos === undefined) return;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current) return;
    const language = this.langInput.value.trim();
    if (language === String(current.attrs.language ?? '')) return;
    this.view.dispatch(
      this.view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, language }),
    );
  }

  private syncFromCodeMirror(): void {
    const pos = this.getPos();
    if (pos === undefined) return;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current) return;
    const text = this.cm.state.doc.toString();
    if (text === current.textContent) return;
    this.updating = true;
    this.view.dispatch(this.view.state.tr.insertText(text, pos + 1, pos + current.nodeSize - 1));
    this.updating = false;
  }

  private leave(direction: -1 | 1): boolean {
    const head = this.cm.state.selection.main.head;
    const doc = this.cm.state.doc;
    if (direction < 0 ? doc.lineAt(head).from !== 0 : doc.lineAt(head).to !== doc.length)
      return false;
    const pos = this.getPos();
    if (pos === undefined) return true;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current) return true;
    if (direction < 0) {
      const selection = Selection.near(this.view.state.doc.resolve(pos), -1);
      this.view.dispatch(this.view.state.tr.setSelection(selection).scrollIntoView());
      this.view.focus();
      return true;
    }
    const after = pos + current.nodeSize;
    if (after < this.view.state.doc.content.size) {
      const selection = Selection.near(this.view.state.doc.resolve(after), 1);
      if (selection.from >= after) {
        this.view.dispatch(this.view.state.tr.setSelection(selection).scrollIntoView());
        this.view.focus();
        return true;
      }
    }
    this.insertParagraphAfter(pos, current.nodeSize);
    return true;
  }

  private exitBelow(): boolean {
    const pos = this.getPos();
    if (pos === undefined) return true;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current) return true;
    this.insertParagraphAfter(pos, current.nodeSize);
    return true;
  }

  private breakOut(): boolean {
    if (this.cm.state.doc.length > 0) return false;
    const pos = this.getPos();
    if (pos === undefined) return true;
    const current = this.view.state.doc.nodeAt(pos);
    const paragraph = markdownSchema.nodes.paragraph;
    if (!current) return true;
    const tr = this.view.state.tr.replaceWith(pos, pos + current.nodeSize, paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
    return true;
  }

  private insertParagraphAfter(pos: number, nodeSize: number): void {
    const paragraph = markdownSchema.nodes.paragraph;
    const at = pos + nodeSize;
    const tr = this.view.state.tr.insert(at, paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  private runHistory(redoStep: boolean): boolean {
    const command = redoStep ? redo : undo;
    command(this.view.state, this.view.dispatch);
    return true;
  }
}
