import { blue, orange, shot } from "./stage.js";
import type { Point } from "./stage.js";

const TAU = Math.PI * 2;
const connections = [
  [
    [0.6, 0.15],
    [-0.08, 1.8],
  ],
  [
    [0.6, 0.15],
    [0.46, -1.22],
  ],
  [
    [0.46, -1.22],
    [-0.42, -0.83],
  ],
  [
    [-0.08, 1.8],
    [0.3, 2.64],
  ],
  [
    [-0.42, -0.83],
    [-0.29, 0.96],
  ],
] as const;

export default shot(
  120,
  ({ ctx, headline, artX, artY, portrait, dot, trail }, frame) => {
    const r = portrait ? 256 : 230;
    const rotation = 0.44 + frame * 0.013;
    const tilt = 0.24;
    const project = (latitude: number, longitude: number) => {
      const x = Math.cos(latitude) * Math.sin(longitude + rotation);
      const y = Math.sin(latitude),
        z = Math.cos(latitude) * Math.cos(longitude + rotation);
      return {
        point: [
          artX + r * x,
          artY - r * (y * Math.cos(tilt) - z * Math.sin(tilt)),
        ] as Point,
        visible: y * Math.sin(tilt) + z * Math.cos(tilt) >= 0,
      };
    };
    function path(
      at: (t: number) => readonly [number, number],
      color: string,
      steps: number,
      width: number,
    ) {
      let segment: Point[] = [];
      for (let i = 0; i <= steps; i++) {
        const point = project(...at(i / steps));
        if (point.visible) segment.push(point.point);
        else if (segment.length) {
          trail(segment, color, width);
          segment = [];
        }
      }
      trail(segment, color, width);
    }

    const light = ctx.createRadialGradient(
      artX - r * 0.42,
      artY - r * 0.48,
      0,
      artX,
      artY,
      r,
    );
    light.addColorStop(0, "#253c72");
    light.addColorStop(1, "#10192e");
    ctx.beginPath();
    ctx.arc(artX, artY, r, 0, TAU);
    ctx.fillStyle = light;
    ctx.fill();
    ctx.strokeStyle = blue;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    for (let i = -4; i <= 4; i++)
      path((t) => [(i * Math.PI) / 10, t * TAU - Math.PI], "#4c6294", 120, 1);
    for (let i = 0; i < 16; i++)
      path((t) => [(t - 0.5) * Math.PI, (i * TAU) / 16], "#4c6294", 88, 1);
    connections.forEach(([from, to], i) => {
      const route = (t: number) =>
        [
          from[0] + (to[0] - from[0]) * t + 0.19 * Math.sin(Math.PI * t),
          from[1] + (to[1] - from[1]) * t,
        ] as const;
      path(route, "#ed986b", 64, 2);
      const marker = project(...route(((frame + i * 17) % 82) / 82));
      if (marker.visible) {
        dot(...marker.point, 9, "#865542");
        dot(...marker.point, 4, "#ffd4ae");
      }
      for (const endpoint of [from, to]) {
        const node = project(endpoint[0], endpoint[1]);
        if (node.visible) dot(...node.point, 3.3, orange);
      }
    });
    headline(
      "帧时钟",
      ["转到哪一帧，", "就画哪一帧。"],
      "任意定位，也能回到同一个画面。",
      frame,
    );
  },
);
