import { test } from "node:test";
import assert from "node:assert/strict";
import {
  colorRamp,
  contrastRatio,
  chooseTextPlacement,
  oklch,
  mixColor,
  linearToSrgb,
  srgbToLinear,
  particleField,
  perspectiveCamera,
  fitStageCamera,
  createSurfaceMask,
  createNoiseField,
  cameraBasis,
  randomChannel,
  spring,
  springTrack,
  gradePixels,
  sphere,
  surface,
  sweep,
} from "../dist/packages/core/src/index.js";

test("surface masks rasterize at centers with non-square dimensions, independent samples and bounded sizes", () => {
  const calls = [];
  const mask = createSurfaceMask({
    width: 3,
    height: 2,
    sample: (u, v, x, y) => {
      calls.push([u, v, x, y]);
      return [0, 0.25, 0.5, 0.75, 1, 0][y * 3 + x];
    },
  });
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[0], [1 / 6, 1 / 4, 0, 0]);
  assert.deepEqual(calls[5], [5 / 6, 3 / 4, 2, 1]);
  assert.deepEqual(mask.values, Uint8Array.of(0, 64, 128, 191, 255, 0));
  assert.equal(mask.wrap, "repeat");
  const one = { width: 1, height: 1, sample: () => 1, wrap: "clamp" };
  assert.deepEqual(createSurfaceMask(one), {
    width: 1,
    height: 1,
    values: Uint8Array.of(255),
    wrap: "clamp",
  });
  for (const bad of [
    { width: 0 },
    { width: 2049 },
    { height: 0.5 },
    { height: 2049 },
    { height: NaN },
    { wrap: "border" },
    { sample: null },
  ])
    assert.throws(() => createSurfaceMask({ ...one, ...bad }), /mask|wrap/);
  for (const sample of [
    () => NaN,
    () => 1.1,
    () => -0.1,
    () => "1",
    () => Infinity,
    () => ({}),
  ])
    assert.throws(
      () => createSurfaceMask({ ...one, sample }),
      /sample \(0, 0\)/,
    );
  const geometry = sphere(1, 8);
  const frame = (inlay) =>
    fitStageCamera([{ geometry, inlay }], {
      width: 90,
      height: 60,
      eye: [0, 0, 4],
    });
  assert.deepEqual(frame({ mask, relief: 0.004 }), frame(undefined));
  for (const bad of [
    { mask: null },
    { mask: { ...mask, values: [1, 2] } },
    { mask: { ...mask, width: 2 } },
    { mask: { ...mask, wrap: null } },
    { offset: [0, NaN] },
    { scale: [1] },
    { scale: [1, 65537] },
    { offset: [0, 0, 1] },
    { amount: 1.1 },
    { amount: -1 },
    { relief: Infinity },
    { relief: -1025 },
    { material: { roughness: 2 } },
  ])
    assert.throws(() => frame({ mask, ...bad }), /mask|inlay|roughness/);
});
const time = (frame, fpsNumerator = 30, fpsDenominator = 1) => ({
  frame,
  fpsNumerator,
  fpsDenominator,
});
const near = (actual, expected, error = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) < error,
    actual + " is not within " + error + " of " + expected,
  );
test("stage framing fits the projected mesh exactly into an off-centre box and respects the depth interval", () => {
  const geometry = surface({
    uSegments: 1,
    vSegments: 1,
    point: (u, v) => [u * 4 - 2, v * 2 - 1, 0],
  });
  const settings = {
    width: 900,
    height: 600,
    eye: [0, 0, 9],
    fov: 90,
    box: { x: 450, y: 60, width: 360, height: 270 },
  };
  const framed = fitStageCamera([{ geometry }], settings);
  const project = perspectiveCamera(framed);
  near(project([-2, 0, 0]).x, 450);
  near(project([2, 0, 0]).x, 810);
  near(project([0, 0, 0]).y, 195);
  near(project([0, 0, 0]).depth, 10 / 3);
  const wide = fitStageCamera([{ geometry }], {
    ...settings,
    box: undefined,
    near: 10,
    far: 12,
  });
  near(perspectiveCamera(wide)([0, 0, 0]).depth, 10);
  assert.throws(
    () => fitStageCamera([{ geometry }], { ...settings, far: 3 }),
    /depth range/,
  );
  assert.throws(() => fitStageCamera([], settings), /one stage object/);
  assert.throws(
    () => fitStageCamera([{ geometry, scale: -1 }], settings),
    /scales/,
  );
  assert.throws(
    () =>
      fitStageCamera(
        [{ geometry: { ...geometry, indices: Uint32Array.of(0, 1, 99) } }],
        settings,
      ),
    /index/,
  );
  for (const box of [
    { x: -1 },
    { height: 541 },
    { width: 451 },
    { x: NaN },
    { width: 0 },
  ])
    assert.throws(
      () =>
        fitStageCamera([{ geometry }], {
          ...settings,
          box: { ...settings.box, ...box },
        }),
      /box|rectangle/,
    );
  for (const patch of [
    { fov: 180 },
    { far: 0.001 },
    { eye: [0, 0, 0] },
    { up: [0, 0, 1] },
  ])
    assert.throws(
      () => fitStageCamera([{ geometry }], { ...settings, ...patch }),
      RangeError,
    );
});

test("stage framing includes depth, transformed poses, shared geometry and film or poster reserves without prior frames", () => {
  const geometry = surface({
    uSegments: 6,
    vSegments: 5,
    point: (u, v) => [2 * u - 1, 2 * v - 1, u * v + 0.3 * Math.sin(4 * u)],
  });
  const poses = [
    {
      geometry,
      position: [1, 2, -2],
      rotation: [Math.PI / 2, 0, 0],
      scale: [1.3, 0.8, 2.5],
    },
    {
      geometry,
      position: [0.6, 0.4, 1.2],
      rotation: [0, 0, Math.PI / 2],
      scale: 1.4,
    },
  ];
  const expected = [];
  const { vertices } = geometry;
  for (let i = 0; i < vertices.length; i += 8) {
    const [x, y, z] = vertices.subarray(i, i + 3);
    expected.push(
      [1 + 1.3 * x, 2 - 2.5 * z, -2 + 0.8 * y],
      [0.6 - 1.4 * y, 0.4 + 1.4 * x, 1.2 + 1.4 * z],
    );
  }
  const byFrame = new Map();
  for (const frame of [12, 0, 4, 8, 12, 4, 0]) {
    const width = frame % 8 === 0 ? 900 : 450,
      height = 600;
    const box = {
      x: 0.06 * width,
      y: 0.22 * height,
      width: 0.62 * width,
      height: 0.67 * height,
    };
    const options = {
      width,
      height,
      eye: [frame - 7, 3, 5],
      target: [0, 1, 2],
      up: [0.1, 1, 0.4],
      fov: 37,
      box,
    };
    const camera = fitStageCamera(poses, options);
    if (byFrame.has(frame)) assert.deepEqual(camera, byFrame.get(frame));
    byFrame.set(frame, camera);
    const view = cameraBasis(camera),
      prior = cameraBasis(options);
    for (const axis of ["right", "vertical", "forward"])
      view[axis].forEach((v, i) => near(v, prior[axis][i]));
    const samples = expected.map(perspectiveCamera(camera));
    const xs = samples.map((p) => p.x),
      ys = samples.map((p) => p.y);
    const gaps = [
      Math.min(...xs) - box.x,
      box.x + box.width - Math.max(...xs),
      Math.min(...ys) - box.y,
      box.y + box.height - Math.max(...ys),
    ];
    assert.ok(
      gaps.every((g) => g >= -1e-7),
      JSON.stringify(gaps),
    );
    assert.ok(
      Math.min(Math.abs(gaps[0] + gaps[1]), Math.abs(gaps[2] + gaps[3])) < 1e-6,
    );
    assert.deepEqual(fitStageCamera([...poses].reverse(), options), camera);
  }
});
test("color ramps preserve endpoints and gray, handle hue wraps and avoid fringes with transparent stops", () => {
  for (let i = 0; i < 256; i++)
    near(linearToSrgb(srgbToLinear(i / 255)), i / 255);
  assert.equal(contrastRatio("#000", "#fff"), 21);
  assert.equal(contrastRatio("#fe0082", "#fe0082"), 1);
  near(contrastRatio("#777", "#fff"), 4.478, 0.001);
  assert.equal(oklch(0.627955, 0.25768, 29.234), "#ff0000");
  assert.equal(oklch(0.5, 0, 14), "#636363");
  assert.equal(oklch(0.5, 0.95, 49), oklch(0.5, 0.95, 409));
  assert.equal(
    mixColor("#000", "#fff", 0.5, { space: "linear-srgb" }),
    "#bcbcbc",
  );
  assert.equal(mixColor("#000", "#fff", 0.5), "#636363");
  assert.equal(mixColor("#f00", "#00f", 0.5), "#8c53a2");
  for (const space of ["oklab", "oklch", "linear-srgb"]) {
    assert.equal(mixColor("#f000", "#00f", 0.5, { space }), "#0000ff80");
    assert.equal(mixColor("#fff", "#0000", 0.25, { space }), "#ffffffbf");
    assert.equal(mixColor("#0f00", "#00f0", 0.2, { space }), "#00000000");
  }
  assert.notEqual(
    mixColor("#f00", "#00f", 0.5, { space: "oklch", hue: "longer" }),
    mixColor("#f00", "#00f", 0.5, { space: "oklch" }),
  );
  const colors = colorRamp([
    { at: 0.1, color: "#012" },
    { at: 0.7, color: "#FCD8" },
    { at: 0.9, color: "#123AbC" },
  ]);
  assert.deepEqual([1, -1, 0.7, 0.7].map(colors), [
    "#123abc",
    "#001122",
    "#ffccdd88",
    "#ffccdd88",
  ]);
  assert.throws(() => contrastRatio("#0001", "#fff"), /opaque/);
  assert.throws(() => colorRamp(["red", "#abc"]), /RGB/);
  assert.throws(() => colors(NaN), /progress/);
  assert.throws(
    () =>
      colorRamp([
        { at: 0, color: "#000" },
        { at: 0, color: "#fff" },
      ]),
    /increase/,
  );
  assert.throws(() => oklch(1, -1, 20), /chroma/);
});

test("spring retargeting preserves velocity and position for any damping, fractional rate and seek order", () => {
  for (const dampingRatio of [0, 0.2, 0.999999999, 1, 1.000000001, 1.9, 30]) {
    const options = { dampingRatio, velocity: -0.8, frequency: 2.7, from: 0.1 };
    const first = springTrack([{ frame: 0, value: 1 }], options);
    const retarget = springTrack(
      [
        { frame: 0, value: 1 },
        { frame: 8, value: -0.5 },
      ],
      options,
    );
    assert.deepEqual(first(time(8)), retarget(time(8)));
    const previous = first(time(8));
    const next = spring(time(3), {
      ...options,
      from: previous.value,
      velocity: previous.velocity,
      to: -0.5,
    });
    assert.deepEqual(retarget(time(11)), next);
    const ordered = [0, 3, 4, 8, 11, 13, 1000].map((f) => retarget(time(f)));
    assert.deepEqual(
      [1000, 11, 0, 8, 11].map((f) => retarget(time(f))),
      [6, 4, 0, 3, 4].map((i) => ordered[i]),
    );
    const fine = (f) => first(time(f, 1000000));
    const d = (fine(200001).value - fine(199999).value) * 500000;
    near(d, fine(200000).velocity, 1e-6);
    near(first(time(24, 24)).value, first(time(60, 60)).value);
    near(
      first(time(24, 24000, 1001)).value,
      first(time(30, 30000, 1001)).value,
    );
    if (dampingRatio > 0) near(first(time(3000)).value, 1, 1e-7);
  }
  assert.deepEqual(spring(time(3), { startFrame: 4 }), {
    value: 0,
    velocity: 0,
  });
  assert.ok(spring(time(7), { dampingRatio: 0.25 }).value > 1);
  assert.throws(() => spring(time(0), { dampingRatio: -1 }), /damping/);
  assert.throws(
    () =>
      springTrack([
        { frame: 0, value: 1 },
        { frame: 0, value: 2 },
      ]),
    /increase/,
  );
});

test("dense value noise tiles in space, loops in time and preserves existing particle sequences", () => {
  assert.deepEqual(
    [0, 1, 22, 429486].map((i) => randomChannel("grain", i, "x")),
    [
      0.7954931855201721, 0.5691714638378471, 0.996827496914193,
      0.526881942525506,
    ],
  );
  const period = [9, 5, 4];
  const options = { seed: "woven", period, octaves: 4, gain: 0.47 };
  const field = createNoiseField(options);
  const other = createNoiseField({ ...options, seed: "woven2" });
  const loop = Array.from({ length: 48 }, (_, f) =>
    field(2.125, -3.25, (4 * f) / 48),
  );
  assert.notEqual(loop[0], loop[1]);
  assert.equal(loop[0], field(2.125, -3.25, 4));
  period.fill(1);
  for (const f of [47, 19, 21, 43, 13, 1, 2, 0, 4, 10, 46, 8, 1])
    assert.equal(field(2.125, -3.25, (4 * f) / 48), loop[f]);
  for (let i = -64; i < 64; i++) {
    const x = (i * 5) / 32,
      y = (i * -3) / 64,
      z = (i * 7) / 128;
    const a = field(x, y, z);
    assert.ok(a >= 0 && a <= 1);
    assert.equal(field(x + 9, y, z), a);
    assert.equal(field(x, y - 5, z), a);
    assert.equal(field(x, y, z + 4), a);
    assert.notEqual(other(x, y, z), a);
  }
  const h = 1e-6;
  for (const [k, p] of [9, 5, 4].entries()) {
    const at = (t) =>
      field(...[0.75, 1.25, 2.25].map((a, i) => (i === k ? t : a)));
    near(at(-h), at(p - h), 1e-12);
    near(at(h), at(p + h), 1e-12);
    near((at(0) - at(-h)) / h, (at(h) - at(0)) / h, 1e-6);
  }
});

test("value noise interpolates, adds octaves, honors open axes and rejects unsafe coordinates", () => {
  const seed = "fog";
  const basic = createNoiseField({ seed });
  assert.equal(basic(-2), basic(-2, 0, 0));
  near(basic(0.5), (basic(0) + basic(1)) * 0.5);
  const layers = createNoiseField({ seed, octaves: 3, gain: 0.25 });
  near(
    layers(0.375),
    (basic(0.375) + 0.25 * basic(0.75) + 0.0625 * basic(1.5)) / 1.3125,
  );
  assert.equal(
    createNoiseField({ seed, octaves: 8, gain: 0 })(0.3),
    basic(0.3),
  );
  const axis = createNoiseField({ seed, period: [3, 0, 1] });
  assert.equal(axis(1.5, -2, 0.125), axis(-1.5, -2, 0));
  assert.notEqual(axis(1.5, -2), axis(1.5, 1));
  const edge = createNoiseField({ seed, octaves: 8, period: [16777215, 0, 0] });
  assert.equal(edge(-16777215), edge(0));
  assert.equal(edge(16777215), edge(0));
  for (const bad of [
    { seed: "" },
    { seed: 1 },
    { period: [0, 2] },
    { period: [0.5, 0, 0] },
    { period: [1, 1, -2] },
    { period: [1, 1, 16777216] },
    { period: Array(3) },
    { octaves: 0 },
    { octaves: 2.1 },
    { octaves: 9 },
    { gain: -1 },
    { gain: NaN },
    { gain: 1.01 },
  ]) {
    assert.throws(() => createNoiseField({ seed, ...bad }), /noise|octave/);
  }
  for (const x of [null, "3", NaN, Infinity, -16777216, 16777216]) {
    assert.throws(() => basic(x), RangeError);
    assert.throws(() => basic(0.2, x), RangeError);
    assert.throws(() => basic(0, 0, x), RangeError);
  }
});

test("particles sample named random channels and analytic trajectories in 3D without stepping hidden state", () => {
  const spawn = (i, rand) => ({
    startFrame: i,
    lifeFrames: 61,
    position: [1, 2, rand("z")],
    velocity: [2, 4, 0],
    acceleration: [0, -10],
    drag: i === 1 ? 2 : i === 2 ? 1e-10 : 0,
  });
  const field = particleField({ count: 3, seed: "repeat", spawn });
  const flipped = particleField({
    count: 3,
    seed: "repeat",
    spawn: (i, r) => {
      r("other");
      return spawn(i, r);
    },
  });
  const point = field.at(0, time(30));
  assert.deepEqual(point.position, [3, 1, randomChannel("repeat", 0, "z")]);
  assert.deepEqual(point.velocity, [2, -6, 0]);
  assert.equal(point.progress, 0.5);
  assert.equal(field.at(0, time(60)).progress, 1);
  assert.equal(field.at(0, time(61)), undefined);
  assert.deepEqual(
    field.sample(time(0)).map((it) => it.index),
    [0],
  );
  assert.deepEqual(
    field.sample(time(1)).map((it) => it.index),
    [0, 1],
  );
  for (const f of [60, 25, 0, 30, 3, 25, 63])
    assert.deepEqual(field.sample(time(f)), flipped.sample(time(f)));
  near(field.at(1, time(31)).position[0], 1 + (1 - Math.exp(-2)));
  near(field.at(1, time(31)).velocity[0], 2 * Math.exp(-2));
  near(field.at(2, time(32)).position[1], 1);
  assert.notEqual(randomChannel("seed", 1, "a"), randomChannel("seed", 1, "b"));
  assert.throws(() => field.at(3, time(0)), /index/);
  assert.throws(
    () =>
      particleField({
        count: 1,
        seed: "x",
        spawn: () => ({ lifeFrames: 200, velocity: [1e308, 1] }),
      }).at(0, time(90)),
    /finite/,
  );
  assert.throws(
    () =>
      particleField({
        count: 1,
        seed: "test",
        spawn: () => ({ lifeFrames: 0 }),
      }),
    /lifeFrames/,
  );
});

test("a perspective camera projects orientation, depth, clipping and distance into each output", () => {
  const params = {
    width: 400,
    height: 200,
    eye: [0, 0, 10],
    fov: 90,
    near: 0.1,
    far: 50,
  };
  const project = perspectiveCamera(params);
  const center = project([0, 0, 0]);
  assert.deepEqual([center.x, center.y, center.depth], [200, 100, 10]);
  near(center.scale, 10);
  near(project([1, 1, 0]).x, 210);
  near(project([1, 1, 0]).y, 90);
  near(project([1, 1, 5]).scale, 20);
  assert.equal(project([1, 1, 10]), undefined);
  assert.equal(project([1, 1, -50]), undefined);
  const shifted = perspectiveCamera({ ...params, eye: [10, 0, 0] });
  near(shifted([0, 1, 1]).x, 190);
  assert.throws(
    () => perspectiveCamera({ ...params, up: [0, 0, 1] }),
    /camera/,
  );
  assert.throws(() => perspectiveCamera({ ...params, fov: 180 }), /field/);
});

function buffer(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let k = 0; k < data.length; k += 4) data.set(rgba, k);
  return { width, height, data };
}

test("type samples every touched pixel and keeps one placement and one color across poses", () => {
  const black = [0, 0, 0, 255],
    white = [255, 255, 255, 255];
  const a = buffer(6, 2, black),
    b = buffer(6, 2, black);
  const left = { x: 0, y: 0, width: 3, height: 2 };
  const right = { ...left, x: 3 };
  // One bright pixel, at the very last column and row of the left candidate.
  b.data.set(white, (6 + 2) * 4);
  const options = {
    boxes: [null, left, right],
    colors: ["#000", "#edd", "#fff"],
  };
  const fresh = structuredClone({ a, b, options });
  const choice = chooseTextPlacement([a, b], options);
  assert.deepEqual(choice, {
    index: 2,
    box: right,
    color: "#edd",
    contrast: contrastRatio("#edd", "#000"),
    variation: 0,
  });
  assert.deepEqual(chooseTextPlacement([b, a, b], options), choice);
  assert.equal(chooseTextPlacement(a, options).index, 1);
  assert.equal(
    chooseTextPlacement([a, b], { ...options, boxes: [left] }),
    null,
  );
  assert.equal(
    chooseTextPlacement(b, { ...options, boxes: [{ ...left, width: 2 }] })
      .color,
    "#edd",
  );
  assert.equal(
    chooseTextPlacement(b, { ...options, boxes: [{ ...left, width: 2.001 }] }),
    null,
  );
  const spot = { x: 2, y: 1, width: 1, height: 1 };
  assert.equal(
    chooseTextPlacement(b, { ...options, boxes: [spot], minContrast: 21 })
      .color,
    "#000",
  );
  assert.equal(
    chooseTextPlacement([a, b], { ...options, boxes: [spot] }),
    null,
  );
  assert.deepEqual({ a, b, options }, fresh);
  assert.notEqual(choice.box, right);
  b.data[3] = 254;
  assert.equal(
    chooseTextPlacement(b, { boxes: [left], colors: ["#000"], minContrast: 1 }),
    null,
  );
  assert.equal(chooseTextPlacement(b, options).index, 2);
});

test("text placement prioritizes clear areas, uses both texture scales and preserves author ties", () => {
  const pic = buffer(48, 16, [0, 0, 0, 255]);
  const left = { x: 0, y: 0, width: 16, height: 16 },
    right = { ...left, x: 32 };
  const options = { boxes: [left, right], colors: ["#fff"] };
  for (let y = 0; y < 16; y++)
    for (let x = 8; x < 16; x++) pic.data[(y * 48 + x) * 4] = 128;
  const first = chooseTextPlacement(pic, { ...options, boxes: [left] });
  near(first.contrast, contrastRatio("#fff", "#800000"));
  // Each row has one crossing at distance 1, two at distance 2.
  near(first.variation, (128 / 255) * Math.sqrt(3 / (2 * (15 + 14))));
  assert.equal(chooseTextPlacement(pic, options).index, 1);
  const subject = { x: 20, y: -4, width: 10, height: 40 };
  assert.equal(
    chooseTextPlacement(pic, { ...options, obstacles: [null, subject], gap: 2 })
      .index,
    1,
  );
  assert.equal(
    chooseTextPlacement(pic, { ...options, obstacles: [subject], gap: 2.1 })
      .index,
    0,
  );
  assert.equal(
    chooseTextPlacement(pic, { ...options, obstacles: [subject], gap: 5 }),
    null,
  );
  const next = buffer(48, 16, [0, 0, 0, 255]);
  for (let y = 0; y < 16; y++)
    for (let x = 40; x < 48; x++) next.data[(y * 48 + x) * 4] = 128;
  assert.equal(chooseTextPlacement([pic, next], options).index, 0);
  assert.equal(
    chooseTextPlacement([next, pic], { ...options, boxes: [right, left] }).box
      .x,
    32,
  );
  assert.equal(
    chooseTextPlacement(pic, {
      ...options,
      boxes: [{ ...left, x: -0.01 }, { ...right, y: 0.01 }, null],
    }),
    null,
  );
});

test("placement validates the complete search before accepting even a perfect first match", () => {
  const b = buffer(1, 1, [255, 255, 255, 255]),
    box = { x: 0, y: 0, width: 1, height: 1 };
  const options = { boxes: [box], colors: ["#000"] };
  for (const bad of [
    { colors: [] },
    { colors: ["#abc1"] },
    { colors: ["red"] },
    { colors: Array(9).fill("#eee") },
    { boxes: [] },
    { boxes: Array(33).fill(null) },
    { boxes: [box, { ...box, x: NaN }] },
    { boxes: [box, { ...box, width: 0 }] },
    { boxes: [{ ...box, x: 1e30 }] },
    { obstacles: Array(65).fill(null) },
    { obstacles: [{ ...box, y: Infinity }] },
    { gap: -1 },
    { gap: NaN },
    { minContrast: 0.9 },
    { minContrast: 21.1 },
    { minContrast: Infinity },
  ])
    assert.throws(() => chooseTextPlacement(b, { ...options, ...bad }));
  for (const bad of [
    [],
    Array(9).fill(b),
    [b, { ...b, colorSpace: "display-p3" }],
    [b, buffer(2, 1, [0, 0, 0, 0])],
    { ...b, data: new Uint8Array(4) },
    { ...b, width: 0 },
    { ...b, height: 2 },
  ])
    assert.throws(() => chooseTextPlacement(bad, options));
  const page = buffer(512, 512, [255, 255, 255, 255]);
  const full = { ...box, width: 512, height: 512 };
  const allowed = { ...options, boxes: Array(16).fill(full) };
  const refs = Array(8).fill(page);
  assert.equal(chooseTextPlacement(refs, allowed).index, 0);
  assert.throws(
    () =>
      chooseTextPlacement(refs, { ...options, boxes: [...allowed.boxes, box] }),
    /pixel budget/,
  );
});

test("directional light follows output-space axes and half distances without feedback between passes", () => {
  const axis = { angle: 0, halfLength: 18, strength: 2 };
  const render = (axes, alpha = 255, bloom = 0) => {
    const image = buffer(201, 201, [0, 0, 0, 0]);
    for (let y = 98; y <= 102; y++)
      for (let x = 98; x <= 102; x++)
        image.data.set([255, 255, 255, alpha], (y * 201 + x) * 4);
    gradePixels(image, { streaks: { axes }, bloom });
    return (x, y = 0) => {
      const at = ((100 + y) * 201 + 100 + x) * 4;
      return Array.from(image.data.slice(at, at + 4));
    };
  };
  const h = render([axis]);
  assert.ok(h(12)[3] > 15);
  assert.deepEqual(h(12), h(-12));
  assert.equal(h(0, 12)[3], 0);
  assert.ok(Math.abs(h(12)[3] / 2 - h(30)[3]) <= 1);
  assert.ok(Math.abs(h(12)[3] / 2 - render([axis], 128)(12)[3]) <= 1);
  const v = render([{ ...axis, angle: Math.PI / 2 }]);
  assert.deepEqual(v(0, 12), h(12));
  assert.equal(v(12)[3], 0);
  for (const [x, y] of [
    [12, 9],
    [12, 12],
    [9, 12],
    [-9, 12],
    [12, -9],
  ]) {
    const p = render([{ ...axis, angle: Math.atan2(y, x) }]);
    assert.ok(p(x, y)[3] > 10);
    assert.deepEqual(p(x, y), p(-x, -y));
    assert.equal(p(-y, x)[3], 0);
  }
  const cross = render([
    { ...axis, tint: [1, 0, 0] },
    { ...axis, angle: Math.PI / 2, tint: [0, 0, 1] },
  ]);
  assert.deepEqual(cross(12), [255, 0, 0, h(12)[3]]);
  assert.deepEqual(cross(0, 12), [0, 0, 255, h(12)[3]]);
  assert.equal(cross(12, 12)[3], 0);
  assert.ok(render([axis], 255, 1)(0, 8)[3] > 0);
});

test("small highlights cross sampling boundaries without snapping to the half-resolution grid", () => {
  const width = 165,
    height = 133;
  for (const angle of [0, 0.35, 0.69, Math.PI / 4, 1.1, Math.PI / 2, 2.44]) {
    const energy = [];
    for (let step = 0; step < 14; step++) {
      const point = buffer(width, height, [0, 0, 0, 0]);
      const x = 73 + step,
        y = 61 + step,
        offset = (y * width + x) * 4;
      point.data.fill(255, offset, offset + 4);
      gradePixels(point, {
        streaks: { axes: [{ angle, halfLength: 8, strength: 7 }] },
      });
      let sum = 0,
        mx = 0,
        my = 0;
      for (let i = 0; i < width * height; i++) {
        const alpha = point.data[i * 4 + 3];
        sum += alpha;
        mx += alpha * ((i % width) - x);
        my += alpha * (Math.floor(i / width) - y);
      }
      assert.ok(sum > 1000);
      assert.ok(Math.hypot(mx / sum, my / sum) < 0.4);
      energy.push(sum);
    }
    assert.ok(Math.max(...energy) / Math.min(...energy) < 1.04);
  }
});

test("streak controls reject invalid axes before writing pixels and preserve old lighting when disabled", () => {
  const axis = { angle: 0, halfLength: 11, strength: 2 };
  const input = buffer(13, 18, [242, 241, 240, 255]);
  const copy = structuredClone(input);
  for (const invalid of [
    null,
    {},
    { axes: [] },
    { axes: Array(5).fill(axis) },
    { axes: [axis], threshold: 1.01 },
    ...[
      null,
      { angle: NaN },
      { angle: Infinity },
      { halfLength: 0.2 },
      { halfLength: 8193 },
      { strength: -1 },
      { strength: 8.1 },
      { tint: [1, 1] },
      { tint: [1, null, 1] },
      { tint: [1, 1.1, 1] },
      { tint: [1, , -1] },
    ].map((change) => ({ axes: [change && { ...axis, ...change }] })),
  ])
    assert.throws(() => gradePixels(input, { streaks: invalid }), /streak/);
  assert.deepEqual(input, copy);
  const old = { bloom: 0.8, grain: 0.07, seed: "dark" };
  gradePixels(input, old);
  gradePixels(copy, { ...old, streaks: { axes: [{ ...axis, strength: 0 }] } });
  assert.deepEqual(input, copy);
  for (const [width, height] of [
    [1, 1],
    [7, 1],
    [1, 37],
    [50, 23],
    [33, 68],
  ]) {
    for (const color of [
      [255, 255, 255, 0],
      [12, 16, 8, 255],
      [0, 0, 255, 255],
    ]) {
      const dark = buffer(width, height, color),
        ref = structuredClone(dark);
      gradePixels(dark, {
        streaks: {
          axes: [axis, { angle: 0.567, halfLength: 8192, strength: 8 }],
        },
      });
      assert.deepEqual(dark, ref);
    }
  }
});

test("protected canvas regions emit and receive no directional light even on odd sizes with existing bloom", () => {
  const base = buffer(203, 97, [11, 19, 23, 255]);
  for (let y = 42; y <= 54; y++)
    for (let x = 54; x <= 64; x++)
      base.data.set([255, 251, 242, 255], (y * base.width + x) * 4);
  const regular = {
    bloom: 0.4,
    threshold: 0.16,
    exposure: -0.1,
    grain: 0.002,
    seed: "hold",
  };
  const left = { x: 0, y: 0, width: 85, height: 97 };
  const right = { x: 100, y: 12, width: 103, height: 68 };
  const axes = [{ angle: 0, halfLength: 40, strength: 3 }];
  const sample = (protect) => {
    const p = structuredClone(base);
    gradePixels(p, { ...regular, streaks: { axes, protect } });
    return p;
  };
  const old = structuredClone(base);
  gradePixels(old, regular);
  assert.deepEqual(sample([left]), old);
  const sharp = sample([right]),
    soft = sample([{ ...right, feather: 20 }]);
  const open = sample([]);
  assert.deepEqual(open, sample([{ ...left, x: -200 }]));
  const red = (p, x) => p.data[(48 * base.width + x) * 4];
  assert.equal(red(sharp, 99), red(open, 99));
  assert.ok(red(open, 99) > red(old, 99));
  assert.ok(red(sharp, 90) > red(soft, 90) && red(soft, 90) > red(old, 90));
  for (let y = 12; y < 80; y++) {
    const start = (y * base.width + 100) * 4,
      end = (y + 1) * base.width * 4;
    for (const p of [sharp, soft])
      assert.deepEqual(p.data.slice(start, end), old.data.slice(start, end));
  }
  const boxes = [
    { ...right, feather: 20 },
    { ...right, x: 108, feather: 18 },
  ];
  assert.deepEqual(sample(boxes), sample(boxes.toReversed()));
  for (const protect of [
    null,
    {},
    [null],
    [{ ...left, width: 0 }],
    [{ ...left, x: NaN }],
    [{ ...right, feather: -1 }],
    Array(9).fill(right),
  ])
    assert.throws(() => sample(protect), /streak|rectangle/);
});

test("multiscale light keeps clear and dark pixels clean, diffuses emissive details, and repeats seeded grain", () => {
  for (const [w, h] of [
    [1, 1],
    [9, 1],
    [1, 7],
    [7, 11],
    [192, 128],
  ]) {
    const dark = buffer(w, h, [15, 31, 23, 255]),
      copy = structuredClone(dark);
    gradePixels(dark, { bloom: 1 });
    assert.deepEqual(dark, copy);
    const transparent = buffer(w, h, [255, 255, 255, 0]),
      empty = structuredClone(transparent);
    gradePixels(transparent, { bloom: 1, threshold: 0 });
    assert.deepEqual(transparent, empty);
  }
  const input = buffer(155, 123, [0, 0, 0, 0]);
  for (let y = 56; y <= 65; y++)
    for (let x = 72; x <= 81; x++)
      input.data.set([255, 165, 12, 255], (y * input.width + x) * 4);
  const unchanged = structuredClone(input);
  gradePixels(input);
  assert.deepEqual(input, unchanged);
  gradePixels(input, { bloom: 1.2, levels: 5, threshold: 0.2 });
  const pixel = (x, y = 60) =>
    input.data.slice((y * input.width + x) * 4, (y * input.width + x) * 4 + 4);
  assert.equal(pixel(75)[3], 255);
  assert.ok(pixel(84)[3] > pixel(91)[3]);
  assert.ok(pixel(91)[3] > pixel(140)[3]);
  assert.ok(pixel(84)[0] > pixel(84)[1] && pixel(84)[1] > pixel(84)[2]);
  const monochrome = buffer(9, 9, [255, 16, 58, 255]);
  gradePixels(monochrome, { bloom: 0.8, saturation: 0, grain: 0.02 });
  assert.equal(monochrome.data[0], monochrome.data[1]);
  assert.equal(monochrome.data[0], monochrome.data[2]);
  const middle = buffer(9, 9, [128, 128, 128, 255]);
  gradePixels(middle, { exposure: 1, vignette: 1 });
  assert.ok(middle.data[4 * (4 * 9 + 4)] > 170);
  assert.ok(middle.data[0] < 110);
  const noisy = (seed) => {
    const v = buffer(17, 13, [90, 90, 90, 255]);
    gradePixels(v, { grain: 0.1, seed });
    return v;
  };
  assert.deepEqual(noisy("a"), noisy("a"));
  assert.notDeepEqual(noisy("a"), noisy("b"));
  assert.throws(() => gradePixels(input, { levels: 1.5 }), /integer/);
  assert.throws(() => gradePixels(input, { threshold: -1 }), /threshold/);
  assert.throws(() => gradePixels({ ...input, width: 8 }), /RGBA/);
});

function atVertex(mesh, i, j, nv) {
  const start = ((nv + 1) * i + j) * 8;
  return Array.from(mesh.vertices.slice(start, start + 8));
}
test("parametric patches expose winding, normals, UVs, stable polar seams and reject malformed input", () => {
  const plane = surface({
    uSegments: 2,
    vSegments: 1,
    point: (u, v) => [2 * u, 3 * v, 4],
  });
  assert.deepEqual(atVertex(plane, 1, 1, 1), [1, 3, 4, 0, 0, 1, 0.5, 1]);
  assert.deepEqual(
    Array.from(plane.indices),
    [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5],
  );
  for (const segments of [4, 5, 12, 37]) {
    const ball = sphere(0.71, segments);
    const n = Math.ceil(segments / 2);
    for (let i = 0; i <= segments; i++)
      for (let j = 0; j <= n; j++) {
        const vertex = atVertex(ball, i, j, n);
        const [x, y, z, a, b, c] = vertex;
        near(Math.hypot(x, y, z), 0.71, 1e-6);
        near(Math.hypot(a, b, c), 1, 1e-6);
        near(x * a + y * b + z * c, 0.71, 1e-6);
        if (i === segments)
          assert.deepEqual(
            vertex.slice(0, 6),
            atVertex(ball, 0, j, n).slice(0, 6),
          );
      }
  }
  const tip = surface({
    wrapU: true,
    uSegments: 16,
    vSegments: 5,
    point: (u, v) => [
      Math.cos(u * Math.PI * 2) * v,
      Math.sin(u * Math.PI * 2) * v,
      v,
    ],
  });
  assert.deepEqual(
    atVertex(tip, 16, 0, 5).slice(0, 6),
    atVertex(tip, 0, 0, 5).slice(0, 6),
  );
  assert.throws(() => surface({ point: () => [0, 2, 0] }), /Degenerate/);
  assert.throws(() => surface({ point: () => [0, Infinity, 0] }), /finite/);
  assert.throws(() => surface({ point: () => [1e75, 0, 0] }), /Float32/);
  assert.throws(
    () => surface({ point: (u, v) => [u, v, 0], normal: () => [0, 0, 0] }),
    /normal/,
  );
  assert.throws(
    () => surface({ uSegments: 1024, vSegments: 1024 }),
    /Too many/,
  );
  assert.throws(() => sphere(0), /radius/);
});
test("transported sweep sections rotate, stay orthogonal and close both UV seams under a full twist", () => {
  const line = (t) => [0, 0, 2 * t];
  const bars = sweep({
    path: line,
    segments: 4,
    sides: 8,
    up: [1, 0, 0],
    radius: 2,
    aspect: 0.25,
    twist: Math.PI / 2,
  });
  const pos = (i, j) => atVertex(bars, i, j, 8);
  near(pos(0, 0)[0], 2);
  near(pos(0, 2)[1], -0.5);
  near(pos(4, 0)[1], 2);
  near(pos(2, 4)[0], -Math.SQRT2, 1e-6);
  near(pos(4, 0)[2], 2);
  for (const axis of [(t) => [0, t, 0], (t) => [t, 0, 0], line]) {
    const wire = sweep({ path: axis, segments: 1, sides: 16 });
    for (let i = 0; i < wire.vertices.length; i += 8) {
      const [x, y, z, a, b, c] = wire.vertices.slice(i, i + 6);
      near(x * a + y * b + z * c, 0.1, 1e-6);
    }
  }
  const path = (t) => [
    Math.cos(t * 2 * Math.PI),
    Math.sin(t * 2 * Math.PI),
    0.3 * Math.sin(6 * Math.PI * t),
  ];
  const spec = {
    path,
    closed: true,
    segments: 160,
    sides: 30,
    twist: (t) => 2 * Math.PI * t,
    radius: (t) => 0.2 + 0.09 * Math.cos(6 * Math.PI * t),
    aspect: 0.33,
  };
  const mesh = sweep(spec);
  assert.equal(mesh.vertices.length, 4991 * 8);
  assert.equal(mesh.indices.length, 9600 * 3);
  assert.ok(mesh.indices.every((i) => i < 4991));
  for (let i = 0; i <= 160; i++) {
    for (let j = 0; j <= 30; j++) {
      const v = atVertex(mesh, i, j, 30);
      near(Math.hypot(...v.slice(3, 6)), 1, 1e-6);
      if (i === 160 || j === 30)
        assert.deepEqual(
          v.slice(0, 6),
          atVertex(mesh, i % 160, j % 30, 30).slice(0, 6),
        );
    }
  }
  assert.deepEqual(sweep(spec), mesh);
  assert.throws(() => sweep({ path: line, closed: true }), /coincide/);
  assert.throws(() => sweep({ ...spec, twist: 1 }), /matching/);
  assert.throws(() => sweep({ ...spec, radius: (t) => 1 + t }), /matching/);
  assert.throws(() => sweep({ path: line, up: [0, 0, 1] }), /nonparallel/);
  assert.throws(() => sweep({ path: () => [0, 0, 0] }), /distinct/);
  assert.throws(
    () => sweep({ path: (t) => [Math.abs(t - 0.5), 0, 0], segments: 4 }),
    /zero tangent/,
  );
  assert.throws(() => sweep({ path: line, aspect: 0 }), /positive/);
});

test("parametric tangents respect the normal, mirrored V, poles and exact wrap seams", () => {
  const plane = (sign) =>
    surface({
      point: (u, v) => [u, v * sign, u * 0.25],
      normal: () => [-0.25, 0, 1],
      uSegments: 3,
      vSegments: 2,
    });
  for (const sign of [-1, 1]) {
    const { vertices, tangents } = plane(sign);
    assert.equal(tangents.length, vertices.length / 2);
    for (let i = 0; i < tangents.length; i += 4) {
      const [x, y, z, w] = tangents.slice(i, i + 4);
      assert.equal(w, sign);
      assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
      assert.ok(Math.abs(z - x * 0.25) < 1e-6);
      assert.ok(x > 0);
    }
  }
  const closed = surface({
    point: (u, v) => [
      v * Math.cos(2 * Math.PI * u),
      v * Math.sin(2 * Math.PI * u),
      0,
    ],
    normal: () => [0, 0, 1],
    wrapU: true,
    uSegments: 16,
    vSegments: 8,
  });
  const row = 4 * 9;
  assert.deepEqual(closed.tangents.slice(0, row), closed.tangents.slice(-row));
  assert.deepEqual([...closed.tangents.slice(0, 4)], [0, 0, 0, 0]);
  assert.equal(closed.tangents[7], -1);
  const ball = sphere(2, 16);
  for (let k = 0; k < ball.tangents.length; k += 4) {
    const t = ball.tangents.subarray(k, k + 3);
    const n = ball.vertices.subarray(k * 2 + 3, k * 2 + 6);
    assert.ok(Math.abs(t.reduce((sum, v, i) => sum + v * n[i], 0)) < 1e-6);
  }
});
