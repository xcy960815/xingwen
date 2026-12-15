import type { FileEntry } from '../types';

export function flattenFiles(entries: FileEntry[]): FileEntry[] {
  return entries.flatMap((entry) => (entry.isDir ? flattenFiles(entry.children ?? []) : [entry]));
}
