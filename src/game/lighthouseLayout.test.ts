import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpiralRailSegments,
  CELLAR_ANNEX_BOUNDS,
  isPointInUndergroundVault,
  isPropClearOfSpiralStairs,
} from './lighthouseLayout';
import { DEFAULT_SETTINGS } from './settings';

test('spiral stair railing spans all 3 turns without blocking the central walkway', () => {
  const stairR = 1.75;
  const rIn = 2.75;
  const segments = buildSpiralRailSegments(stairR, rIn, 5.8, 3.0, -15.0, 24);

  // 24 steps/turn * 3 turns + 1 end post = 73 posts across full ascent
  assert.equal(segments.length, 73);
  assert.equal(segments[0].y, 0);
  assert.ok(Math.abs(segments[segments.length - 1].y - 17.4) < 0.01);

  for (const s of segments) {
    // Inner baluster sits tight to inner edge (clear >= 0.85m walkway width)
    const clearWidth = s.outerRailRadius - s.innerPostRadius;
    assert.ok(clearWidth >= 0.85, `Expected >= 0.85m stair clear width, got ${clearWidth}`);
    assert.ok(s.innerPostRadius > stairR);
    assert.ok(s.outerRailRadius < rIn);
  }
});

test('ground-floor props leave spiral staircase climb completely unobstructed', () => {
  const props = [
    { id: 'bookcase', angleDeg: 136, radius: 2.41, halfWidthArcDeg: 11, yMin: 0.03, yMax: 1.81 },
    { id: 'coatRack', angleDeg: 20, radius: 2.66, halfWidthArcDeg: 7, yMin: 1.15, yMax: 1.65 },
    { id: 'barometer', angleDeg: 66, radius: 2.71, halfWidthArcDeg: 4, yMin: 1.35, yMax: 1.7 },
    { id: 'barrel', angleDeg: 158, radius: 2.18, halfWidthArcDeg: 8, yMin: 0.03, yMax: 0.9 },
    { id: 'crates', angleDeg: 112, radius: 2.15, halfWidthArcDeg: 9, yMin: 0.03, yMax: 0.95 },
    { id: 'ropeCoil', angleDeg: 138, radius: 1.52, halfWidthArcDeg: 12, yMin: 0.03, yMax: 0.39 },
    { id: 'logDesk', angleDeg: -152.8, radius: 2.45, halfWidthArcDeg: 10, yMin: 0.03, yMax: 0.85 },
    { id: 'watchmanChair', angleDeg: -135, radius: 2.29, halfWidthArcDeg: 6, yMin: 0.03, yMax: 0.96 },
    { id: 'ordersDesk', angleDeg: 44, radius: 2.04, halfWidthArcDeg: 14, yMin: 0.03, yMax: 0.85 },
  ];
  for (const p of props) {
    assert.equal(
      isPropClearOfSpiralStairs(p, 1.75, 5.8, -15.0),
      true,
      `Prop ${p.id} obstructs spiral staircase`,
    );
  }
  // Confirm old misplaced bookcase at -62 deg would fail this guard
  assert.equal(
    isPropClearOfSpiralStairs(
      { id: 'old_bookcase', angleDeg: -62, radius: 2.41, halfWidthArcDeg: 11, yMin: 0.03, yMax: 1.81 },
      1.75,
      5.8,
      -15.0,
    ),
    false,
  );
});

test('expanded cellar annex bounds align continuously with main store doorway and floor', () => {
  const storeFloorY = -3.4;
  // Main store center & doorway
  assert.equal(isPointInUndergroundVault(3.0, -3.0, -8.0, storeFloorY), true);
  // Threshold passing through west archway (x ~ -0.3 .. -0.8, z ~ -8.0)
  assert.equal(isPointInUndergroundVault(-0.5, -3.0, -8.0, storeFloorY), true);
  // Deep cistern & vault chamber center (x ~ -2.65, z ~ -8.0)
  assert.equal(isPointInUndergroundVault(-2.65, -3.0, -8.0, storeFloorY), true);
  // Above ground never registers as underground
  assert.equal(isPointInUndergroundVault(-2.65, 0.2, -8.0, storeFloorY), false);

  // Annex center sits flush behind StoreRoom west wall (-3.0 - 0.3 - 4.1/2 = -5.35)
  assert.equal(CELLAR_ANNEX_BOUNDS.annexCenterX, -5.35);
});

test('default visual settings match user reference preset', () => {
  assert.equal(DEFAULT_SETTINGS.palette, 2); // COLD
  assert.equal(DEFAULT_SETTINGS.look_mode, 1); // Photo Film
  assert.equal(DEFAULT_SETTINGS.render_height, 240);
  assert.equal(DEFAULT_SETTINGS.shadows, 2); // Full
  assert.equal(DEFAULT_SETTINGS.brightness, 1.36);
  assert.equal(DEFAULT_SETTINGS.contrast, 1.35);
  assert.equal(DEFAULT_SETTINGS.dither_amount, 0.9);
  assert.equal(DEFAULT_SETTINGS.dither_cell, 1); // Fine
});
