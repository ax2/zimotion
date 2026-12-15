import type { FrameCaption, FrameCaptions } from "./clock.js";
import { assertFrameCount } from "./clock.js";
import { integer, objectWithKeys } from "./validation.js";

export interface CaptionWord {
  readonly startFrame: number;
  readonly text: string;
}

export interface CaptionCue {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly text: string;
  readonly words?: readonly CaptionWord[];
}

export interface CaptionTrack {
  readonly id: string;
  readonly language?: string;
  readonly mode: "overlay" | "scene";
  readonly cues: readonly CaptionCue[];
}

function captionText(value: unknown, path: string) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    [...value].length > 4096 ||
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cs}]/u.test(value) ||
    value.split("\n").some((line) => !line.trim())
  )
    throw new TypeError(
      path +
        " must contain 1–4096 characters of plain text, without empty lines",
    );
  return value;
}

function parseWords(
  value: unknown,
  text: string,
  start: number,
  end: number,
  path: string,
) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 512)
    throw new RangeError(path + " must have 2–512 timed parts");
  const boundaries = new Set(
    Array.from(
      new Intl.Segmenter("und", { granularity: "grapheme" }).segment(text),
      (part) => part.index,
    ),
  );
  let copy = "",
    previous = start - 1;
  const parts = Array.from(value, (word, i) => {
    const at = path + "[" + i + "]";
    const part = objectWithKeys(word, at, ["startFrame", "text"]);
    const startFrame = integer(part.startFrame, at + ".startFrame", 0);
    if (
      (i === 0 && startFrame !== start) ||
      startFrame <= previous ||
      startFrame >= end
    )
      throw new RangeError(
        at +
          " must start at the cue's first frame or a later distinct frame inside it",
      );
    if (
      !boundaries.has(copy.length) ||
      typeof part.text !== "string" ||
      !part.text.trim() ||
      !text.startsWith(part.text, copy.length)
    )
      throw new TypeError(
        at + " must align with a full grapheme and the cue text",
      );
    previous = startFrame;
    copy += part.text;
    return Object.freeze({ startFrame, text: part.text });
  });
  if (copy !== text)
    throw new TypeError(
      path + " must reproduce the entire cue text, including spaces",
    );
  return Object.freeze(parts);
}

export function parseCaptionTracks(
  value: unknown,
  durationFrames: number,
): readonly CaptionTrack[] {
  assertFrameCount(durationFrames, "durationFrames", 1);
  if (!Array.isArray(value) || value.length < 1 || value.length > 16)
    throw new RangeError("Expected 1–16 caption tracks");
  const ids = new Set<string>();
  return Object.freeze(
    Array.from(value, (item, i): CaptionTrack => {
      const path = "captions[" + i + "]";
      const { id, language, mode, cues } = objectWithKeys(
        item,
        path,
        ["id", "mode", "cues"],
        ["language"],
      );
      if (
        typeof id !== "string" ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u.test(id) ||
        ids.has(id)
      )
        throw new TypeError(path + " must have a unique portable id");
      ids.add(id);
      if (
        Object.hasOwn(item, "language") &&
        (typeof language !== "string" ||
          !language ||
          language.length > 64 ||
          Intl.getCanonicalLocales(language).length !== 1)
      )
        throw new TypeError(path + ".language must be a locale tag");
      if (mode !== "overlay" && mode !== "scene")
        throw new TypeError(path + ".mode must be overlay or scene");
      if (!Array.isArray(cues) || !cues.length || cues.length > 10000)
        throw new RangeError(path + " must have 1–10000 cues");
      let next = 0;
      const result = Array.from(cues, (cue, j) => {
        const at = path + ".cues[" + j + "]";
        const record = objectWithKeys(
          cue,
          at,
          ["startFrame", "endFrame", "text"],
          ["words"],
        );
        const startFrame = integer(record.startFrame, at + ".startFrame", 0);
        const endFrame = integer(record.endFrame, at + ".endFrame");
        if (
          startFrame < next ||
          startFrame >= endFrame ||
          endFrame > durationFrames
        )
          throw new RangeError(
            at +
              " must occupy a distinct ordered interval in [0, " +
              durationFrames +
              ")",
          );
        next = endFrame;
        const text = captionText(record.text, at + ".text");
        const words = Object.hasOwn(record, "words")
          ? parseWords(record.words, text, startFrame, endFrame, at + ".words")
          : undefined;
        return Object.freeze({
          startFrame,
          endFrame,
          text,
          ...(words && { words }),
        });
      });
      return Object.freeze({
        id,
        mode,
        ...(typeof language === "string" && { language }),
        cues: Object.freeze(result),
      });
    }),
  );
}

function locate(
  items: readonly { readonly startFrame: number }[],
  frame: number,
) {
  let from = 0,
    to = items.length;
  while (from < to) {
    const mid = Math.floor((from + to) / 2);
    if (items[mid]!.startFrame <= frame) from = mid + 1;
    else to = mid;
  }
  return from - 1;
}

function activeWord(cue: CaptionCue, frame: number) {
  const parts = cue.words;
  if (!parts) return;
  const index = locate(parts, frame);
  const part = parts[index]!;
  const before = parts
    .slice(0, index)
    .map((item) => item.text)
    .join("");
  return Object.freeze({
    index,
    text: part.text,
    before,
    after: cue.text.slice(before.length + part.text.length),
    frame: frame - part.startFrame,
    durationFrames:
      (parts[index + 1]?.startFrame ?? cue.endFrame) - part.startFrame,
  });
}

/** Tracks validated by parseProject or parseCaptionTracks. Times are global,
 * including across shot changes, nested groups, and reused source scenes. */
export function captionsAt(
  tracks: readonly CaptionTrack[],
  globalFrame: number,
): FrameCaptions {
  assertFrameCount(globalFrame, "globalFrame");
  const cues: FrameCaption[] = [];
  for (const track of tracks) {
    const index = locate(track.cues, globalFrame);
    const cue = track.cues[index];
    if (!cue || globalFrame >= cue.endFrame) continue;
    const word = activeWord(cue, globalFrame);
    cues.push(
      Object.freeze({
        track: track.id,
        mode: track.mode,
        index,
        ...(track.language && { language: track.language }),
        frame: globalFrame - cue.startFrame,
        durationFrames: cue.endFrame - cue.startFrame,
        text: cue.text,
        ...(word && { word }),
      }),
    );
  }
  return Object.freeze({ globalFrame, cues: Object.freeze(cues) });
}
