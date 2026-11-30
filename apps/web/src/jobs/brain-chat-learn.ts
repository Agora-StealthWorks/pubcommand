import { defineJob } from "@/lib/jobs/types";
import { learnFromChats } from "@/features/brain-chat/learn";

/**
 * BrainChat learning: every night, read finished BrainChat answers once each and save facts,
 * corrections, insights and staff preferences as flagged notes in the Master Brain's
 * "BrainChat learnings" folder (#needs-review). A thumbs down is always read; other answers pass
 * Jev's quick filter first when JEV_API_KEY is set. Returns counts only.
 */
export const brainChatLearn = defineJob({
  name: "brain.chat-learn",
  description: "Save what BrainChat conversations taught (facts, corrections, insights) as flagged Master Brain notes.",
  schedule: "17 6 * * *",
  async run() {
    return learnFromChats();
  },
});
