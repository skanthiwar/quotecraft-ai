import { getSession } from "@/lib/auth/session";
import { SignOutButton } from "./sign-out-button";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

/** Server component: reads the signed-in user. Must be rendered inside <Suspense>. */
export async function UserMenu() {
  const session = await getSession();
  if (!session) return null;
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-xs leading-tight sm:block">
        <div className="font-semibold">{session.user.name}</div>
        <div className="text-ink-3">{session.user.email}</div>
      </div>
      <div
        className="grid size-8.5 place-items-center rounded-full bg-lavender text-[13px] font-bold text-indigo-hover"
        aria-hidden
      >
        {initials(session.user.name)}
      </div>
      <SignOutButton />
    </div>
  );
}
