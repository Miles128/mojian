# AGENTS.md

本文件为 AI 编码助手提供 **墨笺 (Mojian)** 仓库的工作指南。

## 1. 项目定位

- 快速、纯粹的 Markdown 笔记编辑器：Tauri v2 壳 + 纯 Rust 后端 + 原生 TS/CodeMirror 6 前端。
- **无 Python sidecar**，无 RAG/AI/采集/语义等模块。新增功能前先确认它属于「笔记编辑」主线。
- 相对路径必须经 `fs_ops::ensure_within` 校验；所有用户内容写文件走 `fs_ops::atomic_write`。

## 2. 技术栈与构建

- 前端：TypeScript（`webui/js/*.ts`），esbuild 打包为 IIFE `webui/dist/main.js`（`scripts/build-webui.mjs`），静态 `index.html` 与 `styles/*.css` 一并复制到 `webui/dist/`。
- 后端：Rust（`src-tauri/src/`），命令通过 `#[tauri::command]` 暴露，前端统一经 `webui/js/api.ts` 调用（`window.__TAURI__`，`withGlobalTauri: true`，无 npm `@tauri-apps/api` 依赖）。
- 命令：

```bash
npm install
cargo tauri dev              # beforeDevCommand 自动 npm run build:webui
npm run build:webui:min      # 生产前端构建
npm run typecheck            # tsc --noEmit
npm test                     # 前端纯函数测试（node --test）
cd src-tauri && cargo test   # Rust 测试（需先存在 webui/dist，否则 generate_context 失败）
```

## 3. 约定

- 模块单一职责：渲染逻辑放 `tree.ts`/`preview.ts`/`tabs.ts`/`editor.ts`，Live Preview 装饰在 `live-preview.ts`、控件在 `live-widgets.ts`，纯路径/解析工具在 `markdown-utils.ts`，Markdown 渲染在 `markdown-render.ts`，高亮在 `highlight.ts`，流程编排集中在 `main.ts`。
- 仅中文界面，不做多语言；用户可见文案放 `i18n.ts`（单份中文字典），Rust 错误信息直接用中文。
- 主题颜色只用 `styles/variables.css` 的 CSS 变量，不写死色值（CodeMirror 主题用 `var(--*)`）。
- 文件写入必须原子（临时文件 + rename）并保留原权限。
- 删除操作走系统废纸篓，不调用 `remove_file`/`remove_dir_all` 删除用户笔记。
- 外部文件变更：`watcher.rs` 发射 `workspace-changed`（相对路径数组，150ms 防抖），`main.ts:handleFsEvents` 负责重载/冲突提示。
- 保存冲突靠 `expected_mtime`；冲突返回 `{ conflict: true }` 由前端弹窗决定覆盖/重载/取消。关闭标签页、批量关闭、切换工作区都必须经 `main.ts:saveTab`，取消或失败时中止操作，不得无声覆盖或提前清 `dirty`。
- `prefs.json` 位于 `app_config_dir()`，只存 UI 偏好与最近工作区，不存笔记内容。
- 不提交 `webui/dist/`、`node_modules/`、`src-tauri/target/`、`src-tauri/gen/`。

## 4. 关键实现提示

- `fs_ops::normalize_rel` 拒绝绝对路径、`..` 和 `:`；`ensure_within` 对存在的路径 canonicalize，防止符号链接逃逸。
- `list_dir` 只返回目录与 `.md/.markdown/.mdown/.txt`，跳过隐藏文件、`node_modules`、`target`、`__pycache__` 和符号链接。
- 搜索在 `spawn_blocking` 中执行，最多遍历 20000 个笔记文件；每文件读取上限 2MB、最多 3 条内容命中、总计 200 条命中。`read_note` 单文件读取上限 32MB。
- 图片预览：`assetProtocol` 开启，`set_workspace` 时调用 `asset_protocol_scope().allow_directory(root, true)`；前端用 `convertFileSrc` 改相对 `src`。
- 应用标识 `com.sihai.mojian`，产品名「墨笺」，crate 名 `mojian`。
