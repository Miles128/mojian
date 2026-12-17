# 墨笺 (Mojian)

快速、纯粹的 Markdown 笔记编辑器。Tauri v2 + Rust + CodeMirror 6，**无 Python 后端**，启动快、依赖少。

## 功能

- 打开工作区文件夹（本地目录即笔记库），记住最近工作区与上次打开文件
- 文件树：懒加载、展开/折叠、右键新建笔记/文件夹、重命名、删除（走系统废纸篓）、在 Finder 中显示
- 标签页：多文件打开、脏标记、中键/按钮关闭
- 编辑：CodeMirror 6，支持源码 / 分栏 / 所见即所得 / 预览四种布局，`Cmd/Ctrl+S` 立即保存
  - 所见即所得（Live Preview）：隐藏 Markdown 标记，标题、粗斜体、链接、行内代码、引用、列表/任务复选框、代码块卡片、图片、分隔线直接呈现；光标所在行自动显示源码便于精确编辑，可点击复选框切换待办
- 自动保存：停止输入 500ms 后原子写（临时文件 + rename），保留文件权限与 frontmatter
- 预览：marked + DOMPurify + highlight.js，本地图片（Tauri asset protocol）、相对链接点击打开
- 搜索：文件名 + 全文（包含行号和片段），点击结果跳转对应行
- 外部修改：文件监听（notify 防抖），未修改时自动重载；有未保存修改时保存前弹窗选择覆盖/重载
- 明暗/跟随系统主题，中文 / English 界面

## 明确不做

AI 对话、RAG/向量、LLM 设置、文档转换/采集、wiki/综述、链接索引、语义图谱、Books、CLI Agent、任务中心。

## 开发

```bash
npm install
cargo tauri dev             # 自动先执行 npm run build:webui
```

其他命令：

```bash
npm run build:webui         # 生成 webui/dist（dev，含 sourcemap）
npm run build:webui:min     # 生产压缩（约 880 KB）
npm run typecheck           # tsc --noEmit
cd src-tauri && cargo test  # Rust 单元测试
```

## 结构

```
src-tauri/src/
  lib.rs         Tauri 入口与命令注册
  commands.rs    ~16 个 #[tauri::command]
  fs_ops.rs      路径校验/原子写/CRUD/搜索安全边界 + 单元测试
  search.rs      文件名与全文搜索
  watcher.rs     notify 文件监听（150ms 防抖，emit workspace-changed）
  state.rs       工作区状态与 prefs.json
webui/
  index.html
  styles/        variables / layout / components / preview / live
  js/
    main.ts      控制器：标签页、自动保存、布局、监听事件
    api.ts       Tauri invoke 封装
    state.ts     tabs / workspace / prefs 状态
    editor.ts    CodeMirror 6 封装（含模式切换 Compartment）
    live-preview.ts  所见即所得装饰（隐藏标记、控件、图片/复选框）
    preview.ts   Markdown 渲染
    tree.ts      文件树
    search.ts    搜索面板
    tabs.ts      标签栏渲染
    theme.ts / i18n.ts / ui.ts
scripts/build-webui.mjs
```

## 数据与权限

- 应用配置：`~/Library/Application Support/com.sihai.mojian/prefs.json`（主题、布局、语言、上次工作区/文件、最近工作区）
- 笔记只保存在用户打开的工作区目录；写操作拒绝绝对路径、`..` 与指向工作区外的符号链接
- 删除走系统废纸篓（`trash` crate），不直接擦除
