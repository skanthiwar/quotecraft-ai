import Link from "next/link";
import { ContactLine } from "@/components/legal/contact-line";
import { Bullets, LegalPage, Section } from "@/components/legal/legal-ui";
import { SITE } from "@/lib/site";

export const metadata = {
  title: "Terms of use · QuoteCraft AI",
  description: "The rules for using QuoteCraft AI: what it does and does not do, your responsibilities, the free period and what comes after.",
};

export default function Page() {
  return (
    <LegalPage
      title="Terms of use"
      updated={SITE.legalUpdated}
      intro={
        <p>
          By creating an account or using {SITE.product} you agree to these terms. {SITE.product} is run by {SITE.operator}, an individual in India (“we”). Please also read our{" "}
          <Link href="/privacy" className="font-semibold text-link hover:text-link-hover hover:underline">Privacy policy</Link>.
        </p>
      }
    >
      <Section title="1. Who can use it">
        <p>You must be at least 18 and be using {SITE.product} for a business or professional purpose, such as a freelancer or a small agency. You are responsible for your account and for keeping your password safe.</p>
      </Section>

      <Section title="2. What the product is">
        <p>
          {SITE.product} helps you write proposals and quotations, issue GST invoices and credit notes, record payments, and share or email these to your clients. It is a beta product: features can change, and we cannot promise it will always be available or free of mistakes.
        </p>
      </Section>

      <Section title="3. You are responsible for tax and legal correctness">
        <Bullets
          items={[
            "Totals, GST and rounding are calculated by our own code, not by AI. But you must check that the GST rates, HSN/SAC codes, place of supply, invoice details and numbering are right for your business and the law. This is not tax, accounting or legal advice. Please have an accountant check your documents.",
            "The product does not do e-invoicing (IRN / QR). If the law requires it for your turnover, you must use an approved system for that.",
            "AI-written text is a draft. Read and correct it before you send it to anyone.",
          ]}
        />
      </Section>

      <Section title="4. Your content">
        <p>
          Everything you enter belongs to you. You allow us to store and process it only to run the product for you. You promise you have the right to use the information you enter, including your clients’ details, and that it is not unlawful.
        </p>
      </Section>

      <Section title="5. Using it properly">
        <p>Please do not use the product to break the law, to send unwanted or misleading email, to attack or overload it, to try to reach another person’s data, or to copy or resell it. Email features are for writing to your own clients about your own work.</p>
      </Section>

      <Section title="6. Emails, share links, online acceptance and UPI">
        <Bullets
          items={[
            "“Sent” means the email service accepted the message. We cannot promise it reached an inbox or was read.",
            "Anyone with a private share link can open that document, so share links carefully. You can turn a link off at any time.",
            "When a client accepts a quotation online, we record their typed name and ticked confirmation. This is a record of their confirmation, not a guaranteed legal electronic signature. If it matters for a contract, take your own advice.",
            "Pay by UPI is a shortcut that fills in your UPI ID and the amount. The money goes straight from your client to you. We do not handle or see it, and nothing is marked paid until you record the payment.",
          ]}
        />
      </Section>

      <Section title="7. Free period and paid plans">
        <p>
          The product is free for an introductory period. After that, continuing to use it, or some of its features, may need a paid subscription. When that is about to happen we will show a clear message in the product and email you first. You are never charged without you choosing to subscribe, and you can always export your data, even if you decide not to subscribe.
        </p>
      </Section>

      <Section title="8. Ending your use">
        <p>You can delete your account at any time in Settings, after which your data is deleted as described in the privacy policy. We may suspend or close an account that breaks these terms or puts others or the service at risk, and we will tell you why where we can.</p>
      </Section>

      <Section title="9. No guarantees, and limits on our liability">
        <p>
          The product is provided “as is”. To the extent the law allows, we are not responsible for indirect or consequential losses, for lost profits, or for losses that come from relying on the product without checking its output, and our total responsibility to you for any claim is limited to the amount you paid us for the product in the 12 months before the claim. Nothing in these terms limits anything the law does not allow us to limit.
        </p>
      </Section>

      <Section title="10. Changes and law">
        <p>We may update these terms and will change the date above; if a change matters we will tell you in the product or by email, and continuing to use the product after that means you accept it. These terms are governed by the laws of India.</p>
      </Section>

      <Section title="11. Contact">
        <p>
          Questions about these terms: <ContactLine />. You can also use the <Link href="/contact" className="font-semibold text-link hover:text-link-hover hover:underline">contact page</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
