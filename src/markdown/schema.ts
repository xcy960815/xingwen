import { Schema, DOMOutputSpec, Mark } from 'prosemirror-model';
import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

const imageAttrs = (dom: HTMLElement) => {
  let zoom: number | null = null;
  const styleZoom = dom.style.getPropertyValue('zoom');
  if (styleZoom.endsWith('%')) {
    const value = Number(styleZoom.slice(0, -1));
    zoom = value > 0 ? value : null;
  } else if (styleZoom !== '') {
    const value = Number(styleZoom);
    zoom = value > 0 ? value * 100 : null;
  }
  if (zoom === null) {
    const dataZoom = dom.getAttribute('data-zoom');
    if (dataZoom !== null) {
      const value = Number(dataZoom);
      zoom = value > 0 ? value : null;
    }
  }
  return {
    src: dom.getAttribute('src') ?? '',
    alt: dom.getAttribute('alt'),
    title: dom.getAttribute('title'),
    zoom,
  };
};

const linkAttrs = (dom: HTMLElement) => ({
  href: dom.getAttribute('href') ?? '',
  title: dom.getAttribute('title'),
});

const codeBlockAttrs = (dom: HTMLElement) => {
  const code = dom.querySelector('code');
  return {
    language:
      dom.getAttribute('data-language') ?? code?.className.match(/language-([\w-]+)/)?.[1] ?? '',
  };
};

export const markdownSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }],
      toDOM: (): DOMOutputSpec => ['p', 0],
    },
    heading: {
      attrs: { level: { default: 1 } },
      content: 'inline*',
      group: 'block',
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: `h${level}`,
        getAttrs: () => ({ level }),
      })),
      toDOM: (node: ProseMirrorNode): DOMOutputSpec => [`h${String(node.attrs.level)}`, 0],
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: (): DOMOutputSpec => ['blockquote', 0],
    },
    bullet_list: {
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul:not([data-task-list])' }],
      toDOM: (): DOMOutputSpec => ['ul', 0],
    },
    ordered_list: {
      attrs: { order: { default: 1 } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [
        {
          tag: 'ol',
          getAttrs: (dom: HTMLElement) => ({ order: Number(dom.getAttribute('start') ?? 1) }),
        },
      ],
      toDOM: (node: ProseMirrorNode): DOMOutputSpec =>
        node.attrs.order === 1 ? ['ol', 0] : ['ol', { start: Number(node.attrs.order) }, 0],
    },
    list_item: {
      content: 'paragraph block*',
      defining: true,
      parseDOM: [{ tag: 'li:not([data-task-item])' }],
      toDOM: (): DOMOutputSpec => ['li', 0],
    },
    task_list: {
      content: 'task_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul[data-task-list="true"]' }],
      toDOM: (): DOMOutputSpec => ['ul', { 'data-task-list': 'true', class: 'task-list' }, 0],
    },
    task_item: {
      attrs: { checked: { default: false } },
      content: 'paragraph block*',
      defining: true,
      parseDOM: [
        {
          tag: 'li[data-task-item="true"]',
          getAttrs: (dom: HTMLElement) => ({ checked: dom.dataset.checked === 'true' }),
        },
      ],
      toDOM: (node: ProseMirrorNode): DOMOutputSpec => [
        'li',
        {
          'data-task-item': 'true',
          'data-checked': String(Boolean(node.attrs.checked)),
          class: 'task-item',
        },
        [
          'input',
          {
            type: 'checkbox',
            contenteditable: 'false',
            ...(node.attrs.checked ? { checked: 'checked' } : {}),
          },
        ],
        ['div', { class: 'task-item-content' }, 0],
      ],
    },
    code_block: {
      attrs: { language: { default: '' } },
      content: 'text*',
      marks: '',
      group: 'block',
      code: true,
      defining: true,
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: codeBlockAttrs }],
      toDOM: (node: ProseMirrorNode): DOMOutputSpec => [
        'pre',
        { 'data-language': String(node.attrs.language ?? '') },
        ['code', 0],
      ],
    },
    horizontal_rule: {
      group: 'block',
      parseDOM: [{ tag: 'hr' }],
      toDOM: (): DOMOutputSpec => ['hr'],
    },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: (): DOMOutputSpec => ['br'],
    },
    image: {
      inline: true,
      attrs: {
        src: {},
        alt: { default: null },
        title: { default: null },
        zoom: { default: null },
      },
      group: 'inline',
      draggable: true,
      parseDOM: [{ tag: 'img[src]', getAttrs: imageAttrs }],
      toDOM: (node: ProseMirrorNode): DOMOutputSpec => {
        const attrs: { src: string; alt?: string; title?: string; style?: string } = {
          src: String(node.attrs.src),
          alt: typeof node.attrs.alt === 'string' ? node.attrs.alt : undefined,
          title: typeof node.attrs.title === 'string' ? node.attrs.title : undefined,
        };
        if (typeof node.attrs.zoom === 'number') {
          attrs.style = `zoom: ${node.attrs.zoom}%;`;
        }
        return ['img', attrs];
      },
    },
    text: { group: 'inline' },
    ...tableNodes({
      tableGroup: 'block',
      cellContent: 'block+',
      cellAttributes: {
        align: {
          default: null,
          getFromDOM: (dom: HTMLElement) => dom.style.textAlign || null,
          setDOMAttr: (value: unknown, attrs: { style?: string }) => {
            if (typeof value === 'string' && value) attrs.style = `text-align: ${value};`;
          },
        },
      },
    }),
  },
  marks: {
    link: {
      attrs: { href: {}, title: { default: null } },
      inclusive: false,
      parseDOM: [{ tag: 'a[href]', getAttrs: linkAttrs }],
      toDOM: (mark: Mark): DOMOutputSpec => [
        'a',
        {
          href: String(mark.attrs.href),
          title: mark.attrs.title === null ? undefined : String(mark.attrs.title),
        },
        0,
      ],
    },
    strong: {
      parseDOM: [{ tag: 'strong' }, { tag: 'b' }],
      toDOM: (): DOMOutputSpec => ['strong', 0],
    },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: (): DOMOutputSpec => ['em', 0] },
    strike: { parseDOM: [{ tag: 's' }, { tag: 'del' }], toDOM: (): DOMOutputSpec => ['s', 0] },
    underline: {
      parseDOM: [
        { tag: 'u' },
        { style: 'text-decoration', getAttrs: (v: string) => (v === 'underline' ? {} : false) },
      ],
      toDOM: (): DOMOutputSpec => ['u', 0],
    },
    highlight: { parseDOM: [{ tag: 'mark' }], toDOM: (): DOMOutputSpec => ['mark', 0] },
    code: {
      parseDOM: [{ tag: 'code' }],
      toDOM: (): DOMOutputSpec => ['code', 0],
    },
  },
});
