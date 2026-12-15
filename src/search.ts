import type { Node } from 'prosemirror-model';
import type { FindOptions, FindStatus } from './types';

export function compileFind(options: FindOptions): RegExp | null {
  if (!options.query) return null;
  const source = options.useRegex
    ? options.query
    : options.query.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const body = options.wholeWord ? `\\b(?:${source})\\b` : source;
  try {
    return new RegExp(body, options.caseSensitive ? 'g' : 'gi');
  } catch {
    return null;
  }
}

export interface FindState {
  options: FindOptions | null;
  matches: { from: number; to: number }[];
  activeIndex: number;
}

export function findMatches(doc: Node | string, options: FindOptions, index = 0): FindState {
  const pattern = compileFind(options);
  const matches: FindState['matches'] = [];
  if (!pattern) return { options, matches, activeIndex: 0 };
  const scan = (text: string, offset: number) => {
    for (const match of text.matchAll(pattern)) {
      if (!match[0]) continue;
      const from = offset + match.index;
      matches.push({ from, to: from + match[0].length });
    }
  };
  if (typeof doc === 'string') scan(doc, 0);
  else
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      scan(node.textBetween(0, node.content.size, '', '\ufffc'), pos + 1);
      return false;
    });
  return {
    options,
    matches,
    activeIndex: matches.length ? Math.min(index, matches.length - 1) : 0,
  };
}

export function findStatus({ matches, activeIndex }: FindState): FindStatus {
  return { current: matches.length ? activeIndex + 1 : 0, total: matches.length };
}
