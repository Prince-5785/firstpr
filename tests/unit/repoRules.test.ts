import { describe, expect, it } from "vitest";
import {
  detectPrRestriction,
  extractAiPolicy,
  extractContributionRules,
  requiresAssignment,
} from "@/domain/repoRules";

describe("detectPrRestriction", () => {
  it.each([
    [
      "Pull requests from outside contributors will be closed automatically.",
      "PRs from outside contributors are closed",
    ],
    ["We do not accept pull requests at this time.", "Project does not accept outside PRs"],
    ["PRs are only accepted from collaborators.", "Only collaborators can open PRs"],
    ["This repository is not accepting contributions.", "Not accepting contributions"],
  ])("detects %j", (text, reason) => {
    expect(detectPrRestriction(text)).toEqual({ restricted: true, reason });
  });

  it("does not flag normal contributing guides", () => {
    expect(detectPrRestriction("We welcome pull requests! Please open an issue first.")).toEqual({
      restricted: false,
      reason: null,
    });
  });
});

describe("requiresAssignment", () => {
  it.each([
    "Please wait to be assigned before opening a PR.",
    "You must be assigned to the issue first.",
    "Get assigned first, then open a PR.",
  ])("detects %j", (t) => expect(requiresAssignment(t)).toBe(true));
  it("is false otherwise", () => expect(requiresAssignment("Fork the repo and open a PR.")).toBe(false));
});

describe("extractAiPolicy", () => {
  it("extracts the AI rule sentence", () => {
    const text = "# Contributing\n\nAI-assisted PRs are only accepted on pre-approved issues. Thanks!\n";
    expect(extractAiPolicy(text)).toBe("AI-assisted PRs are only accepted on pre-approved issues.");
  });
  it("returns null when AI is not mentioned in a rule", () => {
    expect(extractAiPolicy("Run the tests before you submit.")).toBeNull();
    expect(extractAiPolicy("")).toBeNull();
  });
  it("truncates very long policies", () => {
    const long = `You must disclose any use of AI tools in your pull request ${"and explain it carefully ".repeat(20)}.`;
    expect(extractAiPolicy(long)!.length).toBeLessThanOrEqual(280);
  });
});

describe("extractContributionRules", () => {
  it("pulls out test command, commit format, assignment and AI policy", () => {
    const md = [
      "Please wait to be assigned before you start.",
      "Run the tests with `npm run test:unit`.",
      "We use Conventional Commits.",
      "Disclose any AI-generated code in your PR description.",
    ].join("\n");
    const r = extractContributionRules(md);
    expect(r.assignmentRequired).toBe(true);
    expect(r.testCommand).toBe("npm run test:unit");
    expect(r.commitFormat).toContain("Conventional Commits");
    expect(r.aiPolicy).toContain("Disclose any AI-generated code");
  });
  it("detects DCO sign-off and generic commit message rules", () => {
    expect(extractContributionRules("All commits need Signed-off-by.").commitFormat).toContain("Sign off");
    expect(
      extractContributionRules("Write a clear commit message in the imperative mood.").commitFormat,
    ).toBe("Write a clear commit message in the imperative mood.");
  });
  it("finds other ecosystems' test commands", () => {
    expect(extractContributionRules("Then run\n    cargo test").testCommand).toBe("cargo test");
    expect(extractContributionRules("Use `pytest tests/`").testCommand).toBe("pytest tests/");
  });
  it("returns nulls for an empty guide", () => {
    expect(extractContributionRules("")).toEqual({
      assignmentRequired: false,
      testCommand: null,
      commitFormat: null,
      aiPolicy: null,
    });
  });
});
