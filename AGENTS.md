# AGENTS.md

Computah (computah-chat) is one chat app — web, desktop, mobile, and CLI. Agentic coding should be state of the art, but the same
surfaces, tools, and data model must stay equally good for a non-coding conversation. Do not add a "code mode", a
separate coding agent or prompt, or features that only make sense inside a repo.

## Packages

pnpm workspace. Imports are deep paths with `.ts` / `.tsx` suffixes (`#core/...`, `#client/...`, `#server/...`).

| Package                    | Role                                                                             | May import                 |
| -------------------------- | -------------------------------------------------------------------------------- | -------------------------- |
| `packages/core`            | Domain: types, providers, agent loop, tools. No React, HTTP, or database client. | nothing in the monorepo    |
| `packages/server`          | Node HTTP: tRPC, better-auth, Prisma, virtual FS, scheduled-action worker.       | core                       |
| `packages/client`          | Shared React runtime for app + CLI: `createClient`, tRPC/Query, stores, hooks.   | core, server _types_ only  |
| `packages/gui`             | React + Mantine UI, `mount`ed by `apps/app` on its runtime.                      | client, core               |
| `packages/tui`             | Ink terminal UI over the same client.                                            | client, core               |
| `apps/cli`                 | Bun shell (CLI).                                                                 | client, core, tui          |
| `apps/app`                 | Capacitor app around the GUI: web, iOS, Android, and Electron (`electron/`).     | core, gui, electron-plugin |
| `apps/app/electron-plugin` | `Desktop` Capacitor plugin: the Electron main process + its webview runtime.     | client, core, gui          |

If both app and CLI need a behavior, it belongs in `client` or `core`. If only one runtime can do it, it belongs in that
runtime's `client.ts` adapter (passed to `createClient`) or its own `features/`. The GUI reaches its host through a
`ClientRuntime` (`packages/gui/src/core/types/runtime.ts`), read with `useRuntime()`. There is one build of the GUI,
`apps/app`'s (Vite root, `index.html`, `dist`): its `src/main.ts` `mount`s the GUI (`packages/gui/src/mount.tsx`) on
`src/client-runtime.ts`, which is the web's (`RuntimeUtils.web`) outside a native host. The web is that build served as
static files (`apps/app/scripts/serve.ts`), and `cap sync` copies the same `dist` into each native app. Prefer asking
the runtime for a capability over checking its `platform`. The desktop app is the same Capacitor app on Electron
(`@capawesome/capacitor-electron`, project in `apps/app/electron`): its main process is the `Desktop` plugin's Electron
implementation (`apps/app/electron-plugin/src/plugin.ts`, bundled to `electron/dist/plugin.mjs`), which the webview reaches
through `registerPlugin` (`apps/app/electron-plugin/src/runtime.ts`; contract in
`apps/app/electron-plugin/src/core/types/plugin.ts`). What `@capacitor/app` already does there (deep links, quitting) goes
through it instead.

Never import `@mantine/*` from `client` or `ink` from `gui`.

Code lives in `src/features/<domain>/{components,hooks,services,stores,utils,types,routes}`, with `src/core/` for
cross-cutting infra. Match existing feature names; don't invent a parallel tree. Services and utils are
`export const FooService = { ... } as const`; Zod schemas are `zFoo`.

## Building UI

A new screen is built like the nearest one that already does the same kind of thing — usually its sibling (a project's
launches beside its folders and commands). Read that sibling first and reuse its components, bindings, and state shape;
don't invent a new interaction model, save flow, or way back for one screen. If the existing pattern truly can't express
the case, extend the shared component so every screen gets it, and say why.

In the TUI (`packages/tui`), settings-like pages follow these rules:

- **Lists** are `TextList`: written in place, `n` adds, `e` edits, `d` removes (armed, then confirmed), Enter edits or,
  with `onSelect`, opens or toggles. A list item with more fields opens onto its own page (`Memories` → a memory).
- **One record's fields** are `Details` (fields that open their own page or a `Choice`) or a labeled `TextList` (texts
  written in place). Each field saves on its own; a draft with a `save` row is only for records where every save costs
  something (an MCP server reconnects).
- **Pages and back:** the page that owns the flow keeps the `path` of pages open and the one `draft`, and has the only
  `usePage`, whose back cancels the draft, then pops the path. Sub-pages take `draft`/`setDraft` and callbacks like
  `onOpen`; they don't register their own back or ask their parent to step aside. Deep links set the initial `path`.
  The one exception is a whole editor with its own path of pages, nested as a unit (`ConfigEditor` for subagents, its
  `McpServerEditor`).

## How it fits together

Interactive chats generate **on the client**: the UI persists messages over tRPC (`/@/api`, composed in
`packages/server/src/core/utils/ApiRouter.ts`), then `ClientAgentService` runs `AgentService.generate` in-process. Only
scheduled actions generate on the server, via the worker, using the same `AgentService` with server capabilities.

Agent code has three layers — keep them separate:

1. **Capability** — host-facing interface in `packages/core/src/core/types/capability.ts`, implemented in
   `packages/client/src/core/capabilities/` and, where available to scheduled actions, `packages/server/src/core/capabilities/`.
2. **Tool** — model-facing definition + `execute` in `packages/core/src/features/tool/`. Depends on capabilities only.
3. **Toolset** — named group from `ToolService.getTools`, enabled per message via `config.toolsets`.

Keep related edits in lockstep: route ↔ `ApiRouter` ↔ client call; capability interface ↔ applicable implementations ↔ tools;
`contract.prisma` model ↔ core type in `features/data/types/`.

## Data

Prisma Next (contract-first, see the `prisma-8` skill). Contract: `packages/core/prisma/contract.prisma`; runtime `db`
from `packages/server/src/db.ts`, which loads the repo-root `.env`. Parse JSON columns with their Zod schemas at trust
boundaries rather than passing raw JSON around.

## Testing

Dev servers and Postgres are usually already running (`VITE_SERVER_PORT` / `VITE_WEB_PORT` in `.env`). Test against them
— use them unless they are not available or cannot fulfill the needs of the task.

- **Scratchpad / smoke tests:** use the real client provider: `createClient` wrapped in `QueryClientProvider` +
  `ClientContext`, as `packages/gui/src/mount.tsx` does (in Vitest, `create()` from `packages/client/src/tests.ts`). It
  signs in a real anonymous test user against the live server. Don't spend time building a custom harness, fake
  client, or seeded user unless this genuinely can't cover the case. For server-only data, use the real `db`.
- **Test model:** with no API key, `test-generate` replies with a greeting. A message that is a JSON array (bare or in a
  code block) is a script it plays instead: strings or `{ "text" }` stream text, `{ "thought" }` streams reasoning (both
  take `repeat` and `delay`, the ms per word, default 10), `{ "tool", "input" }` calls a tool, `{ "wait": ms }` pauses
  and `{ "error" }` fails the stream. Each run of tool calls ends a step, and the script picks up after it once the
  results are in; nest arrays (`[[…], […]]`) to set the steps yourself. E.g.
  `[{"thought":"Hmm"},{"tool":"spawn_subagent","input":{"task":"…","prompt":"…"}},"Done."]`.
- **Unit:** Vitest (`*.test.ts`), only for logic that is actually pure.
- **Interactive testing:** use the app's `browser`, `computer`, and `terminal` tools, named exactly that or with an
  MCP prefix. Do not substitute Playwright scripts, direct tmux commands, or other automation unless the task calls for them specifically.
- **App UI:** use `browser` against `http://localhost:$VITE_WEB_PORT`. Read the page tree before interacting and use
  screenshots when visual layout matters. Use `computer` for native app or window interactions.
- **CLI:** always pass `--no-keyring` when testing so the CLI stores its session token in a plain-text OS temp file
  instead of touching the system keyring. Use `terminal` to open `pnpm dev:cli --no-keyring`, then type, press, click,
  wait, and capture the screen. Wait for the expected state rather than sleeping.

**Return inserts a newline in both editors — it does not send.** Hold a modifier with Return to send:

- App: Cmd/Ctrl + Return.
- CLI: Alt/Option, Meta, or Ctrl + Return.

## Commands

All root scripts load the repo-root `.env`.

| Task                 | Command                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------- |
| Web (Vite + server)  | `pnpm dev:web`                                                                          |
| Server only          | `pnpm dev:server`                                                                       |
| CLI                  | `pnpm dev:cli`                                                                          |
| Desktop / mobile     | `pnpm dev:desktop`, `dev:ios`, `dev:android` (HMR; `:dist` loads a build)               |
| Builds               | `pnpm build:web`, `build:desktop`, `build:ios`, `build:android`, `build:cli` (unsigned) |
| Lint / types / tests | `pnpm lint`, `pnpm typecheck`, `pnpm test`                                              |

TypeScript is strict with `.ts` import extensions; Biome uses tabs and double quotes. `ink`, `@alcalzone/ansi-tokenize`,
`@capawesome/capacitor-electron` and `native-run` are pnpm-patched (`patches/`) — don't edit them in `node_modules`.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.

<!-- END:turborepo-agent-rules -->
