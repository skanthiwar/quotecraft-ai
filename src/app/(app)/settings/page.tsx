import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { GatewayForm } from "@/components/settings/gateway-form";
import { NumberingForm } from "@/components/settings/numbering-form";
import { OwnerDigestForm } from "@/components/settings/owner-digest-form";
import { BusinessProfileForm } from "@/components/settings/business-profile-form";
import { DocumentDefaultsForm } from "@/components/settings/document-defaults-form";
import { SettingsNav } from "@/components/settings/settings-nav";
import { SignatureCard } from "@/components/settings/signature-card";
import { settingsSections } from "@/lib/settings-sections";
import { getDb } from "@/db";
import { EinvoiceSetting } from "@/components/settings/einvoice-setting";
import { getEinvoiceEnabled } from "@/lib/einvoice/record";
import { ActivityLog } from "@/components/settings/activity-log";
import { InstallApp } from "@/components/settings/install-app";
import { YourData } from "@/components/settings/your-data";
import { listAudit } from "@/lib/audit";
import { TeamPanel } from "@/components/settings/team-panel";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getOpenOffer, handoverBlock } from "@/lib/team/ownership";
import { MAX_MEMBERS, listMembers, listMyWorkspaces, listPendingInvites } from "@/lib/team/repo";
import { getBusinessProfile, getDocumentDefaults } from "@/lib/business/profile";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { getNumberStyle, peekNextNumber, yearLabel } from "@/lib/documents/numbers";
import { getGatewayStatus } from "@/lib/payments/gateway";
import { getDigestSetting } from "@/lib/email/owner-digest";
import { emailConfigured } from "@/lib/email/send-document";

export const metadata = { title: "Settings · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const db = getDb();
  const role = session.role;
  const ws = session.workspaceId;
  // Each part of the page loads only for a role that may see it. The server checks the matching actions again.
  const [p, activity, digest, gateway, numberStyle, nextFinancial, nextCalendar, members, invites, mine, einvoiceOn, offer, blocked, docDefaults] = await Promise.all([
    can(role, "settings") ? getBusinessProfile(db, ws) : null,
    can(role, "activity") ? listAudit(db, ws, 100) : null,
    can(role, "digest") ? getDigestSetting(db, ws) : null,
    can(role, "gateway") ? getGatewayStatus(db, ws) : null,
    can(role, "settings") ? getNumberStyle(db, ws) : null,
    can(role, "settings") ? peekNextNumber(db, ws, "financial") : null,
    can(role, "settings") ? peekNextNumber(db, ws, "calendar") : null,
    listMembers(db, ws),
    can(role, "team") ? listPendingInvites(db, ws) : [],
    listMyWorkspaces(db, session.user.id),
    can(role, "settings") ? getEinvoiceEnabled(db, ws) : null,
    getOpenOffer(db, ws),
    can(role, "ownership") ? handoverBlock(db, ws) : null,
    can(role, "settings") ? getDocumentDefaults(db, ws) : null,
  ]);
  const workspaceName = mine.find((m) => m.id === ws)?.name ?? "Your workspace";
  const today = todayIst();
  return (
    <>
      <PageHeader title="Settings" description={can(role, "settings") ? "Your business profile and logo, used on every quotation and proposal." : "Your access to this workspace. Business settings are managed by the owner."} />
      {can(role, "billing") && (
        <p className="mb-4 text-sm text-ink-2">
          Your plan, usage and payments: <Link href="/settings/billing" className="font-semibold text-link hover:text-link-hover hover:underline">Plan &amp; billing</Link>
        </p>
      )}
      <SettingsNav sections={settingsSections({ profile: !!(p && numberStyle), einvoice: einvoiceOn !== null, gateway: !!gateway, digest: !!digest, activity: !!activity, dataExport: can(role, "data_export") })} />
      {p && numberStyle && nextFinancial && nextCalendar && (
      <>
      <div id="business" className="scroll-mt-24">
      <BusinessProfileForm
        initial={{
          businessName: p.businessName,
          gstin: p.gstin ?? "",
          address: p.address ?? "",
          city: p.city ?? "",
          state: p.state ?? "",
          pincode: p.pincode ?? "",
          email: p.email ?? "",
          phone: p.phone ?? "",
          website: p.website ?? "",
          paymentDetails: p.paymentDetails ?? "",
          upiId: p.upiId ?? "",
          defaultTerms: p.defaultTerms ?? "",
          accentColor: p.accentColor ?? "",
        }}
        hasLogo={p.hasLogo}
        logoVersion={p.logoUpdatedAt?.getTime() ?? 0}
      />
      </div>
      <SignatureCard hasSignature={p.hasSignature} version={p.signatureUpdatedAt?.getTime() ?? 0} />
      {docDefaults && <DocumentDefaultsForm initial={docDefaults} />}
      <div id="numbering" className="scroll-mt-24">
      <NumberingForm style={numberStyle} examples={{ financial: nextFinancial, calendar: nextCalendar }} yearLabels={{ financial: yearLabel("financial", today), calendar: yearLabel("calendar", today) }} />
      </div>
      </>
      )}
      {einvoiceOn !== null && <div id="einvoice" className="scroll-mt-24"><EinvoiceSetting enabled={einvoiceOn} /></div>}
      {gateway && <div id="payments" className="scroll-mt-24"><GatewayForm status={gateway} /></div>}
      {digest && <div id="daily-email" className="scroll-mt-24"><OwnerDigestForm enabled={digest.enabled} configured={emailConfigured()} email={session.user.email} lastSentLabel={digest.lastSentOn ? formatIsoDate(digest.lastSentOn) : null} /></div>}
      <div id="team" className="scroll-mt-24">
      <TeamPanel
        workspaceName={workspaceName}
        myUserId={session.user.id}
        myRole={role}
        members={members.map((m) => ({ userId: m.userId, name: m.name, email: m.email, role: m.role }))}
        invites={invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresLabel: formatIsoDate(todayIst(i.expiresAt)) }))}
        maxMembers={MAX_MEMBERS}
        canManageTeam={can(role, "team")}
        offer={offer ? { fromName: offer.fromName, toUserId: offer.toUserId, toName: offer.toName, expiresLabel: formatIsoDate(todayIst(offer.expiresAt)) } : null}
        handoverBlockedReason={blocked}
      />
      </div>
      <div id="install" className="scroll-mt-24"><InstallApp /></div>
      {activity && <div id="activity" className="scroll-mt-24"><ActivityLog now={new Date().toISOString()} rows={activity.map((r) => ({ id: r.id, action: r.action, summary: r.summary, ip: r.ip, createdAt: r.createdAt.toISOString() }))} /></div>}
      {can(role, "data_export") && <div id="your-data" className="scroll-mt-24"><YourData /></div>}
    </>
  );
}
