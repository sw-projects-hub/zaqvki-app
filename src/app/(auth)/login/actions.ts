"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasAppAccess, NO_APP_ACCESS_MESSAGE } from "@/lib/hub";

export interface LoginState {
  error?: string;
}

export async function loginAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Моля, въведете имейл и парола." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: "Грешен имейл или парола." };
  }

  if (!hasAppAccess(data.user)) {
    // Local scope: don't end the user's sessions in other hub apps.
    await supabase.auth.signOut({ scope: "local" });
    return { error: NO_APP_ACCESS_MESSAGE };
  }

  redirect("/dashboard");
}

export async function logoutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
}
