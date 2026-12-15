import {
  chainCommands,
  createParagraphNear,
  liftEmptyBlock,
  newlineInCode,
  splitBlock,
} from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import { Plugin } from 'prosemirror-state';
import { addRowAfter, deleteRow, goToNextCell } from 'prosemirror-tables';
import { markdownSchema } from '../markdown/schema';
import { editorCommands } from './commands';

const POST_COMPOSITION_ENTER_MS = 100;

export function createImeGuardPlugin(): Plugin {
  let composing = false;
  let pendingPostCompositionKey = false;
  let compositionEndedAt = 0;

  return new Plugin({
    props: {
      handleDOMEvents: {
        compositionstart() {
          composing = true;
          pendingPostCompositionKey = false;
          return false;
        },
        compositionend() {
          composing = false;
          pendingPostCompositionKey = true;
          compositionEndedAt = Date.now();
          return false;
        },
        blur() {
          composing = false;
          pendingPostCompositionKey = false;
          return false;
        },
      },
      handleKeyDown(view, event) {
        // macOS WKWebView emits compositionend before the confirming Enter keydown (with isComposing === false),
        // and prosemirror-view's dispatchKey only checks view.composing, so swallow that single trailing Enter.
        const justEnded =
          pendingPostCompositionKey && Date.now() - compositionEndedAt < POST_COMPOSITION_ENTER_MS;
        pendingPostCompositionKey = false;
        const inComposition = composing || event.isComposing || event.keyCode === 229 || justEnded;
        if (!view.composing && !event.isComposing && event.keyCode !== 229) {
          composing = false;
        }
        return event.key === 'Enter' && inComposition;
      },
    },
  });
}

export function buildKeymap(): Plugin {
  const listItem = markdownSchema.nodes.list_item;
  const taskItem = markdownSchema.nodes.task_item;

  return keymap({
    'Mod-b': editorCommands['fmt:strong'],
    'Mod-i': editorCommands['fmt:em'],
    'Mod-u': editorCommands['fmt:underline'],
    'Mod-`': editorCommands['fmt:code'],
    'Mod-Shift-x': editorCommands['fmt:strike'],
    'Mod-k': editorCommands['fmt:link'],
    'Mod-\\': editorCommands['fmt:clear'],
    'Mod-1': editorCommands['para:h1'],
    'Mod-2': editorCommands['para:h2'],
    'Mod-3': editorCommands['para:h3'],
    'Mod-4': editorCommands['para:h4'],
    'Mod-5': editorCommands['para:h5'],
    'Mod-6': editorCommands['para:h6'],
    'Mod-0': editorCommands['para:paragraph'],
    'Mod-=': editorCommands['para:heading-up'],
    'Mod--': editorCommands['para:heading-down'],
    'Mod-z': undo,
    'Mod-Shift-z': redo,
    'Shift-Enter': (state, dispatch) => {
      if (state.selection.$from.parent.type.spec.code) return false;
      if (!dispatch) return true;
      dispatch(
        state.tr.replaceSelectionWith(markdownSchema.nodes.hard_break.create()).scrollIntoView(),
      );
      return true;
    },
    Enter: chainCommands(
      splitListItem(listItem),
      splitListItem(taskItem, { checked: false }),
      newlineInCode,
      createParagraphNear,
      liftEmptyBlock,
      splitBlock,
    ),
    Tab: chainCommands(goToNextCell(1), sinkListItem(listItem), sinkListItem(taskItem)),
    'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(listItem), liftListItem(taskItem)),
    'Mod-Enter': addRowAfter,
    'Mod-Shift-Backspace': deleteRow,
  });
}
