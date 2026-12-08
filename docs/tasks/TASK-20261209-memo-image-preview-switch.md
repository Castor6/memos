# TASK-20261209-memo-image-preview-switch：同笔记图片预览切换与编辑态图片交互优化

- 记录日期：2026-12-09（事实截至本次工作，不表示实时进度）
- 模块与关键词：PreviewImageDialog、useImageGestures、MemoBody、useMemoHandlers、memo-preview-images、MemoEditor、InlineMedia、SelectionToolbar
- 维护归属：分支 `feat/memo-image-preview-switch`
- 代码基线：`bf8e97f5`
- 关联任务：[选区复制有序编号与图片点击误触](TASK-20261130-copy-ordered-list-image-click.md)、[图片预览与粘贴链接](TASK-20261114-image-preview-and-paste-links.md)、[标签图片底部网格](TASK-20261114-tag-image-grid.md)

## 背景与目标

1. 普通笔记正文内点开图片时，此前只向预览弹层传入单张 URL，无法切换到同条笔记内的其他图片。
2. 编辑态图片此前不支持点击放大预览；且内联图片外层容器 `.rich-media` 默认占满整行宽度，点击图片右侧大片空白会被编辑器当成点击图片，画出横贯整行的选中绿框，并连带弹出无意义的快捷文字格式浮条（`B I U S ...`）。
3. 预览弹层在手机端此前只有底部切换按钮，缺少未放大时的左右滑动切图；另外在实测中发现两个预览交互缺陷：首/尾禁用翻页箭头因 `disabled:pointer-events-none` 导致点击穿透到底层背景而关闭预览，以及点击弹窗内按钮后 Base UI `DialogPopup` 拦截冒泡导致方向键失效。

## 验收标准

- [x] 浏览态（列表、详情页、分享页、评论各自按单条笔记独立）点开正文图片后，按文档顺序切换整条笔记全部可预览图片（含列表折叠截断后、`<details>` 折叠块内与未引用图片附件，排除链接包裹图片与非图片媒体），重复图片按点击位置定位，左上角优先显示图片 `alt` 或附件文件名。
- [x] 预览弹层保持桌面箭头按钮 + 键盘 `←`/`→` 与手机底部 `< 1/N >` 按钮，首尾到头停住不循环；点击首/尾禁用箭头不退出预览；点击弹层内按钮后键盘方向键仍可连续切换。
- [x] 预览弹层补充手机端 100% 未放大时单指左右滑动切图（首尾带轻微阻尼停住不循环），放大后保持单指平移与双指缩放/双击缩放。
- [x] 编辑态正文图片与底部图片网格均支持单击放大预览，并按当前整篇草稿（含折叠区与底部网格）统一左右切换；底部网格点 `×` 仍仅移除。
- [x] 编辑态图片容器收缩贴合图片本体；点击图片右侧空白区不选中图片、不触发预览、也不弹出快捷文字格式栏；选中图片等非文字节点时隐藏 `SelectionToolbar`，选中真实文字及全选文字时仍正常显示。

## 讨论结论

- 2026-12-09 与用户对齐确认：
  - **收集范围**：按整条笔记全部图片收集（包含列表折叠截断后的图片与 `<details>` 折叠块内图片），与底部图片网格的浏览心智一致。
  - **手机切图手势**：保留现有切换控件，并补充 100% 未放大时单指左右滑动切图（放大后仍拖动看细节）。
  - **边界行为**：第一张与最后一张到头停住不循环（与底部网格、附件页一致）；用户补充确认点击首/尾禁用箭头不应触发关闭预览。
  - **编辑态交互**：采用“单击图片本体直接放大预览”（与浏览态一致；点图片右侧空白或下方落光标可按退格删图，键盘方向键仍可选中图片）；预览范围同时包含正文内联图与底部图片网格；非图片空白区点击及选中图片节点不触发快捷文字格式浮条。

## 实现结果

- [memo-preview-images.ts](../../web/src/lib/memo-preview-images.ts)：
  - `collectMemoPreviewImages`：解析完整 Markdown（含引用式图片、`<details>` 内 Markdown 与原始 HTML `<img>`、脚注图片后置），按 `SANITIZE_SCHEMA` 规则过滤不安全协议、超链接包裹图片及非图片 `memos:` 媒体，解析内联附件授权地址与附件文件名，为重复 URL 生成唯一 `id`。
  - `collectRenderedPreviewImages`、`resolveClickedImagePreview`：按 DOM 渲染顺序和重复出现次序将点击的 `<img>` 精确映射到完整图集索引。
- [MemoBody.tsx](../../web/src/components/MemoView/components/MemoBody.tsx)、[useMemoHandlers.ts](../../web/src/components/MemoView/hooks/useMemoHandlers.ts)、[MemoContent/index.tsx](../../web/src/components/MemoContent/index.tsx)：
  - 点击正文图片时按需收集整条笔记图集并定位索引（不影响列表首屏渲染性能）；保留右键、中键、`Ctrl+点击` 与拖选防误触；网格模式下合并正文与底部网格图集；非链接正文图片增加 `cursor-zoom-in`。
- [useImageGestures.ts](../../web/src/hooks/useImageGestures.ts)、[PreviewImageDialog.tsx](../../web/src/components/PreviewImageDialog.tsx)：
  - `useImageGestures` 新增 100% 缩放下的单指水平触摸滑动切图（水平轴锁定、位移/快滑阈值、首尾阻尼回弹、双指介入即取消、放大态仍走平移）。
  - `PreviewImageDialog` 接入滑动切图回调；`keydown` 监听改为 `window` 捕获阶段，避免点击弹层按钮后被 Base UI `DialogPopup` 拦截 `ArrowLeft`/`ArrowRight`；左右翻页按钮包裹防穿透容器并对禁用态按钮显式设置 `disabled:pointer-events-auto disabled:cursor-default`，底部工具条拦截冒泡，彻底消除点击禁用箭头误关预览。
- [media.ts](../../web/src/components/MemoEditor/Editor/media.ts)、[rich-editor.css](../../web/src/components/MemoEditor/Editor/rich-editor.css)、[SelectionToolbar.tsx](../../web/src/components/MemoEditor/Editor/SelectionToolbar.tsx)、[Editor/index.tsx](../../web/src/components/MemoEditor/Editor/index.tsx)、[EditorContent.tsx](../../web/src/components/MemoEditor/components/EditorContent.tsx)：
  - `InlineMedia` 为容器写入 `data-media-kind`（`image`/`video`/`audio`/`card`），音视频与图片容器改为 `width: fit-content`、`img` 设为 `display: block; cursor: zoom-in`，文件卡片保持块级占满。
  - `SelectionToolbar` 导出并接入 `shouldShowSelectionToolbar`：排除 `NodeSelection` 并要求选区含非空文本，保留 `TextSelection` 与 `AllSelection`（全选文字）正常弹出。
  - `Editor` 拦截主键普通单击 `<img>` 触发预览回调并阻止误选图片节点（右键、拖选、移动超过 6px 或链接内图片均不触发）；`EditorContent` 挂载 `PreviewImageDialog`，打通正文图、折叠区图与底部 `MemoImageGrid` 的统一图集切换，底部网格移除按钮 `×` 阻止冒泡。
- 测试：新增 [memo-preview-images.test.ts](../../web/tests/memo-preview-images.test.ts)、[editor-image-preview.test.tsx](../../web/tests/editor-image-preview.test.tsx)，扩展 [memo-image-click.test.tsx](../../web/tests/memo-image-click.test.tsx) 与 [preview-image-dialog.test.tsx](../../web/tests/preview-image-dialog.test.tsx)。
- 发布说明：[memo-image-preview-switch.md](../../.changeset/memo-image-preview-switch.md)，仅 `memos-personal` minor。

## 验证事实与边界

- 2026-12-09，分支 `feat/memo-image-preview-switch`（基于 `bf8e97f5`）：
  - `./scripts/dev.sh check frontend` 通过：TypeScript + Biome 483 文件无报错，Vitest 114 文件 / 596 项全部通过（含新增单测），Vite 生产构建通过，`git diff --check` 无空白错误。
  - `corepack pnpm check:release origin/main` 通过。
- 内置浏览器实测（本地 `./scripts/dev.sh start`，`http://127.0.0.1:3001`，可丢弃测试账号 `local-dev`，新建含 `- [ ] 反重力插件` 与 3 张本地上传图片的私有笔记，控制台错误数均为 0）：
  - **桌面 1440×900 编辑态**：`.rich-editor` 宽 `602px`，`.rich-media[data-media-kind="image"]` 与内部 `<img>` 同宽 `320px`；点击图 1 右侧空白（`x = img.right + 120`）后 `.ProseMirror-selectednode` 数为 0、`选中文字格式` 不可见、预览弹层未打开、光标落在图后；单击图 1 打开 `1 / 3`，箭头与键盘 `ArrowRight`/`ArrowLeft` 可切换至 `2 / 3`、`3 / 3` 且首尾停住；关闭后无残留选中框；选中真实文字 `反重力插件` 时 `选中文字格式` 正常弹出。
  - **桌面 1440×900 浏览态**：点击图 1 右侧空白不打开预览；单击图 1 打开 `1 / 3`；实测坐标点击首张禁用的上一张箭头（`(38, 479.5)`）与末张禁用的下一张箭头（`(966, 479.5)`），弹层均保持打开不退出；点击“下一张”按钮后立即按 `ArrowRight` 可直接切到 `3 / 3`；点击空白背景 `(200, 200)` 正常关闭。
  - **手机 430×739 与 430×932**：无常驻左侧栏，页面宽度 `419px <= 430px` 无水平溢出；浏览态与编辑态均可在图集内切换，图片与顶栏/底部工具条无重叠；430×739 下坐标点击底部栏禁用的上一张按钮弹层保持打开；验证后视口已恢复至 1440×900。
  - 截图留存在本地忽略目录 `tmp/local-dev/evidence/memo-image-preview-switch/`（不入提交）。
- **未覆盖项与限制**：
  - 内置浏览器工具未暴露 `page.touchscreen` 且不支持 `page.evaluate` 构造 `pointerType: "touch"` 事件，因此手机端单指左右滑动切图手势通过 Vitest 单元测试验证了左滑/右滑、首尾阻尼不循环、放大态走平移和纵向/短距离过滤，未在真机 iPhone Safari / PWA 上实测真实手指触摸滑动与软键盘行为。
  - 本次仅修改前端与文档，未改动 Go 后端、Proto 或数据库结构。
