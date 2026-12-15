import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { getMessages } from '../i18n';
import type { OutlineHeading } from '../types';
import { useAppStore } from '../store/appStore';

export function OutlinePanel({
  onSelectHeading,
}: {
  onSelectHeading: (heading: OutlineHeading) => void;
}) {
  const outline = useAppStore((state) => state.outline);
  const activeHeadingId = useAppStore((state) => state.activeHeadingId);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (activeHeadingId === null) return;
    document
      .querySelector(`[data-heading-id="${CSS.escape(activeHeadingId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeHeadingId]);

  if (outline.length === 0) {
    return <div className="py-6 px-3 text-xs text-muted text-center">{m.outlineEmpty}</div>;
  }

  const visible: { heading: OutlineHeading; hasChildren: boolean }[] = [];
  let skipBelow: number | null = null;
  for (const [i, heading] of outline.entries()) {
    if (skipBelow !== null) {
      if (heading.level > skipBelow) continue;
      skipBelow = null;
    }
    const next = outline[i + 1];
    const hasChildren = next !== undefined && next.level > heading.level;
    visible.push({ heading, hasChildren });
    if (hasChildren && collapsed.has(heading.id)) skipBelow = heading.level;
  }

  return (
    <>
      {visible.map(({ heading, hasChildren }) => (
        <div
          key={heading.id}
          data-heading-id={heading.id}
          className={`flex items-center gap-1 w-full py-0.75 px-2 rounded-[5px] text-[13px] text-left truncate ${
            heading.id === activeHeadingId
              ? 'bg-active-bg text-accent font-semibold shadow-[inset_2px_0_0_var(--accent-color)]'
              : 'text-fg hover:bg-hover'
          }`}
          style={{ paddingLeft: (heading.level - 1) * 14 + 8 }}
        >
          <button
            type="button"
            className={`flex p-px rounded-[3px] text-muted hover:bg-hover hover:text-fg ${hasChildren ? 'visible' : 'invisible'}`}
            onClick={() => {
              setCollapsed((prev) => {
                const next = new Set(prev);
                if (next.has(heading.id)) next.delete(heading.id);
                else next.add(heading.id);
                return next;
              });
            }}
          >
            {collapsed.has(heading.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          </button>
          <button
            type="button"
            className="flex-1 min-w-0 text-left truncate"
            onClick={() => onSelectHeading(heading)}
          >
            {heading.text}
          </button>
        </div>
      ))}
    </>
  );
}
