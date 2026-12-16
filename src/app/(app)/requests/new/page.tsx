import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getSuggestedRequestNumber } from "../actions";
import { NewRequestForm } from "./new-request-form";

export default async function NewRequestPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") redirect("/requests");

  const suggestedNumber = await getSuggestedRequestNumber();

  return <NewRequestForm suggestedNumber={suggestedNumber} />;
}
