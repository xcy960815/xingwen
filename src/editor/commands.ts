import { Fragment, type Node } from 'prosemirror-model';
import { lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { liftListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import {
  TableMap,
  addColumnAfter,
  addRowAfter,
  cellAround,
  deleteColumn,
  deleteRow,
  deleteTable,
  findTable,
} from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import { openPromptDialog } from '../components/AppDialog';
import { getMessages } from '../i18n';
import { markdownSchema } from '../markdown/schema';
import { fsBridge } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import type { MenuAction } from '../types';

const nodes = markdownSchema.nodes;
const marks = markdownSchema.marks;

export {
  addRowAfter as addTableRowAfter,
  deleteRow as deleteTableRow,
  addColumnAfter as addTableColAfter,
  deleteColumn as deleteTableCol,
  deleteTable as deleteTableCmd,
};

export interface ActiveTableInfo {
  pos: number;
  align: 'left' | 'center' | 'right' | null;
}

export function getActiveTableInfo(state: EditorState): ActiveTableInfo | null {
  const table = findTable(state.selection.$from);
  if (!table) return null;
  const align: unknown = cellAround(state.selection.$from)?.nodeAfter?.attrs.align;
  return {
    pos: table.pos,
    align: align === 'left' || align === 'center' || align === 'right' ? align : null,
  };
}

export function setTableColAlign(align: 'left' | 'center' | 'right' | null): Command {
  return (state, dispatch) => {
    const table = findTable(state.selection.$from);
    const $cell = cellAround(state.selection.$from);
    if (!table || !$cell?.nodeAfter) return false;
    const map = TableMap.get(table.node);
    const column = map.findCell($cell.pos - table.start).left;
    if (!dispatch) return true;
    const tr = state.tr;
    for (const rel of map.cellsInRect({
      left: column,
      right: column + 1,
      top: 0,
      bottom: map.height,
    })) {
      const cell = table.node.nodeAt(rel);
      if (!cell || cell.attrs.align === align) continue;
      tr.setNodeMarkup(table.start + rel, undefined, { ...cell.attrs, align });
    }
    if (!tr.docChanged) return false;
    dispatch(tr);
    return true;
  };
}

export function toggleTaskList(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const taskList = nodes.task_list;
  const taskItem = nodes.task_item;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type === taskItem || node.type === taskList)
      return liftListItem(taskItem)(state, dispatch);
    if (node.type !== nodes.bullet_list && node.type !== nodes.ordered_list) continue;
    if (!dispatch) return true;
    const items: Node[] = [];
    node.forEach((child) => {
      items.push(taskItem.create({ checked: false }, child.content));
    });
    dispatch(
      state.tr
        .replaceWith($from.before(depth), $from.after(depth), taskList.create(null, items))
        .scrollIntoView(),
    );
    return true;
  }
  return wrapInList(taskList)(state, dispatch);
}

function togglePlainList(listName: 'bullet_list' | 'ordered_list'): Command {
  return (state, dispatch) => {
    const listType = listName === 'ordered_list' ? nodes.ordered_list : nodes.bullet_list;
    const listItem = nodes.list_item;
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      const node = $from.node(depth);
      if (node.type === listType) return liftListItem(listItem)(state, dispatch);
      if (node.type !== nodes.bullet_list && node.type !== nodes.ordered_list) continue;
      if (!dispatch) return true;
      const attrs = listName === 'ordered_list' ? { order: 1 } : null;
      dispatch(state.tr.setNodeMarkup($from.before(depth), listType, attrs).scrollIntoView());
      return true;
    }
    return wrapInList(listType)(state, dispatch);
  };
}

export function adjustHeadingLevel(delta: 1 | -1): Command {
  return (state, dispatch) => {
    const heading = nodes.heading;
    const paragraph = nodes.paragraph;
    const tr = state.tr;
    let applicable = false;
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
      if (node.type !== heading && node.type !== paragraph) return;
      const $pos = state.doc.resolve(pos);
      const index = $pos.index();
      if (node.type === paragraph) {
        if (delta < 0 && $pos.parent.canReplaceWith(index, index + 1, heading)) {
          applicable = true;
          if (dispatch) tr.setNodeMarkup(pos, heading, { level: 1 });
        } else if (delta > 0) {
          applicable = true;
        }
        return false;
      }
      const level = Number(node.attrs.level);
      const next = level + delta;
      if (next < 1) applicable = true;
      else if (next <= 6) {
        applicable = true;
        if (dispatch && next !== level) tr.setNodeMarkup(pos, heading, { level: next });
      } else if ($pos.parent.canReplaceWith(index, index + 1, paragraph)) {
        applicable = true;
        if (dispatch) tr.setNodeMarkup(pos, paragraph);
      }
      return false;
    });
    if (!applicable) return false;
    if (dispatch && tr.docChanged) dispatch(tr.scrollIntoView());
    return true;
  };
}

function toggleBlockquote(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const blockquote = nodes.blockquote;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type === blockquote) return lift(state, dispatch);
  }
  return wrapIn(blockquote)(state, dispatch);
}

function toggleCodeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const code = nodes.code_block;
  if (state.selection.$from.parent.type === code)
    return setBlockType(nodes.paragraph)(state, dispatch);
  return setBlockType(code, { language: '' })(state, dispatch);
}

function insertBlock(build: () => Fragment): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    const block = build();
    const parent = $from.node(-1);
    const index = $from.index(-1);
    const start = $from.before();
    const end = $from.after();
    const replace = $from.parent.content.size === 0 && parent.canReplace(index, index + 1, block);
    if (!replace && !parent.canReplace(index + 1, index + 1, block)) return false;
    if (!dispatch) return true;
    const at = replace ? start : end;
    const tr = replace ? state.tr.replaceWith(start, end, block) : state.tr.insert(end, block);
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1), 1));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

const insertTable = insertBlock(() => {
  const cell = (header: boolean) =>
    (header ? nodes.table_header : nodes.table_cell).create(null, nodes.paragraph.create());
  const row = (header: boolean) =>
    nodes.table_row.create(null, [cell(header), cell(header), cell(header)]);
  return Fragment.from(nodes.table.create(null, [row(true), row(false), row(false)]));
});

const insertHorizontalRule = insertBlock(() =>
  Fragment.from([nodes.horizontal_rule.create(), nodes.paragraph.create()]),
);

function insertLink(
  _state: EditorState,
  dispatch?: (tr: Transaction) => void,
  view?: EditorView,
): boolean {
  if (!dispatch) return true;
  view?.dom.dispatchEvent(new CustomEvent('ty-open-link-popover'));
  return true;
}

export function findLinkMark(
  doc: Node,
  pos: number,
): { from: number; to: number; href: string; title: string | null } | null {
  const type = marks.link;
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;
  const start = $pos.start();
  // inclusive:false，光标停在链接末尾时 marks() 不含该 mark
  const before = $pos.pos > start ? type.isInSet(doc.resolve($pos.pos - 1).marks()) : undefined;
  const mark = type.isInSet($pos.marks()) ?? before;
  if (!mark) return null;
  const href = String(mark.attrs.href);
  const titleAttr = mark.attrs.title;
  const title = typeof titleAttr === 'string' ? titleAttr : null;
  let from = $pos.pos;
  let to = $pos.pos;
  while (from > start) {
    const left = type.isInSet(doc.resolve(from - 1).marks());
    if (!left || String(left.attrs.href) !== href) break;
    from -= 1;
  }
  const end = $pos.end();
  while (to < end) {
    const right = type.isInSet(doc.resolve(to).marks());
    if (!right || String(right.attrs.href) !== href) break;
    to += 1;
  }
  return { from, to, href, title };
}

function insertImage(
  _state: EditorState,
  dispatch?: (tr: Transaction) => void,
  view?: EditorView,
): boolean {
  if (!dispatch || !view) return true;
  if (fsBridge.isTauri()) {
    void (async () => {
      try {
        const sourcePath = await fsBridge.openImageDialog();
        if (!sourcePath) return;
        const { filePath, preferences } = useAppStore.getState();
        const src = await fsBridge.copyImageAsset(
          {
            docPath: filePath,
            action: preferences.imageInsertAction,
            customFolder: preferences.imageCustomFolder,
            useRelativePath: preferences.imageUseRelativePath,
            addDotSlash: preferences.imageAddDotSlash,
          },
          sourcePath,
        );
        view.dispatch(
          view.state.tr.replaceSelectionWith(nodes.image.create({ src })).scrollIntoView(),
        );
      } catch (error: unknown) {
        const raw = error instanceof Error ? error.message : String(error);
        const { locale, showToast } = useAppStore.getState();
        showToast(
          raw === 'Please save the document first.' ? getMessages(locale).imageSaveDocFirst : raw,
        );
      }
    })();
    return true;
  }
  void (async () => {
    const m = getMessages(useAppStore.getState().locale);
    const src = await openPromptDialog(m.promptImageUrl);
    if (!src?.trim()) return;
    const alt = await openPromptDialog(m.promptImageAlt);
    const image = nodes.image.create({ src: src.trim(), alt: alt ? alt : null });
    view.dispatch(view.state.tr.replaceSelectionWith(image).scrollIntoView());
  })();
  return true;
}

function clearMarks(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!dispatch) return true;
  const tr = state.tr;
  if (!state.selection.empty) tr.removeMark(state.selection.from, state.selection.to);
  tr.setStoredMarks([]);
  dispatch(tr.scrollIntoView());
  return true;
}

function menuCommand(action: MenuAction): Command | null {
  switch (action) {
    case 'edit:undo':
      return undo;
    case 'edit:redo':
      return redo;
    case 'para:h1':
      return setBlockType(nodes.heading, { level: 1 });
    case 'para:h2':
      return setBlockType(nodes.heading, { level: 2 });
    case 'para:h3':
      return setBlockType(nodes.heading, { level: 3 });
    case 'para:h4':
      return setBlockType(nodes.heading, { level: 4 });
    case 'para:h5':
      return setBlockType(nodes.heading, { level: 5 });
    case 'para:h6':
      return setBlockType(nodes.heading, { level: 6 });
    case 'para:paragraph':
      return setBlockType(nodes.paragraph);
    case 'para:heading-up':
      return adjustHeadingLevel(-1);
    case 'para:heading-down':
      return adjustHeadingLevel(1);
    case 'para:blockquote':
      return toggleBlockquote;
    case 'para:bullet-list':
      return togglePlainList('bullet_list');
    case 'para:ordered-list':
      return togglePlainList('ordered_list');
    case 'para:task-list':
      return toggleTaskList;
    case 'para:code-block':
      return toggleCodeBlock;
    case 'para:table':
      return insertTable;
    case 'para:hr':
      return insertHorizontalRule;
    case 'fmt:strong':
      return toggleMark(marks.strong);
    case 'fmt:em':
      return toggleMark(marks.em);
    case 'fmt:underline':
      return toggleMark(marks.underline);
    case 'fmt:code':
      return toggleMark(marks.code);
    case 'fmt:strike':
      return toggleMark(marks.strike);
    case 'fmt:highlight':
      return toggleMark(marks.highlight);
    case 'fmt:link':
      return insertLink;
    case 'fmt:image':
      return insertImage;
    case 'fmt:clear':
      return clearMarks;
    default:
      return null;
  }
}

export function executeMenuAction(view: EditorView, action: MenuAction): boolean {
  const command = menuCommand(action);
  return command ? command(view.state, view.dispatch, view) : false;
}
