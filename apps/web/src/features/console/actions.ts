"use server";

import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { requireBrainStaff } from "../main-brain/staff";
import { reframeMainBrainNotes } from "../main-brain/lens";
import { copyPackagerIntoConsole, copyVideosIntoConsole, learnUpEverywhere, syncPromosToMasterBrain } from "./past-data";

const BACK = "/brain/past";

function go(kind: "error" | "notice", message: string): never {
  redirect(`${BACK}?${kind}=${encodeURIComponent(message)}`);
}

/**
 * One click: every promo analysis and app-taught note (deleted organizations
 * included) into the Master Brain, then a batch of videos and Packager training
 * examples copied into the console (promos are never copied: the console reads
 * the originals). Safe to run again: it only
 * fills what is missing. Large backlogs take a few clicks (batches).
 */
export async function bringPastDataOver() {
  const staff = await requireBrainStaff();
  try {
    const learned = await learnUpEverywhere();
    const promoNotes = await syncPromosToMasterBrain();
    const videos = await copyVideosIntoConsole({ limit: 60 });
    const packager = await copyPackagerIntoConsole();
    await reframeMainBrainNotes();
    await appendPlatformAudit({
      actorId: staff.userId,
      action: "console.past_data.brought_over",
      targetType: "platform",
      targetId: null,
      metadata: { learned: learned.created ?? 0, promoNotes: promoNotes.created ?? 0, examples: packager.examples ?? 0, videos: videos.copied ?? 0 },
    });
    const left = videos.remaining ?? 0;
    go(
      "notice",
      `Master Brain: ${(learned.created ?? 0) + (promoNotes.created ?? 0)} notes added. Console: ${packager.examples} training examples and ${videos.copied} videos copied.` +
        (left ? ` ${left} more to copy — press the button again.` : " Everything is over."),
    );
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    go("error", error instanceof Error ? error.message : "Bringing the past data over failed.");
  }
}
