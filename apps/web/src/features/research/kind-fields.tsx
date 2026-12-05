"use client";

import { Label } from "@pubcommand/ui";
import { useState } from "react";
import type { ProjectPick } from "../promo-projects/data";
import { LinkFields } from "./link-fields";

/**
 * New project: what the research is for. Promo research must be linked to its promo project (or to the Big Idea that
 * becomes one); Editorial research has no promo link. Step 2 offers a Content Aggregator feed on the same topic.
 */
export function KindFields({
  ideas,
  projects,
  canCalendar,
  canAggregator,
}: {
  ideas: { id: string; title: string }[];
  projects: ProjectPick[];
  canCalendar: boolean;
  canAggregator: boolean;
}) {
  const [kind, setKind] = useState<"PROMO" | "EDITORIAL">("PROMO");
  const canLink = ideas.length > 0 || projects.length > 0;
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="text-sm font-medium">What is it for?</legend>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {(["PROMO", "EDITORIAL"] as const).map((value) => (
            <label key={value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${kind === value ? "border-accent bg-accent/5 font-semibold" : "border-line"}`}>
              <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} />
              {value === "PROMO" ? "A promo" : "Editorial"}
            </label>
          ))}
        </div>
      </fieldset>
      {kind === "PROMO" ? (
        <div className="rounded-md border border-line p-3">
          {canLink ? <LinkFields ideas={ideas} projects={projects} idPrefix="new" stacked /> : null}
          <p className="mt-2 text-xs text-muted">
            Promo research is always linked to its promo project{ideas.length ? " (or your Big Idea, which becomes one)" : ""}.
            {canCalendar ? (
              <>
                {" "}
                No project yet?{" "}
                <a href="/editorial/promos/new" className="font-semibold text-accent hover:underline">
                  Create a promo project
                </a>{" "}
                first.
              </>
            ) : canLink ? null : " Ask an admin for Calendar access, or choose Editorial."}
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted">Editorial research: articles, issues and updates. It is not linked to a promo.</p>
      )}
      {canAggregator ? (
        <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm">
          <input type="checkbox" name="alsoFeed" className="mt-1" />
          <span>
            <span className="font-medium">Also start a Content Aggregator feed on this topic</span>
            <span className="block text-xs text-muted">Next you answer a few questions, and the feed collects new articles on this topic for you.</span>
          </span>
        </label>
      ) : null}
    </div>
  );
}
