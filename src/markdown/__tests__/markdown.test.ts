import { describe, it, expect } from 'vitest';
import { parseMarkdown } from '../parser';
import { serializeMarkdown } from '../serializer';
import { extractOutlineFromDoc, extractOutlineFromMarkdown } from '../outline';

const roundTrip = (md: string): string => serializeMarkdown(parseMarkdown(md));

describe('markdown round-trip', () => {
  it('empty document serializes to empty string', () => {
    expect(roundTrip('')).toBe('');
    const doc = parseMarkdown('');
    expect(doc.content.childCount).toBe(1);
    expect(doc.content.child(0).type.name).toBe('paragraph');
  });

  it('round-trips headings h1 to h6', () => {
    expect(roundTrip('# H1\n')).toBe('# H1\n');
    expect(roundTrip('## H2\n')).toBe('## H2\n');
    expect(roundTrip('### H3\n')).toBe('### H3\n');
    expect(roundTrip('#### H4\n')).toBe('#### H4\n');
    expect(roundTrip('##### H5\n')).toBe('##### H5\n');
    expect(roundTrip('###### H6\n')).toBe('###### H6\n');
  });

  it('round-trips paragraphs and soft/hard breaks', () => {
    expect(roundTrip('hello world\n')).toBe('hello world\n');
    expect(roundTrip('line one\nline two\n')).toBe('line one  \nline two\n');
    expect(roundTrip('hard  \nbreak\n')).toBe('hard  \nbreak\n');
  });

  it('round-trips multi-line blockquotes preserving soft breaks', () => {
    expect(roundTrip('> line1\n> line2\n')).toBe('> line1  \n> line2\n');
  });

  it('round-trips blockquote with nesting (canonical form)', () => {
    expect(roundTrip('> quote\n')).toBe('> quote\n');
    // 紧凑写法解析后序列化为带 ">" 空续行的规范形式，AST 等价
    expect(roundTrip('> outer\n> > inner\n')).toBe('> outer\n>\n> > inner\n');
  });

  it('round-trips bullet, ordered, and task lists', () => {
    expect(roundTrip('- a\n- b\n')).toBe('- a\n- b\n');
    expect(roundTrip('1. one\n2. two\n')).toBe('1. one\n2. two\n');
    expect(roundTrip('3. three\n4. four\n')).toBe('3. three\n4. four\n');
    expect(roundTrip('- [ ] todo\n- [x] done\n')).toBe('- [ ] todo\n- [x] done\n');
  });

  it('round-trips nested lists, multi-paragraph list items, and hard breaks inside lists', () => {
    expect(roundTrip('- a\n  - b\n')).toBe('- a\n    - b\n');
    const multiPara = '- para1\n\n    para2\n';
    expect(roundTrip(multiPara)).toBe(multiPara);
    expect(roundTrip(roundTrip(multiPara))).toBe(multiPara);
    const listBreak = '- line1  \n    line2\n';
    expect(roundTrip(listBreak)).toBe(listBreak);
  });

  it('round-trips fenced code block with language', () => {
    expect(roundTrip('```rust\nfn main() {}\n```\n')).toBe('```rust\nfn main() {}\n```\n');
  });

  it('uses four backticks when content contains triple backticks', () => {
    const md = '````\n```\ninner\n```\n````\n';
    expect(roundTrip(md)).toBe(md);
  });

  it('round-trips indented code block as fenced', () => {
    expect(roundTrip('    indented code\n')).toBe('```\nindented code\n```\n');
  });

  it('round-trips GFM table with all alignments', () => {
    const md = '| left | center | right | none |\n|:---|:---:|---:|---|\n| 1 | 2 | 3 | 4 |\n';
    expect(roundTrip(md)).toBe(md);
  });

  it('round-trips horizontal rule', () => {
    expect(roundTrip('---\n')).toBe('---\n');
  });

  it('round-trips inline marks', () => {
    expect(roundTrip('**bold**\n')).toBe('**bold**\n');
    expect(roundTrip('*em*\n')).toBe('*em*\n');
    expect(roundTrip('`code`\n')).toBe('`code`\n');
    expect(roundTrip('~~strike~~\n')).toBe('~~strike~~\n');
    expect(roundTrip('<u>under</u>\n')).toBe('<u>under</u>\n');
    expect(roundTrip('==highlight==\n')).toBe('==highlight==\n');
    expect(roundTrip('[link](http://x.com "t")\n')).toBe('[link](http://x.com "t")\n');
    expect(roundTrip('![alt](img.png "title")\n')).toBe('![alt](img.png "title")\n');
  });

  it('round-trips images including relative paths and zoom html', () => {
    expect(roundTrip('![logo](img.png)\n')).toBe('![logo](img.png)\n');
    expect(roundTrip('![shot](./assets/pic.png)\n')).toBe('![shot](./assets/pic.png)\n');
    expect(roundTrip('<img src="img.png" alt="x" style="zoom:50%;" />\n')).toBe(
      '<img src="img.png" alt="x" style="zoom:50%;" />\n',
    );
    expect(roundTrip('before <img src="img.png" alt="x" style="zoom:50%;" /> after\n')).toBe(
      'before <img src="img.png" alt="x" style="zoom:50%;" /> after\n',
    );
  });

  it('round-trips mixed marks and multiple blocks', () => {
    const md = '# Title\n\n**bold** and *em*\n\n- item\n';
    expect(roundTrip(md)).toBe(md);
  });

  it('round-trips nested inline code inside strong, link, and bare URLs idempotently', () => {
    const cases = [
      '**后端 `queryConfig` 拆分排查**\n',
      '**工作流设计器 (`flow-designer`)**：描述\n',
      '**相同路径 `/mnt/sata1-4`**\n',
      '[**bold** and `code`](https://example.com)\n',
      '**see [docs](https://example.com) now**\n',
      '``a`b``\n',
      'visit https://example.com/a/b today\n',
      'see AGENTS.md, problems.md, and node.id in logs\n',
    ];
    for (const md of cases) {
      const first = roundTrip(md);
      expect(first).toBe(md);
      expect(roundTrip(first)).toBe(first);
    }

    const doc = parseMarkdown('visit https://example.com/a/b today\n');
    const links: string[] = [];
    doc.descendants((node) => {
      const link = node.marks.find((m) => m.type.name === 'link');
      if (link) links.push(String(link.attrs.href));
    });
    expect(links).toEqual(['https://example.com/a/b']);

    const fuzzyDoc = parseMarkdown('see AGENTS.md, problems.md, and node.id in logs\n');
    const fuzzyLinks: string[] = [];
    fuzzyDoc.descendants((node) => {
      const link = node.marks.find((m) => m.type.name === 'link');
      if (link) fuzzyLinks.push(String(link.attrs.href));
    });
    expect(fuzzyLinks).toEqual([]);
  });
});

describe('extractOutlineFromDoc', () => {
  it('collects headings with level, text and pos', () => {
    const doc = parseMarkdown('# Intro\n\ntext\n\n## Section\n');
    const outline = extractOutlineFromDoc(doc);
    expect(outline).toHaveLength(2);
    expect(outline[0]!.level).toBe(1);
    expect(outline[0]!.text).toBe('Intro');
    expect(outline[1]!.level).toBe(2);
    expect(outline[1]!.text).toBe('Section');
    expect(outline[1]!.pos).toBeGreaterThan(outline[0]!.pos);
  });

  it('returns empty for a document without headings', () => {
    expect(extractOutlineFromDoc(parseMarkdown('plain text\n'))).toEqual([]);
  });
});

describe('extractOutlineFromMarkdown', () => {
  it('records 1-based line numbers', () => {
    const md = 'para\n\n# Head\n\ntail\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline).toHaveLength(1);
    expect(outline[0]!.line).toBe(3);
    expect(outline[0]!.text).toBe('Head');
  });

  it('ignores headings inside fenced code blocks', () => {
    const md = '# Real\n\n```\n# Fake\n```\n\n~~~\n# Also fake\n~~~\n\n## Real2\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline).toHaveLength(2);
    expect(outline.map((h) => h.text)).toEqual(['Real', 'Real2']);
  });

  it('matches closing fences only of same kind', () => {
    const md = '```\ncode\n~~~\n```\n\n# After\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline).toHaveLength(1);
    expect(outline[0]!.text).toBe('After');
  });

  it('supports setext headings, indented hashes, and optional closing hashes', () => {
    const md = 'Title\n===\n\nSub\n---\n\n  ## Indented\n\n### Closed ###\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline.map((h) => [h.level, h.text, h.line])).toEqual([
      [1, 'Title', 1],
      [2, 'Sub', 4],
      [2, 'Indented', 7],
      [3, 'Closed', 9],
    ]);
  });

  it('collects headings nested inside blockquotes and lists', () => {
    const md = '> ## Quoted\n\n- ### Listed\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline.map((h) => [h.level, h.text])).toEqual([
      [2, 'Quoted'],
      [3, 'Listed'],
    ]);
  });

  it('does not swallow headings after inline triple backticks or 4-backtick fences', () => {
    const md = '```inline code```\n\n# First\n\n````\n```\n# Fake\n```\n````\n\n# Second\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline.map((h) => h.text)).toEqual(['First', 'Second']);
  });

  it('ignores headings inside 4-space indented code blocks', () => {
    const md = '    # Indented code\n\n# Real\n';
    const outline = extractOutlineFromMarkdown(md);
    expect(outline.map((h) => h.text)).toEqual(['Real']);
  });

  it('strips inline formatting to plain text matching ProseMirror doc outline', () => {
    const md = '## **Bold** `code` [link](https://x.com) ==hi==\n';
    const mdOutline = extractOutlineFromMarkdown(md);
    const docOutline = extractOutlineFromDoc(parseMarkdown(md));
    expect(mdOutline.map((h) => h.text)).toEqual(['Bold code link hi']);
    expect(mdOutline.map((h) => [h.level, h.text])).toEqual(
      docOutline.map((h) => [h.level, h.text]),
    );
  });
});
