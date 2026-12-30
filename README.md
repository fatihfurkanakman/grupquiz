# Quiz Night

A small multiplayer quiz for friends. Everyone plays on their own phone or laptop.
It's a static site (GitHub Pages); players connect straight to the host's browser with [PeerJS](https://peerjs.com).

## Two pages

| Page | Address | Who uses it |
|------|---------|-------------|
| Guest page | `https://<you>.github.io/grupquiz/` | Friends: enter the room code and a name |
| Admin page | `https://<you>.github.io/grupquiz/admin.html` | The person running the game |

Both admins and guests pick a temporary name for each game; there are no accounts.
The admin page isn't linked from the guest page, but it isn't password-protected either: anyone who knows the address can host their own game.

## How a game works

1. The admin opens `admin.html`, picks a quiz, and adjusts the game settings:
   - their name, and whether they play too or only run the game
   - how many questions (fewer than the quiz has = a random selection)
   - seconds per question, scoring style and points
   - whether those settings override the per-question values in the quiz file
   - shuffle question order / answer options
   - whether everyone sees each other's answers after a question (the admin always does)
2. **Create room** gives a 4-letter code and an invite link to the guest page.
3. Guests join, the admin clicks **Start quiz**. Each question closes when everyone has answered or time runs out;
   then the right answer and scores are shown, and the admin moves on with **Next question** (or **End quiz** early).

The admin's browser runs the game, so **the admin must keep the tab open** until the end.
If a guest's phone sleeps or reloads, they rejoin with the same name and keep their score.

## Publishing on GitHub Pages

Repository → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
After a minute the site is at `https://<your-username>.github.io/grupquiz/`.

## Adding a quiz

1. Create a file in `quizzes/`, e.g. `quizzes/movies.json` (copy `sample.json` to start).
2. Add it to `quizzes/index.json`:
   ```json
   [
     { "file": "sample.json", "title": "Sample quiz", "description": "..." },
     { "file": "movies.json", "title": "Movie night", "description": "20 film questions" }
   ]
   ```
3. Commit and push. To try a quiz before publishing, the admin page also has **Load a quiz file from this device**.

The site checks the file when it loads and lists any mistakes with the question numbers.

> Quiz files in a public repo can be read by anyone who looks, answers included. Fine among friends; keep the repo private (GitHub Pages on private repos needs a paid plan) or host from a separate repo if that matters.

### Quiz file format

```json
{
  "title": "My quiz",
  "description": "Optional",
  "settings": { "timeLimit": 20, "scoring": "speed", "points": 1000 },
  "questions": [ ... ]
}
```

**Settings** (the starting values on the admin screen; a single question can override them unless the admin ticks "Use these settings for every question"):

| Field       | Meaning                                                                                         | Default |
|-------------|-------------------------------------------------------------------------------------------------|---------|
| `timeLimit` | Seconds per question. `0` = no timer (host closes it).                                           | `20`    |
| `scoring`   | `"speed"`: faster correct answers score more (full points instantly, half at the buzzer). `"fixed"`: always the same points. | `"speed"` |
| `points`    | Points for a fully correct answer.                                                              | `1000` for speed, `1` for fixed |
| `showAnswers` | Show everyone's answers after each question.                                                  | `true`  |

**Fields on any question:** `type`, `question`, plus optionally `image` (a URL, or a path like `quizzes/images/cat.jpg`),
`explanation` (shown after the answer), `timeLimit`, `scoring`, `points`.

**Question types:**

| `type`      | Extra fields | Example |
|-------------|--------------|---------|
| `choice`    | `options` (2–8), `answer` = index of the right one (0 = first). A list like `[0, 2]` accepts several. | `"options": ["Paris","Rome"], "answer": 0` |
| `truefalse` | `answer`: `true` / `false` | `"answer": true` |
| `multi`     | Select all that apply. `options`, `answer` = list of indexes. `"partial": true` gives part points (each wrong pick subtracts). | `"answer": [0, 2], "partial": true` |
| `text`      | Typed answer. `answer` = string or list of accepted strings. Case, accents and punctuation are ignored, and one typo is forgiven for answers of 5+ letters (`"typos": 0` to be strict). | `"answer": ["NYC", "New York"]` |
| `number`    | `answer` = number. `tolerance`: how far off still counts. `"closest": true`: the closest guess(es) win. `unit` is shown to players. | `"answer": 1969, "closest": true` |

### Bracket games

A bracket is a different kind of game: no right answers, the group picks a favourite.
Options are paired at random; everyone votes on each matchup (and can switch their vote until it closes);
the majority goes through. Winners are paired at random again each round until one champion is left.

- A **tie never advances anyone**: voting stays open, with the live counts shown, until someone changes their mind.
  Once the tie is broken there's a 3-second countdown (cancelled if it's tied again). If the group is stuck,
  the admin can settle it with a **Coin flip**.
- If a round has an odd number of options, one random option goes through without a vote.
- No points; the end screen shows the champion and the whole bracket.

```json
{
  "mode": "bracket",
  "title": "Best snack",
  "description": "Optional",
  "settings": { "timeLimit": 15, "showVotes": true },
  "items": [
    "Pizza",
    { "name": "Baklava", "image": "quizzes/images/baklava.jpg" }
  ]
}
```

| Field | Meaning | Default |
|-------|---------|---------|
| `mode` | Must be `"bracket"` | — |
| `items` | At least 2 options: plain names, or `{ "name", "image" }`. Names must be unique. Square images look best. | — |
| `settings.timeLimit` | Seconds per vote. `0` = no timer (the admin closes each vote). | `15` |
| `settings.showVotes` | Show who voted for what after each matchup (the admin always sees it). | `true` |
| `settings.size` | Starting bracket size on the admin screen (a power of 2, or the item count). | all items |

On the admin screen you pick the **size** (e.g. 16 of 40 options, chosen at random), seconds per vote, and whether names are shown.
List the file in `quizzes/index.json` like any quiz; `quizzes/sample-bracket.json` is an example.

## Files

- `index.html` + `js/guest.js`: guest page (join and play)
- `admin.html` + `js/admin.js`: admin page (quiz choice, settings, runs quiz games and scoring)
- `js/room.js`: the shared room (joining, reconnecting, admin bar) used by both game kinds
- `js/bracket.js` + `js/bracket-view.js`: bracket game logic and screens
- `js/common.js`: screens shared by both pages (question, results, scores)
- `css/style.css`: styling
- `js/types.js`: question types (add a new type here)
- `quizzes/`: quiz files and images

## If someone can't connect

PeerJS uses a free public server only to introduce browsers to each other; the game itself goes device to device.
A few networks (some offices, some mobile carriers) block that. Switching that person between Wi-Fi and mobile data usually helps.
If it keeps happening we can add a TURN relay server.
