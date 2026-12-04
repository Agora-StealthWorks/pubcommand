import { Button } from "@pubcommand/ui";
import { REASON_MAX, type SwitchDetails } from "./kill-switch";

/**
 * The emergency off switch, as a card (Console → AI Agents MCP → Agents for the platform; AI Agents MCP → Settings
 * for an organization) and as a banner on every AI Agents MCP tab while it is off. Server components; the
 * actions check who may flip it again on the server.
 */

const dateTime = (at: Date | null) =>
  at
    ? at.toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/New_York",
      }) + " ET"
    : null;

function offLine(details: SwitchDetails, byName: string | null): string {
  const when = dateTime(details.at);
  return (
    [
      byName ? `Switched off by ${byName}` : "Switched off",
      when ? `on ${when}` : null,
    ]
      .filter(Boolean)
      .join(" ") + "."
  );
}

/** A red banner shown on every AI Agents MCP tab while the switch is off. */
export function KillSwitchBanner({
  title,
  details,
  byName,
}: {
  title: string;
  details: SwitchDetails;
  byName: string | null;
}) {
  return (
    <div
      role="alert"
      className="mb-4 rounded-xl border border-[#fda29b] bg-[#fef3f2] p-4 text-sm text-[#7a271a]"
    >
      <p className="font-semibold">{title}</p>
      <p className="mt-1">
        {offLine(details, byName)}
        {details.reason ? <> Reason: {details.reason}</> : null}
      </p>
      <p className="mt-1">
        Every agent call is refused. Nothing was deleted: agents, keys and
        connections work again as soon as it is switched back on.
      </p>
    </div>
  );
}

/** "PubCommand switched it off": what an organization sees while the platform switch is off (no names, no reason). */
export function PlatformOffBanner() {
  return (
    <div
      role="alert"
      className="mb-4 rounded-xl border border-[#fda29b] bg-[#fef3f2] p-4 text-sm text-[#7a271a]"
    >
      <p className="font-semibold">AI agents are switched off by PubCommand</p>
      <p className="mt-1">
        PubCommand switched off AI agents for a while. Every agent call is
        refused. Nothing was deleted: everything works again as soon as it is
        switched back on.
      </p>
    </div>
  );
}

/** Consent pages while switched off: shown instead of the Approve button. */
export function ConnectionsOff() {
  return (
    <div
      role="alert"
      className="mt-5 rounded-lg border border-[#fda29b] bg-[#fef3f2] p-4 text-sm text-[#7a271a]"
    >
      <p className="font-semibold">
        Agent connections are switched off right now
      </p>
      <p className="mt-1">
        An administrator switched off AI agents. You can connect again once they
        are switched back on.
      </p>
    </div>
  );
}

export function KillSwitchCard(props: {
  /** Card wording. */
  title: string;
  offButton: string;
  explain: string;
  details: SwitchDetails;
  byName: string | null;
  action: (formData: FormData) => Promise<void>;
  canChange: boolean;
  /** Organization card only: the platform switch is off, so this one cannot turn agents back on. */
  lockedByPlatform?: boolean;
}) {
  const { details } = props;
  return (
    <section
      className={`space-y-3 rounded-xl border p-4 ${details.off ? "border-[#fda29b] bg-[#fef3f2]" : "border-line bg-white"}`}
    >
      <div>
        <h2 className="text-base font-semibold">{props.title}</h2>
        <p className="mt-1 text-sm text-muted">{props.explain}</p>
      </div>
      {props.lockedByPlatform ? (
        <p className="text-sm font-semibold text-[#7a271a]">
          Switched off by PubCommand. AI agents stay off until PubCommand
          switches them back on, whatever this setting says.
        </p>
      ) : null}
      {details.off ? (
        <div className="space-y-3">
          <p className="text-sm text-[#7a271a]">
            <span className="font-semibold">Off.</span>{" "}
            {offLine(details, props.byName)}
            {details.reason ? <> Reason: {details.reason}</> : null}
          </p>
          {props.canChange ? (
            <form action={props.action}>
              <input type="hidden" name="intent" value="on" />
              <Button type="submit">Switch back on</Button>
            </form>
          ) : null}
        </div>
      ) : props.canChange ? (
        <form action={props.action} className="space-y-3">
          <input type="hidden" name="intent" value="off" />
          <label className="block text-sm">
            <span className="font-semibold">Why are you switching it off?</span>
            <input
              name="reason"
              required
              maxLength={REASON_MAX}
              placeholder="For example: an agent is changing things it should not"
              aria-describedby="kill-switch-reason-hint"
              className="mt-1 block min-h-11 w-full rounded-md border border-line px-3 text-sm"
            />
            <span
              id="kill-switch-reason-hint"
              className="mt-1 block text-xs text-muted"
            >
              Kept in the audit log. Don&apos;t include names or email
              addresses.
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="confirm"
              required
              className="mt-1 h-4 w-4"
            />
            <span>
              I understand every agent call will be refused until someone
              switches it back on.
            </span>
          </label>
          <Button
            type="submit"
            className="border-[#b42318] bg-[#b42318] text-white hover:bg-[#912018]"
          >
            {props.offButton}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted">
          {props.lockedByPlatform ? "" : "On. "}Only admins who manage AI agents
          can change this.
        </p>
      )}
    </section>
  );
}
