import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { JoinCard } from "@/components/team/join-card";
import { buttonClasses } from "@/components/ui/button";
import { getDb } from "@/db";
import { roleDescriptions, roleLabels } from "@/lib/auth/permissions";
import { getUserFromRequestHeaders } from "@/lib/auth/session";
import { previewInvite } from "@/lib/team/repo";

export const metadata = { title: "Join a workspace · QuoteCraft AI", robots: { index: false, follow: false } };

const shell = "mx-auto mt-16 max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm";

async function Invitation({ params }: { params: Promise<{ token: string }> }) {
  // Every visit must read the database (the invitation may have been cancelled a second ago), so never prerender this.
  await connection();
  const { token } = await params;
  const invite = await previewInvite(getDb(), token);
  if (!invite) {
    return (
      <div className={shell}>
        <h1 className="text-xl font-bold">This invitation is not valid</h1>
        <p className="mt-2 text-sm text-ink-2">It may have expired, been cancelled, or already been used. Ask the person who invited you to send a new one.</p>
        <Link href="/sign-in" className={`${buttonClasses("secondary")} mt-5`}>Go to sign in</Link>
      </div>
    );
  }
  const user = await getUserFromRequestHeaders();
  const next = encodeURIComponent(`/join/${token}`);
  return (
    <div className={shell}>
      <h1 className="text-xl font-bold">Join {invite.workspaceName}</h1>
      <p className="mt-2 text-sm text-ink-2">
        You have been invited as <strong>{roleLabels[invite.role]}</strong>. {roleDescriptions[invite.role]}
      </p>
      <p className="mt-2 text-sm text-ink-2">This invitation is for <strong className="break-all">{invite.email}</strong>.</p>
      <div className="mt-5">
        {user ? (
          user.email.toLowerCase() === invite.email ? (
            <JoinCard token={token} />
          ) : (
            <p role="alert" className="rounded-sm border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">
              You are signed in as {user.email}, which is a different address. Sign out, then sign in with {invite.email} to accept.
            </p>
          )
        ) : (
          <div className="grid gap-3">
            <Link href={`/sign-in?next=${next}`} className={`${buttonClasses("primary")} w-full`}>Sign in to accept</Link>
            <Link href="/sign-up" className={`${buttonClasses("secondary")} w-full`}>Create an account</Link>
            <p className="text-xs text-ink-3">New here? Create an account with {invite.email}, confirm your email, then open this invitation link again.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-ink-2">Opening the invitation…</p>}>
      <Invitation params={params} />
    </Suspense>
  );
}
