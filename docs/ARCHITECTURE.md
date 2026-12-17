# Architecture

## Request flow
Telegram -> Cloudflare Worker -> owner authorization -> D1 conversation context -> OpenRouter -> Telegram response.

## Developer workflow
1. User asks for a code change.
2. Planner produces a small, bounded task plan.
3. GitHub adapter reads only the selected repository and branch.
4. Model proposes a patch; patch is treated as untrusted.
5. Patch is committed to a new feature branch, never directly to main.
6. CI runs in a disposable GitHub-hosted runner with no secrets exposed to generated code.
7. MiniDot reports logs and test status.
8. Owner reviews and merges the pull request; deployment is a separate, explicitly approved step.

## Components
- Planner: decomposes work; maximum steps and token budget.
- Repository agent: reads files and proposes patches.
- Reviewer: checks diff for secrets, dangerous scripts and scope creep.
- CI coordinator: dispatches bounded test runs.
- Memory: stores concise user-approved project context.
- Scheduler: handles reminders and queued tasks.

## Execution isolation
Do not run generated code inside the long-lived Worker. Workers are the control plane, not a general-purpose shell. Use ephemeral CI runners or a dedicated sandbox with no production credentials, restricted network access, timeouts, CPU/memory limits, and automatic teardown. Do not run pull-request code with privileged workflow tokens or secrets.

## Approval gates
Always require human approval before merging to the default branch, deploying, changing account settings, deleting data, or accessing external services.
