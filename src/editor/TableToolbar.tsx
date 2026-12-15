import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Columns3,
  Minus,
  Plus,
  Rows3,
  Trash2,
} from 'lucide-react';
import type { EditorView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';
import { tableActions, setTableColAlign, type ActiveTableInfo } from './commands';

export function TableToolbar({
  view,
  tableInfo,
}: {
  view: EditorView | null;
  tableInfo: ActiveTableInfo | null;
}) {
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  if (!view || !tableInfo) return null;
  const dom = view.nodeDOM(tableInfo.pos);
  if (!(dom instanceof HTMLElement)) return null;
  const tableEl = dom instanceof HTMLTableElement ? dom : dom.querySelector('table');
  if (!(tableEl instanceof HTMLTableElement)) return null;
  const pane = tableEl.closest('#editor-pane');
  if (!(pane instanceof HTMLElement)) return null;
  const tableRect = tableEl.getBoundingClientRect();
  const paneRect = pane.getBoundingClientRect();
  const top = Math.max(4, tableRect.top - paneRect.top + pane.scrollTop - 36);
  const left = tableRect.left - paneRect.left;

  const icons = {
    addRow: [Rows3, Plus],
    deleteRow: [Rows3, Minus],
    addCol: [Columns3, Plus],
    deleteCol: [Columns3, Minus],
    deleteTable: [Trash2],
  } as const;
  const inactive = 'flex p-1 rounded-[5px] text-muted hover:text-fg hover:bg-hover';
  return (
    <div
      className="absolute z-30 flex items-center gap-0.5 py-1 px-1.5 bg-panel border border-border rounded-lg shadow-panel print:hidden"
      style={{ top, left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {(
        [
          ['left', m.alignLeft, AlignLeft],
          ['center', m.alignCenter, AlignCenter],
          ['right', m.alignRight, AlignRight],
        ] as const
      ).map(([align, title, Icon]) => (
        <button
          key={align}
          type="button"
          title={title}
          className={
            tableInfo.align === align ? 'flex p-1 rounded-[5px] text-accent bg-active-bg' : inactive
          }
          onClick={() => setTableColAlign(align)(view.state, view.dispatch, view)}
        >
          <Icon size={14} />
        </button>
      ))}
      <span className="w-px h-4 mx-0.75 bg-border" />
      {tableActions.map(({ label, command }) => {
        const [Icon, Modifier] = icons[label];
        return (
          <button
            key={label}
            type="button"
            title={m[label]}
            className={inactive}
            onClick={() => command(view.state, view.dispatch)}
          >
            <Icon size={14} />
            {Modifier && <Modifier size={12} />}
          </button>
        );
      })}
    </div>
  );
}
