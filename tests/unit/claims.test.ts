import { describe, expect, it } from "vitest";
import { analyseTimeline, isClaimComment, isCrowded, isMaintainer } from "@/domain/claims";
import { commentEvent, crossRefEvent, daysAgo, NOW } from "../helpers/factories";

describe("isClaimComment", () => {
  it.each([
    "I'd like to work on this",
    "Hi, can I take this issue?",
    "Could I work on this one?",
    "Please assign this to me",
    "assign me",
    "Is this still available?",
    "I would love to tackle this!",
    "/assign",
    "I'm working on it",
    "Hey! I am interested in working on this.",
  ])("detects %j", (text) => expect(isClaimComment(text)).toBe(true));

  it.each([
    "This also breaks on Windows.",
    "Thanks for the report, we'll look at it.",
    "",
    "> I'd like to work on this\nThat was another person.",
    "The take() function is broken",
  ])("ignores %j", (text) => expect(isClaimComment(text)).toBe(false));

  it("handles null/undefined", () => {
    expect(isClaimComment(null)).toBe(false);
    expect(isClaimComment(undefined)).toBe(false);
  });
});

describe("analyseTimeline", () => {
  it("counts distinct non-maintainer claimants and the 14-day window", () => {
    const s = analyseTimeline(
      [
        commentEvent("a", "can I work on this?", daysAgo(30)),
        commentEvent("a", "I'd like to take this", daysAgo(29)),
        commentEvent("b", "Please assign me", daysAgo(3)),
        commentEvent("maint", "I'll take this one", daysAgo(2), "MEMBER"),
        commentEvent("dependabot[bot]", "I will fix this", daysAgo(2)),
        commentEvent("c", "Same problem here", daysAgo(1)),
      ],
      NOW,
    );
    expect(s.claimants.sort()).toEqual(["a", "b"]);
    expect(s.recentClaim).toBe(true);
    expect(s.lastCommentAt).toBe(daysAgo(1));
    expect(isCrowded(s)).toBe(true);
  });

  it("no recent claim when claims are older than 14 days", () => {
    const s = analyseTimeline([commentEvent("a", "can I work on this?", daysAgo(15))], NOW);
    expect(s.recentClaim).toBe(false);
    expect(isCrowded(s)).toBe(false);
  });

  it("detects an open linked PR in the same repo only", () => {
    expect(analyseTimeline([crossRefEvent("o/r", 5, "open")], NOW, "o/r").linkedOpenPr).toBe(
      "https://github.com/o/r/pull/5",
    );
    expect(analyseTimeline([crossRefEvent("o/r", 5, "closed")], NOW, "o/r").linkedOpenPr).toBeNull();
    expect(analyseTimeline([crossRefEvent("x/fork", 5, "open")], NOW, "o/r").linkedOpenPr).toBeNull();
  });

  it("ignores cross-references from issues (not PRs)", () => {
    const ev = crossRefEvent("o/r", 7, "open");
    delete ev.source!.issue!.pull_request;
    expect(analyseTimeline([ev], NOW).linkedOpenPr).toBeNull();
  });

  it("handles an empty timeline", () => {
    expect(analyseTimeline([], NOW)).toEqual({
      claimants: [],
      recentClaim: false,
      linkedOpenPr: null,
      lastCommentAt: null,
    });
  });

  it("isMaintainer", () => {
    expect(isMaintainer("OWNER")).toBe(true);
    expect(isMaintainer("COLLABORATOR")).toBe(true);
    expect(isMaintainer("CONTRIBUTOR")).toBe(false);
    expect(isMaintainer(undefined)).toBe(false);
  });
});
