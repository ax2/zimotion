import { ease, orange, shot, soft, white } from "./stage.js";
import type { Point } from "./stage.js";

const layers = [
  { name: "工程快照", face: "#232d50", side: "#151e36", edge: "#8798ea" },
  { name: "场景求值", face: "#304476", side: "#202d51", edge: "#b0bdff" },
  { name: "PNG 帧", face: "#ad5337", side: "#74351f", edge: "#ffbb91" },
];

export default shot(
  270,
  ({ ctx, artX, artY, portrait, headline, trail, text, dot }, frame) => {
    const x = artX - (portrait ? 56 : 49);
    const y = artY + 100;
    const iso = (u: number, v: number, z: number): Point => [
      x + (u - v) * 0.86,
      y + (u + v) * 0.4 - z,
    ];
    const polygon = (points: readonly Point[], fill: string, edge: string) => {
      ctx.beginPath();
      ctx.moveTo(...points[0]!);
      points.slice(1).forEach((p) => ctx.lineTo(...p));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };
    for (const [i, layer] of layers.entries()) {
      const z = i * (27 + 72 * ease(frame, 10, 87));
      const a = iso(-125, -125, z),
        b = iso(125, -125, z),
        c = iso(125, 125, z),
        d = iso(-125, 125, z);
      polygon(
        [b, c, iso(125, 125, z - 17), iso(125, -125, z - 17)],
        layer.side,
        layer.edge,
      );
      polygon(
        [c, d, iso(-125, 125, z - 17), iso(125, 125, z - 17)],
        layer.side,
        layer.edge,
      );
      polygon([a, b, c, d], layer.face, layer.edge);

      for (const offset of [-96, -64, -32, 0, 32, 64, 96]) {
        trail([iso(offset, -105, z), iso(offset, 105, z)], layer.edge);
        trail([iso(-105, offset, z), iso(105, offset, z)], layer.edge);
        trail(
          [iso(offset, 125, z - 2), iso(offset, 143, z - 2)],
          layer.edge,
          2,
        );
      }
      polygon(
        [iso(-49, -49, z), iso(49, -49, z), iso(49, 49, z), iso(-49, 49, z)],
        layer.side,
        white,
      );
      const anchor = iso(122, -119, z);
      const labelX = portrait ? 665 : 1224;
      const labelY = anchor[1] - 14;
      ctx.globalAlpha = ease(frame, 42 + i * 10, 29);
      trail([anchor, [anchor[0] + 20, labelY], [labelX, labelY]], layer.edge);
      dot(...anchor, 5, i === 2 ? orange : white);
      text(layer.name, labelX, labelY - 11, 21, soft, 600, "right", 140);
      ctx.globalAlpha = 1;
    }
    headline(
      "目录工程",
      ["素材、场景、", "画面分开。"],
      "改一个镜头，看得到改动落在哪一帧。",
      frame,
    );
  },
);
