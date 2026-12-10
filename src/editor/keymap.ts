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
import { Plugin, type Command } from 'prosemirror-state';
import { addRowAfter, deleteRow, goToNextCell } from 'prosemirror-tables';
import type { MenuAction } from '../types';
import { markdownSchema } from '../markdown/schema';
import { executeMenuAction } from './commands';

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
  const bind =
    (action: MenuAction): Command =>
    (state, dispatch, view) => {
      if (!dispatch || !view || state.schema !== view.state.schema) return false;
      return executeMenuAction(view, action);
    };
  const listItem = markdownSchema.nodes.list_item;
  const taskItem = markdownSchema.nodes.task_item;

  return keymap({
    'Mod-b': bind('fmt:strong'),
    'Mod-i': bind('fmt:em'),
    'Mod-u': bind('fmt:underline'),
    'Mod-`': bind('fmt:code'),
    'Mod-Shift-x': bind('fmt:strike'),
    'Mod-k': bind('fmt:link'),
    'Mod-\\': bind('fmt:clear'),
    'Mod-1': bind('para:h1'),
    'Mod-2': bind('para:h2'),
    'Mod-3': bind('para:h3'),
    'Mod-4': bind('para:h4'),
    'Mod-5': bind('para:h5'),
    'Mod-6': bind('para:h6'),
    'Mod-0': bind('para:paragraph'),
    'Mod-=': bind('para:heading-up'),
    'Mod--': bind('para:heading-down'),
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
