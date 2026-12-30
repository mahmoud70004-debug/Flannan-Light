import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { SceneRunner, type Scene } from './runner';
import { everyLine } from './belowScript';
import { DAYS, diaryText, DOCS, LAST_DAY, logText, MURMURS, TASK_PLACES, TASK_TITLES, voiceLine, type VoiceId } from './script';
import { copyOfStroke, PLAIN_STROKE, type Stroke } from './slate';
import voices from './voiceLines.json';

const DT = 1 / 60;

test('a pause after a long per-frame loop lasts its full length', () => {
  const r = new SceneRunner();
  let t = 0;
  let began = -1;
  let ended = -1;
  r.run(
    (function* (): Scene {
      for (let i = 0; i < 600; i++) yield 0;
      began = t;
      yield 0.75;
      ended = t;
    })(),
  );
  while (ended < 0 && t < 30) {
    t += DT;
    r.update(DT);
  }
  assert.ok(Math.abs(ended - began - 0.75) < 0.05, `waited ${ended - began}s`);
});

test('a scene with the same tag replaces the one before it', () => {
  const r = new SceneRunner();
  let a = 0;
  let b = 0;
  r.run((function* (): Scene { for (;;) { a++; yield 0; } })(), 'x');
  r.run((function* (): Scene { for (;;) { b++; yield 0; } })(), 'x');
  r.update(DT);
  r.update(DT);
  assert.equal(a, 1);
  assert.equal(b, 3);
});

test('every day has its card, log, diary and named tasks', () => {
  for (let d = 1; d <= LAST_DAY; d++) {
    const s = DAYS[d];
    assert.ok(s, `day ${d}`);
    assert.ok(s.card && s.log, `day ${d} card and log`);
    if (d < LAST_DAY) assert.ok(s.diary, `day ${d} diary`);
    for (const t of s.tasks) {
      // Every task says what to do, and where
      assert.ok(s.titles?.[t] ?? TASK_TITLES[t], `day ${d}: what is ${t}`);
      const led = d === 1 && t === 'martin'; // he goes ahead, and the title says so
      assert.ok(led || (s.places?.[t] ?? TASK_PLACES[t]), `day ${d}: where is ${t}`);
    }
    assert.ok(s.tasks.includes('light') && s.tasks.includes('log'), `day ${d} keeps the light`);
    if (s.tasks.includes('signal')) assert.ok(s.signal, `day ${d} signal`);
  }
  assert.equal(new Set(DOCS.map((d) => d.id)).size, DOCS.length);
});

test('every spoken line has a recording and a length', () => {
  for (const id of Object.keys(voices)) {
    assert.ok(existsSync(`public/assets/audio/vo_${id}.ogg`), id);
    assert.ok(voiceLine(id as VoiceId).dur > 0.3, id);
  }
});

test('what he chose to write is in the log, and changes the diary', () => {
  for (let d = 1; d <= LAST_DAY; d++) {
    const c = DAYS[d].choice;
    if (!c) continue;
    for (const pick of [0, 1] as const) {
      assert.ok(logText(d, { [d]: pick }).endsWith(c.options[pick]), `day ${d} choice ${pick}`);
      assert.ok(!logText(d, { [d]: pick }).includes(c.options[pick ? 0 : 1]), `day ${d} choice ${pick}`);
      assert.ok(diaryText(d, { [d]: pick }), `day ${d} diary ${pick}`);
    }
    assert.equal(logText(d, {}), DAYS[d].log);
  }
  assert.notEqual(logText(12, { 2: 0, 3: 0 }), logText(12, { 2: 1, 3: 1 }));
});

test('every stroke copied from his own stays on the slate', () => {
  const wild: Stroke = [0.05, 0.05, 0.5, 0.95, 0.2, 0.5, 0.9, 0.1];
  for (const s of [PLAIN_STROKE, wild]) {
    for (let n = 0; n <= 40; n++) {
      const c = copyOfStroke(s, n);
      assert.equal(c.length, s.length);
      for (const v of c) assert.ok(v >= 0 && v <= 1, `copy ${n}: ${v}`);
    }
  }
});

test('the one below never counts itself among the others', () => {
  for (const line of everyLine()) assert.doesNotMatch(line, /\b(we|us|our|ours|ourselves)\b/i, line);
});

test('no thought waits on a job the day does not have', () => {
  for (const [d, lines] of Object.entries(MURMURS)) {
    for (const m of lines) {
      for (const t of [m.after, m.before]) assert.ok(!t || DAYS[Number(d)].tasks.includes(t), `day ${d}: ${m.text}`);
    }
  }
});
