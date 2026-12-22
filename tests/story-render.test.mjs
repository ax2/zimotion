import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import {
  directStory,
  narrateStory,
  exportCaptions,
  readProgramSource,
  produceProject,
  checkVisualQuality,
  prepareVisualEvidence,
  critiqueProject,
  reviewProject,
  mixProject,
  snapshotProject,
} from "../dist/packages/application/src/v1.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { request, story, script, speech } from "./story-fixture.mjs";

// A hand-written test proposal uses actual audio and caption boundaries.
const proposal = `import {defineCanvas,paintCaptions} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{view:{width,height},output,captions,audio})=>{
  const image=output?.kind==="image";
  c.fillStyle=image?"#1399fb":captions?.cues[0]?.index?"#bf372d":"#224455";
  c.fillRect(0,0,width,height);
  c.fillStyle="#ffe0ab";
  c.fillRect(20,40,width*(audio?.rms??0),30);
  if(!image) paintCaptions(c,captions?.cues??[]);
});`;
test(
  "a reviewed narrative project independently exports timed text, two stills, a seekable film and measured audio",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-narrate-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const browser = browserOptions();
    const options = {
      width: 320,
      height: 180,
      fps: { numerator: 30000, denominator: 1001 },
    };
    const session = await directStory(
      request,
      join(root, "session"),
      {
        writer: {
          async generateScript() {
            return script;
          },
        },
        production: {
          speech,
          artist: {
            async generateFiles({ input }) {
              assert.equal(input.story.segments[0].endFrame, 4);
              return { files: [{ path: input.files[0].path, text: proposal }] };
            },
          },
        },
      },
      options,
    );
    const draft = session.draft.directory;
    const checked = await readProgramSource(draft, session.timed.file);
    assert.equal(checked.text, proposal);
    assert.equal(checked.project.durationFrames, 10);
    await rename(session.timed.directory, join(root, "archived"));
    const subtitles = await exportCaptions(draft, join(root, "captions.srt"), {
      id: "speech",
    });
    assert.match(
      await readFile(subtitles.path, "utf8"),
      /00:00:00,133 --> 00:00:00,334/,
    );
    const voice = await mixProject(draft, join(root, "voice.wav"));
    const quality = await checkVisualQuality(
      draft,
      join(root, "qa"),
      [],
      browser,
      { variant: "film", start: 0, end: 10, verifySeek: true, audio: true },
    );
    assert.equal(quality.seek.matched, true);
    assert.equal(quality.frames.length, 10);
    const scope = {
      frames: [2, 5],
      instruction: "Change the first shot only.",
    };
    const packet = await prepareVisualEvidence(
      draft,
      quality.report,
      join(root, "selected.png"),
      scope,
    );
    const changed = proposal.replace("#224455", "#335577");
    const edit = await critiqueProject(
      draft,
      quality.report,
      join(root, "notes.json"),
      {
        ...scope,
        evidenceSha256: packet.evidenceSha256,
        revision: {
          story,
          files: [session.timed.file],
          destination: join(root, "second"),
          provider: {
            async generateFiles({ input }) {
              assert.equal(input.story.segments[0].endFrame, 4);
              assert.equal(input.review.entries[0].shot, "lift");
              assert.equal(input.review.entries[1].decision, "intentional");
              return { files: [{ path: session.timed.file, text: changed }] };
            },
          },
        },
      },
      {
        async inspect(request, image) {
          assert.deepEqual(request, packet.request);
          assert.deepEqual(image, await readFile(packet.sheet));
          return {
            entries: [
              {
                frame: 2,
                decision: "revise",
                text: "Lift shadow color for better separation.",
              },
              {
                frame: 5,
                decision: "intentional",
                text: "Keep this background.",
              },
            ],
          };
        },
      },
    );
    assert.deepEqual(edit.revise, [2]);
    const revised = await readProgramSource(
      edit.draft.directory,
      session.timed.file,
    );
    assert.equal(revised.text, changed);
    const review = await reviewProject(
      draft,
      edit.draft.directory,
      join(root, "compare"),
      "lift",
      [],
      browser,
      {
        variant: "film",
        start: 0,
        end: 10,
        audio: true,
        baseSha256: packet.baseSha256,
        revisionSha256: revised.baseSha256,
      },
    );
    assert.equal(review.verdict, "target_only");
    assert.deepEqual(review.targetFrames, [0, 1, 2, 3]);
    assert.equal(review.audio.verdict, "unchanged");
    const receipt = await produceProject(draft, join(root, "publish"), {
      render: true,
      wait: true,
      workers: 2,
      browser,
      baseSha256: checked.baseSha256,
    });
    const [film, wide, square] = receipt.outputs;
    assert.equal(film.job.phase, "succeeded");
    const stream = film.job.output.stream;
    assert.equal(stream.nb_read_frames, 10);
    assert.equal(stream.audio.pcmSha256, voice.pcmSha256);
    assert.equal(stream.audio.codec_name, "aac");
    for (const [output, width, height] of [
      [wide, 1880, 800],
      [square, 1080, 1080],
    ]) {
      const png = PNG.sync.read(await readFile(output.path));
      assert.deepEqual([png.width, png.height], [width, height]);
      assert.deepEqual([...png.data.slice(0, 3)], [19, 153, 251]);
      assert.deepEqual(
        [
          ...png.data.slice(
            (width * Math.floor(height * 0.85) + Math.floor(width / 2)) * 4,
            (width * Math.floor(height * 0.85) + Math.floor(width / 2)) * 4 + 3,
          ),
        ],
        [19, 153, 251],
      );
    }
    for (const frame of [9, 3, 4, 0]) {
      const rendered = await readFile(
        join(film.job.output.frames, String(frame).padStart(6, "0") + ".png"),
      );
      const snapshot = await snapshotProject(
        draft,
        join(root, frame + ".png"),
        frame,
        browser,
        { variant: "film" },
      );
      assert.deepEqual(await readFile(snapshot.path), rendered);
      assert.equal(PNG.sync.read(rendered).data[0], frame < 4 ? 34 : 191);
    }
    const page = await narrateStory(story, join(root, "html"), speech, {
      ...options,
      template: "page",
    });
    const pageCheck = await checkVisualQuality(
      page.directory,
      join(root, "check-html"),
      [],
      browser,
      { variant: "film", start: 3, end: 5, verifySeek: true },
    );
    assert.equal(pageCheck.seek.matched, true);
    const { samples } = JSON.parse(await readFile(pageCheck.report, "utf8"));
    assert.notEqual(
      samples[0].metrics.rgbaSha256,
      samples[1].metrics.rgbaSha256,
    );
  },
);
