# Architecture

## Files

| File | Role |
|------|------|
| `index.html` → `js/guest.js` | Guest page: join form (`?join=CODE` prefills the code), `Client` class that connects to the host and reconnects |
| `admin.html` → `js/admin.js` | Admin page: quiz picker (`adminHome`), settings screen (`gameSettings`), and `Host` class that runs the game |
| `js/common.js` | Shared constants (`PREFIX`, `PEER_OPTS`, `DEFAULT_TIME`), helpers (`show`, `randomCode`, `randomToken`, `joinUrl`, `safeSend`), `PlayerView` (renders lobby/question/reveal/end), `leaderboard()` |
| `js/types.js` | Question type registry `TYPES`, `validateQuiz()`, `prepareQuiz()` (applies admin settings), `normalize()` for text answers |
| `js/dom.js` | `h(tag, props, ...children)` element helper (text only, no HTML) |
| `css/style.css` | All styling; dark theme, mobile-first, CSS variables at the top |
| `quizzes/index.json` | List of quizzes shown on the admin page (`file`, `title`, `description`) |
| `quizzes/*.json` | Quiz files; `quizzes/images/` for question images |

## Connection model

- The **admin's browser is the server**. It creates a PeerJS peer with id `PREFIX + CODE`
  (`PREFIX = 'quiznight-friends-v1-'`, CODE = 4 chars from `CODE_CHARS`, no I/L/O/0/1). If the id is taken it picks a new code.
- Guests create an anonymous peer and `peer.connect(PREFIX + CODE, { reliable: true })`.
- PeerJS's free cloud server (0.peerjs.com) only does signalling; game data goes over WebRTC data channels.
  Default STUN only, no TURN, so some strict NATs can fail (guest sees a 15 s timeout message).
- If the admin closes or reloads the tab, the game is lost (state lives only in memory). `onbeforeunload` warns them.

## Identity and reconnects

- Guests get a random token per room code, stored in `localStorage['qn-token-CODE']`. Rejoining with the same
  token (reload, phone sleep) takes over the same player, so the score is kept. The old connection is closed.
- Names are unique per room, case-insensitive, max 20 chars. The admin's name is always reserved, even if the admin isn't playing.
- Players who disconnect in the lobby are removed; during a game they are kept and shown as offline.
- The admin, when playing, is a local player with token `'host'` and a dummy conn. Its answers go straight to `Host.answer('host', …)`.
- Other localStorage keys: `qn-player` (guest's last name), `qn-admin` (admin's last name + "playing" checkbox).

## Game flow (Host.phase)

`lobby` → `question` → `reveal` → `question` → … → `end`

- `next()`: advance to the next question, start the timer (`limit` seconds; 0 = no timer), or `finish()` after the last one.
- A question closes (`reveal()`) when the timer ends (+0.5 s grace), when every connected player has answered (+0.7 s),
  or when the admin clicks **Close question**. Answers are accepted once per player, up to 1 s after the deadline.
- **End quiz** calls `finish()` from question or reveal phase.
- The host bar (`Host.refresh()`) shows room code, invite link (lobby only), online count and phase buttons.

## Scoring (Host.reveal)

For each answer: `frac = TYPES[type].grade(q, answer, allAnswers)` (0..1).
- `mode = q.scoring ?? settings.scoring ?? 'speed'`
- `base = q.points ?? settings.points ?? (speed ? 1000 : 1)`
- `points = frac * base`, and for `speed` with a timer: `× (0.5 + 0.5 × fraction of time left)`. Rounded.
- `correct` = `frac >= 1`; `0 < frac < 1` shows as "Partly right".

Per-question `timeLimit`/`scoring`/`points` win over `settings` unless the admin ticked "Use these settings for every question"
(then `prepareQuiz` strips them).

## Protocol

All messages are plain objects over the PeerJS data channel.

Guest → host:
- `{ t: 'join', name, token }`
- `{ t: 'answer', qIndex, answer }`: the answer shape depends on type (see quiz-format.md). The host sanitizes it with `TYPES[type].clean()`.

Host → guest:
- `{ t: 'error', msg }`: fatal; the guest goes back to the join form showing `msg` (e.g. name taken).
- `{ t: 'state', ... }`: the **full view state** for that player. Sent to everyone on every change, so reconnects need no special handling.

`state` fields (built by `Host.stateFor(player, forAdmin)`):
- always: `phase`, `title`, `qIndex`, `total`, `host` (admin name), `you: { name, score }` (missing for a non-playing admin), `admin: true` on the admin's own screen
- lobby: `players: [{ name }]`
- question/reveal/end: `question: { type, question, image, ...public fields }`
- question: `timeLimit`, `remaining` (ms or null; clients compute their own deadline, avoiding clock skew), `answeredCount`, `playerCount`, `you.answered`, `you.answerText`
- reveal: `correctText`, `explanation`, `results: [{ name, answered, correct, points, answerText }]` (left out when `settings.showAnswers === false`, except on the admin's screen), `leaderboard`, `you.last`
- end: `leaderboard: [{ name, score, rank, connected }]`

`PlayerView.render()` re-renders only when `phase:qIndex:answered` changes; otherwise it updates counters only, so typing in a text answer isn't interrupted.
