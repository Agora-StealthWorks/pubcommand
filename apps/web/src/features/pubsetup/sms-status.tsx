import { Badge } from "@pubcommand/ui";
import type { PublicationSmsStatus } from "../../../../../modules/funnels/sms";

/** A publication's SMS signup status: Connected, Incomplete (something entered, not ready or off) or Not set up. */
export function SmsStatusBadge({ status }: { status: PublicationSmsStatus }) {
  if (status === "connected") return <Badge tone="ok">Connected</Badge>;
  if (status === "incomplete") return <Badge tone="warn">Incomplete</Badge>;
  return <Badge>Not set up</Badge>;
}
