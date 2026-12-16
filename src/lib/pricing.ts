export const SERVICE_FEE_PER_UNIT = 1.5;

export interface RequestTotals {
  totalQuantity: number;
  subtotal: number;
  fee: number;
  total: number;
}

export function calculateRequestTotals(
  items: { quantity: number; unit_price: number }[]
): RequestTotals {
  const totalQuantity = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  const fee = totalQuantity * SERVICE_FEE_PER_UNIT;
  return { totalQuantity, subtotal, fee, total: subtotal + fee };
}
