/**
 * Plain messages for the database errors two people saving at once can cause (a unique row already there, or a
 * linked row just removed). Other errors are thrown on.
 */
export function raceMessage(error: unknown): string | null {
  const code = (error as { code?: string } | null)?.code;
  if (code === "P2002") return "Someone else just saved the same thing. Reload the page to see it.";
  if (code === "P2003") return "Something this links to was just removed. Reload the page and try again.";
  return null;
}

/** Run a save; a race comes back as { ok: false, error } with a plain message. */
export async function withRaceMessage<T>(save: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await save();
  } catch (error) {
    const message = raceMessage(error);
    if (message) return { ok: false, error: message };
    throw error;
  }
}
