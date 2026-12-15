import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { SearchFlags, defaultSearchFlags } from './SearchFlags';
import { getMessages } from '../i18n';
import type { EditorHandle, FindStatus } from '../types';
import { useAppStore } from '../store/appStore';

export function FindReplaceBar({ editorRef }: { editorRef: RefObject<EditorHandle | null> }) {
  const findOpen = useAppStore((state) => state.findOpen);
  const findReplaceMode = useAppStore((state) => state.findReplaceMode);
  const findInitialQuery = useAppStore((state) => state.findInitialQuery);
  const closeFind = useAppStore((state) => state.closeFind);
  const openFind = useAppStore((state) => state.openFind);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(findInitialQuery);
  const [replaceText, setReplaceText] = useState('');
  const [flags, setFlags] = useState(defaultSearchFlags);
  const [status, setStatus] = useState<FindStatus>({ current: 0, total: 0 });

  useEffect(() => {
    if (findInitialQuery !== '') setQuery(findInitialQuery);
  }, [findInitialQuery]);

  useEffect(() => {
    if (!findOpen) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [findOpen]);

  useEffect(() => {
    if (!findOpen) return;
    const next = editorRef.current?.find({ query, ...flags });
    if (next) setStatus(next);
  }, [findOpen, query, flags, editorRef]);

  if (!findOpen) return null;
  const step = (backwards: boolean) => {
    const next = backwards ? editorRef.current?.findPrev() : editorRef.current?.findNext();
    if (next) setStatus(next);
  };
  const close = () => {
    editorRef.current?.clearFind();
    closeFind();
  };
  const button = (title: string, Icon: typeof X, action: () => void, preserveFocus = false) => (
    <button
      type="button"
      className="flex p-0.75 rounded text-muted hover:text-fg hover:bg-hover"
      title={title}
      onMouseDown={preserveFocus ? (e) => e.preventDefault() : undefined}
      onClick={action}
    >
      <Icon size={14} />
    </button>
  );

  return (
    <div className="absolute top-3 right-5 z-40 flex flex-col gap-1.5 w-75 p-2.5 bg-panel border border-border rounded-lg shadow-panel print:hidden">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          value={query}
          placeholder={m.find}
          className="flex-1 min-w-0 text-xs bg-bg border border-border rounded-[5px] py-1 px-1.75 outline-none focus:border-accent"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              step(e.shiftKey);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close();
            }
          }}
        />
        <SearchFlags flags={flags} onChange={setFlags} />
        <span className="text-[11px] text-muted whitespace-nowrap">{`${status.current}/${status.total}`}</span>
        {button(m.previous, ChevronUp, () => step(true), true)}
        {button(m.next, ChevronDown, () => step(false), true)}
        {button(m.replace, Replace, () => openFind(!findReplaceMode))}
        {button(m.close, X, close)}
      </div>
      {findReplaceMode ? (
        <div className="flex items-center gap-1.5">
          <input
            value={replaceText}
            placeholder={m.replace}
            className="flex-1 min-w-0 text-xs bg-bg border border-transparent rounded-[5px] py-1 px-1.75 outline-none focus:border-accent"
            onChange={(e) => setReplaceText(e.target.value)}
          />
          <button
            type="button"
            onClick={() => {
              const next = editorRef.current?.replaceCurrent(replaceText);
              if (next) setStatus(next);
            }}
          >
            {m.replace}
          </button>
          <button
            type="button"
            onClick={() => {
              editorRef.current?.replaceAll(replaceText);
              const next = editorRef.current?.find({ query, ...flags });
              if (next) setStatus(next);
            }}
          >
            {m.replaceAll}
          </button>
        </div>
      ) : null}
    </div>
  );
}
