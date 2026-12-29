import Link from "next/link";
import { ContactLine } from "@/components/legal/contact-line";
import { Bullets, LegalPage, Section } from "@/components/legal/legal-ui";
import { SITE } from "@/lib/site";

export const metadata = {
  title: "Contact · QuoteCraft AI",
  description: "How to reach QuoteCraft AI for help, feedback or a privacy request.",
};

export default function Page() {
  return (
    <LegalPage
      title="Contact"
      intro={
        <p>
          {SITE.product} is run by {SITE.operator}. A real person reads every message.
        </p>
      }
    >
      <Section title="Email">
        <p>
          <ContactLine />
        </p>
        <p>We aim to reply within a few working days.</p>
      </Section>

      <Section title="What to write about">
        <Bullets
          items={[
            "Help using the product, or something that looks wrong. Tell us what you were doing and what you expected.",
            "Feedback and ideas. This is a beta, and early users shape what we build next.",
            <>A privacy request: to see, correct or delete your data. You can export or delete your account yourself in Settings. See the <Link href="/privacy" className="font-semibold text-link hover:text-link-hover hover:underline">Privacy policy</Link>.</>,
          ]}
        />
      </Section>

      <Section title="Please do not send">
        <p>Passwords or secret keys. We will never ask for them. If you need to show us a document, remove or hide anything private first.</p>
      </Section>
    </LegalPage>
  );
}
