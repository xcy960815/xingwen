import type Token from 'markdown-it/lib/token.mjs';
import type { Node as ProseMirrorNode } from 'prosemirror-model';
import type { OutlineHeading } from '../types';
import { markdownIt } from './parser';

const HEADING_LEVELS: readonly OutlineHeading['level'][] = [1, 2, 3, 4, 5, 6];

const toHeadingLevel = (n: number): OutlineHeading['level'] | null => HEADING_LEVELS[n - 1] ?? null;

function extractInlineText(token: Token | undefined): string {
  if (token?.type !== 'inline' || token.children === null) return '';
  let out = '';
  for (const child of token.children) {
    if (child.type === 'text' || child.type === 'code_inline') {
      out += child.content;
    } else if (child.type === 'softbreak' || child.type === 'hardbreak') {
      out += ' ';
    }
  }
  return out.trim();
}

export function extractOutlineFromDoc(doc: ProseMirrorNode): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return;
    const level = toHeadingLevel(Number(node.attrs.level));
    if (level === null) return;
    headings.push({
      id: `heading-${pos}`,
      level,
      text: node.textContent,
      pos,
      line: 0,
    });
  });
  return headings;
}

export function extractOutlineFromMarkdown(md: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  const tokens = markdownIt.parse(md, {});
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type !== 'heading_open') continue;
    const level = toHeadingLevel(Number(token.tag.slice(1)));
    if (level === null) continue;
    const line = (token.map?.[0] ?? 0) + 1;
    headings.push({
      id: `heading-line-${line}`,
      level,
      text: extractInlineText(tokens[i + 1]),
      pos: 0,
      line,
    });
  }
  return headings;
}
