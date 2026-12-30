import { STATE_OPTIONS, canonicalState } from "@/lib/gst/states";
import { inputClass } from "./text-field";

/**
 * A state drop-down for the business and client forms (the GST state list, official spellings). A value saved before this list existed
 * and that we cannot read stays visible as its own option, marked, so nothing is silently changed. `warning` is a soft "please check"
 * line (for example, GSTIN and state disagree); `error` is the server's refusal.
 */
export function StateSelect({
  value,
  onChange,
  error,
  warning,
  className = "",
  name = "state",
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
  warning?: string | null;
  className?: string;
  name?: string;
}) {
  const known = canonicalState(value);
  const unreadable = value.trim() !== "" && !known;
  return (
    <label className={`grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 ${className}`}>
      State
      <select
        name={name}
        value={known ?? value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error || unreadable ? true : undefined}
        className={`${inputClass} font-normal ${error || unreadable ? "border-danger" : "border-border"}`}
      >
        <option value="">Select state</option>
        {unreadable && <option value={value}>{value} (not recognised)</option>}
        {STATE_OPTIONS.map((s) => (
          <option key={s.code} value={s.name}>
            {s.name}
          </option>
        ))}
      </select>
      {error ? (
        <span role="alert" className="font-medium text-danger">{error}</span>
      ) : unreadable ? (
        <span role="alert" className="font-medium text-danger">Choose a state from the list.</span>
      ) : warning ? (
        <span role="status" className="font-medium text-warning-ink">{warning}</span>
      ) : null}
    </label>
  );
}
