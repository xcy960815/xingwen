<div align="center">

# Xingwen

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](./LICENSE)

[简体中文](./README.md) | **English**

A cross-platform WYSIWYG Markdown desktop editor built with Tauri 2, React 19, ProseMirror, and CodeMirror 6.

</div>

---

## Overview

This project is a 100% clean-room original implementation of a cross-platform Markdown desktop editor. It combines an instant-rendering WYSIWYG writing experience with a full source-code mode, delivering consistent UI behavior and automated builds across macOS, Windows, and Linux.

## Key Features

- **Dual Editing Modes**
  - **WYSIWYG Mode (ProseMirror)**: Live rendering for headings, lists, task lists, GFM tables (with a contextual table toolbar), syntax-highlighted code blocks, images, and links, complete with Markdown input rules, context menus, floating popovers, and smart paste.
  - **Source Mode (CodeMirror 6)**: Full Markdown syntax highlighting, search integration, and seamless mode switching.
- **Workspace & Navigation**
  - Multi-tab document management, dual sidebar views (File Tree and Article List), and live file watching.
  - Real-time Document Outline, Workspace Search, Quick Open modal, and a pinned Find & Replace bar.
- **Writing Experience & Themes**
  - 6 built-in themes: `GitHub`, `Night`, `Gothic`, `Newsprint`, `Pixyll`, and `Whitey`.
  - Focus Mode, Typewriter Mode, live word/character statistics, and Simplified Chinese / English UI switching.
  - Built with Tailwind CSS v4 and Radix UI headless primitives for consistent dialogs, selects, switches, and sliders across macOS, Windows, and Linux.
- **WebDAV Sync**
  - Supports manual WebDAV sync as well as silent background scheduled sync by interval or daily fixed time.
- **Export & Updates**
  - HTML export and PDF printing support.
  - Built-in signed in-app auto-updater (`tauri-plugin-updater` + `tauri-plugin-process`) with download progress and one-click relaunch.

## Download & Installation

Download the latest installers for your platform from [GitHub Releases](https://github.com/xcy960815/xingwen/releases):

| Platform | Architecture              | Installer Formats                                   |
| -------- | ------------------------- | --------------------------------------------------- |
| macOS    | Apple Silicon (`aarch64`) | `*_aarch64.dmg` / `*_aarch64.app.tar.gz`            |
| macOS    | Intel (`x64`)             | `*_x64.dmg` / `*_x64.app.tar.gz`                    |
| Windows  | `x64`                     | `*_x64-setup.exe` / `*_x64_en-US.msi`               |
| Linux    | `x64`                     | `*_amd64.AppImage` / `*_amd64.deb` / `*.x86_64.rpm` |

> **macOS Note**: Release builds are currently unsigned/unnotarized. If macOS Gatekeeper blocks the app on first launch, allow it under **System Settings -> Privacy & Security** or run `xattr -cr /Applications/Xingwen.app` in Terminal.

## Tech Stack

- **Desktop Shell**: Tauri 2 (Rust), `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-updater`, `tauri-plugin-process`
- **Frontend**: React 19, TypeScript (strict), Vite 6, Zustand
- **UI & Styling**: Tailwind CSS v4 (`@tailwindcss/vite`), Radix UI Primitives (`dialog` / `select` / `switch` / `slider`), `lucide-react`
- **Editors**: ProseMirror, CodeMirror 6, `markdown-it`
- **Tooling**: Vitest, ESLint 9, Prettier, Husky

## Local Development

### Prerequisites

- Node.js 22+
- pnpm 10+
- Rust toolchain (`stable`)
- **Additional Linux system dependencies** (Ubuntu / Debian):

```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev
```

### Common Commands

```bash
# Install frontend dependencies
pnpm install

# Run in development mode (Vite + Tauri window)
pnpm tauri dev

# Build local production bundle
pnpm tauri build
```

### Verification & Testing

```bash
pnpm format:check   # Prettier formatting check
pnpm typecheck      # TypeScript type check (tsc --noEmit)
pnpm lint           # ESLint check (0 warnings)
pnpm test           # Vitest unit tests
pnpm build          # Frontend production build

cd src-tauri && cargo test && cargo check   # Rust unit tests & check
```

## Build & Release

Cross-platform builds are automated via [.github/workflows/release.yml](./.github/workflows/release.yml). Pushing a semantic version Git tag (e.g., `v0.1.2`) triggers CI:

```bash
git tag v0.1.2
git push origin v0.1.2
```

The workflow runs formatting, typecheck, lint, and unit tests, synchronizes the version across `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, builds installers for macOS (Apple Silicon & Intel), Linux, and Windows, and publishes them to GitHub Releases.

## Project Structure

```text
.
├── src/
│   ├── components/   # Sidebar, tabs, outline, find/replace, preferences, WebDAV, and UI primitives
│   ├── editor/       # ProseMirror & CodeMirror 6 editors, toolbars, keymaps, and input rules
│   ├── markdown/     # markdown-it parser, serializer, schema, outline, and stats
│   ├── hooks/        # File watcher, native menu bridge, and WebDAV scheduler hooks
│   ├── services/     # Filesystem bridge and HTML exporter
│   ├── store/        # Zustand application store
│   └── styles/       # Tailwind v4 base styles and 6 built-in themes
└── src-tauri/
    └── src/          # Rust backend: commands.rs, menu.rs, webdav.rs
```

## Disclaimer

All code, styles, and UI components in this repository are 100% clean-room original implementations. This project contains no proprietary Typora source code, assets, or licensing mechanisms.

## License

This project is licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE) (permissive MIT-style terms for everyone except Anthropic, PBC and its affiliates).
