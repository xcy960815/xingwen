import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';

export const defaultSearchFlags = { caseSensitive: false, wholeWord: false, useRegex: false };
type Flags = typeof defaultSearchFlags;

export function SearchFlags({
  flags,
  onChange,
}: {
  flags: Flags;
  onChange: (flags: Flags) => void;
}) {
  const m = getMessages(useAppStore((state) => state.locale));
  return (
    [
      ['caseSensitive', m.caseSensitive, 'Aa'],
      ['wholeWord', m.wholeWord, 'W'],
      ['useRegex', m.regex, '.*'],
    ] as const
  ).map(([key, title, label]) => (
    <button
      type="button"
      key={key}
      className={`py-0.75 px-1.75 border rounded-[5px] text-[11px]${flags[key] ? ' text-accent border-accent bg-active-bg' : ' border-border text-muted'}`}
      title={title}
      onClick={() => onChange({ ...flags, [key]: !flags[key] })}
    >
      {label}
    </button>
  ));
}
