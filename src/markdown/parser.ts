import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import { Node as ProseMirrorNode, Mark } from 'prosemirror-model';
import { markdownSchema } from './schema';

export const markdownIt = new MarkdownIt({ html: true, linkify: true }).enable([
  'table',
  'strikethrough',
]);
markdownIt.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });

// ==highlight==：内容为空时不算标记，避免吞掉单独出现的 "=="
markdownIt.inline.ruler.before('emphasis', 'highlight', (state, silent) => {
  const src = state.src;
  if (src[state.pos] !== '=' || src[state.pos + 1] !== '=') return false;
  const end = src.indexOf('==', state.pos + 2);
  if (end < 0 || end === state.pos + 2) return false;
  if (!silent) {
    const open = state.push('highlight_open', 'mark', 1);
    open.markup = '==';
    const text = state.push('text', '', 0);
    text.content = src.slice(state.pos + 2, end);
    state.push('highlight_close', 'mark', -1);
  }
  state.pos = end + 2;
  return true;
});

const TASK_PREFIX = /^\[([ xX])\] /;

const nodes = markdownSchema.nodes;
const marks = markdownSchema.marks;

function parseImgTag(html: string): ProseMirrorNode | null {
  const matched = /^<img\s([^>]*?)\s*\/?>$/i.exec(html.trim());
  if (!matched) return null;
  const raw = matched[1]!;
  const attr = (name: string): string | null => {
    const found = new RegExp(
      `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      'i',
    ).exec(raw);
    if (!found) return null;
    return found[1] ?? found[2] ?? found[3] ?? null;
  };
  const src = attr('src');
  if (!src) return null;
  const style = attr('style');
  const width = attr('width');
  let zoom: number | null = null;
  if (style) {
    const zoomMatch = /zoom\s*:\s*([\d.]+)\s*(%)?/i.exec(style);
    if (zoomMatch) {
      const value = Number(zoomMatch[1]);
      if (value > 0) zoom = zoomMatch[2] === '%' ? value : value * 100;
    }
  }
  if (zoom === null && width) {
    const widthMatch = /^([\d.]+)%$/.exec(width);
    if (widthMatch) {
      const value = Number(widthMatch[1]);
      if (value > 0) zoom = value;
    }
  }
  return nodes.image.create({ src, alt: attr('alt'), title: attr('title'), zoom });
}

const alignFromAttr = (style: string | null): string | null => {
  if (!style) return null;
  if (style.includes('center')) return 'center';
  if (style.includes('right')) return 'right';
  if (style.includes('left')) return 'left';
  return null;
};

const inlineChildren = (token: Token): ProseMirrorNode[] => {
  const result: ProseMirrorNode[] = [];
  const active: Mark[] = [];
  let underlineDepth = 0;
  const toggle = (mark: Mark) => {
    const i = active.findIndex((m) => m.eq(mark));
    if (i >= 0) active.splice(i, 1);
    else active.push(mark);
  };
  for (const t of token.children ?? []) {
    switch (t.type) {
      case 'text':
        if (t.content) result.push(markdownSchema.text(t.content, active));
        break;
      case 'code_inline':
        result.push(markdownSchema.text(t.content, [...active, marks.code.create()]));
        break;
      case 'strong_open':
        active.push(marks.strong.create());
        break;
      case 'strong_close':
        toggle(marks.strong.create());
        break;
      case 'em_open':
        active.push(marks.em.create());
        break;
      case 'em_close':
        toggle(marks.em.create());
        break;
      case 's_open':
        active.push(marks.strike.create());
        break;
      case 's_close':
        toggle(marks.strike.create());
        break;
      case 'highlight_open':
        active.push(marks.highlight.create());
        break;
      case 'highlight_close':
        toggle(marks.highlight.create());
        break;
      case 'link_open':
        active.push(
          marks.link.create({
            href: t.attrGet('href') ?? '',
            title: t.attrGet('title') ?? null,
          }),
        );
        break;
      case 'link_close': {
        for (let i = active.length - 1; i >= 0; i -= 1) {
          if (active[i]!.type === marks.link) {
            active.splice(i, 1);
            break;
          }
        }
        break;
      }
      case 'image':
        result.push(
          nodes.image.create({
            src: t.attrGet('src') ?? '',
            alt: t.children?.map((c) => c.content).join('') ?? null,
            title: t.attrGet('title') ?? null,
          }),
        );
        break;
      case 'hardbreak':
      case 'softbreak':
        result.push(nodes.hard_break.create());
        break;
      case 'html_inline': {
        const img = parseImgTag(t.content);
        if (img) {
          result.push(img);
          break;
        }
        // 仅识别成对的 <u>...</u>，其余内联 HTML 当纯文本
        if (t.content === '<u>') {
          underlineDepth += 1;
          active.push(marks.underline.create());
        } else if (t.content === '</u>') {
          if (underlineDepth > 0) {
            underlineDepth -= 1;
            toggle(marks.underline.create());
          }
        } else {
          result.push(markdownSchema.text(t.content, active));
        }
        break;
      }
    }
  }
  return result;
};

const taskStateOf = (
  paragraph: ProseMirrorNode,
): { checked: boolean | null; stripped: ProseMirrorNode | null } => {
  const first = paragraph.firstChild;
  if (!first || first.type !== nodes.text) return { checked: null, stripped: null };
  const match = TASK_PREFIX.exec(first.text ?? '');
  if (!match) return { checked: null, stripped: null };
  const checked = match[1] !== ' ';
  const rest = (first.text ?? '').slice(match[0].length);
  const content = rest
    ? [markdownSchema.text(rest), ...paragraph.content.content.slice(1)]
    : paragraph.content.content.slice(1);
  return { checked, stripped: nodes.paragraph.create(null, content) };
};

class MarkdownTreeBuilder {
  private pos = 0;

  constructor(private tokens: Token[]) {}

  doc(): ProseMirrorNode {
    const children: ProseMirrorNode[] = [];
    while (this.pos < this.tokens.length) {
      const node = this.parseBlock();
      if (node) children.push(node);
    }
    return nodes.doc.create(null, children);
  }

  private parseListItems(closeType: string): ProseMirrorNode[][] {
    const items: ProseMirrorNode[][] = [];
    while (this.pos < this.tokens.length && this.tokens[this.pos]!.type !== closeType) {
      if (this.tokens[this.pos]!.type !== 'list_item_open') {
        this.pos += 1;
        continue;
      }
      this.pos += 1;
      const children: ProseMirrorNode[] = [];
      while (this.pos < this.tokens.length && this.tokens[this.pos]!.type !== 'list_item_close') {
        const node = this.parseBlock();
        if (node) children.push(node);
      }
      this.pos += 1;
      items.push(children);
    }
    this.pos += 1;
    return items;
  }

  private parseBlock(): ProseMirrorNode | null {
    const token = this.tokens[this.pos]!;
    switch (token.type) {
      case 'heading_open': {
        this.pos += 1;
        const inline = this.tokens[this.pos]!;
        this.pos += 2;
        return nodes.heading.create(
          { level: Number(String(token.tag).slice(1)) },
          inlineChildren(inline),
        );
      }
      case 'paragraph_open': {
        this.pos += 1;
        const inline = this.tokens[this.pos]!;
        this.pos += 2;
        return nodes.paragraph.create(null, inlineChildren(inline));
      }
      case 'blockquote_open': {
        this.pos += 1;
        const children: ProseMirrorNode[] = [];
        while (
          this.pos < this.tokens.length &&
          this.tokens[this.pos]!.type !== 'blockquote_close'
        ) {
          const node = this.parseBlock();
          if (node) children.push(node);
        }
        this.pos += 1;
        return nodes.blockquote.create(null, children);
      }
      case 'bullet_list_open': {
        this.pos += 1;
        const items = this.parseListItems('bullet_list_close').map((children) => {
          const [first, ...rest] = children;
          const paragraph = first?.type === nodes.paragraph ? first : nodes.paragraph.create();
          const task = taskStateOf(paragraph);
          return {
            checked: task.checked,
            content: [task.stripped ?? paragraph, ...rest],
          };
        });
        if (items.some((item) => item.checked !== null)) {
          return nodes.task_list.create(
            null,
            items.map((item) =>
              nodes.task_item.create({ checked: Boolean(item.checked) }, item.content),
            ),
          );
        }
        return nodes.bullet_list.create(
          null,
          items.map((item) => nodes.list_item.create(null, item.content)),
        );
      }
      case 'ordered_list_open': {
        this.pos += 1;
        const order = Number(token.attrGet('start') ?? 1);
        const items = this.parseListItems('ordered_list_close').map((children) =>
          nodes.list_item.create(null, children),
        );
        return nodes.ordered_list.create({ order }, items);
      }
      case 'fence':
      case 'code_block': {
        this.pos += 1;
        const content = token.content.replace(/\n$/, '');
        return nodes.code_block.create(
          { language: token.info.trim() },
          content ? [markdownSchema.text(content)] : [],
        );
      }
      case 'hr': {
        this.pos += 1;
        return nodes.horizontal_rule.create();
      }
      case 'table_open': {
        this.pos += 1;
        return this.parseTable();
      }
      case 'html_block': {
        this.pos += 1;
        const img = parseImgTag(token.content);
        return img ? nodes.paragraph.create(null, [img]) : null;
      }
      default: {
        this.pos += 1;
        return null;
      }
    }
  }

  private parseTable(): ProseMirrorNode {
    const headerCells: ProseMirrorNode[] = [];
    const bodyRows: ProseMirrorNode[] = [];
    let inHead = true;
    let rowCells: ProseMirrorNode[] = [];
    while (this.pos < this.tokens.length && this.tokens[this.pos]!.type !== 'table_close') {
      const token = this.tokens[this.pos]!;
      switch (token.type) {
        case 'thead_open':
          inHead = true;
          this.pos += 1;
          break;
        case 'tbody_open':
          inHead = false;
          this.pos += 1;
          break;
        case 'tr_open':
          rowCells = [];
          this.pos += 1;
          break;
        case 'tr_close':
          if (inHead) headerCells.push(...rowCells);
          else bodyRows.push(nodes.table_row.create(null, rowCells));
          this.pos += 1;
          break;
        case 'th_open':
        case 'td_open': {
          const align = alignFromAttr(token.attrGet('style'));
          this.pos += 1;
          const inline = this.tokens[this.pos]!;
          this.pos += 2;
          const paragraph = nodes.paragraph.create(null, inlineChildren(inline));
          const cellType = token.type === 'th_open' ? nodes.table_header : nodes.table_cell;
          rowCells.push(
            cellType.create({ align, colspan: 1, rowspan: 1, colwidth: null }, [paragraph]),
          );
          break;
        }
        default:
          this.pos += 1;
      }
    }
    this.pos += 1;
    const headerRow = nodes.table_row.create(null, headerCells);
    return nodes.table.create(null, [headerRow, ...bodyRows]);
  }
}

export function parseMarkdown(mdText: string): ProseMirrorNode {
  const doc = new MarkdownTreeBuilder(markdownIt.parse(mdText, {})).doc();
  if (doc.content.size > 0) return doc;
  return nodes.doc.create(null, [nodes.paragraph.create()]);
}
