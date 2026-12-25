# 项目总览

## 目录结构

```text
.
├── .github/workflows/release.yml   # 多平台 tag 发布工作流（macOS arm64/x64, Linux, Windows）
├── src/
│   ├── App.tsx                     # 根工作区布局、固定 FindReplaceBar、启动更新提示条
│   ├── i18n.ts                     # 双语字典（zh-CN / en-US）与翻译 helper
│   ├── types.ts                    # 共享 TypeScript 接口与偏好/同步 schema
│   ├── store/appStore.ts           # Zustand 全局状态（tabs、工作区树、偏好、同步、UI）
│   ├── components/
│   │   ├── ui/                     # 跨平台 Radix UI 原语：Dialog、Select、Slider、Switch
│   │   ├── AppDialog.tsx           # Promise 化确认/输入弹窗，替代浏览器原生弹窗
│   │   ├── Sidebar.tsx             # 侧边栏容器、排序控制、视图切换（文件树 vs 文章列表）
│   │   ├── FileTree.tsx            # 递归工作区文件树与文件上下文操作
│   │   ├── OutlinePanel.tsx        # 实时标题大纲导航
│   │   ├── TabBar.tsx              # 多文档标签栏
│   │   ├── FindReplaceBar.tsx      # 固定式文档内查找/替换条
│   │   ├── QuickOpenModal.tsx      # 键盘工作区文件快速切换弹窗
│   │   ├── WorkspaceSearch.tsx     # 跨文件工作区搜索面板/弹窗
│   │   ├── PreferencesModal.tsx    # 编辑器、主题、语言与更新偏好弹窗
│   │   ├── WebDavModal.tsx         # WebDAV 服务及间隔/每日定时同步配置弹窗
│   │   ├── UpdateModal.tsx         # 版本说明、下载进度条与应用内更新触发
│   │   └── StatusBar.tsx           # 模式切换、字数统计、大纲/侧边栏开关
│   ├── editor/
│   │   ├── WysiwygEditor.tsx       # ProseMirror 视图生命周期与 transaction 同步
│   │   ├── SourceEditor.tsx        # CodeMirror 6 视图生命周期、搜索与居中滚动
│   │   ├── CodeBlockView.ts        # 围栏代码块自定义 ProseMirror NodeView + 语言选择
│   │   ├── ImageNodeView.ts        # 本地/远端图片自定义 ProseMirror NodeView
│   │   ├── ContextMenu.tsx         # 自定义编辑器右键菜单（含视口自动翻转子菜单）
│   │   ├── FloatingPopover.tsx     # 链接/图片编辑浮层
│   │   ├── TableToolbar.tsx        # GFM 表格行/列/对齐上下文工具栏
│   │   ├── commands.ts             # ProseMirror 格式化与结构命令
│   │   ├── inputRules.ts           # 实时 Markdown 触发规则（#、列表、任务项、代码块）
│   │   ├── keymap.ts               # 编辑器快捷键绑定
│   │   └── plugins.ts              # 搜索高亮 / scrollMatchIntoView 与选区激活插件
│   ├── markdown/
│   │   ├── schema.ts               # ProseMirror 文档 schema
│   │   ├── parser.ts               # markdown-it -> ProseMirror Doc 解析器
│   │   ├── serializer.ts           # ProseMirror Doc -> Markdown 序列化器
│   │   ├── paste.ts                # 智能 HTML / 纯文本 / Markdown 粘贴归一化
│   │   ├── outline.ts              # 面向 OutlinePanel 的标题提取
│   │   └── stats.ts                # 字数/字符/行数/阅读时长计算
│   ├── hooks/
│   │   ├── useFileWatcher.ts       # 基于轮询的外部文件 mtime 变更检测
│   │   ├── useMenuBridge.ts        # Rust 原生菜单事件监听与状态同步
│   │   └── useWebdavScheduler.ts   # 间隔与每日 HH:mm 静默 WebDAV 同步定时器
│   ├── services/
│   │   ├── fsBridge.ts             # 强类型 Tauri invoke / dialog / opener / updater 边界
│   │   └── exporter.ts             # 独立 HTML 导出生成与打印/PDF 桥接
│   └── styles/
│       ├── base.css                # Tailwind v4 入口 + @theme inline token 映射
│       ├── editor.css              # 共享 #write 正文排版与自定义任务复选框样式
│       └── theme-*.css             # 6 套运行时主题：github, night, gothic, newsprint, pixyll, whitey
└── src-tauri/
    ├── tauri.conf.json             # 窗口配置、asset 协议 scope、打包与 updater 配置
    ├── capabilities/default.json   # Tauri v2 capability 权限声明
    └── src/
        ├── lib.rs                  # 插件初始化、菜单初始化、invoke_handler 注册表
        ├── main.rs                 # 应用入口
        ├── commands.rs             # 文件 I/O、目录遍历、工作区搜索、资源拷贝、mtime、多窗口
        ├── menu.rs                 # 原生桌面菜单栏与 zh-CN/en-US 动态同步
        └── webdav.rs               # WebDAV 连通性测试与双向目录同步
```

## 核心数据流

1. **双模文档编辑**：`WysiwygEditor.tsx`（ProseMirror）与 `SourceEditor.tsx`（CodeMirror 6）共同通过 `useAppStore`（`src/store/appStore.ts`）读写当前标签页的 Markdown 源文本，防止双模漂移。
2. **文件与网络 IPC**：组件和 hooks 统一调用 `src/services/fsBridge.ts` 中的强类型封装，转发到 `src-tauri/src/lib.rs` 注册的 Tauri 命令（`commands.rs`、`menu.rs`、`webdav.rs`）及原生插件（`dialog`、`opener`、`updater`、`process`）。
3. **样式与多主题**：`src/styles/base.css` 将 CSS 主题变量（`--bg-color`、`--text-color`、`--border-color` 等）映射到 Tailwind v4 `@theme inline` token（`bg-bg`、`text-fg`、`border-border` 等），运行时切换 6 套主题无需重建样式。

## 自动化测试分布

- **Markdown 往返**：`src/markdown/__tests__/markdown.test.ts`
- **智能粘贴**：`src/markdown/__tests__/paste.test.ts`
- **字数与字符统计**：`src/markdown/__tests__/stats.test.ts`
- **WebDAV 调度器**：`src/hooks/__tests__/useWebdavScheduler.test.ts`
- **HTML 导出**：`src/services/__tests__/exporter.test.ts`
- **Rust 单元测试**：`src-tauri/src/commands.rs` 与 `src-tauri/src/webdav.rs` 内的 `#[cfg(test)]` 模块
