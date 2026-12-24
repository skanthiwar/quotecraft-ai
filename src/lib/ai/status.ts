import type { AppDb } from "@/db";
import { getUsage, monthOf } from "./limits";
import { isAiEnabled } from "./provider";

export interface AiStatus {
  enabled: boolean;
  used: number;
  limit: number;
}

/** What the editors need to know: is AI switched on, and how many drafts are left this month. */
export async function getAiStatus(db: AppDb, workspaceId: string, today: string): Promise<AiStatus> {
  return { enabled: isAiEnabled(), ...(await getUsage(db, workspaceId, monthOf(today))) };
}
