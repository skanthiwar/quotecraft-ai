"use client";

/**
 * Last-resort page: shown only if the top-level layout itself crashes (the normal error page cannot render then).
 * It must bring its own <html> and <body>, and uses plain inline styles so it needs nothing that might be broken.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", background: "#f5f1ea", color: "#17140f" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px 16px" }}>
          <div style={{ maxWidth: 440, textAlign: "center" }}>
            <h1 style={{ fontSize: 28, margin: 0 }}>Something went wrong</h1>
            <p style={{ marginTop: 12, lineHeight: 1.6, color: "#4f4a42" }}>
              That did not work, and it was not your fault. Your saved documents are safe. Please try again, and if it keeps happening, come back in a few minutes.
            </p>
            <button type="button" onClick={reset} style={{ marginTop: 24, padding: "12px 20px", borderRadius: 10, border: 0, background: "#1d2124", color: "#fff", fontSize: 16, fontWeight: 600, cursor: "pointer" }}>
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
