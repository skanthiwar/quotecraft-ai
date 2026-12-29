import { SITE } from "@/lib/site";

/** The support address as a link, or an honest note when none has been set up yet. */
export function ContactLine() {
  return SITE.supportEmail ? (
    <a href={`mailto:${SITE.supportEmail}`} className="font-semibold text-link hover:text-link-hover hover:underline [overflow-wrap:anywhere]">
      {SITE.supportEmail}
    </a>
  ) : (
    <span className="font-semibold">a support email address that is being set up</span>
  );
}
