/** Cleaning and checking AI text before it goes anywhere near a document. */

/**
 * Turns whatever the model wrote into the plain text the proposal editor understands: paragraphs
 * separated by a blank line, and "- " bullets. Removes markdown and control characters, and caps the length.
 */
export function cleanBody(raw: string, max = 1500): string {
  let t = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "") // control characters, but keep newlines
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "") // markdown headings
        .replace(/^\s*[*•·]\s+/, "- ") // other bullet styles
        .replace(/^\s*\d+[.)]\s+/, "- ") // numbered list
        .replace(/(\*\*|__)(.+?)\1/g, "$2") // bold
        .replace(/`+/g, "")
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (t.length > max) {
    t = t.slice(0, max);
    const cut = Math.max(t.lastIndexOf("\n"), t.lastIndexOf(". "), t.lastIndexOf(" "));
    if (cut > max * 0.6) t = t.slice(0, cut + 1).trim();
  }
  return t;
}

/**
 * True if the text states an amount of money. The AI is never allowed to put prices in a document:
 * prices come from the user and totals from our calculation engine.
 */
export function containsPrice(text: string): boolean {
  return (
    /(?:₹|\brs\.?|\binr\b|\busd\b|\beur\b|\bgbp\b|[$€£])\s*\d/i.test(text) ||
    /\d[\d,.]*\s*(?:rupees?|inr|usd|dollars?|euros?|pounds?|lakhs?|lacs?|crores?|k\b)/i.test(text)
  );
}
