# 文档归属规则

本项目将文档分为长期规则与阶段性材料两类：

- `.agents/`：长期有效、反复指导 AI 和开发者实现、排障、验证与发布的执行规则和稳定知识。
- `docs/`：本仓当前未建立对外文档站；如需存放阶段性材料或历史留底，统一使用 `docs/temporary/` 与 `docs/archive/`。

## 目录边界

- **根 `AGENTS.md`**：薄入口、技术栈事实、红线约束与规则索引。
- **`.agents/core/`**：项目总览、命令入口、决策门槛、文档归属与验证规则。
- **`.agents/standards/`**：代码纪律、UI/样式、Git 贡献与发布等跨模块规范。
- **`.agents/modules/`**：编辑器/Markdown、Tauri/Rust 等模块边界与不变量。
- **`docs/temporary/`**：尚未收口的临时方案、联调记录或排障草稿。任务完成后删除，或将稳定结论吸收至 `.agents/` 后归档。
- **`docs/archive/`**：已吸收或已过期的历史方案、复盘与旧记录，新任务默认不读。
- **`README.md` / `README.en.md`**：面向用户的双语简介、功能与使用入口，不承担内部开发规则。

## 写文档时的默认动作

1. 长期规则直接写入 `.agents/` 对应子目录。
2. 临时记录写入 `docs/temporary/`，收口后把稳定结论吸收到 `.agents/` 并移入 `docs/archive/`。
3. 所有 Markdown 文件均受 Prettier 格式化与 `.gitattributes` LF 行尾约束。
4. 严禁将密钥、私钥（`.key` / `.p12` / `TAURI_SIGNING_PRIVATE_KEY`）、WebDAV 密码或任何专有产品源码/资源写入文档。
