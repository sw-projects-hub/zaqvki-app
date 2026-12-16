/** Splits a search query into lowercase tokens so callers can match each
 * one independently (AND semantics) instead of requiring one exact
 * contiguous substring -- "Cardholder Green" should still find
 * "LVTN - Golf Club Foldable Cardholder - Green". */
export function searchTokens(term: string): string[] {
  return term.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
