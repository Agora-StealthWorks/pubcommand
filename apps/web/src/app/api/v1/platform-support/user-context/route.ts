import { userContextResponse } from "@/features/platform-support/api";

export const dynamic = "force-dynamic";

/** get_user_context (ElevenLabs tool): who the person behind ?token= is, looked up on the server. Key: pcs_… */
export const GET = userContextResponse;
