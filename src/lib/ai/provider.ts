/**
 * The only place that talks to an AI company. Everything else works with the small `AiProvider`
 * interface, so a different provider (or a fake in tests) can be swapped in without touching the rest.
 * Nothing here ever logs the prompt, the reply or the key.
 */
export interface CompleteArgs {
  system: string;
  user: string;
  /** Name and JSON Schema of the reply. The provider is told to answer in exactly this shape. */
  schemaName: string;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
}

export interface CompleteResult {
  json: unknown;
  inputTokens: number;
  outputTokens: number;
}

export interface AiProvider {
  complete(args: CompleteArgs): Promise<CompleteResult>;
}

export type AiErrorKind =
  | "unavailable" // our key was refused or the account has no balance: the owner must fix it
  | "busy" // the provider asked us to slow down
  | "timeout"
  | "bad_output" // an answer we cannot use (cut off, refused, not the shape we asked for)
  | "failed";

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface OpenAiOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  /** For tests. */
  fetchImpl?: typeof fetch;
}

export function createOpenAiProvider({ apiKey, model, timeoutMs = 45_000, fetchImpl = fetch }: OpenAiOptions): AiProvider {
  return {
    async complete({ system, user, schemaName, schema, maxOutputTokens }) {
      let res: Response;
      try {
        res = await fetchImpl("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
            max_completion_tokens: maxOutputTokens,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) throw new AiError("timeout", "The AI service took too long.");
        throw new AiError("failed", "Could not reach the AI service.");
      }

      if (res.status === 401 || res.status === 403) throw new AiError("unavailable", "The AI service refused our key.");
      if (res.status === 402) throw new AiError("unavailable", "The AI account has no balance.");
      if (res.status === 429) throw new AiError("busy", "The AI service is busy or out of quota.");
      if (!res.ok) throw new AiError("failed", `The AI service answered ${res.status}.`);

      let body: {
        choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      try {
        body = await res.json();
      } catch {
        throw new AiError("bad_output", "The AI service sent an unreadable answer.");
      }
      const choice = body.choices?.[0];
      if (!choice || choice.message?.refusal) throw new AiError("bad_output", "The AI service declined to answer.");
      if (choice.finish_reason === "length") throw new AiError("bad_output", "The AI answer was cut off.");
      const content = choice.message?.content;
      if (!content) throw new AiError("bad_output", "The AI service sent an empty answer.");
      let json: unknown;
      try {
        json = JSON.parse(content);
      } catch {
        throw new AiError("bad_output", "The AI answer was not valid JSON.");
      }
      return { json, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
    },
  };
}

/**
 * The provider for this deployment, or null when AI drafting is not switched on (no OPENAI_API_KEY).
 * OPENAI_MODEL picks the model; check the provider's current model list and pricing when you set it.
 */
export function getProvider(): AiProvider | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return createOpenAiProvider({ apiKey, model: process.env.OPENAI_MODEL || "gpt-4o-mini" });
}

export const isAiEnabled = () => Boolean(process.env.OPENAI_API_KEY);
