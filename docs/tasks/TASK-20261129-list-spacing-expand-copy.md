# TASK-20261129-list-spacing-expand-copy：列表间距统一、单卡默认展开、编辑折叠收起与选区复制优化

- 记录日期：2026-11-29（事实截至本次工作，不表示实时进度）
- 模块与关键词：待办列表间距、无序有序列表、ClampedSection、默认展开、取消展开、MemoActionMenu、Details、编辑态折叠、GapCursor、选区复制、剪贴板
- 维护归属：当前实施会话（`conversation://2d4a2775-56ad-4b13-8785-efd6b16de863`），工作分支 `feat/list-spacing-expand-copy`
- 代码基线：`3eb09091`
- 关联任务：[编辑器分组与折叠编辑](TASK-20260926-editor-controls-folding.md)、[换行保留与私密内容显示](TASK-20261025-linebreak-private-display.md)、[标签图片网格与复制内容不隔行](TASK-20261114-tag-image-grid.md)

## 背景与目标

用户基于日常使用记录提出四项体验问题与改进需求：

1. **列表浏览与编辑间隔不统一**：待办列表（及无序/有序列表）在浏览态的行距、复选框尺寸与左右间距偏紧（待办浏览态项间距仅 `2px`，编辑态约 `11.2px`），希望浏览态对齐编辑态的视觉间隔。
2. **单条卡片右键设置默认展开**：列表长卡片默认被 `ClampedSection` 截断折叠，希望能通过卡片右键菜单设置某条卡片“默认展开”，而正文内部包含的 `<details>` 折叠区仍保持默认收起。
3. **进入编辑时折叠区不要自动展开**：原 `details-node-view.ts` 初始写死 `expanded = true`，进入编辑时所有已有折叠区都会自动撑开，影响编辑浏览。
4. **常规选中复制粘贴到外部软件不要每行前后空一行**：右键菜单「复制 → 复制内容」已处理单换行拼接，但常规拖选文字执行复制粘贴到微信、系统备忘录等软件外场景时，因 `<p>` 与块级 `<div>` 剪贴板序列化产生双换行与块边距，导致每行前后都多出空行。

## 验收标准

- [x] 待办列表浏览态（含笔记内待办与独立待办页）的行距、行高、复选框大小及左右间距与编辑态一致；无序列表、有序列表浏览态的行高（`1.65`）与项间距（`0.35rem`）同步对齐编辑态。
- [x] 单条笔记/待办卡片右键菜单及右上角 `⋮` 菜单（非只读、非归档、非评论）在「设为私密」下方提供「默认展开 / 取消展开」操作，点击即切换并关闭菜单，跨设备持久化保存。
- [x] 开启「默认展开」的长卡片在列表首次进入时默认全文展开，卡片底部仍保留「收起」按钮允许临时折叠；正文内部包含的 `<details>` 折叠区保持默认收起，不随之自动展开。
- [x] 编辑已有笔记时，已有折叠区默认全部收起；在编辑器中新插入或将选区转换为折叠区时，新建折叠区默认展开以便直接输入；光标/选区进入隐藏正文时仍自动展开。
- [x] 浏览态与编辑态常规拖选复制粘贴到软件外时，普通单回车换行之间只保留单个换行、刻意空行（`&nbsp;`）原样保留，拖选待办只复制纯文字（不带 `- [ ]` / `- [x]` 前缀）；复制粘贴回 Memos 编辑器内仍保留原有富文本及待办结构。
- [x] 前端视觉改动先基于本地可丢弃测试数据截取桌面与手机现状图并生成静态设计预览获批；实施后完成前后端自动检查及桌面 `1440×900`、手机 `430×739`、`430×932` 真实运行截图验收。

## 讨论结论

- 2026-11-29 用户确认的全部细节：
  - **列表间距范围**：待办列表的行距、行高、复选框尺寸与左右间距全部对齐编辑态；同时将无序列表与有序列表浏览态也对齐到编辑态（行高 `1.65` + 项间距 `0.35rem`），消除浏览与编辑的落差。
  - **默认展开的作用层级与交互**：作用于单条笔记/待办卡片的右键菜单及右上角 `⋮` 菜单（非标签级、非 `<details>` 级）。菜单项样式与现有「置顶 / 取消置顶」「设为私密 / 取消私密」一致，点击即切换并关闭菜单。开启后首次进入列表默认全文展开，但长卡片底部仍保留「收起」按钮供临时收起；内部 `<details>` 折叠区保持收起。
  - **默认展开持久化方案**：存入 `MemoPayload`（`default_expanded = 8`），通过 `Memo` API（`default_expanded = 25`）读写并同步纳入个人备份导入导出 `PersonalMemo`，无需改动数据库表结构。
  - **编辑态折叠区行为**：进入编辑时已有折叠区全部默认收起；编辑器内新插入或显式转换生成的折叠区默认展开。
  - **常规拖选复制规则**：浏览态（`MemoContent`）与编辑态（`MemoEditor`）均拦截处理 `copy`（及编辑态 `cut`）事件；外部粘贴单回车不空行、保留刻意空行，待办项只复制纯文字不带 `- [ ]` 前缀；Memos 内部粘贴保留原富文本结构。

## 设计预览过程

- 2026-11-29：在分支 `feat/list-spacing-expand-copy`（基线 `3eb09091`）启动本地可丢弃测试服务 `http://127.0.0.1:3001`，截取桌面 `1440×900` 与手机 `430×932`、`430×739` 底图，用内置 ImageGen 生成静态设计预览。
- 第一版预览将「默认展开」置于「置顶 / 编辑」下方；用户审阅后要求将「默认展开」移至「设为私密」下方（「归档」上方），据此更新第二版静态预览。
- 2026-11-29：用户确认关闭文案精简为「取消展开」（替代最初拟定的“取消默认展开”），并明确授权直接开始实现，无需再出第三版静态预览。

## 实现结果

- **协议与后端**（[memo.proto](../../proto/store/memo.proto)、[memo_service.proto](../../proto/api/v1/memo_service.proto)、[memo_service.go](../../server/router/api/v1/memo_service.go)、[memo_service_converter.go](../../server/router/api/v1/memo_service_converter.go)、[format.go](../../internal/memoexport/format.go)、[memo_transfer_service.go](../../server/router/api/v1/memo_transfer_service.go)、[memo_transfer_import.go](../../server/router/api/v1/memo_transfer_import.go)）：
  - `MemoPayload` 新增 `default_expanded = 8`，`Memo` 新增 `default_expanded = 25`，仅保留相关 Go、OpenAPI 与前端 TS 生成文件，还原远端插件版本漂移改动的无关文件。
  - `CreateMemo`、`UpdateMemo`（支持 `update_mask: ["default_expanded"]`，单独切换不污染 `update_time`，更新正文时原样保留）及转换器、归档导入导出全链路贯通。
- **浏览态列表间距统一**（[markdownStyles.ts](../../web/src/lib/markdownStyles.ts)）：
  - 待办列表对齐 [rich-editor.css](../../web/src/components/MemoEditor/Editor/rich-editor.css)：行高 `1.65`、项间距 `0.7rem`（首项 `0`）、复选框尺寸 `1.15rem`、左右间距 `0.65rem`、嵌套待办列表顶部间距 `0.7rem`。
  - 无序列表与有序列表浏览态同步对齐编辑态：行高 `1.65`、项间距 `0.35rem`。
- **单卡默认展开与操作菜单**（[ClampedSection.tsx](../../web/src/components/ClampedSection.tsx)、[MemoBody.tsx](../../web/src/components/MemoView/components/MemoBody.tsx)、[MemoActionMenu.tsx](../../web/src/components/MemoActionMenu/MemoActionMenu.tsx)、[hooks.ts](../../web/src/components/MemoActionMenu/hooks.ts)、[zh-Hans.json](../../web/src/locales/zh-Hans.json)、[en.json](../../web/src/locales/en.json)）：
  - `ClampedSection` 接收 `defaultExpanded` 作为初始展开态并响应实时属性切换；开启后长卡片全文展示且底部保留「收起」按钮，内部 `<details>` 独立保持默认收起。
  - `MemoActionMenu` 在「设为私密」正下方新增 `UnfoldVerticalIcon` +「默认展开」/ `FoldVerticalIcon` +「取消展开」（非只读、非归档、非评论可见）。
- **编辑态折叠区收起**（[details-node-view.ts](../../web/src/components/MemoEditor/Editor/details-node-view.ts)、[editable-details.ts](../../web/src/components/MemoEditor/Editor/editable-details.ts)、[Editor/index.tsx](../../web/src/components/MemoEditor/Editor/index.tsx)）：
  - `detailsNodeView` 默认初始 `expanded = false`，仅在同步执行 `insertDetails` 或 `convertSelectionToDetails` 时通过 `withExpandedNewDetails` 标记新建折叠区初始展开。
  - 当笔记末尾为折叠块且 `focus("end")` 触发时，使用 ProseMirror `GapCursor` 定位于末尾折叠块之后，避免光标落入隐藏正文导致末尾折叠块自动弹开或阻塞块级工具栏命令。
- **常规选区复制优化**（[memo-clipboard.ts](../../web/src/lib/memo-clipboard.ts)、[MemoContent/index.tsx](../../web/src/components/MemoContent/index.tsx)、[CodeBlock.tsx](../../web/src/components/MemoContent/CodeBlock.tsx)、[Editor/index.tsx](../../web/src/components/MemoEditor/Editor/index.tsx)）：
  - 浏览态 `onCopy` 与编辑态 `copy` / `cut` 统一输出单换行连接的 `text/plain` 与行内 `<br>` 连接的外部 `text/html`（无 `<p>`/`<div>` 块级包裹），保留 `&nbsp;` / 空段落对应的刻意空行，剥离待办复选框及 `remark-gfm` 前导空格，实现纯文字复制。
  - 剪贴板 HTML 根 `<span>` 携带编码后的内部富文本结构，`MemoEditor` 在 `transformPastedHTML` 中解包还原，保证 Memos 内复制粘贴仍保留待办勾选态、标题、折叠与行内格式。
- **发布说明**：新增 [list-spacing-expand-copy.md](../../.changeset/list-spacing-expand-copy.md)（仅选择 `memos-personal` minor）。

### 2026-11-29 Codex 审查问题修复（7 项）

针对代码审查提出的 7 项边界缺陷逐一修复并补充单测覆盖：

1. **P1 关闭折叠区复制带出隐藏正文**：浏览态对 `details:not([open])` 仅保留 `<summary>` 可见标题后序列化外部剪贴板；编辑态同时修正 [details-node-view.ts](../../web/src/components/MemoEditor/Editor/details-node-view.ts) 的 `selectionInBody`（仅选区端点落在隐藏正文内才自动展开，跨块全选/拖选不再误撑开折叠区），并在外部剪贴板中对 `data-expanded="false"` 折叠块及关闭态 `preservedContent` 仅输出标题（内部回贴仍保留完整切片）。
2. **P2 切换默认展开可能覆盖并发修改**：[memo_mutation.go](../../store/memo_mutation.go) 新增 `MemoMutation.MutatePayload`，在事务取得记录写锁后读取最新 `payload` JSON 再按掩码合并字段；[memo_service.go](../../server/router/api/v1/memo_service.go) 的 `content`、`tags`、`location`、`default_expanded` 均改为锁内增量合并，消除并发更新互相覆盖。
3. **P2 剪切公式丢失 `preservedContent` 源文**：编辑器序列化 `preservedContent` 时改为读取 `node.attrs.raw`，保留数学公式与保留块原文。
4. **P2 局部拖选回贴丢失边界勾选态、有序列表类型与链接地址**：新增 `cloneRangeWithContext`，从实时选区祖先补齐跨项起始待办的勾选状态、外层 `<ol>` 及起始序号 `start`、以及包裹在选区外侧的 `<a href>` 与行内格式标签。
5. **P2 图文同选时外部富文本丢失图片**：浏览态与编辑态（含块级 `InlineMedia` 图片节点）在对外 `text/html` 中输出解析为绝对地址的 `<img>` 标签，在 `text/plain` 中保留替代文字。
6. **P2 混合来源富文本回贴丢段落**：`unwrapMemosClipboardHTML` 区分单独 Memos 载体与混合粘贴，混合场景下按原位置逐个解包替换载体（遇到块级元素自动切分外层 `<p>` 并移除局部 `data-pm-slice`），完整保留前后文。
7. **P2 跨段复制代码块混入工具栏文字**：[CodeBlock.tsx](../../web/src/components/MemoContent/CodeBlock.tsx) 顶栏标记 `data-code-block-header`，复制与回贴均剔除顶栏与按钮、仅提取 `<code>` 正文与语言类名。

## 验证事实与边界

- 2026-11-29，基于 `3eb09091` 加工作分支 `feat/list-spacing-expand-copy`：
  - `./scripts/dev.sh check` 完整通过：前端 `tsc` + Biome（482 文件）、Vitest（111 文件、570 项测试全部通过，含新增 [memo-selection-copy.test.tsx](../../web/tests/memo-selection-copy.test.tsx) 及扩展的列表、折叠、菜单测试）、前端生产构建、PDF 渲染测试（3 项）、`go test -race ./server/... ./internal/...`（含新增 `TestMemoDefaultExpandedUpdateAndPreserve` 与归档往返断言）、`go test ./store/...`、`git diff --check`。
  - 仓库根 Node 24 执行 `corepack pnpm test`（13 项）与 `corepack pnpm check:release origin/main` 通过；`go mod tidy -go=1.26.2` 无差异；`proto` 目录经 `go run github.com/bufbuild/buf/cmd/buf@latest` 执行 `format`、`lint`、`generate` 通过。
  - 本机未安装独立 `golangci-lint` 二进制，剩余命令 `golangci-lint run` 留待 CI backend 任务（`golangci-lint v2.11.3`）执行核验。
- 内置浏览器本地实机验收（`http://127.0.0.1:3001`，本地可丢弃 SQLite 数据）：
  - **桌面 `1440×900`**：首页与 `/todos` 待办复选框实测 `18.4×18.4 px`，三种列表间距与编辑态一致；操作菜单中「默认展开」位于「设为私密」正下方、「归档」正上方。
  - **默认展开长卡实测**：696 字含 `<details>` 的长卡开启「默认展开」并刷新后保持全文展开（`1692.7 px`），底部保留「收起」按钮可临时折叠，内部 `<details>` 保持收起，菜单文案切换为「取消展开」。
  - **编辑态折叠实测**：点击含折叠区卡片进入编辑，`autoFocus` 后原有折叠区保持 `data-expanded="false"`；点击「段落 → 折叠区」新建的折叠区为 `data-expanded="true"`，上方原有折叠区仍保持收起。
  - **选区复制实测**：真实鼠标拖选列表与跨段正文执行 `Meta+C` 后粘贴，相邻行以单换行 `\n` 连接、无多余空行，待办不含 `- [ ]` 前缀。（注：内置浏览器沙箱不支持 `page.evaluate` 直接读取原始 `clipboardData.getData("text/html")` 字符串，`text/html` 的 `<br>` 结构与内部回贴还原由 Vitest 组件测试覆盖。）
  - **手机 `430×932` 与 `430×739`**：无常驻左侧边栏（`asideVisible === false`），页面宽度无横向溢出，卡片列表与操作菜单「默认展开」完整位于视口内；验收后已恢复桌面 `1440×900` 视口，全程 0 控制台错误。
  - 真实运行截图保存在本机忽略目录 `tmp/local-dev/evidence/list-spacing-expand-copy/actual-*.png`，不入 Git 提交。

PR #104 的后端静态检查发现 `CreateMemo` 字段对齐问题。已用 `gofmt` 修正，忽略空白后该 Go 文件无差异。

## 未覆盖范围与后续建议

- 浏览器窄屏验收不等同于 iPhone Safari / PWA 真机：真实 iOS 长按选区复制粘贴至微信/备忘录的系统剪贴板行为、软键盘与触摸菜单仍需真机抽检。
- 数据库表结构未变更（复用 `memo.payload` JSON），未额外运行外部容器升级冒烟测试；本次未执行生产部署。

## 2026-11-30 双击编辑时的选区闪现

- 分支 `fix/double-click-selection-flash`，基于 `100c581f9`。录屏约 1.4 秒处，切换到编辑器时正文和底部工具栏文字短暂高亮。
- 对比 #104 和其父提交，双击处理此前就只在 `dblclick` 阶段调用 `preventDefault`；#104 的阅读态选区序列化由复制事件触发。浏览器在第二次按下主键时已经可以建立原生选区。
- 可编辑且启用双击编辑时，在第二次主键按下时阻止默认选区，仍等到双击完成才打开编辑器。第一次按下保留拖选，关闭双击编辑和只读笔记保留原生选词。
- Node 24 下前端 lint 与全部 577 项 Vitest 测试通过。新增回归用例覆盖第一次按下、第二次主键按下、非主键、实际双击回调及没有编辑回调的情形。未在用户录屏环境逐帧复测。
