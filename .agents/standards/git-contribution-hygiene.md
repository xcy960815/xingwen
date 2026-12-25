# Git 贡献、CI 与发布规则

本文件约束 AI 与开发者在本仓库中的提交身份、commit message、分支合并方式、Hooks、格式化/行尾、网络回退、CI 发布与 macOS 签名/本地安装安全规则。

提交、推送、合并、打 tag 及其准备操作仅在用户明确授权时执行；授权提交不等于授权推送或改写历史。

## 固定提交身份

本项目提交身份统一使用：

```text
xcy960815 <18763006837@163.com>
```

执行已授权提交前核查：

```bash
git config user.name
git config user.email
git var GIT_AUTHOR_IDENT
git var GIT_COMMITTER_IDENT
```

若出现本机临时身份（如 `opera@macbookpro16.lan`、`Alikaaa`、`MacBook-Pro` 等），先在本仓库修正：

```bash
git config user.name xcy960815
git config user.email 18763006837@163.com
```

## 禁止 AI 协作者尾注

commit 只能归属于项目维护者本人，严禁在 commit message 中出现任何 AI 协作者、生成器或工具尾注：

```text
Co-Authored-By: ...
Generated with ...
noreply@anthropic.com
cursoragent@cursor.com
```

原因：GitHub 会识别 `Co-Authored-By` 并将 AI 账号计入仓库 contributors。

## 分支与 PR 合并

- 分支合入默认分支 `main` 统一使用 **Merge commit**，保留源分支原始提交与合并节点。
- GitHub PR 选择 **Create a merge commit / Merge pull request**（`gh pr merge --merge`），不使用 **Squash and merge** 或 **Rebase and merge**。
- 本地合并分支使用 `git merge --no-ff <分支名>`，即使可快进也保留合并节点。

## 格式化、行尾与本地 Hooks

- `.gitattributes` 强制文本文件使用 **LF (`\n`)** 行尾（`* text=auto eol=lf`），避免 Windows CI 出现 CRLF 校验失败。
- Prettier 格式化 `.ts`、`.tsx`、`.css`、`.json`、`.yml` 与 `.md`（含 `README*.md`、`AGENTS.md`、`.agents/**/*.md`）。改动代码或文档后运行 `pnpm exec prettier --write <改动文件>` 或 `pnpm format:check`。
- `.husky/pre-commit`：执行 `pnpm exec lint-staged` 与 `pnpm typecheck`。
- `.husky/commit-msg`：校验 Conventional Commits 格式（`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`），允许 `Merge ` / `Revert ` 前缀。
- 不要绕过钩子或提交临时文件、构建产物。

## 推送前检查与网络回退

`origin` 地址为 `https://github.com/xcy960815/xingwen.git`（默认分支 `main`）。

推送前检查待推送提交是否包含 AI 尾注或异常身份：

```bash
git log origin/main..HEAD --format='%an <%ae>%n%cn <%ce>%n%B' \
  | rg -n 'Claude|claude|anthropic|Cursor|cursoragent|Co-Authored-By|Co-authored-by|Generated with'
```

检查无输出后再推送。普通 `git push` 出现 HTTP/2 framing layer 错误、超时或重置时，使用 HTTP/1.1 重试：

```bash
git -c http.version=HTTP/1.1 push origin HEAD
```

若后续使用 SSH 通道且 22 端口被拦截，可临时改走 GitHub 官方 SSH over 443（不修改 `~/.ssh/config` 或 `origin`）：

```bash
GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o HostName=ssh.github.com -o Port=443" git push origin HEAD
```

## CI 与多平台发布（`.github/workflows/release.yml`）

- 推送 git tag（如 `git tag v0.1.2 && git push origin v0.1.2`）自动触发发布工作流。
- 矩阵构建 4 个目标：
  1. `macos-latest`（`aarch64-apple-darwin`）
  2. `macos-latest`（`x86_64-apple-darwin`）
  3. `ubuntu-22.04`（`x86_64-unknown-linux-gnu`）
  4. `windows-latest`（`x86_64-pc-windows-msvc`）
- **关键 CI 不变量**：
  - Windows runner 上必须在 `actions/checkout@v7` 前保留 `git config --global core.autocrlf false`，确保 LF 文件通过 `pnpm format:check`。
  - `pnpm format:check && pnpm typecheck && pnpm lint && pnpm test` 必须保留在 tag 版本同步步骤（修改 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`）**之前**。
  - 矩阵构建阶段保持 `releaseDraft: true` 与 `includeUpdaterJson: true`，统一由依赖的 `publish-release` job 发布，避免并行目标竞争 `latest.json`。
  - 因启用 `createUpdaterArtifacts`，本地 `pnpm tauri build` 需要 shell 环境中提供 `TAURI_SIGNING_PRIVATE_KEY`。

## macOS 自签名代码签名（TCC 持久化）

- **原因**：未签名/ad-hoc 构建的 macOS TCC 文件夹授权（如 `~/Documents`）绑定二进制 `cdhash`，每次更新都会重置权限。使用稳定证书签名后，TCC 绑定至 `com.xcy960815.typora` + 证书指纹。
- **证书与 Secret**：10 年期自签名 X.509 代码签名证书（`/CN=Mac Development: Xingwen/O=Xingwen/OU=XINGWEN`，有效期至 `2036-12-04`，SHA-1 `81:8D:A0:4D:43:3E:A3:C9:3E:DB:C5:42:B8:DB:33:AA:75:8B:95:D4`），存于 GitHub Secrets：`APPLE_CERTIFICATE`（base64 PKCS#12）、`APPLE_CERTIFICATE_PASSWORD` 与 `APPLE_SIGNING_IDENTITY`。
- **不变量**：
  - 轮换证书时，`tauri-macos-sign` 要求 `CN` 使用 Apple 识别的前缀（如 `Mac Development:`）并设置 `OU`。
  - 保持 `Trust macOS signing certificate` 步骤位于 `tauri-apps/tauri-action@v0` 之前，确保 CI runner 上的 `codesign` 信任该自签名根证书。
  - 不要在 `src-tauri/tauri.conf.json` 中硬编码 `bundle.macOS.signingIdentity`，以免阻塞本地未签名构建。
  - 严禁将任何私钥（`.key` / `.p12`）提交至仓库。
- **新 Mac 初始化信任**：
  `sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain ~/.config/xingwen/xingwen-codesign.crt`

## 本地 macOS 安装安全

- 若本机存在正版授权的 Typora（`/Applications/Typora.app`，`abnerworks.Typora`），**严禁覆盖**。
- 本地开发/测试构建统一安装至 `/Applications/Xingwen.app`（产品名 `Xingwen`，identifier `com.xcy960815.typora`）。
