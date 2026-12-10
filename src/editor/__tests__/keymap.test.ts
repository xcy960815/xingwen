import { baseKeymap } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../markdown/parser';
import { buildKeymap, createImeGuardPlugin } from '../keymap';

function createTestView(): { view: EditorView; destroy: () => void } {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const doc = parseMarkdown('hello');
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, doc.content.size - 1),
    plugins: [createImeGuardPlugin(), buildKeymap(), keymap(baseKeymap)],
  });
  const view = new EditorView(mount, { state });
  return {
    view,
    destroy: () => {
      view.destroy();
      mount.remove();
    },
  };
}

function dispatchKey(
  view: EditorView,
  key: string,
  options: { keyCode: number; isComposing?: boolean },
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    keyCode: options.keyCode,
    isComposing: options.isComposing ?? false,
    bubbles: true,
    cancelable: true,
  });
  view.dom.dispatchEvent(event);
  return event;
}

describe('createImeGuardPlugin', () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  it('ignores Enter keydown emitted immediately after compositionend (macOS WKWebView keyCode 229)', () => {
    const testView = createTestView();
    cleanup = testView.destroy;

    testView.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    testView.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    const event = dispatchKey(testView.view, 'Enter', { keyCode: 229, isComposing: false });

    expect(event.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(1);
  });

  it('ignores Enter keydown emitted immediately after compositionend even with keyCode 13, and allows a second Enter', () => {
    const testView = createTestView();
    cleanup = testView.destroy;

    testView.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    testView.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    const first = dispatchKey(testView.view, 'Enter', { keyCode: 13 });

    expect(first.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(1);

    const second = dispatchKey(testView.view, 'Enter', { keyCode: 13 });
    expect(second.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(2);
  });

  it('allows Enter after compositionend was followed by another key (e.g. Space candidate selection)', () => {
    const testView = createTestView();
    cleanup = testView.destroy;

    testView.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    testView.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    dispatchKey(testView.view, ' ', { keyCode: 32 });
    dispatchKey(testView.view, 'Enter', { keyCode: 13 });

    expect(testView.view.state.doc.childCount).toBe(2);
  });

  it('ignores Enter with keyCode 229 or isComposing true even without compositionend', () => {
    const testView = createTestView();
    cleanup = testView.destroy;

    const first = dispatchKey(testView.view, 'Enter', { keyCode: 229 });
    expect(first.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(1);

    const second = dispatchKey(testView.view, 'Enter', { keyCode: 13, isComposing: true });
    expect(second.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(1);
  });

  it('splits paragraph on normal Enter outside composition', () => {
    const testView = createTestView();
    cleanup = testView.destroy;

    const event = dispatchKey(testView.view, 'Enter', { keyCode: 13 });
    expect(event.defaultPrevented).toBe(true);
    expect(testView.view.state.doc.childCount).toBe(2);
  });
});
