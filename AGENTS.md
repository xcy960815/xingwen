# Xingwen（星文）AI 协作入口

本文件是后续 AI 进入本仓库时的薄入口与规则索引。长期有效的执行规则与架构边界放在 `.agents/`；本仓当前未维护对外文档站，后续临时方案与历史记录分别放在 `docs/temporary/` 与 `docs/archive/`。

## 项目事实

- **定位**：100% 原创 Clean-Room 跨平台极简 Markdown 桌面编辑器（macOS / Windows / Linux），严禁拷贝、移植或引用任何 Typora 专有代码、资源、二进制或授权机制。
- **技术栈**：
  - **桌面壳**：Tauri 2（Rust）+ `tauri-plugin-dialog` + `tauri-plugin-opener` + `tauri-plugin-updater` + `tauri-plugin-process`
  - **前端**：React 19 + TypeScript（strict）+ Vite 6 + Zustand + `lucide-react`
  - **UI 与样式**：Tailwind CSS v4（`@tailwindcss/vite`）+ Radix UI Primitives（`@radix-ui/react-{dialog,select,slider,switch}`）
  - **编辑器**：ProseMirror（`prosemirror-{state,view,model,tables,schema-list,inputrules,history,keymap}`）+ CodeMirror 6 + `markdown-it`
  - **测试与工具链**：Vitest + ESLint 9（`--max-warnings 0`）+ Prettier + Husky + Cargo test
- **本地安装安全红线**：若本机存在正版 Typora（`/Applications/Typora.app`，`abnerworks.Typora`），严禁覆盖；本地开发/测试构建统一安装至 `/Applications/Xingwen.app`（产品名 `Xingwen`，identifier `com.xcy960815.typora`）。
- **跨平台控件红线**：严禁使用浏览器原生 `alert`/`confirm`/`prompt`、`<select>`、原生开关/滑块/时间输入框；统一使用 `src/components/AppDialog.tsx`、`src/components/ui/` 下的 Radix UI 原语及 `src/styles/base.css` 语义主题 token。

## 先读什么

开始实现或排障前，按任务风险与影响范围按需建立上下文：

1. 先检查 `git status --short` 和目标文件差异。
2. 先读与任务直接相关的 `.agents/modules/` 和 `.agents/standards/` 文档。
3. 涉及目录结构、跨模块数据流或测试分布时读 [项目总览](.agents/core/project-overview.md)。
4. 运行命令或排查构建/CI 前读 [命令入口](.agents/core/commands.md) 并核对 `package.json`、`src-tauri/Cargo.toml`。
5. 涉及公开契约、权限、签名或发布流程时读 [决策门槛](.agents/core/decision-gates.md) 与 [验证规则](.agents/core/verification.md)。

## 规则索引

- [项目总览](.agents/core/project-overview.md)：目录地图、状态/IPC/主题数据流与自动化测试分布。
- [命令入口](.agents/core/commands.md)：开发、格式化、类型检查、lint、测试、构建、Rust 检查与发布触发命令。
- [决策门槛](.agents/core/decision-gates.md)：可直接推进 vs 必须先确认的边界、规则沉淀模板、精简优先与极简代码洁癖规则。
- [文档归属](.agents/core/documentation-policy.md)：`.agents/` 与 `docs/temporary/`、`docs/archive/` 的归属规则。
- [验证规则](.agents/core/verification.md)：按风险分级的最小充分验证清单、CI 不变量与交付清单。
- [代码纪律](.agents/standards/code-discipline.md)：严格类型、边界校验、复杂度控制、代码整洁与 Clean-Room 原创性红线。
- [UI 与样式标准](.agents/standards/ui-and-styling.md)：Radix UI 跨平台原语、Tailwind v4 规范类、6 主题 token、浮层焦点与双语 i18n。
- [Git 贡献与发布规则](.agents/standards/git-contribution-hygiene.md)：固定提交身份、禁止 AI 尾注、Merge commit、Husky/LF/Prettier、网络回退、CI 发布与 macOS 签名。
- [编辑器与 Markdown 模块](.agents/modules/editor-and-markdown.md)：ProseMirror / CodeMirror 6 双模单一事实源、往返不变量、搜索滚动与 NodeView。
- [Tauri 与 Rust 模块](.agents/modules/tauri-and-rust.md)：IPC 边界（`src/services/fsBridge.ts` ↔ `src-tauri/src/`）、安全校验、原生菜单、WebDAV、自动更新与签名。

## 默认工作方式

1. 定位功能域与最终用户可见行为。
2. 沿着真实调用链排查入口，不只按文件名猜测。
3. 核对上下游边界（编辑器状态同步、Markdown 往返、IPC 载荷与权限能力、6 主题与双语 i18n）。
4. 写新代码前先用 `rg` 查重，复用已有实现。
5. 对照 [决策门槛](.agents/core/decision-gates.md) 判断是否需要先确认。
6. 保持现有分层：UI 组件与视图 → `useAppStore` / hooks → `src/services/fsBridge.ts` → `src-tauri/src/`。
7. 做最小必要修改，不顺手重构无关模块。
8. 按 [验证规则](.agents/core/verification.md) 执行最小充分验证，并明确未验证项。
9. 未获用户明确授权不提交、不推送、不合并或改写历史，并遵守 [Git 贡献与发布规则](.agents/standards/git-contribution-hygiene.md)。

## 代码取舍

- **防过度防御**：几乎不会发生的边界或并发问题，先讲清概率并经用户确认后再加，严禁为“理论上更稳”私自膨胀代码。
- **入口单次校验**：外部数据（文件路径、Tauri IPC 载荷、用户正则、`localStorage` JSON、远端 HTTP/WebDAV 响应等）只在边界校验一次，内部靠类型系统流转，禁止层层重复判断。
- **拒绝提前抽象**：单次使用的逻辑就近内联（至少 2 个长期真实调用方或隔离明确复杂性才抽公共模块），禁止无边界价值的换名/透传包装。
- **控制复杂度**：非必要不用 `try/catch`（禁止 `throw` + 紧邻 `catch` 当局部控制流），能单函数清晰搞定的别硬拆；语义不同路径保持分开，不硬合带开关的函数。
- **严格类型与减法优先**：TS/JS 禁写 `any`（外部/错误边界收窄 `unknown` 后消费）；禁用不安全 `as` 规避类型检查；Rust 遵循强类型与零警告约束。改完默认追求相关代码变少，变多时必须是新的真实业务行为。

## 不要碰的内容

- `node_modules/`
- `dist/`
- `src-tauri/target/`
- `src-tauri/gen/`
- 任何私钥或签名凭据文件（如 `.key`、`.p12`、`TAURI_SIGNING_PRIVATE_KEY`），严禁写入仓库或日志。
- 正版 `/Applications/Typora.app`（如本机存在）。

## 交付要求

每次交付至少说明：

- 改了什么。
- 为什么这么改。
- 做了哪些验证。
- 没有验证什么或还依赖哪些外部环境。
