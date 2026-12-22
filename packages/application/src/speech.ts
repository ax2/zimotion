import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { assertAuthoringActive, AuthoringError } from "./diagnostics.js";
import { convertAudio, readAssetFile } from "./import-asset.js";
import { readWave } from "../../core/src/pcm.js";
import { audioSampleRate } from "../../core/src/audio.js";
import { waveHeader } from "../../browser/src/audio.js";

export interface SpeechRequest {
  readonly id: string;
  readonly index: number;
  readonly language: string;
  readonly text: string;
}
export interface SpeechProvider {
  readonly source: string;
  readonly license: string;
  readonly clips?: number;
  speak(request: SpeechRequest, signal?: AbortSignal): Promise<Uint8Array>;
}

export function createRecordingProvider(
  paths: readonly string[],
  source: string,
  license: string,
): SpeechProvider {
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.some((p) => typeof p !== "string" || !p.trim())
  )
    throw new TypeError("Specify a WAV path for every phrase");
  const files = [...paths];
  return {
    source,
    license,
    clips: files.length,
    async speak({ index }, signal) {
      assertAuthoringActive(signal);
      return readAssetFile(files[index]!);
    },
  };
}

// Windows PowerShell 5.1 exposes the OS's offline WinRT voices. The fixed
// command reads plain text from stdin. Neither the voice nor the text is code.
const synthesize = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$type = [Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$streamType = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$voice = $type::AllVoices | Where-Object { $_.Language -eq $request.language -and (!$request.voice -or $_.DisplayName -eq $request.voice) } | Select-Object -First 1
if (!$voice) { exit 41 }
$synth = [Activator]::CreateInstance($type)
try {
  $synth.Voice = $voice
  $op = $synth.SynthesizeTextToStreamAsync($request.text)
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
  $task = $method.MakeGenericMethod($streamType).Invoke($null, @($op))
  $stream = $task.GetAwaiter().GetResult()
  try {
    $reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    try { $reader.CopyTo([Console]::OpenStandardOutput()) } finally { $reader.Dispose() }
  } finally { $stream.Dispose() }
} finally { $synth.Dispose() }
`;

const run = promisify(execFile);
// Some installed voices add over 600 ms of zero samples to every utterance.
// Keep 180 ms of that pause, all non-zero samples, and all user recordings.
export function trimSynthesisPadding(wav: Buffer) {
  const pcm = readWave(wav);
  if (pcm.channels !== 2)
    throw new TypeError("Expected converted stereo synthesis");
  let end = pcm.samples;
  while (end > 0 && !pcm.read(end - 1, 0) && !pcm.read(end - 1, 1)) end--;
  const samples = end + Math.round(audioSampleRate * 0.18);
  if (!end || samples >= pcm.samples) return wav;
  const result = Buffer.allocUnsafe(44 + 4 * samples);
  waveHeader(samples).copy(result);
  for (let i = 0; i < samples; i++) {
    result.writeInt16LE(pcm.read(i, 0) * 32768, 44 + i * 4);
    result.writeInt16LE(pcm.read(i, 1) * 32768, 46 + i * 4);
  }
  return result;
}
export function createWindowsSpeechProvider(
  options: { voice?: string; ffmpeg?: string; license?: string } = {},
): SpeechProvider {
  const { voice, ffmpeg, license } = options;
  if (process.platform !== "win32" || !process.env.SystemRoot)
    throw new AuthoringError(
      "SPEECH_UNAVAILABLE",
      "speech",
      "Windows speech is unavailable here",
      "Supply recorded WAV clips or a SpeechProvider.",
    );
  if (
    voice !== undefined &&
    (typeof voice !== "string" ||
      !voice.trim() ||
      voice.length > 128 ||
      /[\x00-\x1f]/u.test(voice))
  )
    throw new TypeError("Use an installed Windows voice name");
  const executable = join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return {
    source:
      "Synthetic voice · Windows SpeechSynthesizer · " +
      (voice ?? "local language default"),
    license:
      license ??
      "Local synthetic voice preview. Review voice and text rights before distribution.",
    async speak({ language, text, id }, signal) {
      assertAuthoringActive(signal);
      const result = run(
        executable,
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", synthesize],
        {
          windowsHide: true,
          encoding: "buffer",
          maxBuffer: 16 * 1024 * 1024,
          timeout: 30000,
          ...(signal && { signal }),
          env: Object.fromEntries(
            Object.entries(process.env).filter(([key]) =>
              /^(?:SystemRoot|windir|userprofile|localappdata|appdata|temp|tmp|programfiles|programdata)$/iu.test(
                key,
              ),
            ),
          ),
        },
      );
      // Surface early pipe closure through the process result below.
      result.child
        .stdin!.on("error", () => result.child.kill())
        .end(JSON.stringify({ language, text, voice }));
      let wav: Buffer;
      try {
        wav = (await result).stdout;
      } catch (error) {
        assertAuthoringActive(signal);
        const missing = (error as { code?: number }).code;
        throw new AuthoringError(
          "SPEECH_FAILED",
          id,
          missing === 41
            ? "No installed voice matches the script language and selected voice"
            : "Windows speech synthesis failed",
          "Use an installed voice matching the script's BCP 47 tag or supply recorded WAV clips.",
        );
      }
      assertAuthoringActive(signal);
      return trimSynthesisPadding(
        await convertAudio(wav, "wav", {
          ...(ffmpeg && { ffmpeg }),
          ...(signal && { signal }),
        }),
      );
    },
  };
}
