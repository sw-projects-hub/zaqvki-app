// "Which products need restocking" signal, judged on both warehouses together.
//
// Sales so far this month give a daily pace; dividing what we have (stock +
// incoming) by that pace gives how many days it lasts. We look HORIZON_DAYS
// ahead: an item that won't last that long needs ordering.
// The horizon is user-chosen; the level thresholds scale with it: urgent under
// half the horizon, soon under the horizon, watch under one and a half times.
export const DEFAULT_HORIZON_DAYS = 14;

// The first week of a month is too noisy to extrapolate from, and a single
// stray sale shouldn't light a row up.
export const MIN_DAY_OF_MONTH = 8;
const MIN_SOLD = 2;

export type RestockLevel = "urgent" | "soon" | "watch";

export interface RestockAlert {
  level: RestockLevel;
  coverDays: number;
  suggestedQty: number;
}

export function restockAlert(
  total: number,
  monthSales: number,
  dayOfMonth: number,
  horizonDays: number
): RestockAlert | null {
  if (dayOfMonth < MIN_DAY_OF_MONTH) return null;
  const sold = Math.abs(monthSales);
  if (sold < MIN_SOLD) return null;

  const dailyRate = sold / dayOfMonth;
  const coverDays = total <= 0 ? 0 : total / dailyRate;
  const suggestedQty = Math.max(0, Math.ceil(dailyRate * horizonDays - total));

  let level: RestockLevel | null = null;
  if (coverDays < horizonDays / 2) level = "urgent";
  else if (coverDays < horizonDays) level = "soon";
  else if (coverDays < horizonDays * 1.5) level = "watch";
  if (!level) return null;
  return { level, coverDays, suggestedQty };
}

// Day of the month (Sofia time, so server and browser agree) the given
// timestamp falls on.
export function dayOfMonthSofia(iso: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", day: "numeric" }).formatToParts(
    new Date(iso)
  );
  return Number(parts.find((p) => p.type === "day")?.value ?? 1);
}

export const RESTOCK_STYLE: Record<RestockLevel, { cell: string; accent: string; label: string; text: string }> = {
  urgent: {
    cell: "bg-red-100 dark:bg-red-950/60",
    accent: "shadow-[inset_4px_0_0_0_var(--color-red-500)]",
    label: "Поръчай веднага",
    text: "text-red-800 dark:text-red-300",
  },
  soon: {
    cell: "bg-orange-100 dark:bg-orange-950/60",
    accent: "shadow-[inset_4px_0_0_0_var(--color-orange-500)]",
    label: "Поръчай сега",
    text: "text-orange-800 dark:text-orange-300",
  },
  watch: {
    cell: "bg-yellow-100 dark:bg-yellow-950/50",
    accent: "shadow-[inset_4px_0_0_0_var(--color-yellow-400)]",
    label: "Наблюдавай",
    text: "text-yellow-800 dark:text-yellow-300",
  },
};

// Spreads a recommended quantity over the warehouses in proportion to what
// each one sold this month (the recommendation itself is for both together,
// but orders are placed per warehouse). Largest-remainder rounding keeps the
// parts adding up exactly; with no sales anywhere it splits evenly.
export function splitBySales(
  qty: number,
  warehouseIds: string[],
  monthSalesByWarehouse: Record<string, number>
): Record<string, number> {
  const weights = warehouseIds.map((id) => Math.abs(monthSalesByWarehouse[id] ?? 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => (totalWeight > 0 ? w / totalWeight : 1 / warehouseIds.length));
  const parts = shares.map((sh) => Math.floor(qty * sh));
  let left = qty - parts.reduce((a, b) => a + b, 0);
  const byRemainder = shares
    .map((sh, i) => ({ i, rem: qty * sh - parts[i] }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return Object.fromEntries(warehouseIds.map((id, i) => [id, parts[i]]));
}

// Spreads a quantity so the warehouses end up as level as possible after the
// order ("water filling"): the emptiest one gets filled first, then they rise
// together. `weights` sets what "level" means -- all 1 balances plain stock;
// each warehouse's sales pace balances days of cover instead (a warehouse
// that sells nothing needs none). Whole numbers that sum exactly to `qty`.
export function splitBalanced(
  qty: number,
  warehouseIds: string[],
  stock: Record<string, number>,
  weights: Record<string, number> | null
): Record<string, number> {
  const raw = warehouseIds.map((id) => (weights ? Math.abs(weights[id] ?? 0) : 1));
  const w = raw.some((x) => x > 0) ? raw : raw.map(() => 1);
  const s = warehouseIds.map((id) => stock[id] ?? 0);

  const active = warehouseIds
    .map((_, i) => i)
    .filter((i) => w[i] > 0)
    .sort((a, b) => s[a] / w[a] - s[b] / w[b]);

  let level = 0;
  let take = active.length;
  for (let k = 1; k <= active.length; k++) {
    const chosen = active.slice(0, k);
    const sumW = chosen.reduce((a, i) => a + w[i], 0);
    const sumS = chosen.reduce((a, i) => a + s[i], 0);
    level = (qty + sumS) / sumW;
    if (k === active.length || level <= s[active[k]] / w[active[k]]) {
      take = k;
      break;
    }
  }

  const exact = warehouseIds.map(() => 0);
  for (const i of active.slice(0, take)) exact[i] = Math.max(0, level * w[i] - s[i]);

  const parts = exact.map(Math.floor);
  let left = qty - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, rem: x - parts[i] }))
    .filter(({ i }) => active.slice(0, take).includes(i))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let n = 0; left > 0 && order.length > 0; n = (n + 1) % order.length) {
    parts[order[n].i] += 1;
    left -= 1;
  }
  return Object.fromEntries(warehouseIds.map((id, i) => [id, parts[i]]));
}
