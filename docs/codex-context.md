# Codex and MCP context policy

This project does not require an MCP server for ordinary source edits. The project config disables `playwright` and `21st` with complete transport definitions. It does not define `supabase`, `openaiDeveloperDocs`, or `@21st-dev/magic`; other available servers come from the user's Codex configuration and plugins.

## Configuration safety

- Keep project configuration independent of model selection. Choose the model and reasoning effort through Codex; do not pin a model, provider, reasoning effort, or context/token limits in this project's config.
- Every `[mcp_servers.<name>]` entry must have a valid `command` or `url`, including entries with `enabled = false`. An enabled-only placeholder fails workspace configuration validation before a model can respond.
- Keep configuration repairs in the committed baseline. Stashing or restoring `.codex/config.toml` to an older invalid version can immediately stop the running task and its automatic reviewer. Inspect this file before including it in a working-tree cleanup.
- After changing or restoring configuration, run `codex mcp list --json` from the project directory. A successful TOML parse alone does not validate MCP transports.

## Keep available, use deliberately

- `supabase`: use only for live Supabase schema, catalog, storage, migration, or remote debugging work. Prefer local migrations and repository scripts for routine changes.
- `openaiDeveloperDocs`: use only for OpenAI/Codex product or API questions. It is not needed for normal Astro, TypeScript, CSS, or Supabase implementation work.
- `playwright`: use for browser smoke tests or visual QA only.
- `node_repl` / `cua_repl`: use only for browser or interactive computer work. They are not needed for ordinary code, tests, or builds.

## Keep disabled unless a task explicitly needs them

- `@21st-dev/magic` and `21st`: not part of the current storefront workflow; keep disabled.
- Deployment MCPs or design MCPs: use only for a task that actually deploys or imports design data. Cloudflare deployment is already covered by the repository script and `wrangler`.

## Context-minimising rules

- Prefer repository files, `rg`, package scripts, and local checks before MCP calls.
- Never read all of `ai/`; select the relevant context file by task.
- Keep task plans and historical notes out of the root `AGENTS.md`; stale or verbose instructions are loaded automatically.
- Treat `README.md`, `docs/architecture.md`, and source code as the current project facts. Update `ai/` notes when a fact changes, but do not make them default-loaded context.
- Configuration changes may require restarting Codex before a server becomes available in the active session.

## Current verified facts

- `src/data/products.ts`: 357 product records after the November 2026 batch merge.
- Supabase bucket: `product-images`.
- `npm run build`: 407 static pages verified on 2026-09-27.
