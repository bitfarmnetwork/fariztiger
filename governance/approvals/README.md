# Milestone approvals (Gate 4 of `scripts/vercel-gate.mjs`)

**Only a human writes files in this folder.** Agents (Tray 1, Tray 2 and Tray 3) never create, edit or commit an approval record.

How to approve a production deploy:
1. Review the gate report for the commit you want to ship (`node scripts/vercel-gate.mjs`, verdict `READY_FOR_APPROVAL`).
2. Copy `_TEMPLATE.json.example` to `<milestone>.json`. Allowed characters are `A-Z a-z 0-9 . _ -`.
3. Fill it in:
   - `commit`: the full 40-character SHA you reviewed.
   - `approved_by`: your name or GitHub handle.
   - `approved_at_utc`: an ISO-8601 UTC timestamp.
4. Commit only that file and push it.
   - The gate accepts an approved commit that is an ancestor of HEAD **only if** nothing outside `governance/approvals/` changed since.
5. At an interactive terminal, run `node scripts/vercel-gate.mjs --deploy-prod --milestone <milestone>`, then type `DEPLOY <short-sha>` when prompted.

Any code change after approval invalidates it, and a new approval is needed.
