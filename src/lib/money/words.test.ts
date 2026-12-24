import { describe, expect, it } from "vitest";
import { rupeesInWords, wholeInWords } from "./words";

describe("amount in words (Indian system)", () => {
  it.each([
    [0n, "Zero"],
    [7n, "Seven"],
    [13n, "Thirteen"],
    [20n, "Twenty"],
    [21n, "Twenty-One"],
    [100n, "One Hundred"],
    [101n, "One Hundred One"],
    [999n, "Nine Hundred Ninety-Nine"],
    [1_000n, "One Thousand"],
    [12_345n, "Twelve Thousand Three Hundred Forty-Five"],
    [100_000n, "One Lakh"],
    [147_500n, "One Lakh Forty-Seven Thousand Five Hundred"],
    [9_999_999n, "Ninety-Nine Lakh Ninety-Nine Thousand Nine Hundred Ninety-Nine"],
    [10_000_000n, "One Crore"],
    [10_100_000n, "One Crore One Lakh"],
    [1_000_000_000n, "One Hundred Crore"],
    [123_456_789n, "Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine"],
  ])("%s -> %s", (n, words) => {
    expect(wholeInWords(n)).toBe(words);
  });

  it("writes rupees and paise the way invoices do", () => {
    expect(rupeesInWords(14_750_000n)).toBe("Rupees One Lakh Forty-Seven Thousand Five Hundred Only");
    expect(rupeesInWords(12_050n)).toBe("Rupees One Hundred Twenty and Paise Fifty Only");
    expect(rupeesInWords(5n)).toBe("Rupees Zero and Paise Five Only");
    expect(rupeesInWords(100n)).toBe("Rupees One Only");
    expect(rupeesInWords(0n)).toBe("Rupees Zero Only");
  });

  it("handles the largest amount the engine allows", () => {
    expect(rupeesInWords(10n ** 13n - 1n)).toMatch(/^Rupees .*Crore .*and Paise Ninety-Nine Only$/);
  });

  it("refuses negative amounts", () => {
    expect(() => wholeInWords(-1n)).toThrow(RangeError);
  });
});
