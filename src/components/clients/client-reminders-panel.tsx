import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { clientRuleCoverage, getClientRule } from "@/lib/email/client-reminder-rules";
import { DEFAULT_PLAN, describePlan } from "@/lib/email/reminder-plan";
import { emailConfigured } from "@/lib/email/send-document";
import { todayIst } from "@/lib/dates";
import { planToText } from "@/components/share/reminder-plan-fields";
import { ClientRemindersForm } from "./client-reminders-form";

/** "Automatic reminders for this client": loads the saved rule, what it would cover today, and the saved addresses on the server. */
export async function ClientRemindersPanel({ workspaceId, clientId }: { workspaceId: string; clientId: string }) {
  const db = getDb();
  const [client, profile, rule, cover] = await Promise.all([getClient(db, workspaceId, clientId), getBusinessProfile(db, workspaceId), getClientRule(db, workspaceId, clientId), clientRuleCoverage(db, workspaceId, clientId, todayIst())]);
  const active = rule?.active ? rule : null;
  const plan = rule ? { firstAfterDays: rule.firstAfterDays, everyDays: rule.everyDays, max: rule.maxCount } : DEFAULT_PLAN;
  return (
    <ClientRemindersForm
      clientId={clientId}
      configured={emailConfigured()}
      defaultTo={rule?.toEmail ?? client?.email ?? ""}
      defaultReplyTo={rule?.replyTo ?? profile.email ?? ""}
      plan={planToText(plan)}
      coverage={{ covered: cover.covered.length, overdue: cover.covered.filter((x) => x.overdue).length, already: cover.already, noDueDate: cover.noDueDate }}
      rule={active ? { to: active.toEmail, planLabel: describePlan(plan) } : null}
    />
  );
}
