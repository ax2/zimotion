import { place, placeAvoiding } from "../dist/packages/core/src/layout.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  polyline,
  samplePath,
  svgPaths,
  morphPaths,
} from "../dist/packages/core/src/paths.js";
import { ribbon } from "../dist/packages/core/src/geometry.js";
import { getSceneSdk } from "../dist/packages/application/src/v1.js";

const near = (a, b, d = 1e-8) => assert.ok(Math.abs(a - b) < d, `${a} != ${b}`);
function xy(p, x, y, tolerance) {
  near(p.x, x, tolerance);
  near(p.y, y, tolerance);
}
test("arc distance, bisectors, open clamping, reversed trims and immutable vertices", () => {
  const list = [
    [0, 0],
    [3, 0],
    [3, 0],
    [3, 4],
    [15, 4],
  ];
  const line = polyline(list);
  list[1][0] = 100;
  assert.equal(line.length, 19);
  assert.equal(line.vertices.length, 4);
  assert.throws(() => (line.vertices[1].x = 7));
  const corner = line.atLength(3);
  near(corner.angle, Math.PI / 4);
  const moving = line.atLength(2.5, 2);
  xy(moving, 2.5, 0);
  near(moving.angle, Math.atan2(0.5, 1.5));
  assert.throws(() => line.at(0.1, -1), /window/);
  near(corner.normal[0], -Math.SQRT1_2);
  xy(line.at(-1), 0, 0);
  xy(line.atLength(5), 3, 2);
  xy(line.at(42), 15, 4);
  assert.equal(line.atLength(7).angle, Math.PI / 4);
  assert.deepEqual(line.slice(8 / 19, 1 / 19), [
    [4, 4],
    [3, 4],
    [3, 0],
    [1, 0],
  ]);
  assert.deepEqual(line.slice(1, 1), [[15, 4]]);
  assert.deepEqual(line.slice(-100, 12), line.slice());
  const turn = polyline([
    [0, 0],
    [3, 0],
    [0, 0],
  ]);
  near(Math.abs(turn.atLength(3).angle), Math.PI);
  const curve = samplePath((u) => [u ** 3 * 50, 0], { segments: 11 });
  for (const t of [0.5, 1, 0.2, 0, 0.2, 0.9, 0.7]) xy(curve.at(t), 50 * t, 0);
});
test("closed path offsets cover either direction at a seam, including one complete circuit", () => {
  const loop = polyline(
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ],
    { closed: true },
  );
  assert.equal(loop.length, 8);
  assert.deepEqual(loop.at(0), loop.at(1));
  near(loop.at(0).angle, -Math.PI / 4);
  xy(loop.atLength(-1), 0, 1);
  assert.deepEqual(loop.slice(0.875, 1.125), [
    [0, 1],
    [0, 0],
    [1, 0],
  ]);
  assert.deepEqual(loop.slice(0.125, -0.125), [
    [1, 0],
    [0, 0],
    [0, 1],
  ]);
  assert.deepEqual(loop.slice(0.125, 1.125), [
    [1, 0],
    [2, 0],
    [2, 2],
    [0, 2],
    [0, 0],
    [1, 0],
  ]);
  assert.throws(() => loop.slice(1, -0.1), /lap/);
  assert.throws(() => loop.at(NaN), /finite/);
  assert.throws(() => loop.atLength(Infinity), /finite/);
  assert.throws(
    () =>
      polyline([
        [0, 0],
        [0, 0],
      ]),
    /distinct/,
  );
  assert.throws(
    () =>
      polyline([
        [0, 0],
        [1e11, 0],
      ]),
    /point/,
  );
  assert.throws(() => polyline([[0, 0], Array(2)]), /point/);
  assert.throws(
    () => samplePath((u) => [u, 0], { segments: 2, closed: true }),
    /segments/,
  );
  assert.throws(
    () => samplePath((u) => [u, 0], { segments: 65537 }),
    /segments/,
  );
});
test("SVG contours respect relative moves, shorthand, compact arc flags, exponents and explicit closing", () => {
  const [a, b, c] = svgPaths("m2e1.5 3-4 h-3z l 2 0 0 3 M0,0 H5V6 Z");
  assert.ok(a.closed && c.closed && !b.closed);
  near(a.length, 12);
  xy(a.at(0), 20, 0.5);
  xy(b.at(1), 22, 3.5);
  assert.equal(b.length, 5);
  near(c.length, 11 + Math.sqrt(61));
  const [circle] = svgPaths("M10 0 A10 10 0 01-10 0 a-1 -1 0 0120 0Z", {
    tolerance: 0.0002,
  });
  near(circle.length, 20 * Math.PI, 0.002);
  xy(circle.at(0.75), 0, -10, 0.001);
  const [rotated] = svgPaths("M0 0A10 20 90 0 1 40 0", { tolerance: 0.0002 });
  xy(rotated.at(0.5), 20, -10, 0.001);
  const degenerate = svgPaths("M1 2A5 6 0 0 1 1 2A0 5 20 0 1 4 6");
  near(degenerate[0].length, 5);
  assert.equal(svgPaths("M0 0M1 2L3 4 M4 4 Z").length, 1);
});
test("adaptive subdivision matches expanded curves and preserves collinear reversals", () => {
  function path(d) {
    return svgPaths(d, { tolerance: 0.002 })[0];
  }
  const compact = path("M0 0 c2 6 4 8 9 9 s3-2 7-5 q2 3 4 0t4 0");
  const full = path("M0 0 C2 6 4 8 9 9 C14 10 12 7 16 4 Q18 7 20 4 Q22 1 24 4");
  assert.deepEqual(compact.vertices, full.vertices);
  near(path("M0 0 C0 100 100 100 100 0").length, 200, 0.01);
  const bow = path("M0 0 C100 0 -100 0 0 0");
  near(bow.length, 200 / Math.sqrt(3), 0.02);
  near(
    path("M0 0Q5 10 10 0L20 0T30 0").length,
    path("M0 0Q5 10 10 0L20 0L30 0").length,
  );
  for (const d of [
    "",
    "L1 2",
    "M,2 3",
    "M4 5,",
    "M4 5L,1 2",
    "M0 0L1",
    "M0 0 L1,,2",
    "M0 0 Z 1 2",
    "M0 0A10 20 0 2 0 1 2",
    "M1e 1",
    "M0 0l1e999 3",
    "M0 0R0 0",
    "M0 0 M10 10Z",
    "<svg/>",
  ])
    assert.throws(() => path(d), /offset/);
  assert.throws(
    () => svgPaths("M1 0A1 1 0 1 0 0 1", { tolerance: 1e-14 }),
    /segments/,
  );
  assert.throws(() => svgPaths("M1 0L2 1", { tolerance: 0 }), /tolerance/);
  assert.throws(
    () => svgPaths("M0 0C0 1 1 1 1 0", { tolerance: 1e-23 }),
    /subdivision|segments/,
  );
});

test("morphs align closed winding and phase, preserve corners, and seek without history", () => {
  const [a, b] = svgPaths("M0 0 L4 0 4 4 0 4 Z M4 4 L4 0 0 0 0 4 Z");
  const morph = morphPaths(a, b);
  assert.equal(morph.phase, 0.5);
  assert.equal(morph.reverse, true);
  for (const t of [1, 0, 0.7, 0.2, 0.7, 1.5, -1])
    assert.deepEqual(morph.at(t).vertices, a.vertices);
  const start = polyline([
      [0, 0],
      [4, 0],
      [4, 12],
    ]),
    end = polyline([
      [8, 0],
      [8, 8],
      [16, 8],
    ]);
  const mix = morphPaths(start, end);
  assert.deepEqual(
    mix.at(1).vertices.filter((p) => p.x !== 8 || p.y !== 4),
    end.vertices,
  );
  assert.equal(mix.at(0.5).vertices.length, 4);
  xy(mix.at(0.5).at(1), 10, 10);
  xy(morphPaths(start, end, { reverse: true }).at(1).at(0), 16, 8);
  assert.throws(() => morphPaths(start, a), /topology/);
  assert.throws(() => morphPaths(start, end, { phase: 0.5 }), /Phase/);
  assert.throws(() => morphPaths(a, b, { samples: 2 }), /samples/);
  assert.throws(() => morph.at(Infinity), /finite/);

  const edge = polyline([
    [0, 0],
    [1, 0],
  ]);
  assert.throws(
    () => morphPaths(edge, edge, { reverse: true }).at(0.5),
    /distinct/,
  );
});
test("ribbon cross sections honor bank, camber, elevation, winding and seam invariants", () => {
  const path = polyline([
    [0, 0],
    [2, 0],
  ]);
  const sheet = ribbon({
    path,
    width: 2,
    camber: 0.4,
    elevation: (u) => u,
    segments: 8,
    across: 4,
  });
  const row = (i, j) =>
    sheet.vertices.slice((i * 5 + j) * 8, (i * 5 + j + 1) * 8);
  near(row(0, 0)[1], -1);
  near(row(8, 4)[2], 1);
  near(row(4, 2)[2], 0.5 + 0.4 / Math.hypot(1, 0.5), 1e-6);
  near(row(4, 2)[0], 1 - 0.2 / Math.hypot(1, 0.5), 1e-6);
  near(Math.hypot(...row(4, 2).slice(3, 6)), 1, 1e-6);
  const vertical = ribbon({
    path,
    roll: Math.PI / 2,
    width: 2,
    from: 1,
    to: 0.25,
    segments: 2,
    across: 2,
  });
  near(vertical.vertices[0], 2);
  near(vertical.vertices[2], -1);
  const circle = samplePath(
    (u) => [Math.cos(2 * Math.PI * u), Math.sin(2 * Math.PI * u)],
    { closed: true, segments: 64 },
  );
  const loop = ribbon({
    path: circle,
    width: (u) => 0.2 + 0.05 * Math.cos(6 * Math.PI * u),
    roll: (u) => 4 * Math.PI * u,
    segments: 64,
    across: 4,
  });
  for (let j = 0; j < 5; j++)
    assert.deepEqual(
      loop.vertices.slice(j * 8, j * 8 + 6),
      loop.vertices.slice((320 + j) * 8, (320 + j) * 8 + 6),
    );
  assert.throws(() => ribbon({ path, width: 0 }), /width/);
  assert.throws(() => ribbon({ path, from: -0.2 }), /interval/);
  assert.throws(() => ribbon({ path: circle, roll: (u) => u }), /matching/);
  assert.throws(
    () => ribbon({ path: circle, elevation: (u) => u }),
    /matching/,
  );
  assert.throws(
    () => ribbon({ path, segments: 5000, across: 5000 }),
    /vertices/,
  );
  const sdk = getSceneSdk(["canvas", "geometry"]).modules;
  assert.match(sdk.find((x) => x.name === "paths").declaration, /morphPaths/);
  assert.ok(!sdk.some((x) => x.name === "svg-path"));
});

test("subject placement maximizes the remaining area and never overlaps a reserved box", () => {
  const box = { x: 0, y: 0, width: 320, height: 160 };
  const title = { x: 12, y: 66, width: 120, height: 60 };
  assert.deepEqual(placeAvoiding(120, 120, box, [null, title], { gap: 8 }), {
    x: 140,
    y: 0,
    width: 160,
    height: 160,
  });
  const top = { x: 0, y: 0, width: 320, height: 46 };
  const bottom = { x: 110, y: 120, width: 120, height: 24 };
  assert.deepEqual(placeAvoiding(1, 1, box, [bottom, top], { gap: 6 }), {
    x: 0,
    y: 52,
    width: 104,
    height: 104,
  });
  assert.deepEqual(
    placeAvoiding(1, 1, box, [top, bottom], { gap: 6, alignX: 1 }),
    { x: 0, y: 52, width: 104, height: 104 },
  );
  assert.deepEqual(
    placeAvoiding(1, 1, box, [top, { ...bottom, width: 100 }], {
      gap: 6,
      alignX: 1,
    }),
    { x: 216, y: 52, width: 104, height: 104 },
  );
  assert.deepEqual(placeAvoiding(1, 1, box, [null]), place(1, 1, box));
  assert.throws(() => placeAvoiding(1, 1, box, [box]), /No space/);
  assert.throws(() => placeAvoiding(1, 1, box, [title], { gap: -1 }), /gap/);
  assert.throws(() => placeAvoiding(1, 1, box, Array(65).fill(null)), /64/);
  // Small exhaustive searches provide an independent optimum for integer squares.
  const available = { x: -2, y: 2, width: 12, height: 10 };
  for (let seed = 0; seed < 40; seed++) {
    const zones = Array.from({ length: 5 }, (_, i) => ({
      x: ((seed * 3 + 7 * i) % 15) - 4,
      y: ((seed + 3 * i * i) % 11) + 1,
      width: 1 + ((seed + 2 * i) % 4),
      height: 1 + ((seed + i) % 3),
    }));
    const clear = (x, y, s) =>
      zones.every(
        (r) =>
          x >= r.x + r.width ||
          y >= r.y + r.height ||
          x + s <= r.x ||
          y + s <= r.y,
      );
    let max = 0;
    for (let x = -2; x < 10; x++)
      for (let y = 2; y < 12; y++)
        for (let s = 1; s <= Math.min(10 - x, 12 - y); s++)
          if (clear(x, y, s)) max = Math.max(max, s);
    const actual = placeAvoiding(1, 1, available, zones);
    assert.equal(actual.width, max);
    assert.ok(clear(actual.x, actual.y, actual.width));
    assert.deepEqual(placeAvoiding(1, 1, available, zones.reverse()), actual);
  }
});
