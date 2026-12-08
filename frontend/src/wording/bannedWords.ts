// Spec §15: words the product never shows a student or an instructor.
export const BANNED_WORDS = [
  "risk",
  "at risk",
  "flagged",
  "failing",
  "weak",
  "poor",
  "attempted",
  "lazy",
  "behind",
] as const;

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Banned words found in the text, matched case-insensitively on word boundaries. */
export function findBannedWords(text: string): string[] {
  return BANNED_WORDS.filter((word) => new RegExp(`\\b${escape(word).replace(/ /g, "\\s+")}\\b`, "i").test(text));
}

/** Throws if the text contains a banned word. */
export function assertNoBannedWords(text: string): void {
  const found = findBannedWords(text);
  if (found.length > 0) {
    throw new Error(`Banned wording found: ${found.map((w) => `"${w}"`).join(", ")}`);
  }
}
