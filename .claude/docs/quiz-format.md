# Quiz and bracket formats

The full author-facing reference is in `README.md` ("Quiz file format"). Summary for agents:

```json
{
  "title": "…", "description": "…",
  "settings": { "timeLimit": 20, "scoring": "speed", "points": 1000, "showAnswers": true },
  "questions": [ { "type": "choice", "question": "…", "options": ["…"], "answer": 1 } ]
}
```

Fields on every question: `type`, `question`; optional `image`, `explanation`, `timeLimit`, `scoring` (`speed`|`fixed`), `points`.

| type | fields | answer sent by the player |
|------|--------|---------------------------|
| `choice` | `options` (2–8), `answer`: index, or array of indexes that all count as correct | option index |
| `truefalse` | `answer`: boolean | `0` (True) or `1` (False) |
| `multi` | `options`, `answer`: index array; `partial: true` = part points (right picks minus wrong picks over the number of right options) | sorted index array |
| `text` | `answer`: string or list of strings; `typos` (default 1 for answers of 5+ chars, else 0) | string ≤ 100 chars |
| `number` | `answer`: number; `tolerance`; `closest: true` (nearest guess(es) win); `unit` | number |

## Adding a quiz

1. Add `quizzes/<name>.json`.
2. Add `{ "file": "<name>.json", "title": "…", "description": "…" }` to `quizzes/index.json`.
3. Check it: on the admin page, `validateQuiz` lists any mistakes with question numbers. Or in the test page:
   `import('./js/types.js').then(m => m.validateQuiz(quiz))`.

Images: put them in `quizzes/images/` and reference them as `"image": "quizzes/images/x.jpg"` (relative to the site root).
Keep images small (phones load them over mobile data).

## Admin settings → prepareQuiz (js/types.js)

The admin's choices become the played quiz:
`{ count, timeLimit, scoring, points, overrideAll, shuffleQuestions, shuffleOptions, showAnswers }`.
- `count` < total: a random subset, kept in file order unless `shuffleQuestions`.
- `shuffleOptions`: only `choice` and `multi`; answer indexes are remapped.
- `overrideAll`: removes per-question `timeLimit`/`scoring`/`points`.
- The quiz file's `settings` only prefill the admin form; the form values replace them.

## Adding a question type

Add an entry to `TYPES` in `js/types.js` with:

| method | purpose |
|--------|---------|
| `check(q)` | error string for bad quiz JSON, else `null` |
| `public(q)` | extra fields players may see; **never the answer** |
| `input(pub, submit)` | returns the answer UI element; call `submit(value)` once and disable inputs |
| `clean(raw, q)` | sanitize what a player sent; return `undefined` to reject |
| `grade(q, a, all)` | 0..1; `all` = every player's cleaned answer for that question |
| `correctText(q)` / `answerText(q, a)` | text for the reveal screen |

Then also: add it to `TYPE_NAMES` in `js/admin.js`, to the tables in `README.md` and this doc, to `quizzes/sample.json`,
and to the e2e test's `answerAs` helper. If it has options that should shuffle, handle it in `shuffleOptions()`.
Non-interactive screens (admin not playing) show `q.options` if present, otherwise nothing.

## Bracket files

A file with `"mode": "bracket"` is a bracket game (README.md "Bracket games" has the author-facing table):

```json
{ "mode": "bracket", "title": "…", "description": "…",
  "settings": { "timeLimit": 15, "showVotes": true, "size": 16 },
  "items": ["Pizza", { "name": "Baklava", "image": "quizzes/images/baklava.jpg" }] }
```

- `items`: ≥ 2, ≤ 256, unique names (case-insensitive). Images are shown square (`object-fit: cover`); prefer square-ish pictures.
- `settings` only prefill the admin screen. `size` must be a power of 2 ≤ item count, or the item count itself.
- Validated by `validateBracket()` in js/bracket.js (the admin page shows the errors with item numbers).
- Example: `quizzes/sample-bracket.json`.
