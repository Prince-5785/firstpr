import { describe, expect, it } from "vitest";
import { auc, bandRates, hitAtK, mean, recallAtK, splitByRepo, unitHash } from "@/domain/metrics";

describe("auc", () => {
  it("is 1 for perfect ranking, 0 for inverted, 0.5 for ties", () => {
    expect(auc([1, 2, 3, 4], [0, 0, 1, 1])).toBe(1);
    expect(auc([4, 3, 2, 1], [0, 0, 1, 1])).toBe(0);
    expect(auc([5, 5, 5, 5], [0, 1, 0, 1])).toBe(0.5);
  });
  it("matches a hand-computed value", () => {
    // pairs (pos,neg): (0.8>0.3) (0.8>0.5) (0.4>0.3) (0.4<0.5) → 3/4
    expect(auc([0.8, 0.4, 0.3, 0.5], [1, 1, 0, 0])).toBe(0.75);
  });
  it("is null with a single class", () => {
    expect(auc([1, 2], [1, 1])).toBeNull();
    expect(auc([], [])).toBeNull();
  });
});

describe("bandRates", () => {
  it("counts issues and merges per band, including score 100", () => {
    const b = bandRates([
      { score: 10, label: 0 },
      { score: 79.9, label: 1 },
      { score: 80, label: 1 },
      { score: 100, label: 1 },
      { score: 92, label: 0 },
    ]);
    expect(b.map((x) => [x.label, x.issues, x.merged])).toEqual([
      ["0–80", 2, 1],
      ["80–92", 1, 1],
      ["92–100", 2, 1],
    ]);
    expect(b[0]?.rate).toBe(0.5);
  });
  it("rate is null for an empty band", () => {
    expect(bandRates([])[0]?.rate).toBeNull();
  });
});

describe("splitByRepo", () => {
  it("keeps every issue of a repo on the same side and is deterministic", () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ repo: `owner${i % 60}/r`, i }));
    const { train, test } = splitByRepo(rows);
    const trainRepos = new Set(train.map((r) => r.repo));
    expect(test.every((r) => !trainRepos.has(r.repo))).toBe(true);
    expect(train.length + test.length).toBe(300);
    expect(train.length).toBeGreaterThan(test.length);
    expect(splitByRepo(rows).train).toEqual(train);
  });
  it("unitHash is in [0,1]", () => {
    for (const s of ["", "a", "zzzz"]) expect(unitHash(s)).toBeGreaterThanOrEqual(0);
    expect(unitHash("x")).toBeLessThanOrEqual(1);
  });
});

describe("eval metrics", () => {
  it("hit@k and recall@k", () => {
    expect(hitAtK(["a", "b", "c", "d"], ["d"], 3)).toBe(false);
    expect(hitAtK(["a", "b", "c", "d"], ["c"], 3)).toBe(true);
    expect(recallAtK(["a", "b", "c", "d", "e", "f"], ["a", "f", "x"], 5)).toBeCloseTo(1 / 3);
    expect(recallAtK(["a"], [], 5)).toBe(0);
  });
  it("mean", () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([])).toBeNull();
  });
});
