# 代码纪律

本规则适用于仓库内所有 TypeScript、React、CSS 和 Rust 代码。

## 1. 防过度防御

- 不为 TypeScript 类型、Rust enum/struct 或内部模块契约已保证不可能出现的状态添加防御性 `if`、判空或 fallback 分支。
- 若存在确实值得关注的低概率边界或并发竞态，先向用户说明真实概率并获确认后再添加防御代码。

## 2. 入口单次校验

不可信外部数据**只在入口边界校验一次**，转为强类型域对象后在内部流转，禁止层层重复校验：

- 文件系统路径与 Tauri IPC 载荷（`src/services/fsBridge.ts` 与 `src-tauri/src/*.rs`）
- 用户输入的正则与搜索表达式（`FindReplaceBar.tsx`、`WorkspaceSearch.tsx`、`src-tauri/src/commands.rs`）
- `localStorage` 持久化 JSON（`src/store/appStore.ts`）
- 远端 HTTP/WebDAV 响应（`src-tauri/src/webdav.rs` 及更新检查逻辑）

## 3. 拒绝提前抽象

- 单次使用的逻辑就近内联，不抽一次性 helper 或无意义的透传包装函数。
- 仅在至少 2 个真实调用方长期复用相同非平凡逻辑，或需要隔离明确复杂性时，才抽取公共模块。

## 4. 控制复杂度

- 避免不必要的 `try/catch`；仅在操作可能合理失败且需要有意义恢复或用户可读错误提示的边界捕获错误，禁止 `throw` + 紧邻 `catch` 当局部控制流。
- 优先使用扁平结构与早返回，避免深层嵌套。
- 保持单函数职责聚焦、简短可读；语义不同的路径保持分开。

## 5. 严格类型（TypeScript & Rust）

- **禁写 `any`**；TypeScript 运行在 strict 模式（`tsc --noEmit`）。
- 仅在外部数据或错误 `catch` 边界使用 `unknown`，并在访问属性前显式收窄（`typeof`、`instanceof`、类型守卫）。
- **禁止使用不安全 `as` 断言压制或绕过类型错误**；优先使用泛型、可辨识联合类型或类型谓词。
- 保持 ESLint 零警告（`eslint src --max-warnings 0`）以及 Rust `cargo check` / `cargo test` 干净通过。

## 6. 代码整洁

- 注释解释**为什么**，而非重复代码做了**什么**；保留与本轮无关的既有注释和文档字符串。
- 禁止遗留 `TODO`/`FIXME` 占位符、`console.log`/`dbg!` 调试输出、注释掉的代码块或孤立导出。

## 7. Clean-Room 原创性红线

- 每个源文件、样式表、图标、菜单文案和 UI 组件都必须是 100% 原创 Clean-Room 实现。
- 严禁拷贝、移植、打包或引用任何 Typora 专有二进制、源码、资源或授权机制。
