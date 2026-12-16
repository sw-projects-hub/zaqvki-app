import type { User } from "@supabase/supabase-js";

/**
 * Settings for running inside the shared Supabase project ("hub").
 * All values come from NEXT_PUBLIC_* env vars so they work on server and client.
 */

/**
 * Postgres schema this app's tables live in.
 * Typed as "public" so client types stay compatible (the app has no generated
 * Database types); the actual runtime value comes from the env var.
 */
export const DB_SCHEMA = (process.env.NEXT_PUBLIC_SUPABASE_DB_SCHEMA || "public") as "public";

/** Identifier of this app in `user.app_metadata.apps`. Empty locally → access check is skipped. */
export const HUB_APP = process.env.NEXT_PUBLIC_HUB_APP || "";

/** Prefixes a Storage bucket name so buckets don't clash between apps. */
export function bucketName(bucket: string): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_BUCKET_PREFIX || "") + bucket;
}

export const NO_APP_ACCESS_MESSAGE = "Нямате достъп до това приложение";

/** True when the user is allowed into this app (always true if NEXT_PUBLIC_HUB_APP is unset). */
export function hasAppAccess(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  if (!HUB_APP) return true;
  const apps = user?.app_metadata?.apps;
  return Array.isArray(apps) && apps.includes(HUB_APP);
}
