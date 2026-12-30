# Owner's decisions so far

Newest last. Check here before asking the owner something they've already answered.

1. **Purpose:** a quiz site for friends, internal and non-commercial. Hosting on GitHub Pages and multiplayer via PeerJS
   (suggested in an earlier chat, accepted).
2. **Everyone plays on their own device.** No shared TV screen; each player sees the question and answers on their phone or laptop.
3. **Questions live as JSON files in the repo** (not an in-browser editor).
4. **Question types and scoring vary from quiz to quiz.** The owner didn't want to fix them up front.
   So: several types, and scoring/time/points set per quiz with per-question overrides.
5. **Separate admin page and guest page.** Admin and guests pick temporary usernames (no accounts).
   The admin has its own screen to choose the quiz and change parameters.
   Built: `admin.html` with name, play-or-only-host, question count, timer, scoring, points, override, shuffles, show answers.
6. **Admin page password:** suggested skipping it (can't really be secured on a static site). The owner hasn't asked for one.
7. **Git workflow:** push changes straight to `main` (approved by the owner). The old `claude/quiz-site` branch was deleted.
8. **Docs for agents** live in `.claude/` (this folder). The owner keeps **this main chat for site structure** and uses
   **separate chats per quiz** (rules in CLAUDE.md "Session roles").
9. **Bracket games** (like uwufufu, but for the group): options paired at random, the **group majority vote** decides
   who goes through, **one matchup at a time**, winners re-paired at random each round, **no points**.
   **Ties wait until someone changes their mind** (votes can be switched any time). The coin flip is only an
   admin escape hatch for a deadlock; don't make ties resolve randomly by themselves.

## Ideas mentioned but not built (only if the owner asks)

- TURN relay server for players on strict networks
- Saving the host's game so a reloaded admin tab can resume
- QR code for the invite link
- Ordering/ranking question type
- Penalty points for wrong answers
- Per-player answer changes before the question closes in quizzes (now: the first answer is final; bracket votes can change)
- Bracket variant where everyone builds their own bracket (offered, owner picked the group vote)
- Showing a whole bracket round at once instead of one matchup at a time (offered, not chosen)
