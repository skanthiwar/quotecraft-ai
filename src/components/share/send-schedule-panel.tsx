import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { addDays, formatIsoDate, todayIst } from "@/lib/dates";
import { getSendSchedule, MAX_SCHEDULE_DAYS } from "@/lib/email/scheduled-send";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
import { SendScheduleForm } from "./send-schedule-form";

/**
 * "Schedule sending" for one draft or Sent invoice. Loads on the server: the client's saved email, the business email for
 * replies, the current schedule and what became of it. The caller renders it only for a draft or Sent invoice; the server
 * checks that again when a send is scheduled and again when it runs.
 */
export async function SendSchedulePanel({ workspaceId, documentId, clientId, isDraft }: { workspaceId: string; documentId: string; clientId: string | null; isDraft: boolean }) {
  const db = getDb();
  const [client, profile, schedule] = await Promise.all([clientId ? getClient(db, workspaceId, clientId) : null, getBusinessProfile(db, workspaceId), getSendSchedule(db, workspaceId, documentId)]);
  const today = todayIst();
  return (
    <SendScheduleForm
      documentId={documentId}
      isDraft={isDraft}
      configured={emailConfigured()}
      sandbox={isSandboxSender(process.env.EMAIL_FROM)}
      defaultTo={schedule?.toEmail ?? client?.email ?? ""}
      defaultReplyTo={schedule?.replyTo ?? profile.email ?? ""}
      minDate={addDays(today, 1)}
      maxDate={addDays(today, MAX_SCHEDULE_DAYS)}
      schedule={schedule ? { status: schedule.status, sendDate: schedule.sendDate, sendLabel: formatIsoDate(schedule.sendDate), to: schedule.toEmail, note: schedule.note, message: schedule.message } : null}
    />
  );
}
