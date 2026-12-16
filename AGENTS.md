# Project Workflow

- Work directly in the main working tree at `C:\Users\ASUS\OneDrive\Documents\timeline`.
- Do not create or use Git worktrees for this project unless the user explicitly requests one.
- Keep implementation changes in the `master` branch and verify them with the project's available tests before reporting completion.
- Deploy releases exclusively to the Cloudflare Worker at https://timeline.workplatform.workers.dev/ by pushing to `origin/master`. Confirm the `Workers Builds: timeline` check succeeds before reporting a deployment.
