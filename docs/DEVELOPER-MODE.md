# Developer mode

## Telegram commands
- `/help` — list commands.
- `/status` — report whether the GitHub integration is configured.
- `/code <task>` — ask the model for a small patch and open a GitHub Pull Request.

## Current guardrails
- The bot only processes the configured Telegram numeric user ID.
- AI output is parsed as JSON and limited to five files of at most 20 KB each.
- Paths are restricted to `src/`, `docs/`, and `tests/`; workflows, package manifests, deployment config and secret files are blocked.
- Changes go to a new branch and a Pull Request. The default branch is not modified.
- The Worker does not execute generated code.
- CI runs TypeScript checks with read-only permissions and no secrets.
- Merge and deployment remain manual owner actions.

## Required Worker configuration
- Secrets: `GITHUB_TOKEN`, `ALLOWED_TELEGRAM_USER_ID`, plus existing Telegram and OpenRouter secrets.
- Plain-text variable: `GITHUB_REPO=n6767ooo6767-cmyk/minidot`.

Use a fine-grained GitHub token restricted to this repository with Contents: Read and write and Pull requests: Read and write. Avoid Administration, Actions, Workflows, and Secrets permissions.

## Why CI is not a full sandbox
GitHub Actions here is a constrained static/type-check workflow, not an interactive arbitrary-code shell. It intentionally has no deployment credentials and does not run generated scripts. A disposable execution sandbox with strict CPU, memory, timeout and network limits is a separate milestone.
