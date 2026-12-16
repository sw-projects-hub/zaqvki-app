import { bucketName } from "@/lib/hub";

const PRODUCT_IMAGES_BUCKET = bucketName("product-images");

export function productImagePublicUrl(storagePath: string | null | undefined): string | null {
  if (!storagePath) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  return `${base}/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/${storagePath}`;
}

export { PRODUCT_IMAGES_BUCKET };
