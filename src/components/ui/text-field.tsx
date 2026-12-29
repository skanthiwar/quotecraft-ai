export const inputClass =
  "h-10 w-full rounded-sm border bg-surface px-3 text-sm placeholder:text-ink-3 hover:border-[#c4bcab]";

/** A labelled text input with an inline error or hint. Used by the settings and client forms. */
export function Field({
  label,
  name,
  value,
  onChange,
  error,
  hint,
  placeholder,
  className = "",
  inputMode,
  maxLength,
  disabled,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
  className?: string;
  inputMode?: "numeric" | "decimal" | "tel" | "email" | "url";
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <label className={`grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 ${className}`}>
      {label}
      <input
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        className={`${inputClass} font-normal ${error ? "border-danger" : "border-border"}`}
      />
      {error ? (
        <span className="font-medium text-danger">{error}</span>
      ) : hint ? (
        <span className="font-normal text-ink-3">{hint}</span>
      ) : null}
    </label>
  );
}
