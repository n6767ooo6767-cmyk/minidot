# MiniDot Developer

Cloud-first Telegram coding assistant scaffold.

## Architecture
- Cloudflare Worker: Telegram webhook, orchestration API, rate limits and authorization.
- Cloudflare D1: conversation and job metadata (never store provider secrets here).
- Cloudflare Queues: bounded background work.
- OpenRouter: model gateway; free models are best-effort and rate-limited.
- GitHub: project source, branches and pull requests.
- GitHub Actions: optional isolated CI for tests. Do not execute untrusted code with repository secrets.

## Current status
The connected Cloudflare account already has a Worker named `minidot-api`, D1 database `minidot-memory`, and queue `minidot-jobs`. This repository is a development scaffold; it is not yet wired to those resources.

## Safety model
1. The bot must allow-list the owner's Telegram numeric user ID.
2. Model output is untrusted input.
3. Generated code is reviewed and tested in a disposable CI environment.
4. Never expose Cloudflare, Telegram, OpenRouter, or GitHub credentials to generated code.
5. Publishing/deploying requires explicit owner approval.
6. Apply execution timeouts, resource limits, concurrency limits and bounded retries.

## Setup
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SETUP.md](docs/SETUP.md).
