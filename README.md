# Content Studio

A local web app where you and your AI agents research, plan and make content together.
Claude, Codex (ChatGPT) and Antigravity (Gemini) run on your own subscriptions; the studio
never sees your passwords. Everything is kept in one folder on your computer.

## Run it

Needs Node 26 and pnpm, and at least one of Claude Code, Codex or Antigravity installed and signed in.

```
pnpm install
pnpm build
pnpm start
```

Open http://127.0.0.1:4317.

Data lives in `~/.content-studio` (set `STUDIO_HOME` to move it, `STUDIO_PORT` to change the port).

## Agents outside the app

The Agents page shows the one command that connects an agent running in your own terminal.
It gets the same actions the app has, and its changes appear in the open app as they happen.

## Working on it

```
pnpm dev        # rebuilds the web app and restarts the server on change
pnpm test
pnpm typecheck
```

- `shared/` the product model and the words used for it
- `server/` storage, actions (one definition each, used by the app and by agents), agent drivers
- `web/` the app
- `packages/` protocol clients copied from T3 Code (MIT); see `third_party/t3code`
