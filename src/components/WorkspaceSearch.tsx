import { useEffect, useState } from 'react';
import { SearchFlags, defaultSearchFlags } from './SearchFlags';
import { getMessages } from '../i18n';
import type { WorkspaceSearchResult } from '../types';
import { useAppStore } from '../store/appStore';
import * as fsBridge from '../services/fsBridge';

export function WorkspaceSearch() {
  const folderPath = useAppStore((state) => state.folderPath);
  const openFile = useAppStore((state) => state.openFile);
  const openFind = useAppStore((state) => state.openFind);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [query, setQuery] = useState('');
  const [flags, setFlags] = useState(defaultSearchFlags);
  const [results, setResults] = useState<WorkspaceSearchResult[]>([]);

  useEffect(() => {
    if (folderPath === null || query === '') {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void fsBridge.searchWorkspace(folderPath, { query, ...flags }).then(setResults);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [folderPath, query, flags]);

  return (
    <div className="flex flex-col h-full p-2">
      <div className="flex gap-1.5 mb-1.5">
        <input
          value={query}
          placeholder={m.searchInWorkspace}
          className="flex-1 min-w-0 text-[13px] bg-panel border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
          onChange={(e) => setQuery(e.target.value)}
        />
        <SearchFlags flags={flags} onChange={setFlags} />
      </div>
      {folderPath === null ? (
        <div className="py-6 px-3 text-xs text-muted text-center">{m.openFolderToSearch}</div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {results.map((file) => (
            <div key={file.path}>
              <div className="pt-1.5 px-1 pb-0.5 text-xs font-semibold text-accent">
                {file.name}
              </div>
              {file.matches.map((match) => (
                <button
                  type="button"
                  className="block w-full text-left py-0.75 pr-1 pl-3.5 text-xs text-muted truncate rounded hover:bg-hover hover:text-fg"
                  key={`${file.path}:${match.line}:${match.column}`}
                  onClick={() => {
                    void openFile(file.path).then(() => openFind(false, query));
                  }}
                >
                  {match.line}: {match.lineText}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
