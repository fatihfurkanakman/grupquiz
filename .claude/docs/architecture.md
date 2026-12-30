# Architecture

## Files

| File | Role |
|------|------|
| `index.html` → `js/guest.js` | Guest page: join form (`?join=CODE` prefills the code), `Client` class that connects to the host and reconnects |
| `admin.html` → `js/admin.js` | Admin page: picker (`adminHome`), quiz settings (`gameSettings`), bracket settings (`bracketSettings`), `QuizHost` |
| `js/room.js` | `Room` base class shared by both game kinds: PeerJS room, join/reconnect, players, `stateFor`/`broadcast`, admin bar |
| `js/bracket.js` | Bracket game: `validateBracket`, `bracketItems`, `bracketSizes`, `roundName`, `BracketHost extends Room` |
| `js/bracket-view.js` | `BracketView`: match / result / end screens for brackets (PlayerView delegates to it when `state.mode === 'bracket'`) |
| `js/common.js` | Shared constants (`PREFIX`, `PEER_OPTS`, `DEFAULT_TIME`), helpers (`show`, `randomCode`, `randomToken`, `joinUrl`, `safeSend`), `PlayerView` (renders lobby/question/reveal/end), `leaderboard()` |
| `js/types.js` | Question type registry `TYPES`, `validateQuiz()`, `prepareQuiz()` (applies admin settings), `normalize()` for text answers |
| `js/dom.js` | `h(tag, props, ...children)` element helper (text only, no HTML) |
| `css/style.css` | All styling; dark theme, mobile-first, CSS variables at the top |
| `quizzes/index.json` | List of quizzes shown on the admin page (`file`, `title`, `description`) |
| `quizzes/*.json` | Quiz files; `quizzes/images/` for question images |

## Game kinds

Two kinds share one `Room` (js/room.js): **quiz** (`QuizHost` in admin.js) and **bracket** (`BracketHost` in bracket.js).
A file is a bracket when it has `"mode": "bracket"`; otherwise it's a quiz. A subclass implements
`initPlayer`, `onGameMsg`, `onPlayerLeft`, `begin`, `gameState`, `controls`, `finish` (contract at the top of room.js).
Every state has `mode: 'quiz' | 'bracket'`. To add a third kind, follow the same pattern and add a view like `BracketView`.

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
- The admin, when playing, is a local player with token `'host'` and a dummy conn. Its answers/votes go straight to `onGameMsg('host', …)`.
- Other localStorage keys: `qn-player` (guest's last name), `qn-admin` (admin's last name + "playing" checkbox).

## Quiz game flow (QuizHost.phase)

`lobby` → `question` → `reveal` → `question` → … → `end`

- `next()`: advance to the next question, start the timer (`limit` seconds; 0 = no timer), or `finish()` after the last one.
- A question closes (`reveal()`) when the timer ends (+0.5 s grace), when every connected player has answered (+0.7 s),
  or when the admin clicks **Close question**. Answers are accepted once per player, up to 1 s after the deadline.
- **End quiz** calls `finish()` from question or reveal phase.
- The admin bar (`Room.refresh()`, buttons from `controls()`) shows room code, invite link (lobby only), online count and phase buttons.

## Quiz scoring (QuizHost.reveal)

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
- `{ t: 'vote', matchId, pick }` (bracket; `pick` 0 = left/a, 1 = right/b; can be sent again to switch)
- `{ t: 'answer', qIndex, answer }` (quiz): the answer shape depends on type (see quiz-format.md). The host sanitizes it with `TYPES[type].clean()`.

Host → guest:
- `{ t: 'error', msg }`: fatal; the guest goes back to the join form showing `msg` (e.g. name taken).
- `{ t: 'state', ... }`: the **full view state** for that player. Sent to everyone on every change, so reconnects need no special handling.

`state` fields (quiz; built by `Room.stateFor` + `QuizHost.gameState`):
- always: `mode: 'quiz'`, `phase`, `title`, `qIndex`, `total`, `host` (admin name), `you: { name, score }` (missing for a non-playing admin), `admin: true` on the admin's own screen
- lobby: `players: [{ name }]`
- question/reveal/end: `question: { type, question, image, ...public fields }`
- question: `timeLimit`, `remaining` (ms or null; clients compute their own deadline, avoiding clock skew), `answeredCount`, `playerCount`, `you.answered`, `you.answerText`
- reveal: `correctText`, `explanation`, `results: [{ name, answered, correct, points, answerText }]` (left out when `settings.showAnswers === false`, except on the admin's screen), `leaderboard`, `you.last`
- end: `leaderboard: [{ name, score, rank, connected }]`

`PlayerView.render()` re-renders only when `phase:qIndex:answered` changes; otherwise it updates counters only, so typing in a text answer isn't interrupted.

## Bracket game (BracketHost)

Phases: `lobby` → `match` → `result` → `match` → … → `end`.

- `begin()` → `newRound(all items)`. Each round shuffles its entrants and pairs them; with an odd count the last one
  gets a bye (`round.byes`). When a round has no undecided matches, its winners + byes form the next round.
  One winner left = champion → `finish()`.
- Items for the game are chosen in `bracketSettings`: `shuffled(items).slice(0, size)`.
- Votes: `match.votes` is a `Map(token → 0|1)`; a player can change it any time during `match`. Votes of players
  who disconnect still count.
- Closing a vote (`close()`): when the timer ends (+0.5 s), 1.5 s after every connected player has voted (`AUTO_CLOSE_MS`),
  or when the admin clicks **Close vote**. Majority wins → `decide()` → phase `result`.
- **Ties**: `close()` with equal counts sets `tie = true`, stops the timer and keeps voting open. Every later vote calls
  `checkProgress()`: if the counts differ, a 3 s countdown starts (`TIE_BREAK_MS`, `resolveAt`); if tied again it's cancelled.
  The admin's escape hatch is **Coin flip** (`coinFlip()`, recorded as `coin: true`). This is the owner's choice:
  ties wait for someone to change their mind; never auto-resolve a tie randomly.
- No points or leaderboard.

Bracket `state` fields (from `BracketHost.gameState`):
- always: `mode: 'bracket'`, `size` (items in this game), `totalMatches` (= size − 1)
- match/result: `round: { name, number, of }`, `matchNo`, `match: { id, a: { name, image }, b: {…} }`
- match: `votedCount`, `playerCount`, `tie`, `timeLimit`, `remaining` (null during a tie or without timer), `you.pick` (0/1/null);
  during a tie also `counts: [a, b]` and `resolvingIn` (ms or null)
- result: `result: { winner, counts, coin, voters?: [[names for a], [names for b]] }` (voters only if `showVotes` or admin), `last` (it was the final)
- end: `champion` (item or null if ended early), `history: [{ name, matches: [{ a, b, counts, winner, coin }], byes: [names] }]`

`BracketView.render` keys screens by `phase:match.id`; within one open match it only calls `update()` (picks, counts,
tie box, timer), so the cards don't flicker as votes come in.
