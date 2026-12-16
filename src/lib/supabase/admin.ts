import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { DB_SCHEMA } from "@/lib/hub";

/**
 * Service-role client. Server-only: bypasses RLS, so every call site must
 * enforce its own authorization checks before using it.
 */
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false }, db: { schema: DB_SCHEMA } }
  );
}
