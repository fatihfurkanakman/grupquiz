# Deployment

- Repo: `fatihfurkanakman/grupquiz` (public). Only branch: `main` (also the default branch).
- GitHub Pages: "Deploy from a branch", `main`, `/ (root)`. Every push to `main` starts the
  "pages build and deployment" Actions run; the site updates about 1 minute later.
- Pages runs Jekyll by default. Dot-folders (like this `.claude/`) are not published. `README.md` is published as a rendered page; harmless.
- No build step: what's in the repo is exactly what's served.

## Checking a deploy

```bash
gh api repos/fatihfurkanakman/grupquiz/actions/runs --jq '.workflow_runs[0] | {status, conclusion, head_branch}'
curl -s -o /dev/null -w "%{http_code}\n" https://fatihfurkanakman.github.io/grupquiz/admin.html
```

Then run the e2e test against the live site (see testing.md).

## Limits of Claude's cloud sandbox (seen so far)

- `git push` to the repo works.
- The GitHub proxy **blocks repository settings writes** (e.g. changing the default branch, Pages settings) and some
  read paths (`/pages`). Ask the owner to do those in the GitHub web UI and give exact steps.
- Reading repo info (`gh api repos/…`, Actions runs) works.

## Things to keep in mind

- Quiz JSON files are public (repo and site). The owner knows; fine among friends.
- `admin.html` has no password. Anyone with the URL can host their own separate game but can't affect others' games.
- If someone forks or copies the site, they should change `PREFIX` in `js/common.js` so room ids don't collide.
- PeerJS is pinned to `peerjs@1.5.4` from unpkg in both HTML files. Update both together.
