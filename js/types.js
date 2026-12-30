// Question types. Each type knows how to:
//   check(q)            -> error string if the quiz JSON is wrong, else null
//   public(q)           -> the extra fields players may see (never the answer)
//   input(pub, submit)  -> the answer UI on a player's device
//   clean(raw, q)       -> sanitize an answer received from a player (undefined = reject)
//   grade(q, a, all)    -> 0..1 (1 = fully correct). `all` = every player's answer.
//   correctText(q)      -> the correct answer, as text
//   answerText(q, a)    -> a player's answer, as text
// To add a new type, add an entry here.
import { h } from './dom.js';

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

const isIndex = (q, i) => Number.isInteger(i) && i >= 0 && i < q.options.length;

function optionsCheck(q) {
  if (!Array.isArray(q.options) || q.options.length < 2) return '"options" needs at least 2 entries';
  if (q.options.length > 8) return 'at most 8 options';
  return null;
}

function optionGrid(options, onClick) {
  return h('div', { class: 'options' }, options.map((text, i) =>
    h('button', { class: `opt opt-${i % 8}`, type: 'button', onclick: (e) => onClick(i, e.currentTarget) },
      h('span', { class: 'opt-letter' }, String.fromCharCode(65 + i)), h('span', {}, text))));
}

function lockAll(root) { root.querySelectorAll('button, input').forEach((b) => (b.disabled = true)); }

function textForm({ placeholder, inputmode, submit, parse = (v) => v }) {
  const input = h('input', { class: 'input', placeholder, autocomplete: 'off', maxlength: 100, inputmode });
  const form = h('form', { class: 'answer-form', onsubmit: (e) => {
    e.preventDefault();
    const v = input.value.trim() ? parse(input.value.trim()) : undefined;
    if (v === undefined) { input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); return input.focus(); }
    lockAll(form);
    submit(v);
  } }, input, h('button', { class: 'btn', type: 'submit' }, 'Submit'));
  setTimeout(() => input.focus(), 50);
  return form;
}

const choice = {
  check(q) {
    const e = optionsCheck(q); if (e) return e;
    const ok = Array.isArray(q.answer) ? q.answer.length && q.answer.every((i) => isIndex(q, i)) : isIndex(q, q.answer);
    return ok ? null : '"answer" must be the index (0 = first option) of the correct option';
  },
  public: (q) => ({ options: q.options }),
  input(pub, submit) {
    const grid = optionGrid(pub.options, (i, btn) => { btn.classList.add('picked'); lockAll(grid); submit(i); });
    return grid;
  },
  clean: (a, q) => (isIndex(q, a) ? a : undefined),
  // "answer" may be an array if several options count as correct.
  grade: (q, a) => ([].concat(q.answer).includes(a) ? 1 : 0),
  correctText: (q) => [].concat(q.answer).map((i) => q.options[i]).join(' / '),
  answerText: (q, a) => q.options[a],
};

const truefalse = {
  check: (q) => (typeof q.answer === 'boolean' ? null : '"answer" must be true or false'),
  public: () => ({ options: ['True', 'False'] }),
  input: choice.input,
  clean: (a) => (a === 0 || a === 1 ? a : undefined),
  grade: (q, a) => ((a === 0) === q.answer ? 1 : 0),
  correctText: (q) => (q.answer ? 'True' : 'False'),
  answerText: (q, a) => (a === 0 ? 'True' : 'False'),
};

const multi = {
  check(q) {
    const e = optionsCheck(q); if (e) return e;
    if (!Array.isArray(q.answer) || !q.answer.length || !q.answer.every((i) => isIndex(q, i)))
      return '"answer" must be a list of option indexes, e.g. [0, 2]';
    return null;
  },
  public: (q) => ({ options: q.options }),
  input(pub, submit) {
    const picked = new Set();
    const grid = optionGrid(pub.options, (i, btn) => {
      picked.has(i) ? picked.delete(i) : picked.add(i);
      btn.classList.toggle('picked', picked.has(i));
      send.disabled = picked.size === 0;
    });
    const send = h('button', { class: 'btn', type: 'button', disabled: true, onclick: () => {
      lockAll(wrap); submit([...picked].sort((a, b) => a - b));
    } }, 'Submit');
    const wrap = h('div', {}, h('p', { class: 'muted small' }, 'Select all that apply'), grid, send);
    return wrap;
  },
  clean(a, q) {
    if (!Array.isArray(a)) return undefined;
    const s = [...new Set(a)].filter((i) => isIndex(q, i)).sort((x, y) => x - y);
    return s.length ? s : undefined;
  },
  // Exact match = 1. With "partial": true, each right pick counts and each wrong pick subtracts.
  grade(q, a) {
    const right = new Set(q.answer);
    const hits = a.filter((i) => right.has(i)).length;
    const misses = a.length - hits;
    if (hits === right.size && misses === 0) return 1;
    return q.partial ? Math.max(0, (hits - misses) / right.size) : 0;
  },
  correctText: (q) => q.answer.map((i) => q.options[i]).join(', '),
  answerText: (q, a) => a.map((i) => q.options[i]).join(', '),
};

const text = {
  check(q) {
    const list = [].concat(q.answer ?? []);
    return list.length && list.every((s) => typeof s === 'string' && s.trim())
      ? null : '"answer" must be a string or a list of accepted strings';
  },
  public: () => ({}),
  input: (pub, submit) => textForm({ placeholder: 'Type your answer', submit }),
  clean: (a) => (typeof a === 'string' && a.trim() ? a.trim().slice(0, 100) : undefined),
  // Case, accents and punctuation are ignored. Small typos are forgiven:
  // by default 1 typo for answers of 5+ characters; set "typos": 0 to require exact.
  grade(q, a) {
    const given = normalize(a);
    return [].concat(q.answer).some((ans) => {
      const want = normalize(ans);
      const allowed = q.typos ?? (want.length >= 5 ? 1 : 0);
      return given === want || (allowed > 0 && levenshtein(given, want) <= allowed);
    }) ? 1 : 0;
  },
  correctText: (q) => [].concat(q.answer)[0],
  answerText: (q, a) => a,
};

const number = {
  check: (q) => (typeof q.answer === 'number' ? null : '"answer" must be a number'),
  public: (q) => ({ unit: q.unit }),
  input(pub, submit) {
    return textForm({
      placeholder: pub.unit ? `Number (${pub.unit})` : 'Number', inputmode: 'decimal', submit,
      parse: (v) => { const n = Number(v.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : undefined; },
    });
  },
  clean: (a) => (typeof a === 'number' && Number.isFinite(a) ? a : undefined),
  // Within "tolerance" = correct. With "closest": true, whoever is nearest also wins.
  grade(q, a, all) {
    const d = Math.abs(a - q.answer);
    if (d <= (q.tolerance ?? 0)) return 1;
    if (q.closest) return d === Math.min(...all.map((x) => Math.abs(x - q.answer))) ? 1 : 0;
    return 0;
  },
  correctText: (q) => `${q.answer}${q.unit ? ' ' + q.unit : ''}`,
  answerText: (q, a) => `${a}${q.unit ? ' ' + q.unit : ''}`,
};

export const TYPES = { choice, truefalse, multi, text, number };

export function validateQuiz(quiz) {
  const errors = [];
  if (!quiz || typeof quiz !== 'object') return ['The file is not a quiz object'];
  if (!Array.isArray(quiz.questions) || !quiz.questions.length) return ['"questions" must be a non-empty list'];
  quiz.questions.forEach((q, i) => {
    const where = `Question ${i + 1}`;
    if (!q || typeof q.question !== 'string' || !q.question.trim()) return errors.push(`${where}: missing "question" text`);
    const T = TYPES[q.type];
    if (!T) return errors.push(`${where}: unknown type "${q.type}" (use one of: ${Object.keys(TYPES).join(', ')})`);
    const e = T.check(q);
    if (e) errors.push(`${where}: ${e}`);
    if (q.scoring && !['speed', 'fixed'].includes(q.scoring)) errors.push(`${where}: "scoring" must be "speed" or "fixed"`);
  });
  const s = quiz.settings?.scoring;
  if (s && !['speed', 'fixed'].includes(s)) errors.push('settings.scoring must be "speed" or "fixed"');
  return errors;
}

export function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Shuffle a question's options and remap the answer indexes to match.
function shuffleOptions(q) {
  if (!['choice', 'multi'].includes(q.type)) return q;
  const order = shuffled(q.options.map((_, i) => i)); // order[newIndex] = oldIndex
  const remap = (old) => order.indexOf(old);
  return {
    ...q,
    options: order.map((i) => q.options[i]),
    answer: Array.isArray(q.answer) ? q.answer.map(remap) : remap(q.answer),
  };
}

// Builds the quiz actually played, from a validated quiz file and the admin's choices:
//   { count, shuffleQuestions, shuffleOptions, timeLimit, scoring, points, overrideAll, showAnswers }
export function prepareQuiz(quiz, opts) {
  let questions = quiz.questions.map((q) => ({ ...q }));
  const count = Math.max(1, Math.min(opts.count || questions.length, questions.length));
  if (count < questions.length) {
    // Pick a random subset; keep the file's order unless shuffling.
    const keep = new Set(shuffled(questions.map((_, i) => i)).slice(0, count));
    questions = questions.filter((_, i) => keep.has(i));
  }
  if (opts.shuffleQuestions) questions = shuffled(questions);
  if (opts.shuffleOptions) questions = questions.map(shuffleOptions);
  if (opts.overrideAll) {
    questions = questions.map(({ timeLimit, scoring, points, ...q }) => q);
  }
  return {
    ...quiz,
    questions,
    settings: { timeLimit: opts.timeLimit, scoring: opts.scoring, points: opts.points, showAnswers: opts.showAnswers },
  };
}
