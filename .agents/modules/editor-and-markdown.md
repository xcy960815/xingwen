# 编辑器与 Markdown 模块

修改 `src/editor/` 或 `src/markdown/` 时必须遵守以下规则。

## 1. 双模单一事实源

- `useAppStore`（`src/store/appStore.ts`）持有每个 `DocumentTab` 的权威 Markdown 源文本。
- `WysiwygEditor.tsx`（ProseMirror）与 `SourceEditor.tsx`（CodeMirror 6）通过 store 状态保持同步，避免丢失光标上下文、触发循环更新或静默修改另一模式内容。
- 模式切换（`wysiwyg` ↔ `source`）通过 `src/markdown/parser.ts` 与 `src/markdown/serializer.ts` 无损解析/序列化。

## 2. Markdown Schema 与往返不变量

所有支持的 Markdown 语法必须在 `src/markdown/schema.ts`、`parser.ts`、`serializer.ts` 与 `paste.ts` 之间保持一致：

- 标题、段落、斜体/粗体/行内代码/删除线/链接
- 无序列表、有序列表及嵌套 GFM 任务列表（`[ ]` / `[x]`，在 `src/styles/editor.css` 中跨平台样式化）
- GFM 表格（`prosemirror-tables`），含列对齐与 `TableToolbar.tsx` 操作
- 围栏代码块（`CodeBlockView.ts`）与本地/远端图片（`ImageNodeView.ts`）

任何涉及解析、序列化、schema 节点/mark 或智能粘贴的改动，**必须**在 `src/markdown/__tests__/` 中补充往返单元测试。

## 3. 搜索与匹配滚动可见性

导航搜索匹配项（下一个 / 上一个 / 查找）必须始终将当前匹配项滚入编辑器视口：

- **所见即所得模式（WYSIWYG）**：使用 `src/editor/plugins.ts` 的 `scrollMatchIntoView`。
- **源码模式（Source）**：在 `src/editor/SourceEditor.tsx` 中将当前匹配项居中滚动至视口内。

任务列表项与自定义 NodeView 在全部 6 套主题下的 `#write` 内必须保持整洁的 CSS/DOM 布局。

## 4. ProseMirror Transaction 纪律

- 只能通过 ProseMirror transaction（`tr`）、命令（`src/editor/commands.ts`）、快捷键（`src/editor/keymap.ts`）或输入规则（`src/editor/inputRules.ts`）修改文档状态。
- 自定义 NodeView（`CodeBlockView.ts`、`ImageNodeView.ts`）必须自包含：在 `destroy()` 中干净地清理事件监听与 DOM 资源。
