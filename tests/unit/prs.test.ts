import { describe, expect, it } from "vitest";
import {
  groupOf,
  groupPrs,
  latestReviewStates,
  needsClaimReminder,
  prReferencesIssue,
  type PrSummary,
} from "@/domain/prs";

const pr = (over: Partial<PrSummary>): PrSummary => ({
  url: "u",
  repo: "o/r",
  number: 1,
  title: "t",
  state: "open",
  mergedAt: null,
  updatedAt: "",
  body: "",
  ...over,
});

describe("PR grouping", () => {
  it("groups into waiting, changes requested, merged, closed", () => {
    const g = groupPrs([
      pr({}),
      pr({ reviewStates: ["CHANGES_REQUESTED"] }),
      pr({ state: "closed", mergedAt: "2026-01-01" }),
      pr({ state: "closed" }),
    ]);
    expect(g.waiting).toHaveLength(1);
    expect(g.changes_requested).toHaveLength(1);
    expect(g.merged).toHaveLength(1);
    expect(g.closed).toHaveLength(1);
    expect(groupOf(pr({ reviewStates: ["APPROVED"] }))).toBe("waiting");
  });

  it("latest review state per reviewer ignores comments", () => {
    expect(
      latestReviewStates([
        { user: { login: "a" }, state: "CHANGES_REQUESTED" },
        { user: { login: "a" }, state: "COMMENTED" },
        { user: { login: "b" }, state: "APPROVED" },
        { user: { login: "a" }, state: "APPROVED" },
        { user: null, state: "CHANGES_REQUESTED" },
        { user: { login: "c" }, state: "PENDING" },
      ]),
    ).toEqual(["APPROVED", "APPROVED"]);
  });
});

describe("prReferencesIssue", () => {
  it("matches #n in the same repo, owner/repo#n and full URLs", () => {
    expect(prReferencesIssue(pr({ body: "Fixes #12" }), "o/r", 12)).toBe(true);
    expect(prReferencesIssue(pr({ body: "Fixes #123" }), "o/r", 12)).toBe(false);
    expect(prReferencesIssue(pr({ repo: "me/fork", body: "Fixes #12" }), "o/r", 12)).toBe(false);
    expect(prReferencesIssue(pr({ repo: "me/fork", body: "Fixes o/r#12" }), "o/r", 12)).toBe(true);
    expect(
      prReferencesIssue(pr({ repo: "x/y", body: "see https://github.com/O/R/issues/12" }), "o/r", 12),
    ).toBe(true);
    expect(prReferencesIssue(pr({ title: "Closes #12: typo" }), "o/r", 12)).toBe(true);
  });
});

describe("needsClaimReminder", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  it("after 7+ days claimed", () => {
    expect(needsClaimReminder("claimed", new Date("2026-01-03T00:00:00Z"), now)).toBe(true);
    expect(needsClaimReminder("claimed", new Date("2026-01-04T00:00:01Z"), now)).toBe(false);
    expect(needsClaimReminder("pr_open", new Date("2025-01-01T00:00:00Z"), now)).toBe(false);
    expect(needsClaimReminder("claimed", null, now)).toBe(false);
  });
});
