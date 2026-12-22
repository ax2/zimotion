export const dimensions = {
  intent: "符合原意",
  visual: "视觉吸引力",
  motion: "动作与口播配合",
  watch: "继续观看意愿",
};

const criteria = Object.keys(dimensions);
const key = (n, label) => n + "-" + label;
const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const object = (obj, keys) =>
  obj &&
  typeof obj === "object" &&
  !Array.isArray(obj) &&
  Object.keys(obj).every((k) => keys.includes(k));
const byCriterion = (fn) => Object.fromEntries(criteria.map((k) => [k, fn(k)]));

function validateBallots(audit, ballots) {
  if (
    audit?.schemaVersion !== 1 ||
    typeof audit.batch !== "string" ||
    !id.test(audit.batch) ||
    !Array.isArray(audit.records) ||
    !Array.isArray(audit.routes)
  )
    throw new Error("Invalid audit");
  const allowed = new Set();
  for (const row of audit.records)
    for (const e of row.entries) {
      if (e.label) allowed.add(key(row.number, e.label));
    }
  const ids = new Set();
  return ballots.map((b) => {
    if (
      !object(b, ["schemaVersion", "batch", "ballot", "answers"]) ||
      b.schemaVersion !== 1 ||
      b.batch !== audit.batch ||
      typeof b.ballot !== "string" ||
      !id.test(b.ballot) ||
      ids.has(b.ballot) ||
      !Array.isArray(b.answers)
    )
      throw new Error("Invalid, foreign or duplicate ballot");
    ids.add(b.ballot);
    const scores = new Map();
    for (const item of b.answers) {
      if (
        !object(item, ["number", "label", "ratings", "recall"]) ||
        !Number.isSafeInteger(item.number) ||
        typeof item.label !== "string" ||
        !object(item.ratings, criteria) ||
        !(
          item.recall === undefined ||
          (typeof item.recall === "string" && item.recall.length <= 800)
        )
      )
        throw new Error("Invalid review entry");
      const k = key(item.number, item.label);
      if (!allowed.has(k) || scores.has(k))
        throw new Error("Unknown or duplicate cut");
      const list = Object.values(item.ratings);
      if (!list.every((v) => Number.isInteger(v) && v >= 1 && v <= 5))
        throw new Error("Expected integer ratings from 1 to 5");
      scores.set(k, item.ratings);
    }
    return scores;
  });
}
export function tally(audit, ballots) {
  const scores = validateBallots(audit, ballots);
  const score = (s, row, index, k) =>
    s.get(key(row.number, row.entries[index].label))?.[k];
  const ratings = audit.routes.map((route, index) => ({
    route,
    scores: byCriterion((k) => {
      const values = [];
      for (const row of audit.records)
        for (const s of scores) {
          const v = score(s, row, index, k);
          if (v !== undefined) values.push(v);
        }
      return {
        n: values.length,
        mean: values.length
          ? values.reduce((a, b) => a + b, 0) / values.length
          : null,
      };
    }),
  }));
  const pairs = [];
  for (const [i, left] of audit.routes.entries())
    for (let j = i + 1; j < audit.routes.length; j++) {
      const distinct = audit.records.filter(
        (r) =>
          r.entries[i].label &&
          r.entries[j].label &&
          r.entries[i].label !== r.entries[j].label,
      );
      const same = audit.records.filter(
        (r) => r.entries[i].label && r.entries[i].label === r.entries[j].label,
      ).length;
      const paired = byCriterion((k) => {
        const result = { n: 0, left: 0, tie: 0, right: 0 };
        for (const row of distinct)
          for (const s of scores) {
            const a = score(s, row, i, k),
              b = score(s, row, j, k);
            if (a === undefined || b === undefined) continue;
            result.n++;
            result[a > b ? "left" : a === b ? "tie" : "right"]++;
          }
        return result;
      });
      pairs.push({
        left,
        right: audit.routes[j],
        distinct: distinct.length,
        same,
        missing: audit.records.length - distinct.length - same,
        paired,
      });
    }
  return {
    schemaVersion: 1,
    batch: audit.batch,
    ballots: scores.length,
    technical: audit.results,
    ratings,
    pairs,
  };
}
