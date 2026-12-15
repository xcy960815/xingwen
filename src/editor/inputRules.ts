import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules';
import { Fragment, type MarkType, type Node } from 'prosemirror-model';
import { EditorState, TextSelection, type Plugin } from 'prosemirror-state';
import { markdownSchema } from '../markdown/schema';

const nodes = markdownSchema.nodes;
const marks = markdownSchema.marks;

// The trigger character is not in the document yet, so the paragraph is "only
// the marker" when the match starts at its beginning and the cursor is at its end.
function loneParagraph(
  state: EditorState,
  start: number,
  end: number,
): { from: number; to: number; parent: Node; index: number } | null {
  const $start = state.doc.resolve(start);
  if ($start.parent.type !== nodes.paragraph || $start.parentOffset !== 0 || end !== $start.end())
    return null;
  return {
    from: $start.before(),
    to: $start.after(),
    parent: $start.node(-1),
    index: $start.index(-1),
  };
}

export function buildInputRules(): Plugin {
  const inlineMark = (pattern: RegExp, markType: MarkType): InputRule =>
    new InputRule(
      pattern,
      (state, match, start, end) => {
        const open = (match[0].length - match[1]!.length) / 2;
        const from = start + open;
        const to = from + match[1]!.length;
        const tr = state.tr.addMark(from, to, markType.create());
        if (to < end) tr.delete(to, end);
        tr.delete(start, from);
        tr.removeStoredMark(markType);
        return tr;
      },
      { inCodeMark: false },
    );

  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (match) => ({
        level: match[1]!.length,
      })),
      wrappingInputRule(/^>\s$/, nodes.blockquote),
      wrappingInputRule(/^[-*+]\s$/, nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, nodes.ordered_list, (match) => ({
        order: +match[1]!,
      })),
      new InputRule(/^-\s\[([ xX])\]\s$/, (state, match, start, end) => {
        const range = loneParagraph(state, start, end);
        if (!range || !range.parent.canReplaceWith(range.index, range.index + 1, nodes.task_list)) {
          return null;
        }
        const item = nodes.task_item.create(
          { checked: match[1]! !== ' ' },
          nodes.paragraph.create(),
        );
        const tr = state.tr.replaceWith(range.from, range.to, nodes.task_list.create(null, item));
        tr.setSelection(TextSelection.near(tr.doc.resolve(range.from + 1), 1));
        return tr;
      }),
      textblockTypeInputRule(/^```([a-zA-Z0-9_+-]*)\s$/, nodes.code_block, (match) => ({
        language: match[1] ?? '',
      })),
      new InputRule(/^(?:---|___|\*\*\*)\s$/, (state, _match, start, end) => {
        const range = loneParagraph(state, start, end);
        if (!range) return null;
        const fragment = Fragment.from([nodes.horizontal_rule.create(), nodes.paragraph.create()]);
        if (!range.parent.canReplace(range.index, range.index + 1, fragment)) return null;
        const tr = state.tr.replaceWith(range.from, range.to, fragment);
        tr.setSelection(TextSelection.near(tr.doc.resolve(range.from + 1), 1));
        return tr;
      }),
      inlineMark(/\*\*([^*]+)\*\*$/, marks.strong),
      inlineMark(/(?<!\*)\*([^*]+)\*$/, marks.em),
      inlineMark(/`([^`]+)`$/, marks.code),
      inlineMark(/~~([^~]+)~~$/, marks.strike),
      inlineMark(/==([^=]+)==$/, marks.highlight),
    ],
  });
}
