# UI 与样式标准

所有桌面外壳与交互控件必须在 macOS、Windows 和 Linux 上呈现一致的外观与行为，并适配全部 6 套内置主题。

## 1. 跨平台统一控件（禁用原生浏览器控件）

- **弹窗**：严禁调用 `window.alert`、`window.confirm`、`window.prompt`。统一使用 `src/components/AppDialog.tsx` 导出的 `openConfirm` / `openPrompt`，或基于 `src/components/ui/Dialog.tsx` 构建弹窗。
- **下拉与时间选择**：严禁渲染原生 `<select>` 或 `<input type="time">`。统一使用 `src/components/ui/Select.tsx` 的 `Select` / `SelectItem`（对于 WebDAV 每日定时同步等固定时间，使用独立的 HH 与 MM Radix `Select` 控件）。
- **开关**：严禁使用原生 `<input type="checkbox">` 作为设置开关。统一使用 `src/components/ui/Switch.tsx`。
- **滑块**：严禁使用原生 `<input type="range">`。统一使用 `src/components/ui/Slider.tsx`。

## 2. Tailwind CSS v4 与语义主题 Token

- 所有 UI 外壳统一使用 `src/styles/base.css`（`@theme inline`）映射的语义工具类，禁止硬编码 hex/rgba 颜色：
  - 表面与文字：`bg-bg`、`text-fg`、`text-muted`、`bg-sidebar`、`bg-panel`、`bg-code`、`bg-active-bg`、`bg-hover`、`bg-highlight`
  - 边框、强调色与层级：`border-border`、`bg-accent`、`text-accent`、`shadow-panel`
- 始终书写**规范 Tailwind CSS v4 类名**，保持零 `suggestCanonicalClasses` 诊断：
  - 优先使用内置小数间距刻度（如 `py-1.25`、`py-1.75`、`h-9.5`、`max-w-105`），而非任意像素值（`py-[5px]`、`h-[38px]`）。
  - 使用简写工具类（如 `size-4` 替代 `w-4 h-4`、`inset-0`、`px-*`/`py-*`）。
- 严禁移除 `src/styles/theme-github.css` 或 `src/styles/editor.css` 中对 `#write ul`、`#write ol` 与 `#write img` 的 Tailwind Preflight 保护样式。
- Markdown 正文排版样式统一放入 `src/styles/editor.css` 与 `src/styles/theme-*.css`，不要写进组件 Tailwind 类。

## 3. 浮层、焦点与指针行为

- `<FindReplaceBar />` 必须保持渲染在 `src/App.tsx` 可滚动 `#editor-pane` 容器之外，确保滚动时固定不随正文移动。
- 作用于当前光标/选区的编辑器工具栏与搜索导航按钮需绑定 `onMouseDown={e => e.preventDefault()}`，防止点击按钮夺走焦点或折叠选区。
- 在 `src/editor/ContextMenu.tsx` 中：
  - `group-hover` 高亮样式仅限定在子菜单触发行本身，严禁把 `group-hover:bg-hover` 作用到嵌套子菜单按钮上。
  - 保留视口边界检测，靠近窗口右边缘时子菜单自动向左翻转。

## 4. 国际化（`src/i18n.ts`）

- 所有用户可见标签、占位符、tooltip、弹窗文案、状态指示与更新提示，都必须在 `src/i18n.ts` 中同时提供 `zh-CN` 与 `en-US` 条目。
- 严禁在 JSX 组件中硬编码单语种界面文案。
