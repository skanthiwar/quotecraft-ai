// Writes the transactional emails to design/email-previews/*.html so you can
// open them in a browser while designing. Run:  pnpm email:preview
// (Node runs the TypeScript template file directly; no build step needed.)
import { mkdirSync, writeFileSync } from "node:fs";
import { resetPasswordEmail, verificationEmail } from "../src/lib/email/templates.ts";

const outDir = new URL("../design/email-previews/", import.meta.url);
mkdirSync(outDir, { recursive: true });

const samples = {
  "verify-email.html": verificationEmail({
    to: "asha@example.com",
    name: "Asha Rao",
    url: "https://quotecraft-ai.vercel.app/api/auth/verify-email?token=eyJhbGciOiJIUzI1NiJ9.sample&callbackURL=%2Fdashboard",
  }),
  "reset-password.html": resetPasswordEmail({
    to: "asha@example.com",
    name: "Asha Rao",
    url: "https://quotecraft-ai.vercel.app/reset-password/sample-token?callbackURL=%2Freset-password",
  }),
};

for (const [file, message] of Object.entries(samples)) {
  writeFileSync(new URL(file, outDir), message.html);
  console.log(`wrote design/email-previews/${file}  (subject: ${message.subject})`);
}
