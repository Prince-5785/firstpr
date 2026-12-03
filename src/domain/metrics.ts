/** Statistics for the backtest (PROOF_PLAN §1) and the briefing eval (PROOF_PLAN §2). */
import { BAND_CUTS } from "./score";

/** Area under the ROC curve via the rank-sum (Mann–Whitney U) formula; ties count half. */
export function auc(scores: number[], labels: (0 | 1)[]): number | null {
  const pos = labels.filter((l) => l === 1).length;
  const neg = labels.length - pos;
  if (pos === 0 || neg === 0) return null;
  const idx = scores.map((s, i) => ({ s, l: labels[i] as 0 | 1 })).sort((a, b) => a.s - b.s);
  let rankSumPos = 0;
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && (idx[j + 1] as { s: number }).s === (idx[i] as { s: number }).s) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if ((idx[k] as { l: number }).l === 1) rankSumPos += avgRank;
    i = j + 1;
  }
  return (rankSumPos - (pos * (pos + 1)) / 2) / (pos * neg);
}

export interface Band {
  label: string;
  min: number;
  max: number;
  issues: number;
  merged: number;
  rate: number | null;
}

export function bandRates(
  rows: { score: number; label: 0 | 1 }[],
  edges: [number, number][] = [
    [0, BAND_CUTS[0]],
    [BAND_CUTS[0], BAND_CUTS[1]],
    [BAND_CUTS[1], 101],
  ],
): Band[] {
  return edges.map(([min, max]) => {
    const inBand = rows.filter((r) => r.score >= min && r.score < max);
    const merged = inBand.filter((r) => r.label === 1).length;
    return {
      label: `${min}–${Math.min(max, 100)}`,
      min,
      max,
      issues: inBand.length,
      merged,
      rate: inBand.length ? merged / inBand.length : null,
    };
  });
}

/** Deterministic 0–1 hash of a string (FNV-1a), for the by-repo train/test split. */
export function unitHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0xffffffff;
}

/** 70/30 split by repo: all issues of one repo land in the same half. */
export function splitByRepo<T extends { repo: string }>(
  rows: T[],
  trainShare = 0.7,
): { train: T[]; test: T[] } {
  const train: T[] = [];
  const test: T[] = [];
  for (const r of rows) (unitHash(r.repo) < trainShare ? train : test).push(r);
  return { train, test };
}

export function hitAtK(predicted: string[], expected: string[], k: number): boolean {
  const exp = new Set(expected);
  return predicted.slice(0, k).some((p) => exp.has(p));
}

export function recallAtK(predicted: string[], expected: string[], k: number): number {
  if (expected.length === 0) return 0;
  const top = new Set(predicted.slice(0, k));
  return expected.filter((e) => top.has(e)).length / expected.length;
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
