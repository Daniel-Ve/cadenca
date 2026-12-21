# Cadenca — workspace engine for AI agents (MCP)

Cadenca is a local project workspace that both people and AI agents can work in: tasks, boards, sprints, design screens, meetings and reports.
Agents connect over **MCP** (Claude Code, Cursor, VS Code, Claude Desktop, anything that speaks MCP). You watch and steer from the **console** in your browser.

It runs on your machine only, keeps everything in one SQLite file, and lets you **approve, hold and undo** what agents do.

```
npx cadenca-mcp            # start the engine, open the console signed in
npx cadenca-mcp connect    # make a token + copy-paste configs for your AI client
```

| What | Where |
| --- | --- |
| Site | http://localhost:8790/ |
| Console | http://localhost:8790/app |
| MCP endpoint | http://localhost:8790/mcp (Streamable HTTP, bearer token) |
| REST | http://localhost:8790/api/v1/tools/:name |
| Docs | http://localhost:8790/docs |
| Data | `~/.cadenca/cadenca.db` (move with `CADENCA_HOME`) |

On first start a demo team is created (Maya Lin and five teammates, four projects, ten months of history), so every screen has something real in it. Use `--empty` to start blank.

## Requirements

Node **22.13+** (uses the built-in `node:sqlite`). Nothing else to install or run.

## Development (this repo)

```
npm install
npm run dev          # engine with reload, no browser
npm run cadenca -- start
npm test             # unit + end-to-end tests (vitest)
npm run verify       # end-to-end self test with a real MCP client
npm run typecheck
npm run build        # dist/ for publishing
```

## Connect an agent

```
npx cadenca-mcp connect --name "Claude Code"                     # read + write
npx cadenca-mcp connect --name "Reporter" --scopes read          # read only
npx cadenca-mcp connect --name "Mobile bot" --projects MOB,DS    # only these projects
npx cadenca-mcp connect --install claude-code                    # also runs `claude mcp add`
```

It prints the token once plus ready configs. Claude Code:

```
claude mcp add --transport http cadenca http://localhost:8790/mcp --header "Authorization: Bearer cad_…"
```

Cursor (`~/.cursor/mcp.json`):

```json
{ "mcpServers": { "cadenca": { "url": "http://localhost:8790/mcp", "headers": { "Authorization": "Bearer cad_…" } } } }
```

You can also make tokens in the console under **Connect**. Every agent shows up as its own member, so the audit trail says who did what.

## What an agent can do

53 tools, grouped. Run `npx cadenca-mcp tools` for the full list with descriptions.

| Group | Tools |
| --- | --- |
| Workspace | `workspace_overview` (start here), `whoami`, `member_list`, `member_upsert` |
| Projects | `project_list`, `project_create` (templates: mobile-app, design-system, website, api), `project_update`, `project_archive`\*, `board` |
| Tasks | `task_search`, `task_get`, `task_create`, `task_quick_add`, `task_update`, `task_move`, `task_bulk_update`\*, `task_delete`\*, `task_comment`, `task_link`, `task_checklist` |
| Sprints | `sprint_list`, `sprint_create`, `sprint_plan` (auto-plans by capacity, `dry_run`), `sprint_start`, `sprint_close`\*, `sprint_report` (burndown, pace, velocity, cycle time) |
| Canvas | `canvas_list`, `canvas_get`, `canvas_upsert_screen`, `canvas_edit_component`, `canvas_check` (missing states, a11y, contrast → fix task) |
| Meetings | `meeting_list`, `meeting_schedule` (conflict check + free slots), `meeting_update` |
| Insights | `assistant_brief`, `standup_report`, `release_notes`, `risk_scan`, `productivity_trend`, `team_load` |
| Automation | `automation_list`, `automation_create`, `automation_toggle`, `view_save`, `view_run` |
| Safety | `approval_request`, `approval_status`, `activity_feed`, `undo` |
| Admin | `webhook_list`, `webhook_create`\*, `webhook_delete`\*, `webhook_test` |

\* gated: when an agent calls it, a person approves first (see below).

Also: **resources** `cadenca://overview`, `cadenca://guide`, `cadenca://projects/{key}`, `cadenca://tasks/{id}`, `cadenca://sprints/{key}/current`, and **prompts** `plan_sprint`, `triage_backlog`, `write_release_notes`, `daily_standup`, `review_design`.

## Quick add

One line, everything parsed:

```
Fix login redirect @maya !high #auth #web due:fri 3pts in:MOB after:MOB-4
```

| Write | Means |
| --- | --- |
| `@maya` | assignee |
| `!urgent` `!high` `!low` or `!1`…`!4` | priority |
| `#auth` | label |
| `due:fri`, `due next monday`, `due:+3d`, `due:2026-01-31`, `due:eom` | due date |
| `3pts`, `~3`, `est:3` | estimate (points) |
| `in:MOB`, `+MOB` | project |
| `sprint:current` / `sprint:next` | sprint |
| `status:todo` | status |
| `after:MOB-4` | blocked by MOB-4 |

## Query language

Used by `task_search`, `task_bulk_update`, saved views and the console search box.

```
project:MOB status:todo,in_progress assignee:@maya priority:>=high due:<7d -label:wontfix "exact words" sort:due,-priority limit:20
```

- Filters: `status`, `assignee` (`@me`, `none`), `project`, `label`, `priority`, `due`, `sprint` (`current`, `next`, `none`), `estimate`, `created`, `updated`, `completed`, `author`, `id`, `has` (`due`, `estimate`, `assignee`, `comments`, `checklist`), `is` (`open`, `done`, `blocked`, `overdue`, `unassigned`, `stale`).
- Operators: `:`, `:>`, `:>=`, `:<`, `:<=`; `a,b` means either; `-key:` negates.
- Dates: `today`, `fri`, `+3d`, `<7d` (within 7 days), `>-3d` (in the last 3 days), ISO dates.
- `sort:` any of `due`, `priority`, `updated`, `created`, `estimate`, `status`, `title`, `position`, `completed`; `-` for descending.

Bad queries come back with a hint that says what is allowed.

## Staying in control

- **Approvals.** Deleting tasks, closing sprints, archiving projects, changing webhooks and bulk edits over 10 tasks wait for a person when an agent asks. The agent gets `pending_approval` and polls `approval_status`; once you approve in the console, Cadenca runs the action and attaches the result. Tune it in **Settings** (or `PUT /api/v1/policy`). Agents can also ask on their own with `approval_request`.
- **Hold a project.** On the board, *Hold project* pauses agent changes there; they can still read. Release when you are done.
- **Undo.** Every change records how to reverse it. `undo` (agents: their own last change) or the Undo button in **Activity**. Undo refuses when someone changed the same item later.
- **Audit trail.** Every call, including refusals, with actor, client (mcp / rest / console / cli), duration and outcome. Live in the console.
- **Scopes and project limits** per token, plus a rate limit (240 calls/min by default).

## Security

- Listens on `127.0.0.1` only and rejects requests whose `Host` is not localhost (DNS-rebinding guard).
- Tokens are stored as SHA-256 hashes and shown once.
- The console signs in through a one-time link (15 minutes) and an HttpOnly, SameSite=Strict cookie; console writes also need the `X-Cadenca-Console` header.
- Webhooks are signed: `X-Cadenca-Signature: sha256=HMAC(secret, body)`.
- Secrets in tool arguments are redacted in the audit log.

## Webhooks and automations

```
webhook_create { url: "https://example.com/hook", events: ["task.*", "sprint.closed"] }
```

Each delivery carries `X-Cadenca-Event` and `X-Cadenca-Signature`, retries three times, and is logged (see **Settings**). Events include `task.created`, `task.updated`, `task.moved`, `task.deleted`, `comment.added`, `sprint.started`, `sprint.closed`, `approval.requested`, `approval.decided`, `project.held`, `activity.undone`.

Automations react inside Cadenca: *when a task moves to review, add label `needs-review`*:

```
automation_create { name: "Review label", trigger: { event: "task.moved", to: "review" }, action: { type: "add_label", value: "needs-review" } }
```

Actions: `add_label`, `remove_label`, `assign`, `set_priority`, `move_to`, `comment`, `notify`.

## CLI

```
cadenca [start] [--port 8790] [--no-open] [--empty]
cadenca open                      fresh sign-in link for the console
cadenca connect [--name] [--scopes] [--projects] [--install claude-code]
cadenca token list | revoke <id>
cadenca tools
cadenca call <tool> key=value …   run a tool as you, no server needed
cadenca doctor                    check Node, data folder, database, port, web files
cadenca verify                    end-to-end self test (keeps nothing)
cadenca export [file] | import <file> [--replace] | demo
```

## REST

Same tools without MCP:

```
curl -X POST http://localhost:8790/api/v1/tools/task_quick_add \
  -H "Authorization: Bearer cad_…" -H "content-type: application/json" \
  -d '{"line":"Rate-limit webhook retries @kenji !high in:API"}'
```

`GET /api/v1/meta/tools` lists the tools; `GET /api/v1/events` streams events (SSE).

## Hosted mode: anyone signs in with a wallet

Set `CADENCA_ACCOUNTS=1` (with `CADENCA_PUBLIC_URL`) and the server becomes multi-user:

- People open `/signin` and connect a browser wallet (MetaMask, Rabby, Coinbase Wallet, OKX, Brave… found through EIP-6963). They sign a Sign-In with Ethereum message (EIP-4361): no transaction, no gas.
- The first sign-in creates an account and a private workspace with sample projects. Each workspace is its own SQLite file in `workspaces/<id>/`, opened on demand and closed when idle.
- Agent tokens made in a workspace only reach that workspace, over REST and MCP.
- The built-in assistant uses the server's `ANTHROPIC_API_KEY` for every workspace.
- `CADENCA_ADMIN_PASSWORD` still opens the server's own workspace ("Owner sign-in").

Only wallets that sign with a plain key (EOA) are supported; smart-contract wallets (EIP-1271) are not yet.

## Layout

```
src/engine/    db, query language, quick add, engine (scopes, locks, audit, undo, approvals, webhooks), workspace, insights, demo seed
src/mcp/       tool registry shared by MCP, REST and CLI; MCP server (tools, resources, prompts)
src/http/      Express server: /mcp, /api/v1, console sign-in, static site
src/cli/       the `cadenca` command
web/landing/   the public site and /docs
web/console/   the console (vanilla JS)
test/          vitest
archive/monee/ earlier landing page, kept for reference
```

## License

MIT
