# Project Guidelines (`AGENTS.md`)

> Root index for AI coding agents working on this repository. Read the **Always-On Core Rules** below first, then load only the task-relevant specification files under `.agents/`.

## Tech Stack

- **Shell**: Tauri 2 (Rust) + `tauri-plugin-dialog` + `tauri-plugin-opener`
- **Frontend**: React 19 + TypeScript (strict) + Vite 6 + Zustand + `lucide-react`
- **UI & Styling**: Tailwind CSS v4 (`@tailwindcss/vite`) + Radix UI Primitives (`@radix-ui/react-{dialog,select,switch,slider}`)
- **Editors**: ProseMirror (`prosemirror-{state,view,model,tables,schema-list,inputrules,history,keymap}`) + CodeMirror 6 + `markdown-it`
- **Tests / Tooling**: Vitest + ESLint 9 + Prettier + Husky + Cargo test

## Always-On Core Rules

1. **防过度防御**: Never add defensive checks or fallback branches for impossible states or invariants guaranteed by TypeScript/Rust types.
2. **入口单次校验**: Validate external inputs once at the boundary (paths, IPC payloads, regex strings, `localStorage` JSON, HTTP responses); flow typed data internally.
3. **拒绝提前抽象**: Inline single-use logic; do not introduce pass-through wrappers or premature helpers.
4. **控制复杂度**: Avoid unnecessary `try/catch`; prefer early returns over deep nesting; keep single functions concise.
5. **Strict Types**: Never use `any` or unsafe `as` casts. Use `unknown` only at external/error boundaries and narrow before use.
6. **Cleanliness**: Comments explain _why_, never _what_. Zero TODOs, debug logs, commented-out code, or orphan exports.
7. **Clean-Room Originality**: 100% original clean-room implementation. Zero proprietary Typora code, assets, or licensing mechanisms.
8. **Cross-Platform UI Parity**: Never use browser-native `alert`/`confirm`/`prompt`, `<select>`, or native inputs for switches/sliders/time; use `AppDialog`, Radix UI primitives in `src/components/ui/`, and canonical Tailwind v4 theme tokens.
9. **Verify Before Push**: Run formatting, typecheck, lint, tests, build, and Rust checks before committing or pushing to `origin/main`.

## Rule & Context Index (`.agents/`)

| Document                                                           | Scope                                                                                                                | Read When                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| [architecture.md](./.agents/architecture.md)                       | Directory map, state/IPC data flow, theme CSS pipeline, test layout                                                  | Onboarding or modifying cross-module flows      |
| [code-discipline.md](./.agents/rules/code-discipline.md)           | Code discipline, typing boundaries, error handling, clean-room rules                                                 | Before any code or refactor change              |
| [ui-and-styling.md](./.agents/rules/ui-and-styling.md)             | Radix UI primitives, Tailwind v4 canonical classes, 6-theme tokens, i18n, focus/overlay rules                        | Touching components, modals, menus, or CSS      |
| [editor-and-markdown.md](./.agents/rules/editor-and-markdown.md)   | ProseMirror, CodeMirror 6, Markdown round-trip invariants, search scroll, NodeViews                                  | Touching `src/editor/` or `src/markdown/`       |
| [tauri-and-rust.md](./.agents/rules/tauri-and-rust.md)             | Tauri IPC boundary (`fsBridge.ts` ↔ `src-tauri/src/`), commands, menu, WebDAV, updater                               | Touching Rust backend or Tauri IPC/capabilities |
| [workflow-and-release.md](./.agents/rules/workflow-and-release.md) | Verification gate, LF/Prettier, Husky/Conventional Commits, CI release, macOS CI signing, local macOS install safety | Committing, releasing, or editing CI/tooling    |

## Quick Verification Commands

```bash
pnpm format && pnpm format:check
pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd src-tauri && cargo test && cargo check
```
