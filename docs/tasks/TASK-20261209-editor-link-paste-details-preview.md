# TASK-20261209-editor-link-paste-details-preview：链接非包容输入、粘贴 Markdown 渲染与折叠区预览字数修复

- 记录日期：2026-12-09（事实截至本次工作，不表示实时进度）
- 模块与关键词：MemoEditor、TipTap Link、inclusive、粘贴 Markdown、无序列表、Details、ClampedSection、visibleCharacterCount、remarkPreview
- 维护归属：当前会话（`conversation://276a0dc4-7881-428e-b679-b5d6866892e5`），工作分支 `fix/editor-link-paste-details-preview`
- 代码基线：`2bdd02a4`（`main` / `castor-v0.17.0`）
- 关联任务：[编辑器分组与折叠编辑](TASK-20260926-editor-controls-folding.md)、[图片预览与粘贴自动链接](TASK-20261114-image-preview-and-paste-links.md)、[列表间距、默认展开与选区复制优化](TASK-20261129-list-spacing-expand-copy.md)

## 背景与目标

用户基于实际使用提出三项编辑器与列表预览问题：

1. **链接末尾继续输入会被自动加入链接文本**：在编辑框内粘贴、插入或点击至链接末尾继续打字时，新增文字被吸收进 `<a>` 链接内。
2. **粘贴 Markdown 文本未自动转换渲染**：将 Markdown（如无序列表 `- ...`）粘贴进编辑框时保持原始纯文本，仅少数行内标记生效。
3. **短卡片内含折叠区却误出现「展开」收起按钮**：卡片仅有一行待办和一个收起的 `<details>` 标题框，高度远低于高度折叠阈值，底部却出现渐变遮罩与「展开」按钮。

## 验收标准

- [x] 编辑框中光标停在链接末尾或开头继续输入（含插入链接与粘贴链接后继续输入）生成普通文本，不再并入链接；链接中间编辑与 `http(s)://` 自动成链保持正常。
- [x] 编辑框常规粘贴 Markdown 纯文本（及 VS Code / 聊天软件等无语义包裹 HTML）时，自动转换渲染无序列表（`-` / `*` / `+` 与嵌套）、有序列表、待办、标题、引用、代码块、表格、分割线、链接、行内格式与可编辑折叠区；同时保留 `Shift+Cmd/Ctrl+V` 纯文本粘贴、代码块内粘贴、Memos 内部复制、网页语义富文本 HTML 及选字粘贴 URL 成链。
- [x] 默认收起的 `<details>` 折叠区隐藏正文不再计入列表预览字数（`visibleCharacterCount`）与预览截断配额（`remarkPreview`），仅计入可见的 `<summary>` 标题；`<details open>` 保持计入正文。
- [x] 前端自动化检查、发布说明校验及内置浏览器桌面 `1440×900` 与手机 `430×932`、`430×739` 真实运行验收通过。

## 讨论结论

- 2026-12-09 排查确认截图卡片收起确为折叠区与「列表预览字数（`previewCharacters`）」叠加所致：`visibleCharacterCount` 与 `remarkPreview` 把 `<details>` 闭合前的隐藏正文全部计入了可见字数，同时漏计 HTML 块里的 `<summary>` 标题。用户确认一并修复该问题。
- 2026-12-09 用户确认粘贴 Markdown 的边界策略：支持纯文本与无语义包裹 HTML 自动渲染；保留 `Shift+Cmd/Ctrl+V` 纯文本粘贴、代码块内粘贴、Memos 内部剪贴板、语义富文本 HTML 与“选字粘贴 URL 成链”。
- 粘贴预处理特意关闭未知 HTML 自动包成只读 `PreservedContent`（`preserveUnknownHtml: false`），避免如 `- 支持 List<string> 类型` 被整块退化为不可编辑的保留块，同时仍保留可编辑 `<details>`、真实数学公式与脚注的预处理。

## 实现结果

- **链接非包容边界**（[starter-kit.ts](../../web/src/components/MemoEditor/Editor/starter-kit.ts)）：
  - 在 `MemoStarterKit` 中扩展 `link` 设置 `inclusive: false`，覆盖 `@tiptap/extension-link` 默认随 `autolink` 开启的 `inclusive: true`，保留既有 `openOnClick: false` 与 `shouldAutoLink: isHttpUrl`。
- **粘贴 Markdown 自动渲染**（[paste-markdown.ts](../../web/src/components/MemoEditor/Editor/paste-markdown.ts)、[preserved-content.tsx](../../web/src/components/MemoEditor/Editor/preserved-content.tsx)、[Editor/index.tsx](../../web/src/components/MemoEditor/Editor/index.tsx)）：
  - `prepareMarkdown` 新增可选参数 `preserveUnknownHtml`（默认 `true` 不影响既有笔记加载，粘贴场景传 `false`）。
  - 新增 `handleMarkdownPaste`，结合 `transformPastedText` 标记的 `Shift` 纯文本粘贴状态、`isPlainWrapperHTML`、`hasRichMarkdownContent` 与 `buildPastedMarkdownSlice` 复用编辑器既有的 `createMemoMarked()` 和 `@tiptap/markdown` 解析管线；根据光标所在位置（空段落、段落中段、同类列表空项、`detailsSummary`）构造匹配开合深度的 ProseMirror `Slice` 并直接派发，避免 TipTap 正则 `PasteRule` 二次处理。
- **折叠区隐藏正文排除列表预览字数**（[remark-preview.ts](../../web/src/utils/remark-plugins/remark-preview.ts)、[MemoBody.tsx](../../web/src/components/MemoView/components/MemoBody.tsx)）：
  - 在 `visibleCharacterCount` 与 `remarkPreview` 中增加仅扫描 `html` 节点的 `<details>` / `<summary>` 嵌套状态跟踪：默认收起折叠区的隐藏正文不计入可见字数且不消耗截断配额，并在截断时保持已开始折叠区的完整性（含闭合 `</details>`）；可见 `<summary>` 标题（含基础实体与内联标签剥离）与 `<details open>` 正文正常计入。
  - `MemoBody` 使用 `useMemo` 仅在 `previewCharacters > 0` 时计算 `visibleCharacterCount(content)`。
- **自动化测试与发布说明**：
  - 新增 [editor-paste-markdown.test.tsx](../../web/tests/editor-paste-markdown.test.tsx)（16 项），更新 [remark-preview.test.ts](../../web/tests/remark-preview.test.ts) 与 [details-preview.test.tsx](../../web/tests/details-preview.test.tsx)。
  - 新增 [.changeset/editor-link-paste-details-preview.md](../../.changeset/editor-link-paste-details-preview.md)（仅选择 `memos-personal` patch）。

## 验证事实与边界

- 2026-12-09，基线 `2bdd02a4` + 分支 `fix/editor-link-paste-details-preview`：
  - `./scripts/dev.sh check frontend` 通过：`tsc --noEmit` + Biome（484 文件）、全部 Vitest 单元测试（115 文件 / 616 项通过）、Vite 生产构建与 `git diff --check` 均通过。
  - Node 24.22.2 执行 `corepack pnpm check:release origin/main` 通过（`Release metadata and changesets passed.`）。
  - 内置浏览器端到端验收（`http://127.0.0.1:3001`，本地可丢弃 SQLite 数据，全程 0 控制台错误）：
    - **链接非包容输入**：通过真实剪贴板粘贴 `[官方文档](https://example.com/docs)` 后直接键盘输入 ` 后续普通文字`，DOM 确认 `<a href="https://example.com/docs">官方文档</a>` 未吸收后续文字，完整 HTML 为 `<p><a ...>官方文档</a> 后续普通文字</p>`。
    - **粘贴 Markdown 渲染**：通过真实剪贴板粘贴含 H2、无序列表、两级嵌套列表、粗体、Markdown 链接与待办的纯文本，编辑框实时渲染且保存后列表卡片展示一致；另测纯文本无序列表粘贴正确转为 `<ul><li>`。
    - **折叠区预览字数不误收起**：将「列表预览字数」设为 `100`，粘贴并保存 1 行待办 + 含长隐藏正文的 `<details>`（总计 `181 字`），列表卡片确认 `details.open === false`、无「展开」按钮、无 `.overflow-hidden` 遮罩；点击标题可正常展开全文，点击内置「收起」按钮恢复收起。验收后已将「列表预览字数」恢复为原值 `500`。
    - **桌面 `1440×900` 与手机 `430×932`、`430×739`**：手机视口下无常驻左侧边栏（`aside` 数为 `0`）、无水平溢出（内容宽 `419px <= 430px`）、折叠区卡片同样无误收起；验收结束后已恢复桌面 `1440×900` 视口。
    - 截图归档至本机忽略目录 `tmp/local-dev/evidence/editor-link-paste-details-preview/`（`desktop-editor-paste.png`、`desktop-1440x900-cards.png`、`mobile-430x932.png`、`mobile-430x739.png`），未入 Git 提交。

## 未覆盖范围与后续建议

- 内置浏览器沙箱不支持合成含 `text/html` 的 `ClipboardEvent` 跨 Worker 传递，因此 VS Code / 聊天软件无语义包裹 HTML 粘贴路径由 jsdom 单元测试（[editor-paste-markdown.test.tsx](../../web/tests/editor-paste-markdown.test.tsx)）覆盖，未在真实桌面 VS Code -> 浏览器剪贴板链路复测。
- 窄屏视口验收不等同于 iPhone Safari / PWA 真机环境；真实 iOS 中文输入法在链接末尾的组合输入以及系统剪贴板粘贴 Markdown 仍需真机抽检。
- 本次未执行后端改动或生产部署。
