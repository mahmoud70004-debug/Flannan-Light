import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { SceneRunner, type Scene } from './runner';
import { DAYS, DOCS, LAST_DAY, TASK_TITLES, voiceLine, type VoiceId } from './script';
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
    for (const t of s.tasks) assert.ok(s.titles?.[t] ?? TASK_TITLES[t], `day ${d}: ${t}`);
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
