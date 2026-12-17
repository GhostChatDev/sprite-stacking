// Behavioral self-check for skills/sprite-stacking/scripts/runtime.js.
// Run: node tests/check_runtime.mjs

import assert from "node:assert/strict";
import {
  MAT_MATTE,
  MAT_CHROME,
  packRgba,
  rotZXY,
  createStage,
  decodeStripVolume,
  decodeAtlasPart,
  decodeVfxStrip,
  blitVfxFrame,
  composeHierarchy,
  makeLight,
  defaultShadeVoxel,
  drawVolumeInverse,
  drawProjectedShadow,
  applyOutlines,
  bakeSpanSprite,
  createTurntableCache,
  blitCachedSprite,
  solveLimbIK2,
  solveLimbIK3,
  createGaitController,
  auditGait,
  createMonotoneSpline,
  stepRotorcraftCoupled,
  stepFlexibleProps,
  auditKinematics,
} from "../skills/sprite-stacking/scripts/runtime.js";

// Helper: build an in-memory horizontal RGBA strip of a solid box (w x l x h)
function makeBoxStrip(w, l, h, rgb = [180, 90, 60]) {
  const sw = w * h;
  const data = new Uint8ClampedArray(sw * l * 4);
  for (let z = 0; z < h; z++) {
    for (let y = 0; y < l; y++) {
      for (let x = 0; x < w; x++) {
        const pi = (y * sw + z * w + x) * 4;
        data[pi] = rgb[0];
        data[pi + 1] = rgb[1];
        data[pi + 2] = rgb[2];
        data[pi + 3] = 255;
      }
    }
  }
  return { width: sw, height: l, data };
}

// 1. decodeStripVolume validates strip dimensions and rejects mismatches loudly.
const strip = makeBoxStrip(10, 12, 14, [190, 80, 60]);
assert.throws(
  () => decodeStripVolume(strip, { name: "bad", w: 10, l: 12, h: 12 }),
  /Strip mismatch/,
);
const vol = decodeStripVolume(strip, { name: "box", w: 10, l: 12, h: 14 });
assert.equal(vol.surf.count > 400, true, "expected exposed surface voxels");

// 2. Watertight inverse-mapped rendering + projected shadow + outline + per-slice sway + sliceSpread.
const stage = createStage(96, 96);
const light = makeLight([-0.52, -0.40, 0.75], 0.68);
const M45 = rotZXY(Math.PI / 4, 0.15, -0.1);
stage.clear(packRgba(246, 244, 238));
const inst = { vol, M: M45, bx: -5, by: -6, bz: 0, partId: 1 };
drawProjectedShadow(stage, [inst], { originX: 48, originY: 62, squash: 0.68 });
drawVolumeInverse(stage, vol, inst, { originX: 48, originY: 62, squash: 0.68, light });
applyOutlines(stage);

let bodyPx = 0, outPx = 0, holes = 0;
const outlineCol = packRgba(22, 26, 32);
for (let y = 1; y < 95; y++) {
  for (let x = 1; x < 95; x++) {
    const i = y * 96 + x;
    if (stage.idBuf[i] > 0) bodyPx++;
    else if (stage.buf32[i] === outlineCol) outPx++;
    // An empty pixel surrounded on all 4 cardinal sides by body pixels is an interior pinhole!
    if (
      stage.idBuf[i] === 0 &&
      stage.idBuf[i - 1] > 0 && stage.idBuf[i + 1] > 0 &&
      stage.idBuf[i - 96] > 0 && stage.idBuf[i + 96] > 0
    ) holes++;
  }
}
assert.equal(holes, 0, `watertight inverse rasterizer left ${holes} interior pinholes`);
assert.equal(bodyPx > 140 && outPx > 30, true, `unexpected render counts body=${bodyPx}, outline=${outPx}`);

// Per-slice sway shifts top pixels horizontally while pinning z=0 ground slice.
const baseX = (swayX) => {
  stage.clear(packRgba(255, 255, 255));
  drawVolumeInverse(stage, vol, { M: rotZXY(0, 0, 0), bx: -5, by: -6, bz: 0, partId: 1, swayX }, { originX: 48, originY: 64, squash: 0.70, light });
  let topSum = 0, topN = 0, botSum = 0, botN = 0;
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      if (!stage.idBuf[y * 96 + x]) continue;
      if (y < 52) { topSum += x; topN++; }
      if (y > 62) { botSum += x; botN++; }
    }
  }
  return { topMean: topSum / Math.max(1, topN), botMean: botSum / Math.max(1, botN) };
};
const straight = baseX(0);
const bent = baseX(12);
assert.equal(bent.topMean - straight.topMean > 6.5, true, "per-slice sway did not bend top of volume");
assert.equal(Math.abs(bent.botMean - straight.botMean) < 1.2, true, "per-slice sway unpinned z=0 base");

// Vertical sliceSpread increases vertical span cleanly.
const spanY = (sliceSpread) => {
  stage.clear(packRgba(255, 255, 255));
  drawVolumeInverse(stage, vol, { M: rotZXY(0.5, 0, 0), bx: -5, by: -6, bz: 0, partId: 1, sliceSpread, spreadZ0: 7 }, { originX: 48, originY: 56, squash: 0.68, light });
  let yMin = 96, yMax = -1;
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (stage.idBuf[y * 96 + x]) { if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
  return yMax - yMin;
};
assert.equal(spanY(2.2) > spanY(1.0) + 10, true, "sliceSpread did not vertically expand slices");

// 3. composeHierarchy resolves 3-level parent -> child rotation & visibility cascading.
const hParts = [
  { name: "fuselage", w: 20, l: 20, h: 10, offset: [0, 0, 0], pivot: [10, 10, 5], axis: null },
  { name: "wing", parent: "fuselage", w: 6, l: 4, h: 2, offset: [15, 8, 5], pivot: [15, 10, 5], axis: "y", initialAngle: -90 },
  { name: "pod", parent: "wing", w: 4, l: 6, h: 3, offset: [20, 8, 4], pivot: [20, 10, 5], axis: "x" },
];
const xf = composeHierarchy(hParts, {}, [10, 10, 0], 0);
const pod = xf.get("pod");
for (let i = 0; i < 3; i++) {
  assert.equal(Math.abs(pod.base[i] - [6, -2, 10][i]) < 1e-6, true, `pod.base[${i}] mismatch: ${pod.base}`);
}
const xfHidden = composeHierarchy(hParts, { wing: { visible: false } }, [10, 10, 0], 0);
assert.equal(xfHidden.get("pod").visible, false, "child did not inherit parent hidden state");

// 4. Analytical 2-bone & 3-bone limb IK + 8-legged spider gait over uneven mossy log (zero foot-sliding!).
const ik2 = solveLimbIK2([0, 0, 14], [30, 0, 0], 22, 24, { nomYaw: 0, maxYawDelta: 0.5 });
assert.equal(ik2.knee[2] > 14, true, "2-bone arachnid IK knee should arch upward");
assert.equal(ik2.reachRatio < 0.9, true, `unexpected reachRatio ${ik2.reachRatio}`);

const degs = [32, 66, 108, 144, -32, -66, -108, -144];
const spiderLegs = degs.map((deg, idx) => {
  const rad = (-90 + deg) * (Math.PI / 180);
  const r = (idx % 4 === 2) ? 34 : 44;
  return {
    localYaw: rad,
    hip: [Math.cos(rad) * 7, Math.sin(rad) * 7, -1],
    stanceLocal: [Math.cos(rad) * r, Math.sin(rad) * r],
    L1: 24, L2: 23, L3: 15,
  };
});
// Raised log plateau for x > 20
const logGroundZ = (x, y) => {
  if (x < 10 || Math.abs(y) > 48) return 0;
  const ramp = Math.min(1, Math.max(0, (x - 10) / 24));
  return 10 * ramp * ramp * (3 - 2 * ramp);
};
const gait = createGaitController(spiderLegs, { stepDur: 0.125, stepHeight: 7.5, strideThresh: 5.5, groundZ: logGroundZ });
gait.reset(-20, 0, Math.PI / 2);
const gaitFrames = [];
const dtG = 1 / 240;
for (let step = 0; step < Math.round(2.8 / dtG); step++) {
  const t = step * dtG;
  const bx = -20 + t * 32;
  const by = Math.sin(t * 1.5) * 4;
  const turn = Math.PI / 2;
  const bz = logGroundZ(bx, by) + 11.5;
  const gs = gait.step(t, { bx, by, turn, vx: 32, vy: Math.cos(t * 1.5) * 6, walkMode: 1 });
  if (step % 4 === 0) {
    const legsSnap = spiderLegs.map((sp, li) => {
      const c = Math.cos(turn), s = Math.sin(turn);
      const hip = [bx + c * sp.hip[0] - s * sp.hip[1], by + s * sp.hip[0] + c * sp.hip[1], bz + sp.hip[2]];
      const foot = [gs.fx[li], gs.fy[li], gs.fz[li]];
      const ik = solveLimbIK3(hip, foot, sp.L1, sp.L2, sp.L3, { nomYaw: turn + sp.localYaw, maxYawDelta: 0.24 });
      return { ...ik, foot, active: gs.active[li] === 1 };
    });
    gaitFrames.push({ legs: legsSnap });
  }
}
const gAudit = auditGait(gaitFrames);
assert.equal(gAudit.maxStanceSlide, 0, `stance foot slipped by ${gAudit.maxStanceSlide}px`);
assert.equal(gAudit.minClearanceDeg >= 10, true, `legs came too close: ${gAudit.minClearanceDeg.toFixed(1)} deg`);
assert.equal(gAudit.maxReach < 0.96, true, `leg over-extended: ${gAudit.maxReach.toFixed(2)}`);
assert.equal(gait.stepEvents.length >= 20, true, `too few step events: ${gait.stepEvents.length}`);
assert.equal(gait.stepEvents.some((e) => e.z > 8.0), true, "spider feet never climbed onto the raised log surface");

// 5. Monotone spline (zero overshoot) + acceleration-coupled helicopter dynamics + flexible downwash pines.
const spline = createMonotoneSpline(
  [
    { t: 0.0, x: 0, y: 0, alt: 0 },
    { t: 1.5, x: 0, y: 0, alt: 24 },
    { t: 4.0, x: 180, y: -120, alt: 24 },
    { t: 6.5, x: 240, y: -120, alt: 24 },
    { t: 8.0, x: 240, y: -120, alt: 0 },
  ],
  ["x", "y", "alt"],
);
for (let t = 0; t <= 8.0; t += 0.05) {
  const { val } = spline(t);
  assert.equal(val.alt >= -1e-6 && val.alt <= 24.001, true, `monotone spline overshot alt=${val.alt} at t=${t}`);
}

const heli = { x: 0, y: 0, vx: 0, vy: 0, alt: 0, vz: 0, turn: 1.0, turnV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0 };
const pineEast = { x: 42, y: 0, flex: 1.0, freq: 1.6, bx: 0, vbx: 0, by: 0, vby: 0 };
const samples = [];
const dtH = 1 / 240;
let accelPitchPeak = 0, brakePitchTrough = 0, maxPineBend = 0;
let holdTurn = 1.0;

for (let i = 0; i <= Math.round(8.0 / dtH); i++) {
  const t = i * dtH;
  const { val, vel } = spline(t);
  const spd = Math.hypot(vel.x, vel.y);
  if (spd > 8) holdTurn = Math.atan2(vel.x, -vel.y);
  stepRotorcraftCoupled(heli, { x: val.x, y: val.y, alt: val.alt, turn: holdTurn }, dtH);
  stepFlexibleProps([pineEast], {
    t, dt: dtH,
    downwash: { x: heli.x, y: heli.y, alt: heli.alt, strength: 14.0, radius: 95, geHeight: 24 },
    wind: [0, 0],
    blasts: [{ t: 5.0, x: 20, y: 0, power: 1.2 }],
  });
  if (t > 1.7 && t < 2.8 && heli.pitch > accelPitchPeak) accelPitchPeak = heli.pitch;
  if (t > 4.2 && t < 6.0 && heli.pitch < brakePitchTrough) brakePitchTrough = heli.pitch;
  if (pineEast.bx > maxPineBend) maxPineBend = pineEast.bx;
  samples.push({ x: heli.x, y: heli.y, turn: heli.turn, pitch: heli.pitch, roll: heli.roll });
}
const kAudit = auditKinematics(samples, dtH);
assert.equal(accelPitchPeak > 0.06, true, `expected positive forward-accel pitch, got ${accelPitchPeak}`);
assert.equal(brakePitchTrough < -0.02, true, `expected opposite braking-flare pitch, got ${brakePitchTrough}`);
assert.equal(kAudit.maxTurnRateDeg < 90, true, `sudden yaw spike detected: ${kAudit.maxTurnRateDeg.toFixed(1)} deg/s`);
assert.equal(maxPineBend > 4.0, true, `downwash failed to bend east pine outward: max bx=${maxPineBend}`);

// 6. decodeAtlasPart matches per-part strip decode pixel-for-pixel, and blitVfxFrame depth-tests inside zBuf.
const sA = makeBoxStrip(6, 8, 4, [200, 70, 50]);
const sB = makeBoxStrip(4, 6, 3, [60, 180, 220]);
const atlasW = Math.max(sA.width, sB.width);
const atlasH = sA.height + sB.height;
const atlasData = new Uint8ClampedArray(atlasW * atlasH * 4);
for (let y = 0; y < sA.height; y++) {
  atlasData.set(sA.data.subarray(y * sA.width * 4, (y + 1) * sA.width * 4), y * atlasW * 4);
}
for (let y = 0; y < sB.height; y++) {
  atlasData.set(sB.data.subarray(y * sB.width * 4, (y + 1) * sB.width * 4), (sA.height + y) * atlasW * 4);
}
const rigMeta = { atlas: { parts: { a: { y: 0, w: 6, l: 8, h: 4 }, b: { y: 8, w: 4, l: 6, h: 3 } } } };
const vADirect = decodeStripVolume(sA, { name: "a", w: 6, l: 8, h: 4 });
const vAAtlas = decodeAtlasPart({ slices: { width: atlasW, height: atlasH, data: atlasData } }, rigMeta, { name: "a", w: 6, l: 8, h: 4 });
assert.deepEqual(Array.from(vAAtlas.occ), Array.from(vADirect.occ), "atlas decode row-0 occupancy mismatch");
const vBDirect = decodeStripVolume(sB, { name: "b", w: 4, l: 6, h: 3 });
const vBAtlas = decodeAtlasPart({ slices: { width: atlasW, height: atlasH, data: atlasData } }, rigMeta, { name: "b", w: 4, l: 6, h: 3 });
assert.deepEqual(Array.from(vBAtlas.occ), Array.from(vBDirect.occ), "atlas decode occupancy mismatch");
assert.deepEqual(Array.from(vBAtlas.rgb), Array.from(vBDirect.rgb), "atlas decode rgb mismatch");

// Depth-tested VFX blit: foreground occluder at depth=20 blocks VFX at depth=10, while VFX at depth=30 draws over it.
const vfxRaw = makeBoxStrip(6, 6, 2, [255, 220, 60]);
const vfxSheet = decodeVfxStrip(vfxRaw, { frames: 2, fw: 6, fh: 6, anchor: [3, 3] });
stage.clear(packRgba(0, 0, 0));
stage.zBuf[48 * 96 + 48] = 20;
stage.buf32[48 * 96 + 48] = packRgba(10, 20, 30);
blitVfxFrame(stage, vfxSheet, 0, 48, 48, 10);
assert.equal(stage.buf32[48 * 96 + 48], packRgba(10, 20, 30), "VFX behind depth=20 wrongly overwrote foreground");
blitVfxFrame(stage, vfxSheet, 1, 48, 48, 30);
assert.equal(stage.buf32[48 * 96 + 48], packRgba(255, 220, 60), "VFX in front of depth=20 failed to render");

// 7. Span-packed createTurntableCache matches live uncached render pixel-for-pixel at quantized angles and depth-tests cleanly.
const cache = createTurntableCache((st, ang, cx, cy) => {
  const M = rotZXY(ang, 0, 0);
  drawVolumeInverse(st, vol, { M, bx: -(vol.w - 1) * 0.5, by: -(vol.l - 1) * 0.5, bz: 0, partId: 1 }, { originX: cx, originY: cy, squash: 0.68, light });
}, { steps: 72, size: 64, outline: true });
const qAng = (9 * Math.PI * 2) / 72; // 45 deg
const sp0 = cache.get(qAng);
const sp1 = cache.get(qAng);
assert.equal(sp0, sp1, "turntable cache did not return cached span sprite");
assert.deepEqual(cache.stats(), { hits: 1, misses: 1, steps: 72 });
const stCached = createStage(64, 64);
const stLive = createStage(64, 64);
stCached.clear(0);
stLive.clear(0);
drawVolumeInverse(stLive, vol, { M: rotZXY(qAng, 0, 0), bx: -(vol.w - 1) * 0.5, by: -(vol.l - 1) * 0.5, bz: 0, partId: 1 }, { originX: 32, originY: 32, squash: 0.68, light });
applyOutlines(stLive);
blitCachedSprite(stCached, sp0, 32, 32, 0, { ignoreZ: true });
assert.deepEqual(Array.from(stCached.buf32), Array.from(stLive.buf32), "cached span blit differs from live render");
// Depth test: high-depth occluder stays in front of a lower-depth cached blit
stCached.clear(0);
stCached.zBuf[32 * 64 + 32] = 500;
stCached.buf32[32 * 64 + 32] = packRgba(9, 8, 7);
blitCachedSprite(stCached, sp0, 32, 32, 0, { ignoreZ: false });
assert.equal(stCached.buf32[32 * 64 + 32], packRgba(9, 8, 7), "cached blit overwrote closer occluder");
// Verify bakeSpanSprite export & non-empty run count
assert.equal(sp0.runCount > 0 && sp0.px.length > 0 && typeof bakeSpanSprite === "function", true);
// Verify watertight rendering across a steep barrel-roll (XZ/YZ branches)
for (const roll of [0.8, 1.35, 1.57, 2.2]) {
  stage.clear(0);
  drawVolumeInverse(stage, vol, { M: rotZXY(0.7, 0.1, roll), bx: -5, by: -6, bz: -7, partId: 1 }, { originX: 48, originY: 48, squash: 0.72, light });
  let rHoles = 0;
  for (let y = 1; y < 95; y++) for (let x = 1; x < 95; x++) {
    const i = y * 96 + x;
    if (stage.idBuf[i] === 0 && stage.idBuf[i - 1] > 0 && stage.idBuf[i + 1] > 0 && stage.idBuf[i - 96] > 0 && stage.idBuf[i + 96] > 0) rHoles++;
  }
  assert.equal(rHoles, 0, `roll=${roll} left ${rHoles} interior pinholes`);
}

// 8. Regression checks: half-integer bounds, DDA endpoint trim, matte emiBuf clearing,
//    null-normal specular, dirty-rect outline/shadow/bake handling, and input validation.
{
  const mkSolid = (w, l, h, r, g, b) => {
    const data = new Uint8ClampedArray(w * h * l * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
    return { width: w * h, height: l, data };
  };
  // Even-width centered box keeps full width at yaw=0 and 1x1x1 voxel survives half-integer origin
  const st = createStage(64, 64);
  st.clear(0);
  const M0 = rotZXY(0, 0, 0);
  drawVolumeInverse(st, vol, { M: M0, bx: -(vol.w - 1) * 0.5, by: -(vol.l - 1) * 0.5, bz: 0, partId: 1 }, { originX: 32, originY: 32, squash: 0.68, light });
  let minX = 64, maxX = -1;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (st.idBuf[y * 64 + x]) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
  assert.equal(maxX - minX + 1, vol.w, "even-width box dropped a boundary column at yaw=0");

  const one = decodeStripVolume(mkSolid(1, 1, 1, 200, 100, 50), { name: "one", w: 1, l: 1, h: 1 });
  st.clear(0);
  drawVolumeInverse(st, one, { M: M0, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: 32.5, originY: 32.5, squash: 1, lift: 1, light });
  let onePx = 0;
  for (let i = 0; i < st.idBuf.length; i++) if (st.idBuf[i]) onePx++;
  assert.equal(onePx > 0, true, "1x1x1 voxel vanished at half-integer origin");

  // Enumerable lazy views & restored surf.vi
  const spread = { ...one };
  assert.equal(spread.occ.length, 1);
  assert.equal(spread.surf.vi.length, 1);
  assert.equal(spread.surf.x instanceof Float32Array, true);

  // Fast matte occluder clears emiBuf written by a farther emissive voxel
  const emiVol = decodeStripVolume(mkSolid(1, 1, 1, 255, 40, 40), { name: "e", w: 1, l: 1, h: 1 }, { emissive: mkSolid(1, 1, 1, 255, 255, 255) });
  st.clear(0);
  drawVolumeInverse(st, emiVol, { M: M0, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: 32, originY: 32, squash: 1, lift: 0, light });
  assert.equal(st.emiBuf[32 * 64 + 32], 1);
  drawVolumeInverse(st, one, { M: M0, bx: 0, by: 0, bz: 10, partId: 2 }, { originX: 32, originY: 32, squash: 1, lift: 0, light });
  assert.equal(st.emiBuf[32 * 64 + 32], 0, "matte occluder failed to clear emiBuf");

  // Specular highlights work even when normals are omitted (matches custom defaultShadeVoxel path)
  const specVol = decodeStripVolume(mkSolid(1, 1, 1, 100, 100, 100), { name: "s", w: 1, l: 1, h: 1 }, { materials: mkSolid(1, 1, 1, 200, 0, 0) });
  st.clear(0);
  drawVolumeInverse(st, specVol, { M: M0, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: 32, originY: 32, squash: 1, lift: 1, light });
  const fastSpec = st.buf32[32 * 64 + 32];
  st.clear(0);
  drawVolumeInverse(st, specVol, { M: M0, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: 32, originY: 32, squash: 1, lift: 1, light, shadeFn: (...a) => defaultShadeVoxel(...a) });
  assert.equal(fastSpec, st.buf32[32 * 64 + 32], "null-normal specular differed from defaultShadeVoxel");

  // Wide rotated span does not drift into an adjacent row of voxId
  const wideData = new Uint8ClampedArray(1200 * 2 * 4);
  for (let x = 0; x < 1200; x++) {
    const i0 = x * 4, i1 = (1200 + x) * 4;
    wideData[i0] = 255; wideData[i0 + 3] = 255;
    wideData[i1 + 1] = 255; wideData[i1 + 3] = 255;
  }
  const wideVol = decodeStripVolume({ width: 1200, height: 2, data: wideData }, { name: "w", w: 1200, l: 2, h: 1 });
  const wideSt = createStage(1300, 24);
  wideSt.clear(0);
  const Mw = rotZXY(0, 0, Math.acos(65536 / 65537.501));
  drawVolumeInverse(wideSt, wideVol, { M: Mw, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: 1250 - 1199.491 * Mw[0], originY: 10, squash: 1, lift: 0, light });
  const greenPx = packRgba(0, 255, 0) & 0x00ff00;
  for (let x = 0; x < 1300; x++) {
    const c = wideSt.buf32[10 * 1300 + x];
    if (c) assert.equal((c & greenPx) === 0 || (c & 0xff) > 0, true, `wide DDA wrapped into row 1 at x=${x}`);
  }

  // Tightly marked direct idBuf write gets outlined + expanded dirty rect; shadow & _dirtyAll bake cleanly; fractional anchor rounds safely
  st.clear(0);
  st.idBuf[20 * 64 + 20] = 128; st.zBuf[20 * 64 + 20] = 20; st.buf32[20 * 64 + 20] = packRgba(100, 100, 100);
  st.markDirty(20, 20, 20, 20);
  applyOutlines(st);
  assert.equal((st.buf32[20 * 64 + 19] >>> 24) === 255 && st.dirtyX0 === 19, true, "applyOutlines missed tightly marked outer edge");
  const baked = bakeSpanSprite(st, 20.5, 20.5, 0);
  assert.equal(baked.dz.every((d) => d === 20), true, "outer outline pixel did not inherit adjacent body depth");
  st.clear(0);
  st.buf32[10 * 64 + 10] = packRgba(255, 0, 0);
  st._dirtyAll = true;
  assert.equal(bakeSpanSprite(st, 10, 10, 0).runCount, 1, "bakeSpanSprite ignored _dirtyAll");
  st.clear(0);
  drawProjectedShadow(st, [{ vol: one, M: M0, bx: 0, by: 0, bz: 4 }], { originX: 32, originY: 32, squash: 1 });
  assert.equal(bakeSpanSprite(st, 32, 32, 0).runCount, 1, "drawProjectedShadow failed to update dirty rect for baking");

  // Depth-tested cached blit clears stale idBuf/emiBuf; empty/off-screen rects do not widen dirty rect
  st.clear(0);
  st.idBuf[32 * 64 + 32] = 128; st.emiBuf[32 * 64 + 32] = 1; st.zBuf[32 * 64 + 32] = 5;
  st.markDirty(32, 32, 32, 32);
  const oneSp = createTurntableCache((s, _a, ax, ay) => {
    drawVolumeInverse(s, one, { M: M0, bx: 0, by: 0, bz: 0, partId: 1 }, { originX: ax, originY: ay, squash: 1, lift: 0, light });
  }, { steps: 4, size: 16, outline: false });
  blitCachedSprite(st, oneSp.get(0), 32, 32, 10, { ignoreZ: false });
  assert.equal(st.idBuf[32 * 64 + 32] === 0 && st.emiBuf[32 * 64 + 32] === 0, true, "depth-tested cached blit left stale idBuf/emiBuf");
  st.clear(0);
  st.markDirty(-10, -10, -5, -5);
  st.markDirty(100, 100, 120, 120);
  assert.equal(st.dirtyX1 < st.dirtyX0, true, "off-screen markDirty widened dirty rect");

  // Invalid inputs reject cleanly
  assert.throws(() => decodeStripVolume(mkSolid(2, 2, 2, 0, 0, 0), { w: 2, l: 2, h: 2 }, { yOffset: -1 }), RangeError);
  assert.throws(() => decodeStripVolume({ width: 4, height: 2, data: new Uint8ClampedArray(8) }, { w: 2, l: 2, h: 2 }), RangeError);
  assert.throws(() => createTurntableCache(() => {}, { steps: 0 }), RangeError);
  assert.throws(() => oneSp.get(NaN), RangeError);
}

console.log(
  `runtime check ok (holes=0, stanceSlide=0, minLegSep=${gAudit.minClearanceDeg.toFixed(1)}deg, ` +
  `maxTurn=${kAudit.maxTurnRateDeg.toFixed(1)}deg/s, pineBend=${maxPineBend.toFixed(1)}px)`,
);
