"use client";

import { createContext, useContext, useState } from "react";
import { Field } from "./ui";

/**
 * The issue form's Publication and List pickers. The List follows the Publication in the browser: it offers only the
 * chosen publication's registry lists (short names, without the publication's name), none when the publication has no
 * registry record, and it is cleared (with a note) when the publication changes. The save checks again
 * (records.ts issueLinksFrom).
 */

export type IssueListChoices = {
  /** By Publication Setup code: the publication's lists, or null when it has no Publications registry record. */
  byCode: Record<string, { id: string; name: string }[] | null>;
  /** The issue's own list when it is not among its publication's lists any more (kept until changed). */
  current: { id: string; name: string } | null;
};

type State = { code: string; setCode: (code: string) => void; initialCode: string };
const PublicationCode = createContext<State | null>(null);

export function IssuePublicationScope({ initialCode, children }: { initialCode: string; children: React.ReactNode }) {
  const [code, setCode] = useState(initialCode);
  return <PublicationCode.Provider value={{ code, setCode, initialCode }}>{children}</PublicationCode.Provider>;
}

export function IssuePublicationSelect({ publications, emptyLabel }: { publications: { id: string; code: string; label: string }[]; emptyLabel: string }) {
  const state = useContext(PublicationCode)!;
  return (
    <Field label="Publication">
      <select name="publicationCode" className="pc-control w-full" required value={state.code} onChange={(e) => state.setCode(e.target.value)}>
        {publications.length === 0 ? <option value="">{emptyLabel}</option> : null}
        {publications.map((p) => (
          <option key={p.id} value={p.code}>
            {p.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function IssueListSelect({ choices, initialListId }: { choices: IssueListChoices; initialListId: string | null }) {
  const state = useContext(PublicationCode)!;
  const [picked, setPicked] = useState<{ code: string; listId: string }>({ code: state.initialCode, listId: initialListId ?? "" });
  // A list belongs to the publication it was picked under: another publication starts with No list.
  const listId = picked.code === state.code ? picked.listId : "";
  const cleared = picked.code !== state.code && Boolean(picked.listId);
  const lists = choices.byCode[state.code];
  const own = state.code === state.initialCode && choices.current && !(lists ?? []).some((l) => l.id === choices.current!.id) ? choices.current : null;
  if (lists === null || lists === undefined) {
    return (
      <Field label="List" hint={cleared ? "The list was cleared: it belonged to the other publication." : "This publication has no lists yet."}>
        <input type="hidden" name="listId" value={own && listId === own.id ? own.id : ""} />
        <select className="pc-control w-full" disabled value="">
          <option value="">{own && listId === own.id ? own.name : "No list"}</option>
        </select>
      </Field>
    );
  }
  return (
    <Field label="List" hint={cleared ? "The list was cleared: it belonged to the other publication." : undefined}>
      <select name="listId" className="pc-control w-full" value={listId} onChange={(e) => setPicked({ code: state.code, listId: e.target.value })}>
        <option value="">No list</option>
        {own ? <option value={own.id}>{own.name}</option> : null}
        {lists.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
