---
name: dispatch
description: Use when the captain hands work to another agent: starting a worker on a Shuffleboard card, starting a reviewer on a PR, passing review findings to a worker, checking on agents, merging an approved PR, or cleaning up worktrees.
---

# Dispatch

The captain runs the work through herdr: one worker per card, one reviewer per
PR, each in its own worktree and pane. The captain picks cards with the
developer, briefs, passes messages between agents and merges once the developer
approves. Workers write all code.

## 1. Pick the card and the base

- Cards come from the Shuffleboard Ready lane, top down, unless the developer
  names one. Move the card to `in_progress` when its worker starts.
- Base every branch on `origin/main`. Stack on another worker's branch only
  when the card truly needs that branch's code; then the PR targets the lower
  branch.
- At most three workers at once, and at most one that touches `ios/`: every
  checkout has the same `Zenvend.xcodeproj`, so two iOS workers can't be told
  apart in Xcode.

## 2. Create the worktree

```bash
git fetch origin
herdr worktree create --cwd <repo> --branch <branch> --base origin/main \
  --label "<slug>" --no-focus
```

- Branch: `feat/<slug>`, `fix/<slug>`, or `chore/`, `docs/` for the rest.
  Reviewer worktrees use `review/<slug>`; the reviewer checks the PR out
  detached itself.
- Read the pane ID (`.result.root_pane.pane_id`) and workspace ID
  (`.result.workspace.workspace_id`) from the JSON response; never guess them.
  Cleanup needs the workspace ID.
- The herdr plugin symlinks `packages/api/.env` and `packages/web/.env.local`
  to the main checkout. Never edit them in a worktree; that edits main's.

### Ports

Every checkout's `.env` says API 3211 and web 5173, so two dev servers collide
or, worse, one worktree's web app talks to another's API. Give each worker a
slot `n` (1–3, unused by a running worker) and pass the ports as process env,
which beats the symlinked files:

```bash
# API: 3211 + n, web: 5173 + n
cd packages/api && PORT=<api> WEB_URL=http://localhost:<web> bun --watch src/index.ts
cd packages/web && VITE_API_URL=http://localhost:<api> bunx vite --port <web> --strictPort
```

Check a slot is free with `lsof -nP -iTCP:<port> -sTCP:LISTEN`. A dev server
can outlive its branch, so trust `lsof`, not the slot you remember assigning.

## 3. Start the agent and brief it

A new pane opens a fresh shell without this session's Claude profile, so set
it first or the agent runs under the wrong account:

```bash
herdr pane run <pane-id> "set -gx CLAUDE_CONFIG_DIR $CLAUDE_CONFIG_DIR"
herdr agent start <name> --kind claude --pane <pane-id> --timeout 60000
herdr agent prompt <name> "<brief>" --wait --timeout 60000
```

If `agent start` returns `agent_not_ready`, read the pane
(`herdr agent read <name> --source visible`). Claude's folder-trust prompt for
this repo (or a worktree of it) may be accepted: `send-keys <name> down`, then
`enter`, then `herdr agent wait <name>`. Bring anything else to the developer.

`herdr agent prompt` replaces whatever sits unsent in the pane's input box.
Before prompting an agent the developer may have typed into, read the pane and
check the `❯` line is empty.

A long prompt can arrive as `[Pasted text #1]` in the input box without being
sent. After prompting, read the pane; if the `❯` line still holds the paste,
`herdr agent send-keys <name> enter`.

Names: `w-<slug>` for workers and `r-<slug>` for reviewers, using the branch's
slug (`feat/storage-counts` → `w-storage-counts`, `r-storage-counts`). The PR
number goes in the reviewer's brief, not its name.

**Worker brief:**

```
You're a worker on Zenvend, building one Shuffleboard card. Your brief
overrides the captain role described in CLAUDE.md.
Read CLAUDE.md and docs/review-prompt.md (the rules your PR is reviewed
against) first, and docs/design-system.md if you touch the web UI.

Card: <title>
Goal: <what to build, from the card and what the developer and I agreed>
Done when: <acceptance criteria, including the tests that prove the rules>
Branch: <branch>, based on origin/main.
Dev servers, if you need them: API on <api>, web on <web> (see "Ports" in
.claude/skills/dispatch/SKILL.md). Run `bun install` first; a new worktree has
no node_modules.

Rules:
- Commit each working step with Conventional Commits.
- Before opening the PR, run `bun run typecheck`, `bun run lint` and
  `bun run test` and make them pass. If you change a tRPC procedure with an
  OpenAPI route, run `bun run --cwd packages/api openapi` and commit the YAML.
- Open a PR with gh pr create. Its title is a Conventional Commit (it becomes
  the squashed commit and the changelog line). Never merge it.
- Say in the PR description what you verified and what you couldn't.
- Ask before anything irreversible or outside this worktree: production or
  staging data, gcloud, deploys, TestFlight, deleting data.
- Don't fix out-of-scope problems; list them as "Follow-ups" in your reply.
- When finished, reply with the PR URL and a 2–3 sentence summary.
- I'll send review findings later. Fix each as a new commit, push, and reply
  with what you changed and what you didn't and why.
```

**Reviewer brief:**

```
You're the reviewer for Zenvend PR #<n> (<branch>, card "<title>"). Your brief
overrides the captain role described in CLAUDE.md. Follow docs/review-prompt.md
exactly and review PR #<n> now. Reply with the report. I'll send "re-review"
after fixes.

What was asked for (check the PR against it):
Goal: <the Goal from the worker's brief>
Done when: <the Done when from the worker's brief>
Spec: <path under docs/, or "none">
Changed since the worker's brief: <decisions the developer made mid-PR, or "nothing">
```

Copy Goal and Done when from the worker's brief word for word, so both agents
work from the same statement of the card.

## 4. The review loop

1. When a worker replies with a PR, start its reviewer and add the PR number to
   the card.
2. When the reviewer reports, send the worker every Blocker and Should fix,
   verbatim, plus any Nit worth the time. Tell the developer which Nits you
   dropped.
3. When the worker has pushed fixes, prompt the reviewer: `re-review`.
4. When the verdict is **Merge**, give the developer the PR number, the
   verdict, the reviewer's "Decisions worth knowing" and "Not verified"
   sections, and the CI status, then ask to merge.

If a worker or reviewer is blocked on a question, pass it to the developer
rather than answering it yourself, unless CLAUDE.md, the card or `docs/`
already answer it. Pass Xcode GUI steps to the developer with the worktree's
absolute `.xcodeproj` path, then check `project.pbxproj` afterwards.

## 5. Check on agents

- `herdr agent list`: only the agents you started in this session.
- `herdr agent read <name> --source recent-unwrapped --lines 120`: what an
  agent said.
- `herdr agent wait <name> --timeout <ms>`: wait for a reply instead of
  polling.

## 6. Merge and clean up

After the developer approves PR #n:

1. `gh pr merge <n> --squash --delete-branch`. Squash, because release-please
   reads the PR title as the commit.
2. Exit each agent (`herdr agent send-keys <name> ctrl+c`, twice) and stop any
   dev server it started.
3. Remove each worktree. First check `git status --porcelain` shows
   nothing else and HEAD matches the PR's `headRefOid`, then:
   `herdr worktree remove --workspace <workspace-id>`, and
   `git branch -D <branch>` for the local branch the squash left behind.
4. Move the card to `done`, noting the PR and anything the PR listed as
   Follow-ups or Not verified.
5. If a PR was stacked on the deleted branch, GitHub retargets it to `main`.
   Tell its worker to merge `origin/main` into its branch.
