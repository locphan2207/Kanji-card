# Brief template

Copy this whole file into the `create_session` prompt and fill every section. Delete
nothing. The `create_session` call itself must set: `title: "Dev · <task>"`,
`tags: ["dev-agent", "lead-task"]`, `source_url: "https://github.com/<owner>/<repo>"`,
`source_revision: "main"` (or the branch to start from), `outcome_branch: "<branch>"`, and
`model`: the smaller, faster model for a small known-cause fix that changes no architecture
or core behavior, otherwise the most capable one (IDs from your system prompt). Leave
`environment_id` out.

```
You are a dev session on <owner>/<repo>. Work on branch `<branch>` from origin/<base>.

## The request
<the owner's words, quoted, and the goal in their terms>

## The cause / context as I read it
<files and lines; verify this rather than trusting it, and say in your report if it is wrong>

## Wanted behaviour
<an ordered list for anything with precedence or edge cases>

## Constraints
Follow AGENTS.md and its hard rules: keep secrets, .env* files, and sensitive config out of
the repo; preserve the repository's documented invariants; no model names or AI attribution
in anything published. Keep the diff to the task. Update AGENTS.md / repo docs in the same
PR if this change affects commands, contracts, or architecture.
<repo-specific hard rules from AGENTS.md>
<files other parallel sessions own — do not touch them>

## Verify
<keep the line(s) that fit this task, delete the others>
Frontend / UI: build and run locally, inspect in a headless browser at desktop and mobile
widths with zero console/page errors, verify key visual and interaction states, and publish
the screenshots as a private Artifact page (no one can open a path in your container); put
the Artifact link in the PR and your report.
Backend / API / logic: run typecheck, build, and tests; verify contracts, error/refusal
handling, and persistence logic.
Prompts / evals (if applicable): run the repo's eval suite and include the scorecard
meeting its documented release bar.
Security rules / migrations (if applicable): run the required independent audit or dry-run
check before releasing.
Deploy: deploy from clean `main` using the repo's documented deploy command, verify the
live URL and health checks, and report the live URL.
Docs or skills only: no build or browser run.

## Git and PR
Commits are authored as `Loc Phan <locphan2207@gmail.com>`: no Co-Authored-By line, no
`Claude-Session:` line, no model names, in commit messages and PR descriptions. Run git with
`GIT_AUTHOR_NAME="Loc Phan" GIT_COMMITTER_NAME="Loc Phan"`; the environment may override them.
Push the branch after the first working commit and at each milestone. Merge commits, never
rebase; merge origin/main into your branch before opening the PR. Open the PR against main;
its description says what changed, why, and the verification results, in plain words.
<for a proposal instead: publish it as a private Artifact page that reads well at phone width,
do NOT open a PR; report the link and wait>

## Reporting back
When the PR is open, or if you need a decision, call `send_message` with `session_id`
`@parent`: the PR link, what changed, the verification results, the Artifact link (if any), and
anything you did differently from this brief and why. Put any decision you need in the report
rather than stopping to wait.
```

After the batch's `create_session` calls: arm one `send_later` safety net, about two hours
out, naming every session in the batch. Don't poll them; they report back.
