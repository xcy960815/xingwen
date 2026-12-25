# Tauri 与 Rust 后端模块

修改 `src-tauri/` 或 `src/services/fsBridge.ts` 时必须遵守以下规则。

## 1. IPC 边界与命令注册

- 所有 Tauri 命令统一在 `src-tauri/src/lib.rs`（`tauri::generate_handler![...]`）注册。
- 前端强类型封装统一集中在 `src/services/fsBridge.ts`，避免把裸 `invoke(...)` 字符串散落在 UI 组件或 Zustand action 中。
- 保持 `src/types.ts` 中的 TypeScript 载荷类型与 Rust `serde::{Serialize, Deserialize}` 结构体严格对齐（`camelCase` / `snake_case` 字段名一致）。

## 2. 输入校验与安全边界

在 Rust 命令入口（`commands.rs`、`webdav.rs`）对不可信外部输入做一次校验：

- 执行磁盘 I/O 或资源复制前归一化并校验文件路径。
- 发起网络请求前校验远端 URL 与 HTTP scheme。
- 安全处理用户提供的正则表达式，并通过 `Result<T, String>` 返回可读错误。

严禁在日志、纯错误字符串中记录或回显用户凭证（如 WebDAV 密码）。任何新增的 Tauri 插件权限或 protocol scope 必须在 `src-tauri/capabilities/default.json` 和 `src-tauri/tauri.conf.json` 中显式声明。

## 3. 原生菜单与事件桥

- `src-tauri/src/menu.rs` 同时构建 `"zh-CN"` 与 `"en-US"` 原生桌面菜单。
- 保持菜单项 ID 在 `menu.rs`（Rust）与 `src/hooks/useMenuBridge.ts`（TypeScript）间同步，并确保 `sync_menu` 准确刷新最近文件/工作区与本地化标签。

## 4. WebDAV 与自动更新插件

- `webdav.rs` 中必须为 `reqwest` HTTP 客户端设置显式请求超时，避免离线或不可达服务导致后台任务挂起。
- 应用更新使用 `tauri-plugin-updater` + `tauri-plugin-process`，通过 `src-tauri/tauri.conf.json`（`pubkey` + GitHub Releases `latest.json` 端点）配置，并在 `src/services/fsBridge.ts` 中封装；严禁将更新签名私钥存入仓库。
- 每次修改 Rust 代码后运行 `cd src-tauri && cargo test && cargo check`，并为解析、路径处理与同步逻辑补充 `#[cfg(test)]` 单元测试。
- macOS 代码签名证书、TCC 持久化与本地安装安全（严禁覆盖 `/Applications/Typora.app`）见 [Git 贡献与发布规则](../standards/git-contribution-hygiene.md)。
