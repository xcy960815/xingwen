function styleValue(style: string, prop: string): string {
  const found = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(style);
  return found?.[1]?.replace(/\s*!important\s*$/i, '').trim() ?? '';
}

function convertSpan(doc: Document, span: HTMLElement): void {
  const style = span.getAttribute('style') ?? '';
  const weight = styleValue(style, 'font-weight').toLowerCase();
  const numeric = Number(weight);
  const bold = weight === 'bold' || weight === 'bolder' || (weight !== '' && numeric >= 600);
  const italic = styleValue(style, 'font-style').toLowerCase() === 'italic';
  const deco = `${styleValue(style, 'text-decoration')} ${styleValue(
    style,
    'text-decoration-line',
  )}`.toLowerCase();
  const tags: string[] = [];
  if (bold) tags.push('strong');
  if (italic) tags.push('em');
  if (deco.includes('line-through')) tags.push('s');
  if (deco.includes('underline')) tags.push('u');
  if (tags.length === 0) return;
  const fragment = doc.createDocumentFragment();
  fragment.append(...span.childNodes);
  let inner: Node = fragment;
  for (const tag of tags.reverse()) {
    const el = doc.createElement(tag);
    el.append(inner);
    inner = el;
  }
  span.replaceWith(inner);
}

export function cleanPastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of doc.querySelectorAll('script, style, meta, link, noscript')) el.remove();
  const spans = [...doc.body.querySelectorAll('span')];
  for (let i = spans.length - 1; i >= 0; i -= 1) {
    convertSpan(doc, spans[i]!);
  }
  for (const el of doc.body.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement)) continue;
    const style = el.getAttribute('style') ?? '';
    const align = el.tagName === 'TD' || el.tagName === 'TH' ? styleValue(style, 'text-align') : '';
    const zoom = el.tagName === 'IMG' ? styleValue(style, 'zoom') : '';
    el.removeAttribute('style');
    el.removeAttribute('class');
    if (align) el.style.textAlign = align;
    if (zoom) {
      const current = el.getAttribute('style');
      const prefix = current ? `${current.replace(/;\s*$/, '')}; ` : '';
      el.setAttribute('style', `${prefix}zoom: ${zoom}`);
    }
  }
  return doc.body.innerHTML;
}

const MARKDOWN_HINTS = [
  /^#{1,6}\s+\S/m,
  /^```/m,
  /^~~~/m,
  /^>\s+\S/m,
  /^(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)\S/m,
  /^\|?\s*:?-{3,}:?\s*\|/m,
  /\*\*[^*\n]+\*\*/,
  /\[[^\]\n]+\]\([^)\n]+\)/,
  /!\[[^\]]*\]\([^)\n]+\)/,
];

export function looksLikeMarkdown(text: string): boolean {
  if (text.trim() === '') return false;
  return MARKDOWN_HINTS.some((pattern) => pattern.test(text));
}
