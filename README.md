<div align="center">

# Xingwen

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](./LICENSE)

**简体中文** | [English](./README.en.md)

基于 Tauri 2、React 19、ProseMirror 与 CodeMirror 6 构建的跨平台所见即所得（WYSIWYG）Markdown 桌面编辑器。

</div>

---

## 简介

本项目是一个 100% 净室（Clean-Room）原创实现的跨平台 Markdown 桌面编辑器，提供开箱即用的即时渲染写作体验与源代码编辑模式，并支持 macOS、Windows 与 Linux 三大桌面平台统一构建与一致的界面交互。

## 核心特性

- **双模式编辑**
  - **所见即所得（ProseMirror）**：即时渲染标题、列表、任务列表、GFM 表格（附带表格工具栏）、代码块语法高亮、图片与链接，支持 Markdown 输入规则、上下文右键菜单、浮动工具栏与智能粘贴。
  - **源代码模式（CodeMirror 6）**：完整的 Markdown 语法高亮、搜索定位与平滑切换。
- **工作区与导航**
  - 多标签页管理、侧边栏文件树与文章列表双视图、实时文件变更监听。
  - 实时文档大纲（Outline）、全局工作区搜索、快速打开（Quick Open）以及置顶式文内查找替换。
- **写作体验与主题**
  - 内置 6 套主题：`GitHub`、`Night`、`Gothic`、`Newsprint`、`Pixyll`、`Whitey`。
  - 支持聚焦模式（Focus Mode）、打字机模式（Typewriter Mode）、实时字数统计以及简体中文 / English 界面切换。
  - 基于 Tailwind CSS v4 与 Radix UI 无头原语打造，确保 macOS、Windows、Linux 下弹窗、下拉框、开关、滑块等控件表现一致。
- **WebDAV 同步**
  - 支持配置 WebDAV 服务进行手动同步，以及按时间间隔或每日固定时间的后台静默定时同步。
- **导出与更新**
  - 支持导出 HTML 与打印导出 PDF。
  - 内置签名校验的应用内在线自动更新（`tauri-plugin-updater` + `tauri-plugin-process`），支持下载进度显示与一键重启更新。

## 下载安装

前往 [GitHub Releases](https://github.com/xcy960815/xingwen/releases) 页面下载对应平台的最新版本安装包：

| 平台    | 架构                      | 安装包格式                                          |
| ------- | ------------------------- | --------------------------------------------------- |
| macOS   | Apple Silicon (`aarch64`) | `*_aarch64.dmg` / `*_aarch64.app.tar.gz`            |
| macOS   | Intel (`x64`)             | `*_x64.dmg` / `*_x64.app.tar.gz`                    |
| Windows | `x64`                     | `*_x64-setup.exe` / `*_x64_en-US.msi`               |
| Linux   | `x64`                     | `*_amd64.AppImage` / `*_amd64.deb` / `*.x86_64.rpm` |

> **macOS 提示**：当前发布的构建尚未进行 Apple 公证签名。首次打开如遇到系统安全拦截，可在「系统设置 -> 隐私与安全性」中点击“仍要打开”，或在终端执行 `xattr -cr /Applications/Xingwen.app` 清除隔离属性后再打开。

## 技术栈

- **桌面外壳**：Tauri 2 (Rust)、`tauri-plugin-dialog`、`tauri-plugin-opener`、`tauri-plugin-updater`、`tauri-plugin-process`
- **前端框架**：React 19、TypeScript（严格模式）、Vite 6、Zustand
- **界面样式**：Tailwind CSS v4 (`@tailwindcss/vite`)、Radix UI Primitives (`dialog` / `select` / `switch` / `slider`)、`lucide-react`
- **编辑引擎**：ProseMirror、CodeMirror 6、`markdown-it`
- **工程工具**：Vitest、ESLint 9、Prettier、Husky

## 本地开发

### 环境要求

- Node.js 22+
- pnpm 10+
- Rust 工具链（`stable`）
- **Linux 额外系统依赖**（Ubuntu / Debian）：

```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev
```

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 启动开发环境（Vite + Tauri 桌面窗口）
pnpm tauri dev

# 构建本地生产安装包
pnpm tauri build
```

### 代码检查与测试

```bash
pnpm format:check   # Prettier 格式校验
pnpm typecheck      # TypeScript 类型检查 (tsc --noEmit)
pnpm lint           # ESLint 检查 (零警告要求)
pnpm test           # Vitest 单元测试
pnpm build          # 前端生产构建

cd src-tauri && cargo test && cargo check   # Rust 单元测试与编译检查
```

## 构建与发布

仓库通过 [.github/workflows/release.yml](./.github/workflows/release.yml) 自动化构建跨平台安装包。推送符合语义化版本的 Git Tag（例如 `v0.1.2`）即可触发 CI：

```bash
git tag v0.1.2
git push origin v0.1.2
```

工作流会自动执行格式/类型/Lint/单元测试，同步 `package.json`、`src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 中的版本号，并发构建 macOS（Apple Silicon & Intel）、Linux 与 Windows 产物发布至 GitHub Releases。

## 目录结构

```text
.
├── src/
│   ├── components/   # 侧边栏、标签页、大纲、查找替换、偏好设置、WebDAV 与通用 UI 原语
│   ├── editor/       # ProseMirror / CodeMirror 6 编辑器、工具栏、快捷键与输入规则
│   ├── markdown/     # markdown-it 解析、序列化、Schema、大纲与字数统计
│   ├── hooks/        # 文件监听、原生菜单桥接与 WebDAV 定时调度 Hook
│   ├── services/     # 文件系统桥接与 HTML 导出服务
│   ├── store/        # Zustand 全局状态管理
│   └── styles/       # Tailwind v4 基础样式与 6 套内置主题样式
└── src-tauri/
    └── src/          # Rust 后端：commands.rs、menu.rs、webdav.rs
```

## 声明

本项目中的所有代码、样式与界面均为 100% 净室（Clean-Room）原创实现，不包含任何 Typora 官方闭源专有代码、资源文件或授权验证机制。

## 开源协议

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE) 协议发布（对除 Anthropic, PBC 及其关联方外的所有人授予 MIT 同等权限）。
