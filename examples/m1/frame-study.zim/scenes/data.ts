import study from "../assets/study.json" with { type: "json" };

type Run = (typeof study.runs)[number];

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function describeStudy(input: typeof study) {
  if (
    !["s", "ms"].includes(input.timeUnit) ||
    input.title.length !== 2 ||
    !input.title.every((s) => s.trim()) ||
    !input.source.trim() ||
    !input.reference.trim()
  )
    throw new Error(
      "Study needs two title lines, a source, a reference and timeUnit s or ms",
    );
  const first = input.runs[0];
  if (!first) throw new Error("Missing benchmark runs");
  const groups = new Map<string, Run[]>();
  for (const row of input.runs) {
    if (
      ![row.round, row.width, row.height, row.frames].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) ||
      ![1, 2].includes(row.workers) ||
      row.frames !== first.frames
    )
      throw new Error(
        "Expected comparable frame counts, sizes and worker configurations",
      );
    if (
      ![
        row.launch_ms,
        row.capture_ms,
        row.write_png_ms,
        row.encode_verify_ms,
        row.peak_job_commit_bytes,
      ].every((n) => Number.isFinite(n) && n > 0)
    )
      throw new Error("Expected positive finite measurements");
    const key = row.width + "x" + row.height + "/" + row.workers;
    const group = groups.get(key) ?? [];
    if (group.some((r) => r.round === row.round))
      throw new Error("Duplicate benchmark round: " + key);
    group.push(row);
    groups.set(key, group);
  }
  const rows = [...groups.values()]
    .map((group) => {
      const row = group[0]!;
      return {
        width: row.width,
        height: row.height,
        workers: row.workers,
        rounds: group.map((r) => r.round).sort((a, b) => a - b),
        ms: median(group.map((r) => r.capture_ms)),
        memory: median(group.map((r) => r.peak_job_commit_bytes)) / 1048576,
      };
    })
    .sort((a, b) => a.height - b.height || a.workers - b.workers);
  const [low1, low2, high1, high2] = rows;
  if (
    rows.length !== 4 ||
    !low1 ||
    !low2 ||
    !high1 ||
    !high2 ||
    low1.height === high1.height ||
    [low1, high1].some((r, i) => {
      const pair = [low2, high2][i]!;
      return (
        r.width !== pair.width ||
        r.height !== pair.height ||
        r.workers !== 1 ||
        pair.workers !== 2
      );
    }) ||
    rows.some((r) => r.rounds.join() !== low1.rounds.join())
  )
    throw new Error(
      "Expected two paired resolutions with the same measured rounds",
    );
  const detail = input.runs.find(
    (r) =>
      r.round === input.detailRound &&
      r.height === high2.height &&
      r.workers === 2,
  );
  if (!detail)
    throw new Error(
      "Missing detailRound for two workers at the larger resolution",
    );
  const phases = [
    { label: "启动", ms: detail.launch_ms },
    { label: "采集", ms: detail.capture_ms },
    { label: "写入 PNG", ms: detail.write_png_ms },
    { label: "编码核验", ms: detail.encode_verify_ms },
  ];
  const divisor = input.timeUnit === "s" ? 1000 : 1;
  return {
    input,
    rows,
    low1,
    high1,
    high2,
    phases,
    detail,
    frames: first.frames,
    rounds: low1.rounds.length,
    savedMs: high1.ms - high2.ms,
    changeMiB: high2.memory - high1.memory,
    formatTime: (ms: number) =>
      (ms / divisor).toFixed(input.timeUnit === "s" ? 2 : 0),
  };
}
export const experiment = describeStudy(study);
