import { waveHeader } from "../dist/packages/browser/src/audio.js";

export const request = {
  source: "Private reference. The loom has 12 pedals. Two threads cross.",
  instruction:
    "Make a narrated explanation for young textile designers with a sculptural art direction.",
  keep: ["12 pedals"],
};
export const script = {
  title: "Twist",
  language: "en-US",
  direction: "Use the movement of a single golden thread to explain a loom.",
  segments: [
    {
      id: "lift",
      quote: "The loom has 12 pedals.",
      narration: "12 pedals.",
      visual: "One stripe rises for each pedal.",
    },
    {
      id: "weave",
      quote: "Two threads cross.",
      narration: "Two threads cross.",
      visual: "Cool shadow under a warm fold.",
    },
  ],
};
export const story = { schemaVersion: 1, request, script };
export function wave(samples, level = 4600) {
  const data = Buffer.alloc(samples * 4);
  for (let i = 0; i < samples; i++) {
    data.writeInt16LE(level, i * 4);
    data.writeInt16LE(-level, i * 4 + 2);
  }
  return Buffer.concat([waveHeader(samples), data]);
}
export const speech = {
  source: "Synthetic test signal",
  license: "MIT",
  async speak({ index }) {
    return wave(6600 + index * 2100, index ? 1500 : 2900);
  },
};
