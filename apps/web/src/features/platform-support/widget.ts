import { rawPrisma } from "@pubcommand/db";

/**
 * The support chat widget: a snippet a super admin pastes in the console (e.g. ElevenLabs'
 * `<elevenlabs-convai agent-id="…"></elevenlabs-convai><script src="…" async></script>`),
 * shown bottom-right on signed-in pages (organization shell, app host, console).
 * Stored in PlatformSetting `support_chat_widget` = { enabled, html }.
 */

export const WIDGET_SETTING = "support_chat_widget";
export const WIDGET_MAX_CHARS = 20_000;

export type WidgetSetting = { enabled: boolean; html: string };

export async function readWidgetSetting(): Promise<WidgetSetting> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: WIDGET_SETTING } }).catch(() => null);
  const value = (row?.value ?? {}) as Partial<WidgetSetting>;
  return { enabled: value.enabled === true, html: typeof value.html === "string" ? value.html : "" };
}

/** Problems with a snippet, or [] when it can be saved. Only https scripts; no inline event handlers to javascript: URLs. */
export function widgetProblems(html: string): string[] {
  const problems: string[] = [];
  if (html.length > WIDGET_MAX_CHARS) problems.push(`The snippet is too long (${WIDGET_MAX_CHARS.toLocaleString()} characters at most).`);
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
    if (!/^https:\/\//i.test(match[1] ?? "")) problems.push(`Scripts must load over https (${(match[1] ?? "").slice(0, 80)}).`);
  }
  if (/javascript:/i.test(html)) problems.push("javascript: links are not allowed.");
  return problems;
}

export async function saveWidgetSetting(value: WidgetSetting, actorId: string): Promise<void> {
  await rawPrisma().platformSetting.upsert({ where: { key: WIDGET_SETTING }, create: { key: WIDGET_SETTING, value, updatedById: actorId }, update: { value, updatedById: actorId } });
}
