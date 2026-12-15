import { expect, it } from 'vitest';
import { parseMarkdown } from '../../markdown/parser';
import { findMatches, findStatus } from '../../search';

const options = { query: 'a.b', caseSensitive: false, wholeWord: true, useRegex: false };

it('preserves the offsets of literal matches in source and rich text', () => {
  const text = 'a.b axb A.Bx\n\nA.B';
  const source = findMatches(text, options, 5);
  expect(source.matches).toEqual([
    { from: 0, to: 3 },
    { from: 14, to: 17 },
  ]);
  expect(findStatus(source)).toEqual({ current: 2, total: 2 });
  expect(findMatches(parseMarkdown(text), options).matches).toEqual([
    { from: 1, to: 4 },
    { from: 15, to: 18 },
  ]);
});

it('skips empty regex matches and clears invalid patterns', () => {
  const regex = { ...options, wholeWord: false, useRegex: true };
  expect(findMatches('abc', { ...regex, query: '(?=a)|b' }).matches).toEqual([{ from: 1, to: 2 }]);
  expect(findStatus(findMatches('abc', { ...regex, query: '[' }))).toEqual({
    current: 0,
    total: 0,
  });
});
