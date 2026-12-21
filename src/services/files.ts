import type { FileEntry } from '../types';

export function flattenFiles(entries: FileEntry[]): FileEntry[] {
  return entries.flatMap((entry) => (entry.isDir ? flattenFiles(entry.children ?? []) : [entry]));
}

const normalizeSep = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '');

export function relativeParentFolder(entryPath: string, rootPath: string | null): string {
  const normEntry = normalizeSep(entryPath);
  const slash = normEntry.lastIndexOf('/');
  if (slash <= 0) return '';
  const dirPath = normEntry.slice(0, slash);
  if (rootPath !== null) {
    const normRoot = normalizeSep(rootPath);
    if (normRoot !== '' && dirPath === normRoot) {
      return normRoot.slice(normRoot.lastIndexOf('/') + 1);
    }
    if (normRoot !== '' && dirPath.startsWith(`${normRoot}/`)) {
      return dirPath.slice(normRoot.length + 1);
    }
  }
  return dirPath.slice(dirPath.lastIndexOf('/') + 1);
}
