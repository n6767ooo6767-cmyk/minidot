# Setup

## Required runtime secrets
Configure these as Cloudflare Worker secrets, not plain text variables:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `OPENROUTER_API_KEY`
- `ALLOWED_TELEGRAM_USER_ID`

For GitHub runtime access, create a narrowly scoped GitHub App installation or fine-grained token with access only to this repository and minimum Contents/Pull requests permissions. Store it as `GITHUB_TOKEN` in Cloudflare secrets. The GitHub connector used by ChatGPT does not automatically grant the deployed Worker access.

Never paste secrets into Telegram chats, GitHub source files, issue comments, or model prompts.

## Deploy
Use Wrangler from a trusted development environment:
1. Install dependencies.
2. Configure D1 and Queue bindings in wrangler.toml.
3. Add secrets using `wrangler secret put NAME`.
4. Deploy and verify `/health`.
5. Register Telegram webhook using the protected setup endpoint.

## Code execution
Do not add an endpoint that accepts arbitrary shell commands. Use a reviewed CI workflow or disposable sandbox. Start with lint/tests only; no deployment credentials in test jobs.
