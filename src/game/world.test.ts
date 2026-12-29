import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { openLine } from './lightWalls';
import { GRIP, LOCK, SEAT, oarPoint } from './story/oars';
import { elbowFor } from './story/rig';
import { subtract, type Footprint } from './terrainCut';

const P = (x: number, y: number, z: number) => ({ x, y, z });
const SHUT = { x: 0, y: 0, z: 0, w: 0 };

test('the light in the tower stays behind its walls', () => {
  const lamp = P(0.6, 1.2, -0.4);
  assert.equal(openLine(lamp, P(2, 0.5, 1), SHUT), 1, 'lights its own room');
  for (let deg = 25; deg <= 335; deg += 10) {
    const a = (deg * Math.PI) / 180;
    if (Math.sin(a) > 0.5 || Math.cos(a) < -0.7) continue; // the shed and the bedroom are tested below
    assert.ok(openLine(lamp, P(Math.sin(a) * 6, 0, Math.cos(a) * 6), SHUT) < 0.01, `leaks at ${deg} degrees`);
  }
});

test('an open door lets the light out, and a shut one does not', () => {
  const lamp = P(0, 1.2, 0);
  const step = P(0, 0.02, 5.2);
  assert.ok(openLine(lamp, step, { ...SHUT, x: 1 }) > 0.9);
  assert.ok(openLine(lamp, step, SHUT) < 0.1);
  const bed = P(0, 0.8, -4.6);
  assert.ok(openLine(lamp, bed, { ...SHUT, y: 1 }) > 0.9);
  assert.ok(openLine(lamp, bed, SHUT) < 0.1);
});

test('a building is cut out of the ground exactly, with no gap and no overlap', () => {
  const area = (p: Array<{ x: number; z: number }>) =>
    Math.abs(p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].z - p[(i + 1) % p.length].x * a.z, 0)) / 2;
  const corner = (x: number, z: number) => ({ x, y: 0, z, data: [x, 0, z] });
  const ground = [corner(-5, -4), corner(6, -3), corner(1, 7)];
  const square: Footprint = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const foot of [square, [...square].reverse()]) {
    const left = subtract(ground, foot);
    const sum = left.reduce((s, p) => s + area(p), 0);
    assert.ok(Math.abs(sum - (area(ground) - 4)) < 1e-6, `left ${sum}`);
  }
  const far: Footprint = [[20, 20], [21, 20], [21, 21], [20, 21]];
  assert.deepEqual(subtract(ground, far), [ground]);
});

test('Martin can reach both oars all through the stroke', () => {
  const upper = 0.29;
  const fore = 0.262;
  for (let i = 0; i < 48; i++) {
    const stroke = (i / 48) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const grip = oarPoint(side, stroke, -GRIP, new THREE.Vector3());
      const lock = oarPoint(side, stroke, 0, new THREE.Vector3());
      assert.ok(Math.abs(grip.distanceTo(lock) - GRIP) < 1e-6);
      assert.ok(Math.abs(lock.x - side * LOCK.x) < 1e-6, 'the oar turns in its rowlock');
      const inFront = grip.clone().sub(SEAT);
      assert.ok(inFront.z > 0.2, 'the handles stay in front of his chest');
      assert.ok(inFront.x * side > 0.08, 'and his fists never cross');
    }
  }
  const s = new THREE.Vector3(0.19, 0.97, 0);
  const w = new THREE.Vector3(0.24, 0.8, 0.4);
  const e = elbowFor(s, w, upper, fore, new THREE.Vector3(1, -1, 0));
  assert.ok(Math.abs(e.distanceTo(s) - upper) < 1e-6 && Math.abs(e.distanceTo(w) - fore) < 1e-6);
});
