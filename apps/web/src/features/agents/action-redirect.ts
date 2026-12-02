/**
 * Run an app's form server action from an agent endpoint. Those actions end with redirect()
 * (a thrown NEXT_REDIRECT) carrying `notice=` or `error=`; this turns that into a result.
 */
export type ActionOutcome = { ok: boolean; message: string | null; location: string | null };

export function redirectLocation(error: unknown): string | null {
  const digest = error && typeof error === "object" ? (error as { digest?: unknown }).digest : undefined;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) return null;
  // NEXT_REDIRECT;<type>;<url>;<status>;
  const parts = digest.split(";");
  return parts.slice(2, -2).join(";") || null;
}

export async function runFormAction(action: (formData: FormData) => Promise<unknown>, formData: FormData): Promise<ActionOutcome> {
  try {
    await action(formData);
    return { ok: true, message: null, location: null };
  } catch (error) {
    const location = redirectLocation(error);
    if (location === null) throw error;
    const query = new URL(location, "http://x").searchParams;
    const problem = query.get("error");
    return { ok: !problem, message: problem ?? query.get("notice"), location };
  }
}

/** Like runFormAction for actions that return a value and only redirect when they refuse (no access, gone). */
export async function runReturningAction<T>(run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    const location = redirectLocation(error);
    if (location === null) throw error;
    return { ok: false, error: new URL(location, "http://x").searchParams.get("error") ?? "Not allowed." };
  }
}
