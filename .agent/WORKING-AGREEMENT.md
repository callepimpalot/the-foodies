# Working agreement

**Owner:** Casper. **Written by:** Hermes, 2026-12-16, at the owner's instruction.
**Supersedes** the guardrail block previously held only in a file on the VPS, which no agent
working from a clone of this repo could read.

## Why this exists

Between 2026-09-29 and 2026-11-08 this repo accumulated 53 open pull requests while `main`
moved twice. The automation was busy and the project had no value to its owner, because its
output was **work for Casper to review** instead of changes that shipped. These rules exist to
fix that specific failure. They are not a general loosening of safety.

## The gate is the check suite, not the owner

    npm run check     # every scripts/*_check.mjs
    npm run lint
    npm run build

All three green is the permission to merge. That is the entire mechanism — the owner's approval
was never the safety net, it was the bottleneck. If the gate is red the change does not land; it
either gets fixed or it gets abandoned. Never lower a check to make it pass.

Merging **is** deploying: Netlify auto-deploys `main`. So the gate is not optional, and a red
build outranks whatever is next.

## Who merges

An agent may merge its own verified work. A PR is a proposal to change `main`, not an artefact
to be produced for its own sake.

- Work on a branch; open a PR.
- Merge it when the gate is green and you can describe the change in one plain sentence.
- Do **not** merge something you cannot explain, whose gate is red, or that depends on a
  decision the owner has not made.
- A check-only PR is welcome when it guards a real behaviour. It is not a unit of progress on
  its own. Do not manufacture work to look busy — a queue the owner cannot read is the failure
  this document exists to prevent.

## Database — split by direction, not by who asks

- **Additive: proceed.** New tables, new columns (nullable or defaulted), new policies,
  backfill reads. Ship the migration with the code that needs it.
- **Destructive: the owner's word, in writing, on the issue.** Dropping or renaming a column or
  table, deleting rows, a type change that can lose data, or anything not reversible by
  re-running the previous migration. Rehearse against production inside one transaction ending
  in `ROLLBACK`, and paste the rehearsal output on the issue.

## Never

- **Never fabricate a result.** If it was not run, say so. If it failed, show the failure. A
  confident summary of something that did not happen makes every other rule here worthless.
- **Never leave `main` broken.** Fixing it outranks everything else.
- **Stage by explicit path** — never `git add .` or `git commit -a`.
- **Never claim an app behaviour from reading the code.** Reading it is a hypothesis. Running it
  is evidence. Say which one you did.
- **No new dependency** without the owner's word, runtime or dev. The check harness uses
  `esbuild` because Vite already ships it.

## Reporting

After landing something, tell the owner what changed in one plain sentence and where to look. No
status theatre, no list of tool calls. If nothing landed, say that plainly.

## Stop

"Stop" means stop — immediately, and leave the tree in a state that builds.
