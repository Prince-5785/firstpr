"use client";
import { useState } from "react";
import { ChipsInput } from "@/components/ChipsInput";
import { IssueCard } from "@/components/IssueCard";
import { ISSUE_FIXTURES } from "./fixtures";

/** Client wrapper: IssueCard/ChipsInput take callbacks, which a server component cannot pass. */
export function PreviewCards() {
  return (
    <div className="space-y-4">
      {ISSUE_FIXTURES.map((card) => (
        <IssueCard key={card.url} card={card} onTaken={() => {}} />
      ))}
    </div>
  );
}

export function PreviewChips() {
  const [langs, setLangs] = useState(["TypeScript", "Python"]);
  return (
    <ChipsInput
      label="Languages (top 5 from your repos)"
      values={langs}
      onChange={setLangs}
      placeholder="Add a language and press Enter"
      suggestions={["Go", "Rust"]}
    />
  );
}
