# TASK-20261204-mcp-personal-space：内置 MCP 支持按次切换个人空间

- 记录日期：2026-12-04
- 模块与关键词：MCP、个人空间、`space_list_spaces`、`X-Memos-Space`、`server/router/mcp`
- 维护归属：`feat/mcp-personal-space`（worktree `.worktrees/mcp-personal-space`）
- 关联任务 / PR / 提交：基于 `origin/main`（`89d666d81`），[PR #110](https://github.com/Castor6/memos/pull/110)

## 背景与目标

本仓库个人空间通过 `X-Memos-Space` 请求头与 Store 上下文强制单空间隔离（空字符串 `""` 为默认个人空间）。此前内置 `/mcp` 端点既没有暴露空间列表，也没有在工具参数或 CEL `filter` 中支持 `space`，且内部转发只携带 `Authorization`，导致 MCP 所有读写都被固定在默认空间；传入 `memo_create_memo` 的 `body.space` 也会因与空选中空间冲突而报错。

用户确认需求：沿用前端的单空间隔离语义，支持 Agent 在同一个 MCP 连接内按次自由切换空间。

## 验收标准

- [x] 所有笔记（`MemoService_*`，14 个）与附件（`AttachmentService_*`，4 个）MCP 工具在 input schema 中新增可选顶层 `space` 参数，账号级工具（`auth_get_current_user`、`shortcut_list_shortcuts`）不添加。
- [x] 省略 `space` 或传入 `""` 时直接访问默认空间，不增加额外查询，并忽略客户端传入的 `X-Memos-Space` 请求头。
- [x] 传入非空 `space` 时，读写操作前统一按调用者 `GENERAL` 设置校验空间是否存在；未登录或不存在时直接返回 MCP 工具错误（不触发目标 API）。
- [x] 新增只读 MCP 工具 `space_list_spaces`，仅返回 `id`、`name`、`isDefault`（默认空间 `""` 排首位，自定义空间按 `id` 升序），不暴露其他用户设置。
- [x] `memo_create_memo`、`memo_update_memo`、`memo_create_memo_comment` 隐藏并拒绝 `body.space`，避免与顶层 `space` 冲突。
- [x] Changeset 元数据校验（`corepack pnpm check:release origin/main`）与 Git 空白检查通过。

## 讨论结论

- **保持单空间隔离而非默认跨空间检索**：与前端一致（标签页级 `sessionStorage` + `X-Memos-Space` + Store 强隔离），无需改动数据库索引、Proto 或 REST API 契约，且现有 `mcp_hidden` 跨空间关联防护继续生效。
- **采用调用级 `space` 参数而非请求头固定绑定**：用户希望单个 MCP 连接内由 Agent 自由切换空间；忽略外部 `X-Memos-Space` 请求头，保持单一入口。
- **改动收敛在 `server/router/mcp/`**：复用进程内 `GET /api/v1/auth/me` 与 `GET /api/v1/users/<escaped>/settings/GENERAL`，不把 `UserService_GetUserSetting` 加入 `curatedOperationIDs`（避免暴露 webhook 等其他设置），也不改动 `NewMCPService` 签名。
- **拒绝 `body.space` 采用适配器运行时拦截而非 JSON Schema `propertyNames`/`not`/`const`**：保持 `inputSchema` 简洁兼容严格 MCP 客户端，同时在 `execute` 入口返回明确提示。

## 实现结果

- [spaces.go](../../server/router/mcp/spaces.go)：新增 `personalSpaces`、`registerSpaceList` 与 `listSpaces`，实现 `space_list_spaces` 只读工具及用户空间查询（仅提取 `generalSetting.spaces`，`spaces` 返回 `[]any` 以确保 `OutputSchema` 校验一致，默认空间固定为 `id: ""`、`name: "Default"`、`isDefault: true`）。
- [catalog.go](../../server/router/mcp/catalog.go)：为 `MemoService_*` / `AttachmentService_*` 注入可选 `space` 参数；在 `MemoService_CreateMemo`、`MemoService_UpdateMemo`、`MemoService_CreateMemoComment` 的 `omittedProperties` 中加入 `"space"`；新增 `supportsSpaceScope` 与 `omitsBodySpace`。
- [adapter.go](../../server/router/mcp/adapter.go)：拦截被省略的 `body.space`；对支持空间范围且 `space != ""` 的调用先校验空间归属再写入内部 `X-Memos-Space` 请求头；抽取 `do` 与 `newAPIRequest` 复用内部请求执行（保留 `mcpaccess.WithRequest` 标记）。
- [service.go](../../server/router/mcp/service.go)：在 `NewMCPService` 中注册 `space_list_spaces`，将 `newMCPToolHandler` 泛化以共用参数校验和 `Authorization` 提取。
- [service_test.go](../../server/router/mcp/service_test.go) 与 [privacy_test.go](../../server/router/mcp/privacy_test.go)：覆盖工具总数与 schema、`space_list_spaces` 排序与字段裁剪、请求头忽略、非法/未登录 `space` 失败关闭、`body.space` 拒绝，以及真实网关下的跨空间读写隔离；同时修正原 `TestMCPPrivacyThroughRealGatewayWithSamePAT` 将路径参数误写为 `name`（应为 `memo`）导致的假阳性问题。
- [README.md](../../server/router/mcp/README.md)：补充 `space_list_spaces` 与可选 `space` 参数说明。
- [mcp-personal-space.md](../../.changeset/mcp-personal-space.md)：新增 `memos-personal` minor 中文变更说明。

## 验证事实与边界

- 2026-12-04（基线 `origin/main` `89d666d81`）：
  - 本机已安装提交前空白检查 hook（`./scripts/install-git-hooks.sh`）。
  - 人工逐行审查全部改动、导入分组（`goimports` 三段序）、`gofmt` 缩进对齐、`.golangci.yaml` 规则及现有调用点。
  - `git diff --cached --check` 与 Node 24（`v24.22.1`）下 `corepack pnpm check:release origin/main` 均通过（`Release metadata and changesets passed.`）。
  - **GitHub Actions CI（提交 `5ee8cf2b9`，[run 47272209149](https://github.com/Castor6/memos/actions/runs/47272209149)）**：`backend / Tests (server)`（含 `-race`）、`Tests (internal)`、`Tests (other)`、`Tests (store)`、`infrastructure` 与 `changes` 全部通过；`backend / Static Checks` 中 `go mod tidy -go=1.26.2` 通过，`golangci-lint v2.11.3` 报 6 处 `revive` 告警（`unchecked-type-assertion` 与 `enforce-switch-style`），已在后续提交中全部修复。最新提交的 CI 结果见 [PR #110](https://github.com/Castor6/memos/pull/110)。
  - **未在本地运行的检查**：当前 Windows 环境未安装 Go / `golangci-lint`（WSL 亦未启用），以下检查未在本机执行（由 Linux CI 覆盖）：
    - `go test -v -race ./server/...`
    - `golangci-lint run`
    - `go mod tidy -go=1.26.2`
  - 后端实现由 Codex（`backend` 场景，run_id `20261204T045946Z_1b7673ca`）完成，随后在主会话复核并修正 `body.space` 拦截方式、`supportsSpaceScope` 守卫、`spaces` 切片类型与测试初始化/断言细节。

## 未覆盖范围与后续建议

- 暂不支持单次调用跨全部空间联合检索；如需跨空间查找，Agent 可先调 `space_list_spaces` 再按空间分别查询。
- 暂不支持通过 MCP 客户端 HTTP 请求头 `X-Memos-Space` 锁定默认/只读空间；如后续需要按客户端隔离权限，可再评估是否增加头级锁定模式。
- 每次携带非空 `space` 会执行一次进程内 `/api/v1/auth/me` 与 `GENERAL` 设置读取以保证实时一致性（未做内存缓存）。
