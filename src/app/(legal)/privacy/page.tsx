import Link from "next/link";
import { ContactLine } from "@/components/legal/contact-line";
import { Bullets, LegalPage, Section } from "@/components/legal/legal-ui";
import { SITE } from "@/lib/site";

export const metadata = {
  title: "Privacy policy · QuoteCraft AI",
  description: "What QuoteCraft AI collects, why, who it is shared with, how long it is kept, and how you can export or delete it.",
};

export default function Page() {
  return (
    <LegalPage
      title="Privacy policy"
      updated={SITE.legalUpdated}
      intro={
        <p>
          This explains in plain words what {SITE.product} collects, why, who else handles it, and what you can do about it. {SITE.product} is run by {SITE.operator}, an individual in India (“we”). Questions about any of this: <ContactLine />.
        </p>
      }
    >
      <Section title="What we collect">
        <Bullets
          items={[
            <><strong>Your account:</strong> your name, your email address, and your password, which we keep only as a one-way scrambled value (a hash) and can never read.</>,
            <><strong>What you put into the product:</strong> your business details (name, GSTIN, address, phone, email, website, logo, payment details and UPI ID), your clients (names, emails, phone numbers, GSTIN, addresses, notes), and your proposals, quotations, invoices, credit notes, templates and the payments you record.</>,
            <><strong>Activity records:</strong> a log of important actions in your account (which you can see in Settings), a log of emails you sent through the product (who they went to and whether the email service accepted them), and a count of how many times each private share link, including a client portal link (one private page that lists a client’s issued documents), was opened. The count does not say who opened it.</>,
            <><strong>Your clients’ answers:</strong> when a client accepts or declines a quotation from its private link, we keep the name they typed, their optional note, the time, and their IP address and browser details. Only you can see this, and it is kept as evidence that the answer came from a real visit. If a client tells you they have paid an invoice, we keep the name they typed, the amount, the date and any bank or UPI reference they gave, until you record or dismiss it.</>,
            <><strong>Online payments (optional):</strong> if you connect Razorpay, your encrypted Razorpay keys and, for each online payment started on an invoice, its amount, status and Razorpay payment id. Your keys are not included in your data export.</>,
            <><strong>Technical data:</strong> a sign-in cookie, and IP addresses used briefly to limit abuse (for example too many sign-in attempts).</>,
          ]}
        />
        <p>We do not collect anything you do not put in or do through the product, and we do not run advertising or analytics trackers on it.</p>
      </Section>

      <Section title="How we use it">
        <Bullets
          items={[
            "To run the product: to save your work, calculate totals, make PDFs, show your documents to the clients you share them with, and send the emails you ask us to send.",
            "To keep it secure and working: sign-in protection, limits on abuse, and fixing faults.",
            "To contact you about your account: for example email confirmation, password reset, or an important change to the service.",
          ]}
        />
        <p>We do not sell your data. We do not use your documents or your clients’ details for advertising.</p>
      </Section>

      <Section title="AI drafting">
        <p>
          If you use AI drafting, the project brief you type (and the titles of the sections to write) are sent to a third-party AI provider, currently Google’s Gemini service, which writes the text. This may change, and we will update this page if it does. The provider’s own terms apply to what it receives, so please do not put confidential or sensitive details in a brief. Prices, taxes and totals are never produced by AI: they are always calculated by our own code. Always read AI text before you send it to a client.
        </p>
      </Section>

      <Section title="Who else handles your data">
        <p>We use a few services to run the product. They process your data for us, only to provide their service:</p>
        <Bullets
          items={[
            <><strong>Vercel:</strong> hosts the website and application.</>,
            <><strong>Neon:</strong> stores the database that holds your account and documents.</>,
            <><strong>Resend:</strong> delivers the emails you send to your clients, and our own emails to you.</>,
            <><strong>An AI provider</strong> (see above): only when you use AI drafting.</>,
            <><strong>Razorpay:</strong> only if and when paid plans are switched on and you choose to subscribe. Separately, if you connect your own Razorpay account for online invoice payments, your clients pay on Razorpay’s page and the money goes to your account; we keep your Razorpay keys encrypted, never see a client’s card or bank details, and keep only the amount, status and Razorpay payment id.</>,
          ]}
        />
        <p>These providers may process data on servers outside India. When you email a document, the recipient sees your business name and can reply to your business email address.</p>
      </Section>

      <Section title="Cookies">
        <p>We use one essential cookie to keep you signed in. We do not use advertising or tracking cookies.</p>
      </Section>

      <Section title="Your clients’ information">
        <p>
          You decide which details about your clients you enter, and you are responsible for having the right to use them for quotations and invoices. We handle that information on your behalf, only to provide the product to you.
        </p>
      </Section>

      <Section title="Keeping and deleting your data">
        <Bullets
          items={[
            <><strong>Export:</strong> Settings → Your data lets you download a copy of everything we hold about your account.</>,
            <><strong>Delete:</strong> Settings → Your data lets you delete your account. This permanently deletes your data from our database. Our database provider may keep protected backups for a short, limited time before they expire.</>,
            "We keep your data while your account exists. Some records we must keep by law, if any, are kept only as long as the law requires.",
          ]}
        />
      </Section>

      <Section title="Your rights">
        <p>
          Under India’s Digital Personal Data Protection Act, 2023 you can ask to see, correct or delete your personal data, and you can complain if you think we have mishandled it. You can do most of this yourself in the product (edit your details, export, delete). For anything else, write to <ContactLine /> and we will reply as soon as we can; we aim to do so within 30 days.
        </p>
        <p>
          <strong>Grievance contact:</strong> {SITE.operator}, <ContactLine />.
        </p>
      </Section>

      <Section title="Security">
        <p>
          We use encrypted connections (HTTPS), store passwords only as hashes, keep each business’s data separate from every other, and limit repeated sign-in attempts. No system is perfectly secure. If something goes wrong that affects your data, we will tell you as the law requires.
        </p>
      </Section>

      <Section title="Children">
        <p>{SITE.product} is for businesses and is not meant for anyone under 18.</p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          If we change this policy we will update the date at the top, and tell you in the product or by email if the change matters. See also our <Link href="/terms" className="font-semibold text-link hover:text-link-hover hover:underline">Terms of use</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
