-- BrainChat: answer feedback (thumbs up/down with an optional correction) and the nightly
-- learning job's marker. Additive: nullable columns plus one constant default, so no table rewrite.
ALTER TABLE "main_brain_chat_messages" ADD COLUMN "feedback" INTEGER;
ALTER TABLE "main_brain_chat_messages" ADD COLUMN "feedback_note" TEXT;
ALTER TABLE "main_brain_chat_messages" ADD COLUMN "feedback_at" TIMESTAMP(3);
ALTER TABLE "main_brain_chat_messages" ADD COLUMN "learned_at" TIMESTAMP(3);
-- A constant default: no table rewrite on Postgres 11+.
ALTER TABLE "main_brain_chat_messages" ADD COLUMN "learn_attempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "main_brain_chat_messages_learned_at_created_at_idx" ON "main_brain_chat_messages"("learned_at", "created_at");
