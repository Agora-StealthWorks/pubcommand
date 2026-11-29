import { loadUserContext, organizationsText, userContextToken } from "@/features/platform-support/user-context";
import { readWidgetSetting } from "@/features/platform-support/widget";
import { readSession } from "@/lib/auth";
import { USER_TOKEN_VARIABLE } from "../../../../modules/support/platform-kb";
import { SupportChatWidgetClient } from "./support-chat-widget-client";

/**
 * The PubCommand Support chat widget, bottom-right on signed-in pages. The snippet is set by a
 * super admin in the console (Support → Chat widget). Nothing renders for signed-out visitors,
 * when it is off, or when the setting cannot be read.
 *
 * The person's context goes to ElevenLabs as conversation dynamic variables (the
 * `dynamic-variables` attribute of <elevenlabs-convai>): who they are, their organizations,
 * roles and apps, their tutorial audiences, and a signed short-lived user context token the
 * agent's tools send back so the API can limit answers to this person. No email or other
 * contact details.
 */
export async function SupportChatWidget() {
  const [auth, widget] = await Promise.all([readSession().catch(() => ({ user: null })), readWidgetSetting()]);
  if (!auth.user || !widget.enabled || !widget.html.trim()) return null;
  const context = await loadUserContext(auth.user.id).catch(() => null);
  const variables: Record<string, string> = context
    ? {
        user_id: context.userId,
        user_name: context.name,
        user_organizations: organizationsText(context).slice(0, 1500),
        user_audiences: context.audiences.join(", "),
        [USER_TOKEN_VARIABLE]: userContextToken(context.userId),
      }
    : {};
  return <SupportChatWidgetClient html={widget.html} variables={variables} />;
}
