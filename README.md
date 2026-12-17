# Quiz Night

A small multiplayer quiz for friends. Everyone plays on their own phone or laptop.
It's a static site (GitHub Pages); players connect straight to the host's browser with [PeerJS](https://peerjs.com).

## How a game works

1. The host opens the site, clicks **Host a game**, picks a quiz and gets a 4-letter room code.
2. Friends open the site (or the invite link), enter the code and their name.
3. The host clicks **Start quiz**. Each question closes when everyone has answered or time runs out.
   Then everyone sees the right answer, who answered what, and the scores.

The host's browser runs the game, so **the host must keep the tab open** until the end.
If a player's phone sleeps or reloads, they rejoin with the same name and keep their score.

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
3. Commit and push. To try a quiz before publishing, the host screen also has **Load a quiz file from this device**.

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

**Settings** (defaults for the whole quiz; every one can be overridden on a single question):

| Field       | Meaning                                                                                         | Default |
|-------------|-------------------------------------------------------------------------------------------------|---------|
| `timeLimit` | Seconds per question. `0` = no timer (host closes it).                                           | `20`    |
| `scoring`   | `"speed"`: faster correct answers score more (full points instantly, half at the buzzer). `"fixed"`: always the same points. | `"speed"` |
| `points`    | Points for a fully correct answer.                                                              | `1000` for speed, `1` for fixed |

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

## Files

- `index.html`, `css/style.css`: page and styling
- `js/app.js`: screens, host game logic, scoring and networking
- `js/types.js`: question types (add a new type here)
- `quizzes/`: quiz files and images

## If someone can't connect

PeerJS uses a free public server only to introduce browsers to each other; the game itself goes device to device.
A few networks (some offices, some mobile carriers) block that. Switching that person between Wi-Fi and mobile data usually helps.
If it keeps happening we can add a TURN relay server.
