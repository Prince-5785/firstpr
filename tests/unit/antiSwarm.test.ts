import { describe, expect, it } from "vitest";
import { MIX_BAND, rankForUser, SWARM_PENALTY } from "@/domain/antiSwarm";

const items = Array.from({ length: 20 }, (_, i) => ({
  url: `https://github.com/o/r/issues/${i + 1}`,
  score: 80,
  recentSaves: 0,
  crowded: false,
}));

describe("rankForUser", () => {
  it("demotes issues saved by 3+ users in the window", () => {
    const ranked = rankForUser(
      [
        { url: "a", score: 90, recentSaves: 3, crowded: false },
        { url: "b", score: 75, recentSaves: 0, crowded: false },
      ],
      "u1",
    );
    expect(ranked[0]?.url).toBe("b");
    expect(ranked[1]?.demoted).toBe(true);
    expect(ranked[1]!.rankScore).toBeLessThanOrEqual(90 - SWARM_PENALTY + MIX_BAND);
  });

  it("does not demote below the threshold", () => {
    expect(rankForUser([{ url: "a", score: 90, recentSaves: 2, crowded: false }], "u")[0]?.demoted).toBe(
      false,
    );
  });

  it("demotes crowded issues", () => {
    const r = rankForUser(
      [
        { url: "a", score: 85, recentSaves: 0, crowded: true },
        { url: "b", score: 80, recentSaves: 0, crowded: false },
      ],
      "u1",
    );
    expect(r[0]?.url).toBe("b");
  });

  it("is stable for one user and differs across users with the same stack", () => {
    const a1 = rankForUser(items, "1").map((i) => i.url);
    const a2 = rankForUser(items, "1").map((i) => i.url);
    const b = rankForUser(items, "2").map((i) => i.url);
    expect(a1).toEqual(a2);
    expect(a1.slice(0, 10)).not.toEqual(b.slice(0, 10));
  });

  it("never lets jitter beat a clearly better issue", () => {
    const r = rankForUser(
      [
        { url: "low", score: 50, recentSaves: 0, crowded: false },
        { url: "high", score: 50 + MIX_BAND + 1, recentSaves: 0, crowded: false },
      ],
      "any",
    );
    expect(r[0]?.url).toBe("high");
  });
});
