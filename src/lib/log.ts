/**
 * One-line JSON logs. Vercel keeps these in the project's Logs tab, where they can be searched
 * ("level":"error") and forwarded to an alerting service. Never put passwords, tokens or email
 * addresses in `data`: keep to ids, counts and event names.
 */
export type LogLevel = "info" | "warn" | "error";

export function logEvent(level: LogLevel, event: string, data: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...data });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
