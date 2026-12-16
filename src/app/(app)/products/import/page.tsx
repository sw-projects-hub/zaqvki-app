import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { ImportClient } from "./import-client";

export default async function ProductImportPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") {
    redirect("/products");
  }

  return <ImportClient />;
}
