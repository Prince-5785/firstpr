import { createHash } from "node:crypto";

export const SWARM_SAVES_THRESHOLD = 3;
export const SWARM_WINDOW_DAYS = 7;
/** Score points removed from an issue that 3+ users saved in the last 7 days. */
export const SWARM_PENALTY = 25;
/** Issues within this many points are treated as ties and ordered per user. */
export const MIX_BAND = 8;

export interface Rankable {
  url: string;
  score: number;
  recentSaves: number;
  crowded: boolean;
}

function userHash(userKey: string, url: string): number {
  return createHash("sha256").update(`${userKey}|${url}`).digest().readUInt32BE(0) / 0xffffffff;
}

/**
 * Anti-swarm ranking (SPEC F2): demote issues many FirstPR users already saved or that are crowded,
 * then break near-ties with a per-user hash so users with the same stack see different top 10s.
 */
export function rankForUser<T extends Rankable>(
  items: T[],
  userKey: string,
): (T & { rankScore: number; demoted: boolean })[] {
  return items
    .map((it) => {
      const demoted = it.recentSaves >= SWARM_SAVES_THRESHOLD;
      let rankScore = it.score - (demoted ? SWARM_PENALTY : 0) - (it.crowded ? 10 : 0);
      // Jitter within the tie band: stable for one user, different across users.
      rankScore += userHash(userKey, it.url) * MIX_BAND;
      return { ...it, rankScore, demoted };
    })
    .sort((a, b) => b.rankScore - a.rankScore);
}
