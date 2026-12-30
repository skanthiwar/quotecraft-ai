import type { SettingsSection } from "@/lib/settings-sections";

/** "Jump to" links at the top of Settings. One scrolling row on a phone (nothing wraps off screen), a normal row on a wide screen. */
export function SettingsNav({ sections }: { sections: SettingsSection[] }) {
  if (sections.length < 3) return null;
  return (
    <nav aria-label="Jump to a part of Settings" className="mb-4 -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ul className="flex w-max items-center gap-2 md:w-auto md:flex-wrap">
        {sections.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} className="inline-flex h-9 items-center whitespace-nowrap rounded-full border border-border bg-surface px-3.5 text-sm font-medium text-ink-2 hover:border-indigo hover:text-ink">
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
