Read docs/frontend-guide.md fully. It is the source of truth for all frontend work.

Task: apply its "Migration order" to apps/seller-web and admin-web then customer-web.

Before editing:

- Read the current seller-web code, including every route and guard in app.tsx.
- Check the installed versions against what the guide needs.
- Give me a short plan: files to move, packages to add or remove, and anything in the code that conflicts with the guide. Wait for my approval.

While working:

- Keep behaviour, URLs and query parameter names the same.
- Create only what existing code needs. Skip everything marked "later".
- Don't change backend services or the other apps.
- If the guide is wrong or unclear, stop and ask me.

When done:

- Run typecheck, lint, tests and build, and show me the results.
- List anything from "Done when" that you couldn't verify.
- Add a short pointer to docs/frontend-guide.md in AGENTS.md and remove frontend rules there that conflict with it.
