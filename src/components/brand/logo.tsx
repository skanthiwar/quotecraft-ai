export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight ${
        light ? "text-white" : "text-ink"
      }`}
    >
      <span
        className="grid size-7 place-items-center rounded-sm bg-ai text-[15px] text-[#e2c27d] ring-1 ring-gold/40"
        aria-hidden
      >
        Q
      </span>
      QuoteCraft
    </span>
  );
}
