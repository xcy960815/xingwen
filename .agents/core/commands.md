# 命令入口

所有前端命令以仓库根目录 `package.json` 的真实 `scripts` 为准；Rust 命令在 `src-tauri/` 目录执行。

## 前端与桌面开发

```bash
pnpm install              # 安装依赖
pnpm dev                  # 启动 Vite 前端开发服务器
pnpm preview              # 预览前端构建产物
pnpm tauri dev            # 启动 Tauri 桌面开发窗口
```

## 检查、测试与格式化

```bash
pnpm format               # prettier --write .
pnpm format:check         # prettier --check .
pnpm typecheck            # tsc --noEmit
pnpm lint                 # eslint src --max-warnings 0
pnpm lint:fix             # eslint src --fix
pnpm test                 # vitest run
```

局部格式化文档时，仅对改动文件执行：

```bash
pnpm exec prettier --write AGENTS.md .agents
```

## 构建与 Rust 检查

```bash
pnpm build                # vite build
cd src-tauri && cargo test && cargo check
```

## 发布与变更日志

```bash
pnpm changelog            # changelogen --output CHANGELOG.md
pnpm tauri build          # 需要环境变量 TAURI_SIGNING_PRIVATE_KEY（因启用 createUpdaterArtifacts）
```

> 推送匹配 `v*` 的 git tag（如 `git tag v0.1.2 && git push origin v0.1.2`）会自动触发 `.github/workflows/release.yml` 四平台矩阵构建与发布。详细签名与 CI 不变量见 [Git 贡献与发布规则](../standards/git-contribution-hygiene.md)。
