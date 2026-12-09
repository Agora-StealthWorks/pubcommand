import { Input, Label, Textarea } from "@pubcommand/ui";
import type { ReactNode } from "react";
import {
  CHAT_RULE_CHOICES,
  CHAT_RULE_LIMITS,
  CHAT_RULE_SWITCHES,
  type ChatRules,
} from "../../../../../modules/rooms/rooms";
import { FormSwitches } from "./form-switches";

type ChoiceKey = keyof typeof CHAT_RULE_CHOICES;
type NumberKey = keyof typeof CHAT_RULE_LIMITS;
type SwitchKey = keyof typeof CHAT_RULE_SWITCHES;

const FIELD: Record<ChoiceKey | NumberKey | SwitchKey, string> = {
  wordAction: "crWordAction",
  links: "crLinks",
  caps: "crCaps",
  duplicates: "crDuplicates",
  photoReview: "crPhotoReview",
  slowSeconds: "crSlow",
  newViewerWaitSeconds: "crNewWait",
  reportThreshold: "crThreshold",
  holdAll: "crHoldAll",
  reports: "crReports",
  displayNames: "crDisplayNames",
  photos: "crPhotos",
  replies: "crReplies",
};

const NUMBER_HELP: Record<NumberKey, string> = {
  slowSeconds: "Seconds a viewer waits between messages (0 = off, up to 300).",
  newViewerWaitSeconds: "Seconds a viewer must be in the room before their first message (0 = off, up to 3600).",
  reportThreshold: "How many viewers must report a message before it is held for a moderator (2 to 20).",
};

/**
 * The chat rules form (field names match parseChatRules in modules/rooms/rooms.ts).
 * Brand: every rule. Room (`brand` given): each rule can say "Use brand setting", which leaves it out.
 */
export function ChatRulesFields({ value, brand, idPrefix }: { value: Partial<ChatRules>; brand?: ChatRules; idPrefix: string }) {
  const room = Boolean(brand);
  const useBrand = (shown: string) => `Use brand setting (${shown})`;
  const choice = (k: ChoiceKey, label: string) => {
    const options = CHAT_RULE_CHOICES[k] as Record<string, string>;
    return (
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-${k}`}>{label}</Label>
        <select id={`${idPrefix}-${k}`} name={FIELD[k]} defaultValue={(value[k] as string | undefined) ?? ""} className="pc-control w-full">
          {brand ? <option value="">{useBrand(options[brand[k] as string] ?? "")}</option> : null}
          {Object.entries(options).map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </div>
    );
  };
  const number = (k: NumberKey) => {
    const { min, max, label } = CHAT_RULE_LIMITS[k];
    return (
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-${k}`}>{label}</Label>
        <Input
          id={`${idPrefix}-${k}`}
          name={FIELD[k]}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          defaultValue={value[k] ?? ""}
          placeholder={brand ? `Brand: ${brand[k]}` : undefined}
          required={!room}
          className="w-32"
        />
        <p className="text-xs text-muted">
          {NUMBER_HELP[k]}
          {room ? " Leave empty to use the brand's setting." : ""}
        </p>
      </div>
    );
  };
  const onOff = (k: SwitchKey) => {
    const v = value[k];
    return (
      <label className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
        <span>{CHAT_RULE_SWITCHES[k]}</span>
        <select name={FIELD[k]} defaultValue={v === undefined ? "" : v ? "on" : "off"} className="pc-control">
          {brand ? <option value="">{useBrand(brand[k] ? "on" : "off")}</option> : null}
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </label>
    );
  };
  const wordsMode = value.blockedWords ? "own" : room ? "brand" : "standard";
  const brandWords = brand ? (brand.blockedWords ? `${brand.blockedWords.length} word${brand.blockedWords.length === 1 ? "" : "s"}` : "the standard list") : "";
  return (
    <div className="min-w-0 space-y-5">
      <FormSwitches />
      <Section title="Words">
        <div className="space-y-1">
          {(room ? (["brand", "own"] as const) : (["standard", "own"] as const)).map((mode) => (
            <label key={mode} className="flex min-h-9 items-center gap-2 text-sm">
              <input type="radio" name="crWordsMode" value={mode} defaultChecked={wordsMode === mode} className="h-4 w-4" />
              {mode === "brand" ? useBrand(brandWords) : mode === "standard" ? "The standard list of swear words and slurs (kept up to date by Webinar Rooms)" : room ? "This room's own list" : "Our own list"}
            </label>
          ))}
        </div>
        <div data-when="crWordsMode=own" className="space-y-1">
          <Label htmlFor={`${idPrefix}-words`}>Blocked words</Label>
          <Textarea id={`${idPrefix}-words`} name="crWords" rows={5} defaultValue={(value.blockedWords ?? []).join("\n")} placeholder={"scam\nguaranteed*"} />
          <p className="text-xs text-muted">One per line (or comma-separated), up to 40 characters each. End a word with * to catch every word starting with it. Spaced-out or dotted spellings are caught too.</p>
        </div>
        {choice("wordAction", "When a message has a blocked word")}
      </Section>

      <Section title="Links">
        {choice("links", "Who may post links")}
        {room ? (
          <div className="space-y-1">
            {(["brand", "own"] as const).map((mode) => (
              <label key={mode} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="radio" name="crDomainsMode" value={mode} defaultChecked={(value.linkDomains ? "own" : "brand") === mode} className="h-4 w-4" />
                {mode === "brand" ? useBrand(`${brand?.linkDomains.length ?? 0} site${brand?.linkDomains.length === 1 ? "" : "s"}`) : "This room's own list of sites"}
              </label>
            ))}
          </div>
        ) : null}
        <div data-when={room ? "crDomainsMode=own" : undefined} className="space-y-1">
          <Label htmlFor={`${idPrefix}-domains`}>Sites links may go to</Label>
          <Textarea id={`${idPrefix}-domains`} name="crDomains" rows={3} defaultValue={(value.linkDomains ?? []).join("\n")} placeholder={"example.com\nshop.example.com"} />
          <p className="text-xs text-muted">One website per line, like example.com. Used when links are limited to the listed sites. Staff can always post links.</p>
        </div>
      </Section>

      <Section title="Pace">
        <div className="grid gap-3 sm:grid-cols-2">
          {number("slowSeconds")}
          {number("newViewerWaitSeconds")}
        </div>
      </Section>

      <Section title="Message text">
        <div className="grid gap-3 sm:grid-cols-2">
          {choice("caps", "Capital letters")}
          {choice("duplicates", "Repeated messages")}
        </div>
        {onOff("holdAll")}
      </Section>

      <Section title="Reports">
        {onOff("reports")}
        {number("reportThreshold")}
      </Section>

      <Section title="Profiles and replies">
        {onOff("displayNames")}
        {onOff("photos")}
        {choice("photoReview", "New profile photos")}
        {onOff("replies")}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <h4 className="text-sm font-semibold">{title}</h4>
      {children}
    </div>
  );
}
