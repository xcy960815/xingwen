import MarkdownIt from 'markdown-it';
import type { ThemeName } from '../types';
import * as fsBridge from './fsBridge';

const md = new MarkdownIt({ html: true, linkify: true, breaks: true }).enable([
  'table',
  'strikethrough',
]);
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });

// 内容为空时不算标记，避免吞掉单独出现的 "=="
md.inline.ruler.before('emphasis', 'highlight', (state, silent) => {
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

const TASK_ITEM = /^\[([ xX])\] /;

md.core.ruler.after('inline', 'task_checkbox', (state) => {
  for (let i = 0; i < state.tokens.length; i += 1) {
    const token = state.tokens[i];
    if (token === undefined || token.type !== 'inline') continue;
    const matched = TASK_ITEM.exec(token.content);
    if (matched === null) continue;
    let depth = 0;
    let itemIndex = -1;
    for (let j = i - 1; j >= 0; j -= 1) {
      const prev = state.tokens[j];
      if (prev === undefined) continue;
      if (prev.type === 'list_item_close') depth += 1;
      else if (prev.type === 'list_item_open') {
        if (depth === 0) {
          itemIndex = j;
          break;
        }
        depth -= 1;
      }
    }
    if (itemIndex < 0 || token.children === null) continue;
    const children = token.children;
    const first = children[0];
    if (first === undefined || first.type !== 'text' || !first.content.startsWith(matched[0])) {
      continue;
    }
    first.content = first.content.slice(matched[0].length);
    token.content = token.content.slice(matched[0].length);
    const box = new state.Token('html_inline', '', 0);
    const mark = matched[1];
    const checked = mark === 'x' || mark === 'X' ? ' checked' : '';
    box.content = `<input type="checkbox" disabled${checked}>`;
    children.unshift(box);
    for (let j = itemIndex - 1; j >= 0; j -= 1) {
      const prev = state.tokens[j];
      if (prev === undefined) continue;
      if (prev.type === 'bullet_list_close' || prev.type === 'ordered_list_close') break;
      if (prev.type === 'bullet_list_open' || prev.type === 'ordered_list_open') {
        const current = prev.attrGet('class');
        if (current === null || !current.split(' ').includes('task-list')) {
          prev.attrJoin('class', 'task-list');
        }
        break;
      }
    }
  }
});

const EXPORT_CSS = `
:root, [data-theme="github"] {
  --bg: #ffffff;
  --text: #24292f;
  --muted: #656d76;
  --line: #d0d7de;
  --accent: #0969da;
  --code: #f6f8fa;
  --quote: #57606a;
  --highlight: #fff8c5;
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  --mono: "SFMono-Regular", Menlo, Consolas, monospace;
}
[data-theme="night"] {
  --bg: #282c34;
  --text: #d8dee9;
  --muted: #8b95a7;
  --line: #3a404c;
  --accent: #61afef;
  --code: #21252b;
  --quote: #9da5b4;
  --highlight: rgba(229, 192, 123, 0.28);
}
[data-theme="newsprint"] {
  --bg: #f3f2ee;
  --text: #1f1d1a;
  --muted: #6e675f;
  --line: #d8d4ca;
  --accent: #9a3412;
  --code: #eae6dc;
  --quote: #6e675f;
  --highlight: #f3e3c3;
}
[data-theme="gothic"] {
  --bg: #fcfcfc;
  --text: #2c3338;
  --muted: #6d767e;
  --line: #dde2e7;
  --accent: #2f6f8f;
  --code: #f3f5f7;
  --quote: #5c656c;
  --highlight: #e8f0f4;
}
[data-theme="pixyll"] {
  --bg: #ffffff;
  --text: #2d3136;
  --muted: #6b7178;
  --line: #e5e8ec;
  --accent: #1a60c6;
  --code: #f7f8fa;
  --quote: #5c636b;
  --highlight: #eaf1fb;
}
[data-theme="whitey"] {
  --bg: #fafaf8;
  --text: #2e2e2e;
  --muted: #73736e;
  --line: #e2e2dc;
  --accent: #4a6fa5;
  --code: #f2f2ef;
  --quote: #6a6a64;
  --highlight: #eceae3;
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text); }
body { font-family: var(--font); font-size: 16px; line-height: 1.7; }
article { max-width: 860px; margin: 0 auto; padding: 48px 28px 96px; }
h1, h2, h3, h4, h5, h6 { line-height: 1.3; font-weight: 600; margin: 1.4em 0 0.5em; }
h1 { font-size: 2em; margin-top: 0; padding-bottom: 0.25em; border-bottom: 1px solid var(--line); }
h2 { font-size: 1.5em; padding-bottom: 0.2em; border-bottom: 1px solid var(--line); }
h3 { font-size: 1.25em; }
h4 { font-size: 1.05em; }
h5 { font-size: 0.95em; }
h6 { font-size: 0.9em; color: var(--muted); }
p { margin: 0.7em 0; }
a { color: var(--accent); }
blockquote { margin: 1em 0; padding: 0 0 0 1em; color: var(--quote); border-left: 3px solid var(--line); }
code { font-family: var(--mono); font-size: 0.9em; background: var(--code); padding: 0.1em 0.35em; border-radius: 4px; }
pre { background: var(--code); padding: 12px 14px; overflow: auto; border-radius: 6px; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; margin: 1em 0; }
th, td { border: 1px solid var(--line); padding: 6px 12px; }
th { background: var(--code); }
mark { background: var(--highlight); padding: 0.05em 0.15em; }
ul.task-list { list-style: none; padding-left: 0.2em; }
ul.task-list input { margin-right: 0.45em; }
img { max-width: 100%; }
hr { border: none; border-top: 1px solid var(--line); margin: 1.6em 0; }
[data-theme="newsprint"] body,
[data-theme="pixyll"] body { font-family: Georgia, "Iowan Old Style", "Songti SC", "Noto Serif SC", serif; }
[data-theme="gothic"] h1,
[data-theme="gothic"] h2,
[data-theme="gothic"] h3 { font-weight: 700; letter-spacing: -0.02em; }
[data-theme="whitey"] body { line-height: 1.8; }
`;

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderExportHtml(title: string, markdown: string, theme: ThemeName): string {
  return `<!doctype html>
<html data-theme="${theme}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}</style>
</head>
<body>
<article>
${md.render(markdown)}
</article>
</body>
</html>`;
}

export async function exportHtmlFile(
  title: string,
  markdown: string,
  theme: ThemeName,
): Promise<boolean> {
  const html = renderExportHtml(title, markdown, theme);
  const stem = title.replace(/\.md$/i, '');
  const fileName = `${stem === '' ? 'untitled' : stem}.html`;
  if (fsBridge.isTauri()) {
    const path = await fsBridge.saveHtmlDialog(fileName);
    if (path === null) return false;
    await fsBridge.writeTextFile(path, html);
    return true;
  }
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

export function exportPdfFile(): void {
  window.print();
}
