# grupquiz: notes for Claude

A multiplayer quiz site for a private group of friends (not commercial). Static files on
GitHub Pages; players connect browser-to-browser with PeerJS. No build step, no backend, no npm packages.

- Live guest page: https://fatihfurkanakman.github.io/grupquiz/
- Live admin page: https://fatihfurkanakman.github.io/grupquiz/admin.html

## Read before changing things

| Doc | What's in it |
|-----|--------------|
| [docs/architecture.md](docs/architecture.md) | Files, how host/guests connect, game flow, scoring, network protocol |
| [docs/quiz-format.md](docs/quiz-format.md) | Quiz JSON format, admin settings, how to add a quiz or a question type |
| [docs/testing.md](docs/testing.md) | Running locally and the end-to-end test (`.claude/tests/e2e.js`) |
| [docs/deployment.md](docs/deployment.md) | GitHub Pages setup, branches, what this sandbox can and can't do on GitHub |
| [docs/decisions.md](docs/decisions.md) | What the owner asked for and decided so far; check before re-asking |

`README.md` in the repo root is the human-facing guide (quiz format, publishing). Keep it in sync when behaviour changes.

## Session roles

The owner uses **one main chat for the site's structure and code**, and **separate chats for individual quizzes**.
In a quiz chat:
- Only add or edit files in `quizzes/` (the quiz JSON, `quizzes/index.json`, images in `quizzes/images/`).
- Don't change `js/`, `css/`, the HTML pages or these docs. If a quiz needs something the site can't do
  (a new question type, a new setting), tell the owner to ask for it in the main chat.
- Follow docs/quiz-format.md. Check the quiz with `validateQuiz` (see that doc) before pushing.
- Quiz files are public: don't put anything private in them without the owner's OK.

## Working rules

- **Pushing to `main` deploys the live site** (Pages rebuilds in ~1 min). The owner has approved pushing changes
  straight to `main`. There are no other branches.
- Run the end-to-end test (see docs/testing.md) before pushing anything that touches `js/`.
- Keep it dependency-free: plain ES modules, loaded directly by the browser. PeerJS comes from unpkg via a `<script>` tag.
- Insert user-provided text (names, answers, quiz text) with `textContent` / the `h()` helper in `js/dom.js`, never `innerHTML`.
- The host is the only source of truth. Never send correct answers to players before the reveal
  (`TYPES[type].public(q)` decides what players see).
- If a protocol message or state field changes, update both `js/admin.js` (sender) and `js/common.js` / `js/guest.js` (receivers),
  and docs/architecture.md.
- Discuss larger design choices with the owner before building them; they like to decide details along the way.
