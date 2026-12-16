const SIZE_ORDER: Record<string, number> = {
  "4xs": 0,
  "3xs": 1,
  "xxxs": 1,
  "2xs": 2,
  "xxs": 2,
  xs: 3,
  s: 4,
  small: 4,
  m: 5,
  medium: 5,
  l: 6,
  large: 6,
  xl: 7,
  "2xl": 8,
  xxl: 8,
  "3xl": 9,
  xxxl: 9,
  "4xl": 10,
  xxxxl: 10,
  "5xl": 11,
  "6xl": 12,
};

function sizeRank(size: string): number {
  const key = size.trim().toLowerCase();
  if (key in SIZE_ORDER) return SIZE_ORDER[key];
  const num = Number(key);
  if (key !== "" && !Number.isNaN(num)) return 1000 + num;
  return 100000;
}

export function compareSizes(a: string | null | undefined, b: string | null | undefined): number {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const diff = sizeRank(a) - sizeRank(b);
  if (diff !== 0) return diff;
  return a.localeCompare(b);
}

export function sortBySize<T>(items: T[], getSize: (item: T) => string | null | undefined): T[] {
  return [...items].sort((a, b) => compareSizes(getSize(a), getSize(b)));
}

// Some variants were entered/imported as "2XL", others as "XXL" -- they sort
// together (see SIZE_ORDER above) but were never spelled the same way. This
// canonicalizes display to the letter-repeated style so the same size always
// reads the same everywhere, without rewriting the underlying stored value.
const CANONICAL_SIZE_LABELS: Record<number, string> = {
  0: "4XS",
  1: "XXXS",
  2: "XXS",
  3: "XS",
  4: "S",
  5: "M",
  6: "L",
  7: "XL",
  8: "XXL",
  9: "XXXL",
  10: "XXXXL",
};

export function normalizeSizeLabel(size: string | null | undefined): string {
  const trimmed = (size ?? "").trim();
  if (!trimmed) return "";
  const key = trimmed.toLowerCase();
  if (key in SIZE_ORDER) {
    return CANONICAL_SIZE_LABELS[SIZE_ORDER[key]] ?? trimmed.toUpperCase();
  }
  return trimmed.toUpperCase();
}
