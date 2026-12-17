# Testing

There is no unit test framework. Changes are verified with a Playwright end-to-end test that plays real games
over real PeerJS connections (it needs internet access to `0.peerjs.com` and `unpkg.com`).

## Run locally

```bash
cd grupquiz && python3 -m http.server 8765
```

The pages are ES modules, so open them over http (not `file://`): http://localhost:8765/ and http://localhost:8765/admin.html.

## End-to-end test

```bash
node .claude/tests/e2e.js                                              # against http://localhost:8765/
BASE=https://fatihfurkanakman.github.io/grupquiz/ node .claude/tests/e2e.js   # against the live site
```

In Claude's cloud sandbox Playwright and Chromium are preinstalled (`require('playwright')` works anywhere; don't install it).
Elsewhere: `npm i -g playwright && npx playwright install chromium`.

What it covers:
1. `prepareQuiz` shuffle remapping and subsets (200 random runs, in the browser).
2. Admin plays: picks the sample quiz, sets 3 questions / 15 s / fixed 10 pts / override / shuffled options / answers hidden.
   A guest joins via the copied invite link. Both answer every question correctly; it checks verdicts, that the guest
   doesn't see "Who said what" but the admin does, and the final scores.
3. Admin doesn't play: the admin's name is reserved for guests, the guest joins, and **End quiz** jumps to final results.

It prints one line per check and exits non-zero on failure. Screenshots go to `$SHOTS` (default: the system temp dir).

Not covered by the test (check by hand if you touch them): reconnect after reload, the timer running out with no answers,
`number`/`closest` scoring, a wrong room code. An earlier version of the test covered all of these and they passed.
To test one, write a short Playwright script in the same style.

Tip: option buttons contain the letter badge, so select them with `.opt:has-text("Mars")`, not `text-is`.
