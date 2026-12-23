import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Overview · QuoteCraft AI" };

// Real figures arrive in M10 from the database. Until then every value is
// an honest zero or a dash, never fake analytics.
const stats = [
  { label: "Total quoted value", value: "₹0", note: "No quotations yet", hero: true },
  { label: "Proposals", value: "0", note: "" },
  { label: "Accepted", value: "0", note: "" },
  { label: "Conversion", value: "–", note: "Accepted ÷ sent" },
];

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Here is where your quotes stand."
        actions={
          <>
            <Button variant="secondary">New quotation</Button>
            <Button variant="ai">✦ Generate proposal</Button>
          </>
        }
      />

      <section
        aria-label="Key figures"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        {stats.map((s) => (
          <div
            key={s.label}
            className={`rounded-lg border p-5 shadow-sm ${
              s.hero
                ? "border-ink bg-ink text-white"
                : "border-border bg-surface"
            }`}
          >
            <div
              className={`text-xs font-semibold ${s.hero ? "text-[#aeb5cc]" : "text-ink-2"}`}
            >
              {s.label}
            </div>
            <div className="num mt-1.5 font-display text-[28px] font-bold tracking-tight">
              {s.value}
            </div>
            {s.note && (
              <div className={`mt-1 text-xs ${s.hero ? "text-[#aeb5cc]" : "text-ink-3"}`}>
                {s.note}
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="mt-6 rounded-lg border border-dashed border-border bg-surface p-10 text-center">
        <h2 className="text-xl font-bold">No documents yet</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-2">
          Your recent proposals and quotations will appear here once you create
          them.
        </p>
      </section>
    </>
  );
}
