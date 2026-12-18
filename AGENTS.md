# AGENTS.md

Repository instructions for AI coding agents. Keep this file short, concrete, and tied to commands that actually work in this
repo. If a fact here conflicts with source files or CI config, trust the source file and update this guide.

## Project Snapshot

Memos is a self-hosted note-taking app.

- Backend: Go 1.26.2, Echo v5, Connect RPC, gRPC-Gateway, Protocol Buffers.
- Frontend: React 19, TypeScript 7, Vite 8, Tailwind CSS v4, React Query v5.
- Storage: SQLite, MySQL, PostgreSQL.
- Generated API outputs: `proto/gen/` for Go/OpenAPI, `web/src/types/proto/` for TypeScript.

## Working Rules

- Read relevant code before editing; prefer local patterns over new abstractions.
- Before preparing commits in a new session, run `./scripts/install-git-hooks.sh`. Preserve custom hooks and ensure they call `.githooks/pre-commit` for whitespace and staged changeset validation. After staging, run `git diff --cached --check` and `corepack pnpm check:release`. Restage fixes and recheck without bypassing hooks.
- Before pushing an ordinary PR, run `git diff --check origin/main...HEAD` and `corepack pnpm check:release "$(git merge-base origin/main HEAD)"`. The latter checks the committed PR against its base.
- Keep diffs scoped. Do not do repo-wide cleanup, dependency churn, or generated-file rewrites unless the task requires it.
- Do not hand-edit generated proto outputs. Change `.proto` files, then run `buf generate`.
- Add migrations for all database drivers when schema changes, and update each driver's `LATEST.sql`.
- Add public API endpoints to `server/router/api/v1/acl_config.go`.
- Ask before adding heavy dependencies, changing auth/token behavior, or altering Docker/release workflows.

## Personal Fork Workflow

- Communicate in Chinese. Keep task records in Chinese and update them as work progresses.
- Use focused branches and PRs targeting `Castor6/memos:main` for changes, including documentation and upstream imports. `validate` is the required CI check. See `docs/release.md` for CI, Changesets and publishing; actual deployment status is in `docs/tasks/TASK-20260916-automated-deployment.md`. Ordinary merges must not trigger production deployment.
- Add a new `.changeset/*.md` for shipped behavior changes using root `corepack pnpm changeset`. Use patch/minor/major and a Chinese user-facing summary. Select only the changed components in the changeset: `memos-personal` for the app and `memos-web-clipper` for the extension. Select both only when both change. The extension keeps its own version and changelog in `extensions/web-clipper/release/`. A change to one component leaves the other component’s version unchanged. The extension publishes separate `web-clipper-v*` releases. Extension-only changes skip image publishing. Only the generated version PR updates release package versions and their `CHANGELOG.md`; upstream history lives in `docs/upstream/CHANGELOG.md`. Version PR merges publish one smoke-tested OCI artifact independently to ACR and GHCR only when the Memos version changes; server pull updates use `scripts/deploy/` with backup and recovery. Keep deployment credentials and host details out of this repository.
- For production troubleshooting, deployment or server maintenance, first read `LOCAL_OPS.md` at the repository root. If it is missing, ask the user where to find the maintenance instructions. Follow the paths in that file and avoid global directory searches. Keep the file local using `.git/info/exclude` and keep private paths and credentials out of commits.
- `docs/README.md` is a navigation entry, not a mandatory reading list. Read `docs/development.md` when running or verifying locally; read deployment documentation only for deployment/upstream work.
- Use a separate worktree for each independent session modifying this repository concurrently. Within one session, keep related features and subtasks in the same worktree by default.
- Default UI verification to the agent's built-in browser (e.g. the Codex in-app browser); if the agent has none, use its existing browser automation (e.g. Playwright CLI). Use local disposable data: desktop 1440×900; the user's iPhone 15 Pro Max uses a 430px-wide layout, checked at heights 739 and 932 (see `docs/development.md`). Verify no persistent left sidebar on mobile. Restore viewport overrides afterward. Use the regular Chrome profile only for a problem specific to it.
- Follow this workflow for frontend styling or layout changes.
  1. Open the current version with local test data and capture desktop and mobile screenshots as the basis for the design.
  2. Use **ImageGen** to make static edits to the screenshots. Change only the proposed area and preserve the existing navigation, cards and overall layout. Do not build an interactive demo or implement the feature to produce the preview.
  3. Compare the text, icons and positioning with the original screenshots and correct unintended changes. Label the result as a design preview when showing it to the user. Get approval before implementation unless the user has already approved the design in this session.
  4. After implementation, verify the running page and deliver actual desktop and mobile screenshots. Store images in a locally ignored directory and keep them out of commits.
  - If ImageGen is unavailable, steps 2 and 3 are optional. Explain the design and proceed with implementation, or show screenshots of temporary local edits as the preview. Step 4 is still required.
- Narrow viewport checks do not establish iPhone/Safari, software keyboard, touch or PWA behavior; record any required real-device checks explicitly.

## Commands

Run from the repository root unless a command starts with `cd`.

```bash
# Personal local environment (see docs/development.md)
./scripts/dev.sh setup             # Node 24 / pinned pnpm / Go dependencies
./scripts/dev.sh start             # Local SQLite + fixtures, front/back; Ctrl-C stops both
./scripts/dev.sh reset             # Stop first; archive test data, reseed on next start
./scripts/dev.sh check frontend    # lint + unit tests + production build
./scripts/dev.sh check backend     # server/internal race tests + SQLite store tests

# CI / personal version tooling (Node 24; run from root)
corepack pnpm install --frozen-lockfile
corepack pnpm test                 # CI routing, aggregate gate, release guard tests
corepack pnpm check:release origin/main
corepack pnpm changeset            # Add release note and relative version bump
go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12 -shellcheck=""

# Backend
go run ./cmd/memos --port 8081    # Start backend dev server
go test ./...                      # Run all Go tests
go test -v ./store/...             # Store tests, including DB drivers via TestContainers
go test -v -race ./server/...      # Server tests with race detector
go test -v -race ./internal/...    # Internal package tests with race detector
go test -v -run TestFoo ./pkg/...  # Run matching Go tests
go mod tidy -go=1.26.2             # Match CI tidy check
golangci-lint run                  # Go lint, config: .golangci.yaml
golangci-lint run --fix            # Auto-fix lint, including goimports

# Frontend
cd web && pnpm install             # Install dependencies
cd web && pnpm dev                 # Dev server on :3001, proxying API to :8081
cd web && pnpm lint                # Type check + Biome lint
cd web && pnpm test                # Vitest unit tests
cd web && pnpm build               # Production build
cd web && pnpm release             # Build SPA into server/router/frontend/dist

# Protocol Buffers
cd proto && buf generate           # Regenerate Go + TypeScript + OpenAPI
cd proto && buf lint               # Lint proto files
cd proto && buf format -w          # Format proto files
```

## Code Map

| Path | Purpose |
| --- | --- |
| `cmd/memos/main.go` | Cobra/Viper CLI setup and server startup |
| `server/server.go` | Echo HTTP server and background runner wiring |
| `server/auth/` | JWT access tokens, refresh tokens, PAT handling |
| `server/router/api/v1/` | Connect/gRPC-Gateway services, ACL config, SSE hub |
| `server/router/frontend/` | Static SPA serving |
| `server/router/fileserver/` | Native HTTP file serving, thumbnails, range requests |
| `server/runner/` | Background memo processing and S3 presign refresh |
| `store/` | Store facade, cache, migrations, driver interface |
| `store/db/{sqlite,mysql,postgres}/` | Database-specific drivers and SQL |
| `proto/api/v1/` | Public API service definitions |
| `proto/store/` | Internal storage proto messages |
| `internal/` | App-private packages: scheduler, cron, email, CEL filter, markdown, idp, S3 |
| `web/src/connect.ts` | Connect RPC clients, auth interceptor, access-token refresh |
| `web/src/auth-state.ts` | Token storage and BroadcastChannel cross-tab sync |
| `web/src/hooks/` | React Query hooks for server state |
| `web/src/contexts/` | React context for client/UI state |
| `web/src/components/` | Radix/Tailwind UI components and feature components |
| `web/src/themes/` | CSS themes using OKLch color tokens |

## Change Routing

| Change | Update | Verify |
| --- | --- | --- |
| Go service or router behavior | Service code under `server/`, tests near package | `go test -v -race ./server/...` |
| Store or migration behavior | `store/`, all three DB driver migrations, `LATEST.sql` | `go test -v ./store/...` |
| Internal package logic | Relevant `internal/` package tests | `go test -v -race ./internal/...` |
| Frontend behavior | Components/hooks/contexts under `web/src/` | `cd web && pnpm lint && pnpm test` |
| Frontend production output | Vite config or release-sensitive UI | `cd web && pnpm build` or `pnpm release` |
| CI or version tooling | `.github/`, root metadata, `scripts/ci*` and `scripts/release-check*` | Root `corepack pnpm test`, `check:release`, Actionlint; verify affected GitHub jobs |
| Browser extension | `extensions/web-clipper/` (independent pnpm 11.10.0) | Extension lint/test/build, Python packaging tests and `package:release`; see module AGENTS.md |
| Proto API | `.proto` source plus generated outputs | `cd proto && buf generate && buf lint` |
| Public unauthenticated route | `server/router/api/v1/acl_config.go` | Targeted server test or manual route check |

## Go Conventions

- Wrap errors with `errors.Wrap(err, "context")` from `github.com/pkg/errors`; do not use `fmt.Errorf`.
- Return service errors with `status.Errorf(codes.X, "message")`.
- Keep imports grouped as stdlib, third-party, then `github.com/usememos/memos`; goimports is run by golangci-lint.
- Add doc comments for exported identifiers; godot enforces exported comment punctuation.
- Avoid package-level mutable state unless the surrounding package already uses that pattern.

## Frontend Conventions

- Use `@/` for absolute imports.
- Follow Biome formatting: 2-space indent, double quotes, semicolons, 140-character line width.
- Put server data in React Query hooks under `web/src/hooks/`; keep UI-only state in contexts or component state.
- Use Tailwind CSS v4 utilities, `cn()` for class merging, and CVA for variants.
- Reuse Radix primitives and existing components before adding new UI primitives.
- Keep generated proto TypeScript under `web/src/types/proto/` out of manual edits and Biome rewrites.

## Database And Proto Rules

- Schema changes require SQLite, MySQL, and PostgreSQL migrations plus `LATEST.sql` updates.
- Fresh-install SQL and incremental migrations must stay equivalent.
- Proto field changes must preserve compatibility unless the task explicitly allows a breaking API change.
- Regenerate after proto edits and include both Go/OpenAPI and TypeScript generated outputs.

## Verification Policy

- Run the narrowest relevant checks while iterating.
- Before finishing, run the checks that match the changed surface from "Change Routing".
- For docs-only changes, `git diff --check` is sufficient unless the docs include runnable examples that should be tested.
- If a required check cannot run locally, report the reason and the exact command that remains.
- The local helper's SQLite checks do not replace all-driver store or container upgrade checks required by the changed surface.

## CI Reference

- Backend CI: Go 1.26.2, `go mod tidy -go=1.26.2`, golangci-lint v2.11.3, test groups `store`, `server`, `internal`, `other`.
- Frontend CI: Node 24, pnpm 11.0.1, `pnpm lint`, `pnpm test`, `pnpm build`.
- Web clipper CI: Node 24, pnpm 11.10.0, lint/test/build and deterministic Chromium ZIP; version PR releases include the ZIP and checksums.
- Proto CI: `buf lint` and `buf format` check.
- Docker: `scripts/Dockerfile`, Node 22.23.2 / Alpine 3.23 runtime (including the server-side PDF typesetting components), non-root user, port 5230, multi-arch amd64/arm64/arm/v7.
