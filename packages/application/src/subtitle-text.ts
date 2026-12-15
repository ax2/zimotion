import type {
  CaptionCue,
  CaptionTrack,
  CaptionWord,
} from "../../core/src/captions.js";
import type { Fps } from "../../core/src/clock.js";

export type SubtitleFormat = "srt" | "vtt";

// Quantize an absolute boundary once. Never sum rounded durations.
function round(a: bigint, b: bigint) {
  return (a + b / 2n) / b;
}
function toFrame(ms: bigint, fps: Fps) {
  const frame = round(
    ms * BigInt(fps.numerator),
    1000n * BigInt(fps.denominator),
  );
  if (frame > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError("Subtitle exceeds frame precision");
  return Number(frame);
}
function readTime(time: string, format: SubtitleFormat, fps: Fps) {
  const parts =
    format === "vtt"
      ? /^(?:(\d{2,16}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/u.exec(time)
      : /^(\d{2,16}):([0-5]\d):([0-5]\d),(\d{3})$/u.exec(time);
  if (!parts)
    throw new TypeError(
      "Invalid " + format + " timestamp " + time.slice(0, 60),
    );
  const ms =
    BigInt(parts[1] ?? "0") * 3600000n +
    BigInt(parts[2]!) * 60000n +
    BigInt(parts[3]!) * 1000n +
    BigInt(parts[4]!);
  return toFrame(ms, fps);
}
function timeText(frame: number, format: SubtitleFormat, fps: Fps) {
  const ms = round(
    BigInt(frame) * 1000n * BigInt(fps.denominator),
    BigInt(fps.numerator),
  );
  if (toFrame(ms, fps) !== frame)
    throw new RangeError(
      "Millisecond timestamps cannot represent frame " + frame,
    );
  const two = (n: bigint) => String(n).padStart(2, "0");
  const hours = two(ms / 3600000n);
  if (hours.length > 16)
    throw new RangeError("Subtitle exceeds the supported timestamp range");
  return (
    hours +
    ":" +
    two((ms / 60000n) % 60n) +
    ":" +
    two((ms / 1000n) % 60n) +
    (format === "srt" ? "," : ".") +
    String(ms % 1000n).padStart(3, "0")
  );
}

const entities = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&lrm;", "\u200e"],
  ["&rlm;", "\u200f"],
  ["&nbsp;", "\u00a0"],
]);
function plain(text: string) {
  if (text.includes("<") || text.includes("-->"))
    throw new TypeError("Use plain WebVTT without styling or voice tags");
  return text.replace(/&(?:[A-Za-z0-9#]+;)?/gu, (entity) => {
    const decoded = entities.get(entity);
    if (decoded === undefined)
      throw new TypeError(
        "Unsupported WebVTT escape. Use &amp; for a literal ampersand.",
      );
    return decoded;
  });
}
function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function subRipText(text: string) {
  if (/<\/?[A-Za-z][^>\n]*>|\{\\[^}]*\}|-->/u.test(text))
    throw new TypeError(
      "Use plain SubRip text without tags, positioning commands or timing lines",
    );
  return text;
}

function vttCue(
  startFrame: number,
  endFrame: number,
  copy: string,
  fps: Fps,
): CaptionCue {
  const words: CaptionWord[] = [];
  let position = 0,
    at = startFrame;
  for (const marker of copy.matchAll(/<([\d:.]+)>/gu)) {
    if (words.length >= 511) throw new RangeError("Too many timed parts");
    words.push({
      startFrame: at,
      text: plain(copy.slice(position, marker.index)),
    });
    position = marker.index + marker[0].length;
    at = readTime(marker[1]!, "vtt", fps);
  }
  const rest = plain(copy.slice(position));
  if (!words.length) return { startFrame, endFrame, text: rest };
  words.push({ startFrame: at, text: rest });
  return {
    startFrame,
    endFrame,
    text: words.map((item) => item.text).join(""),
    words,
  };
}

export function parseSubtitleText(
  text: string,
  format: SubtitleFormat,
  fps: Fps,
): CaptionCue[] {
  const normalized = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  let last = normalized.length;
  while (last && normalized[last - 1] === "\n") last--;
  const source = normalized.slice(0, last);
  if (!source) throw new TypeError("Expected subtitle cues");
  const blocks = source.split(/\n(?:[ \t]*\n)+/u);
  if (format === "vtt") {
    const header = blocks.shift();
    if (
      !header ||
      !/^WEBVTT(?:[ \t][^\n]*)?$/u.test(header) ||
      header.includes("-->")
    )
      throw new TypeError("Expected a WEBVTT header and a blank line");
  }
  const cues: CaptionCue[] = [];
  for (const [index, block] of blocks.entries()) {
    if (
      format === "vtt" &&
      /^NOTE(?:$|[ \t\n])/u.test(block) &&
      !block.includes("-->")
    )
      continue;
    try {
      if (block.length > 65536)
        throw new RangeError("Cue exceeds 65536 source characters");
      const lines = block.split("\n");
      if (format === "srt") {
        if (!/^\d+$/u.test(lines.shift()?.trim() ?? ""))
          throw new TypeError("Expected a numeric SubRip cue identifier");
      } else if (!lines[0]!.includes("-->")) {
        const label = lines.shift()!;
        if (!label.trim() || /^(STYLE|REGION)\s*$/u.test(label))
          throw new TypeError("Only plain WebVTT cues are supported");
      }
      const times = /^(\S+)[ \t]+-->[ \t]+(\S+)$/u.exec(
        lines.shift()?.trim() ?? "",
      );
      if (!times || !lines.length)
        throw new TypeError(
          "Expected two timestamps, no positioning settings, then plain text",
        );
      const startFrame = readTime(times[1]!, format, fps),
        endFrame = readTime(times[2]!, format, fps);
      if (endFrame <= startFrame || startFrame < (cues.at(-1)?.endFrame ?? 0))
        throw new RangeError(
          "Cue overlaps or is shorter than one frame after quantization",
        );
      const copy = lines.join("\n");
      if (format === "srt" && copy.length > 8192)
        throw new RangeError("Cue exceeds the supported length");
      cues.push(
        format === "vtt"
          ? vttCue(startFrame, endFrame, copy, fps)
          : { startFrame, endFrame, text: subRipText(copy) },
      );
      if (cues.length > 10000)
        throw new RangeError("Subtitle file exceeds 10000 cues");
    } catch (error) {
      throw new TypeError(
        "Subtitle block " + (index + 1) + ": " + String(error),
        { cause: error },
      );
    }
  }
  return cues;
}

export function serializeSubtitleText(
  track: CaptionTrack,
  format: SubtitleFormat,
  fps: Fps,
) {
  const time = (frame: number) => timeText(frame, format, fps);
  const blocks = track.cues.map((cue, i) => {
    const body =
      format === "srt"
        ? subRipText(cue.text)
        : cue.words
          ? cue.words
              .map(
                (word, j) =>
                  (j === 0 ? "" : "<" + time(word.startFrame) + ">") +
                  escape(word.text),
              )
              .join("")
          : escape(cue.text);
    return (
      (format === "srt" ? String(i + 1) + "\n" : "") +
      time(cue.startFrame) +
      " --> " +
      time(cue.endFrame) +
      "\n" +
      body
    );
  });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + blocks.join("\n\n") + "\n";
}
