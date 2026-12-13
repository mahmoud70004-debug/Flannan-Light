import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  computeTramwayLayout,
  distanceToSegmentXZ,
  ensureClearOfWalkway,
  isClearOfWalkway,
  minDistanceToPolylineXZ,
} from './walkwayClearance';

interface IslandMetaJson {
  dock: Array<[number, number, number]>;
  stair: Array<[number, number, number]>;
}

function loadWalkPoints(): THREE.Vector3[] {
  const metaPath = path.resolve(process.cwd(), 'public/assets/models/island_meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as IslandMetaJson;
  const pts = [new THREE.Vector3(meta.dock[1][0], meta.dock[1][1] + 0.05, meta.dock[1][2])];
  for (const s of meta.stair) {
    pts.push(new THREE.Vector3(s[0], s[1] + 0.05, s[2]));
  }
  return pts;
}

test('distanceToSegmentXZ measures exact perpendicular and endpoint distances', () => {
  assert.equal(distanceToSegmentXZ(5, 3, 0, 0, 10, 0), 3);
  assert.equal(distanceToSegmentXZ(-4, 3, 0, 0, 10, 0), 5);
});

test('tramway bogie, coal sack, winch, and entire rail span stay completely clear of dock and cliff stairs', () => {
  const walkPts = loadWalkPoints();
  const layout = computeTramwayLayout(walkPts);

  // Bogie tramcar (half-width ~0.5m) must never overlap any dock or stair corridor
  assert.equal(isClearOfWalkway(layout.bogiePos.x, layout.bogiePos.z, 0.55, walkPts), true);

  // Summit winding gear (half-width ~0.6m) must stay clear of top stair landing
  assert.equal(isClearOfWalkway(layout.winchPos.x, layout.winchPos.z, 0.65, walkPts), true);

  // Sample 25 points along the entire inclined railway from dock siding to summit
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const p = new THREE.Vector3().lerpVectors(layout.railStart, layout.railEnd, t);
    const dist = minDistanceToPolylineXZ(p.x, p.z, walkPts);
    assert.ok(dist >= 1.8, `Rail sample ${i} too close to stairs/dock (${dist.toFixed(2)}m)`);
  }
});

test('ensureClearOfWalkway pushes dockside crates, burlap sacks, and bent railing out of stair entrances', () => {
  const walkPts = loadWalkPoints();
  const dockA = walkPts[0];
  const dockB = walkPts[1];
  const dd = new THREE.Vector3().subVectors(dockB, dockA);
  const dfwd = new THREE.Vector3(dd.x, 0, dd.z).normalize();
  const dside = new THREE.Vector3(-dfwd.z, 0, dfwd.x);

  // Previously problematic placements right near stair[0] -> stair[1]:
  const formerBlockedStairPost = dockB.clone().addScaledVector(dside, 0.95);
  assert.equal(isClearOfWalkway(formerBlockedStairPost.x, formerBlockedStairPost.z, 0.25, walkPts), false);

  const clearedPost = ensureClearOfWalkway(formerBlockedStairPost, new THREE.Vector3(1, 0, 0), 0.25, walkPts);
  assert.equal(isClearOfWalkway(clearedPost.x, clearedPost.z, 0.25, walkPts), true);

  const smashedCrate = ensureClearOfWalkway(
    dockA.clone().addScaledVector(dside, 1.95).addScaledVector(dfwd, 2.5),
    dside,
    0.7,
    walkPts,
  );
  assert.equal(isClearOfWalkway(smashedCrate.x, smashedCrate.z, 0.7, walkPts), true);
});
