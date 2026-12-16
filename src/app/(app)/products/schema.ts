import { z } from "zod";

export const variantFormSchema = z
  .object({
    id: z.string().optional(),
    size: z.string().trim().optional(),
    sku: z.string().trim().optional(),
    barcode: z.string().trim().optional(),
    purchase_price: z.union([z.number(), z.nan()]).optional(),
  })
  .refine((v) => (v.sku && v.sku.length > 0) || (v.barcode && v.barcode.length > 0), {
    message: "Въведете поне SKU или Barcode.",
    path: ["sku"],
  });

export type VariantFormValues = z.infer<typeof variantFormSchema>;

export const productFormSchema = z.object({
  name: z.string().trim().min(1, "Името е задължително."),
  brand: z.string().trim().optional(),
  category_id: z.string().trim().optional(),
  note: z.string().trim().optional(),
  size: z.string().trim().optional(),
  sku: z.string().trim().optional(),
  barcode: z.string().trim().optional(),
  purchase_price: z.union([z.number(), z.nan()]).optional(),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
