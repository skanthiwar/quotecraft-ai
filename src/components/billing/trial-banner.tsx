import Link from "next/link";
import { formatIsoDate } from "@/lib/dates";
import type { TrialState } from "@/lib/billing/trial";

/** Slim strip at the top of the app while the free introductory period runs. Quiet at first, clearer in the last days. */
export function TrialBanner({ state }: { state: Extract<TrialState, { phase: "trial" }> }) {
  const left = state.daysLeft === 1 ? "1 day left" : `${state.daysLeft} days left`;
  return (
    <div
      role="status"
      className={`mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm ${
        state.endingSoon ? "border-warning-ink/30 bg-warning-bg text-warning-ink" : "border-border bg-lavender-soft text-ink-2"
      }`}
    >
      <p className="min-w-0">
        <strong className="font-semibold">Free trial: {left}.</strong>{" "}
        {state.endingSoon
          ? `It ends on ${formatIsoDate(state.endsOn)}. After that you keep your account and data, with the Free plan's monthly limits, unless you subscribe.`
          : `Everything is included until ${formatIsoDate(state.endsOn)}.`}
      </p>
      <Link href="/settings/billing" className="flex-none font-semibold text-link hover:text-link-hover hover:underline">See plans</Link>
    </div>
  );
}
