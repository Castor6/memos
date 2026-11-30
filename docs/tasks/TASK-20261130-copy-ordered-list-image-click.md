# TASK-20261130-copy-ordered-list-image-click：选区复制有序编号与图片点击误触

- 记录日期：2026-11-30（事实截至本次工作，不表示实时进度）
- 模块与关键词：选区复制、剪贴板、有序列表、图片预览、useMemoHandlers、memo-clipboard
- 维护归属：分支 `fix/copy-ordered-list-image-click`
- 代码基线：`dbb0c7aed`
- 关联任务：[列表间距、默认展开与选区复制](TASK-20261129-list-spacing-expand-copy.md)、[图片预览与粘贴链接](TASK-20261114-image-preview-and-paste-links.md)

## 背景与目标

用户反馈三项问题：

1. 右键图片会触发点击放大。
2. 拖选时鼠标停在图片上释放，会触发点击放大。
3. 选中复制有序列表时不带编号。

## 验收标准

- [x] 右键、中键、macOS Ctrl+点击图片不打开预览；拖选在图片上释放不打开预览；左键普通单击图片仍打开预览。
- [x] 浏览态与编辑态选中复制有序列表，外部 `text/plain` / `text/html` 每项带 `N. ` 编号，并按列表 `start` 和选区起始项计算。
- [x] 选区只在单个列表项内部时不加编号；粘贴回 Memos 编辑器仍是有序列表，不出现重复编号。

## 讨论结论

- 有序编号同时作用于浏览态和编辑态（用户选择）。嵌套列表只加编号，不额外缩进；待办列表仍不输出 `- [ ]` 前缀。
- 图片点击绑定保持 `onMouseUp`，只在处理函数中过滤非主键和存在选区的情况，不影响双击编辑与触屏。

## 实现结果

- [useMemoHandlers.ts](../../web/src/components/MemoView/hooks/useMemoHandlers.ts)：`handleMemoContentClick` 在 `button !== 0`、`ctrlKey`，或 `window.getSelection()` 非折叠时直接返回。
- [memo-clipboard.ts](../../web/src/lib/memo-clipboard.ts)：
  - 浏览态：`collectDOMLines` 把块级处理拆到 `collectDOMBlock`，`OL > LI` 产生的首行加 `start + 序号` 编号。`cloneRangeWithContext` 新增一步：沿选区起点的祖先链与克隆片段左边缘逐层对应，修正选区从列表中间开始、公共祖先在 `<ol>` 之上时克隆出的 `start`。
  - 编辑态：`collectProseMirrorLines` 通过 `orderedStart` 给 `orderedList` 下的 `listItem` 首行加编号。`serializeEditorSelectionForClipboard` 沿切片开放左边缘，为被截断的有序列表记录 `start + $from.index(depth)`；深度小于 `sharedDepth`（选区位于单个列表项内部）的有序列表不编号。
  - 内部回贴载体不变，编号只出现在外部剪贴板内容中。
- 测试：[memo-selection-copy.test.tsx](../../web/tests/memo-selection-copy.test.tsx) 新增浏览态、编辑态有序编号用例；新增 [memo-image-click.test.tsx](../../web/tests/memo-image-click.test.tsx)。
- 发布说明：[copy-ordered-list-image-click.md](../../.changeset/copy-ordered-list-image-click.md)，仅 `memos-personal` patch。

## 验证事实与边界

- 2026-11-30，基于 `dbb0c7aed` 的工作区：
  - 新增 4 项用例在还原源码改动时全部失败，应用改动后通过。
  - `./scripts/dev.sh check frontend` 通过：Biome 482 文件，Vitest 112 文件、582 项，生产构建，`git diff --check`。
- Playwright CLI（Chromium），本地可丢弃数据（`./scripts/dev.sh start`），新建含有序列表和附件图片的私有笔记：
  - 桌面 1440×900：真实鼠标右键图片后预览对话框数为 0；从正文拖选到图片上释放，对话框数为 0；左键单击图片，对话框数为 1。
  - 用 `Control+C` 复制。全选列表得到 `有序复制验证：\n1. 第一步\n2. 第二步\n3. 第三步`；从第 2 项中间拖到末尾得到以 `2. 二步\n3. 第三步` 开头的内容。
  - 手机 430×932：右键不打开预览，左键打开预览，无常驻侧栏。验证结束后视口已恢复为 1440×900。
  - 截图保存在忽略目录 `tmp/local-dev/evidence/copy-ordered-list-image-click/`，不入提交。
- 未在真实触屏或 iOS Safari 上验证长按选区、长按图片的行为；未在外部软件（微信、Word 等）中实测粘贴编号的显示效果。
