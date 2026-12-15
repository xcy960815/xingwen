import type { Node as ProseMirrorNode, Mark } from 'prosemirror-model';

const HEADING_PREFIX = ['', '# ', '## ', '### ', '#### ', '##### ', '###### '];

const fenceOf = (content: string): string => (content.includes('```') ? '````' : '```');

const alignSeparator = (align: unknown): string => {
  if (align === 'left') return ':---';
  if (align === 'center') return ':---:';
  if (align === 'right') return '---:';
  return '---';
};

const imageMarkdown = (node: ProseMirrorNode): string => {
  const alt = node.attrs.alt === null ? '' : String(node.attrs.alt);
  const src = String(node.attrs.src);
  const zoom = node.attrs.zoom;
  if (typeof zoom === 'number' && zoom > 0 && zoom !== 100) {
    const title = node.attrs.title === null ? '' : String(node.attrs.title);
    const altAttr = alt === '' ? '' : ` alt="${alt.replace(/"/g, '&quot;')}"`;
    const titleAttr = title === '' ? '' : ` title="${title.replace(/"/g, '&quot;')}"`;
    return `<img src="${src.replace(/"/g, '&quot;')}"${altAttr}${titleAttr} style="zoom:${zoom}%;" />`;
  }
  const title = node.attrs.title === null ? '' : ` "${String(node.attrs.title)}"`;
  return `![${alt}](${src}${title})`;
};

const BARE_URL_RE = /^https?:\/\/[^\s<>()]+$/;

const wrapInlineCode = (text: string): string => {
  let maxRun = 0;
  let run = 0;
  for (const ch of text) {
    if (ch === '`') {
      run += 1;
      if (run > maxRun) maxRun = run;
    } else {
      run = 0;
    }
  }
  const fence = '`'.repeat(maxRun + 1);
  const pad =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '');
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
};

const markOpen = (mark: Mark): string => {
  switch (mark.type.name) {
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    case 'underline':
      return '<u>';
    case 'highlight':
      return '==';
    case 'link':
      return '[';
    default:
      return '';
  }
};

const markClose = (mark: Mark): string => {
  switch (mark.type.name) {
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    case 'underline':
      return '</u>';
    case 'highlight':
      return '==';
    case 'link': {
      const title = mark.attrs.title === null ? '' : ` "${String(mark.attrs.title)}"`;
      return `](${String(mark.attrs.href)}${title})`;
    }
    default:
      return '';
  }
};

const isBareUrlChild = (
  child: ProseMirrorNode,
  next: ProseMirrorNode | undefined,
  active: readonly Mark[],
): boolean => {
  if (!child.isText || child.text === undefined || child.marks.length !== 1) return false;
  const mark = child.marks[0]!;
  if (
    mark.type.name !== 'link' ||
    mark.attrs.title !== null ||
    child.text !== String(mark.attrs.href) ||
    !BARE_URL_RE.test(child.text)
  ) {
    return false;
  }
  if (active.some((m) => m.eq(mark))) return false;
  if (next !== undefined && next.marks.some((m) => m.eq(mark))) return false;
  return true;
};

const inlineText = (node: ProseMirrorNode): string => {
  const parts: string[] = [];
  const active: Mark[] = [];
  const children = node.content.content;

  const closeDownTo = (keep: number) => {
    while (active.length > keep) {
      parts.push(markClose(active.pop()!));
    }
  };

  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]!;
    if (isBareUrlChild(child, children[i + 1], active)) {
      closeDownTo(0);
      parts.push(child.text!);
      continue;
    }
    const outerMarks = child.marks.filter((m) => m.type.name !== 'code');
    const hasCode = child.marks.some((m) => m.type.name === 'code');

    let keep = 0;
    while (keep < active.length && outerMarks.some((m) => m.eq(active[keep]!))) {
      keep += 1;
    }
    closeDownTo(keep);

    for (const mark of outerMarks) {
      if (!active.some((m) => m.eq(mark))) {
        parts.push(markOpen(mark));
        active.push(mark);
      }
    }

    if (child.isText && child.text !== undefined) {
      parts.push(hasCode ? wrapInlineCode(child.text) : child.text);
    } else if (child.type.name === 'hard_break') {
      parts.push('  \n');
    } else if (child.type.name === 'image') {
      parts.push(imageMarkdown(child));
    }
  }
  closeDownTo(0);
  return parts.join('');
};

const cellText = (cell: ProseMirrorNode): string =>
  cell.content.content
    .map((block) =>
      block.type.name === 'paragraph' ? inlineText(block).replace(/ *\n/g, '<br>') : '',
    )
    .join('<br>')
    .replace(/\|/g, '\\|');

const serializeTable = (table: ProseMirrorNode): string => {
  const rows = table.content.content;
  const headerCells = rows[0]!.content.content;
  const lines = [
    `| ${headerCells.map(cellText).join(' | ')} |`,
    `|${headerCells.map((cell) => alignSeparator(cell.attrs.align)).join('|')}|`,
    ...rows.slice(1).map((row) => `| ${row.content.content.map(cellText).join(' | ')} |`),
  ];
  return lines.join('\n');
};

const serializeBlocks = (node: ProseMirrorNode, indent: string, gap: string): string =>
  node.content.content.map((child) => serializeBlock(child, indent)).join(gap);

const isListBlock = (node: ProseMirrorNode): boolean =>
  node.type.name === 'bullet_list' ||
  node.type.name === 'ordered_list' ||
  node.type.name === 'task_list';

const serializeListItem = (item: ProseMirrorNode, prefix: string, continuation: string): string => {
  const children = item.content.content;
  if (children.length === 0) return prefix.trimEnd();
  let result = serializeBlock(children[0]!, prefix, continuation);
  for (let i = 1; i < children.length; i += 1) {
    const child = children[i]!;
    const sep = isListBlock(child) ? '\n' : '\n\n';
    result += sep + serializeBlock(child, continuation, continuation);
  }
  return result;
};

function serializeBlock(node: ProseMirrorNode, indent: string, continuation = indent): string {
  switch (node.type.name) {
    case 'paragraph':
      return inlineText(node)
        .split('\n')
        .map((line, i) => `${i === 0 ? indent : continuation}${line}`)
        .join('\n');
    case 'heading': {
      const level = Number(node.attrs.level);
      return `${indent}${HEADING_PREFIX[level]}${inlineText(node)}`;
    }
    case 'blockquote':
      return serializeBlocks(node, '', '\n\n')
        .split('\n')
        .map((line) => `${indent}${line === '' ? '>' : `> ${line}`}`)
        .join('\n');
    case 'bullet_list':
      return node.content.content
        .map((item) => serializeListItem(item, `${indent}- `, `${indent}    `))
        .join('\n');
    case 'ordered_list': {
      const order = Number(node.attrs.order);
      return node.content.content
        .map((item, i) => serializeListItem(item, `${indent}${order + i}. `, `${indent}    `))
        .join('\n');
    }
    case 'task_list':
      return node.content.content
        .map((item) =>
          serializeListItem(
            item,
            `${indent}- [${item.attrs.checked ? 'x' : ' '}] `,
            `${indent}    `,
          ),
        )
        .join('\n');
    case 'code_block': {
      const content = node.textContent;
      const fence = fenceOf(content);
      return [
        `${indent}${fence}${String(node.attrs.language)}`,
        ...content.split('\n').map((line) => `${indent}${line}`),
        `${indent}${fence}`,
      ].join('\n');
    }
    case 'horizontal_rule':
      return `${indent}---`;
    case 'table':
      return `${indent}${serializeTable(node)}`;
    default:
      return '';
  }
}

export function serializeMarkdown(doc: ProseMirrorNode): string {
  const only = doc.content.childCount === 1 ? doc.content.child(0) : null;
  if (only?.type.name === 'paragraph' && only.content.size === 0) return '';
  return `${serializeBlocks(doc, '', '\n\n')}\n`;
}
