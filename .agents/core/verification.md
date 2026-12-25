# 验证规则

验证按改动风险选择最小充分集合；通过且无未解决风险时停止扩展，失败或出现新风险时继续针对性排查。

## 默认与分级验证矩阵

| 改动类型                                | 最小验证                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 文档（`AGENTS.md`、`.agents/`、README） | 本地相对链接存在、关键词与禁令检查、`pnpm exec prettier --check AGENTS.md .agents`、`git diff --check` |
| UI 组件、样式、i18n                     | `pnpm format:check`、`pnpm typecheck`、`pnpm lint`；按影响核查深浅/6 主题与 `zh-CN`/`en-US` 文案       |
| 编辑器 / Markdown / 粘贴                | 上项 + `pnpm test`（覆盖 `src/markdown/__tests__/`），涉及构建风险时补 `pnpm build`                    |
| WebDAV 调度 / HTML 导出                 | `pnpm typecheck`、`pnpm lint`、`pnpm test`（`useWebdavScheduler` / `exporter`）                        |
| Rust 后端 / Tauri IPC                   | `cd src-tauri && cargo test && cargo check` + 前端 `pnpm typecheck && pnpm lint`                       |
| 打包配置 / CI / 发布前                  | 全量检查（见下节）                                                                                     |

## 全量验证命令（提交/推送代码或发布前）

```bash
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
cd src-tauri && cargo test && cargo check
```

门槛要求：零 ESLint 警告（`--max-warnings 0`）、零 Prettier 差异、零 TypeScript 错误、全部单元/Rust 测试通过。

> 本地执行 `pnpm tauri build` 时，因启用了 `createUpdaterArtifacts`，需在 shell 环境中提供 `TAURI_SIGNING_PRIVATE_KEY`。若未配置签名密钥或无法在真实平台启动原生窗口，须在交付中明确标注未验证项。

## 关键专项验证点

- **编辑器双模与搜索**：验证 `wysiwyg` ↔ `source` 切换不丢失内容、任务列表/表格/代码块/图片往返一致、搜索上/下一个自动滚动到视口内。
- **跨平台控件**：确认未引入原生 `alert`/`confirm`/`prompt`/`<select>`/`<input type="checkbox"|"range"|"time">`。
- **安全性**：确认未泄露 WebDAV 密码或私钥，新增权限与 protocol scope 均已写入 `src-tauri/capabilities/default.json` 与 `src-tauri/tauri.conf.json`。
- **macOS 本地安装安全**：测试安装仅针对 `/Applications/Xingwen.app`，绝不触碰 `/Applications/Typora.app`。

## 交付说明清单

最终回复至少包含：

- 改了什么。
- 为什么这么改。
- 做了哪些验证。
- 没有验证什么或还依赖哪些外部环境。
