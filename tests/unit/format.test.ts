import { describe, expect, it } from "vitest";
import { HIDDEN_LABELS, pct, TAKEN_LABELS, timeAgo } from "@/lib/format";

describe("timeAgo ('checked X min ago')", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it.each([
    ["2026-12-02T11:59:30Z", "just now"],
    ["2026-12-02T11:55:00Z", "5 min ago"],
    ["2026-12-02T09:00:00Z", "3 h ago"],
    ["2026-11-29T12:00:00Z", "3 days ago"],
    ["2026-12-03T12:00:00Z", "just now"],
  ])("%s → %s", (iso, label) => expect(timeAgo(iso, now)).toBe(label));
  it("accepts Date objects", () => expect(timeAgo(new Date(now.getTime() - 120_000), now)).toBe("2 min ago"));
});

describe("labels", () => {
  it("pct", () => {
    expect(pct(0.456)).toBe("46%");
    expect(pct(null)).toBe("–");
    expect(pct(undefined)).toBe("–");
  });
  it("has a label for every hidden reason and taken reason the API returns", () => {
    expect(Object.keys(HIDDEN_LABELS).sort()).toEqual([
      "archived",
      "assigned",
      "inactive",
      "linked_pr",
      "pr_restricted",
    ]);
    expect(Object.keys(TAKEN_LABELS).sort()).toEqual(["assigned", "closed", "linked_pr"]);
  });
});
