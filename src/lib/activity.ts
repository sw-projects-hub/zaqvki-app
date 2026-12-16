import type { SupabaseClient } from "@supabase/supabase-js";

export interface ActivityInput {
  entity_type: string;
  entity_id?: string | null;
  request_id?: string | null;
  action: string;
  field_name?: string | null;
  old_value?: string | null;
  new_value?: string | null;
}

export async function logActivity(supabase: SupabaseClient, input: ActivityInput) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("activity_log").insert({
    entity_type: input.entity_type,
    entity_id: input.entity_id ?? null,
    request_id: input.request_id ?? null,
    action: input.action,
    field_name: input.field_name ?? null,
    old_value: input.old_value ?? null,
    new_value: input.new_value ?? null,
    actor_id: user.id,
  });
}

/** Same as logActivity, but for several rows at once -- one auth lookup and
 * one insert instead of one round trip per row. */
export async function logActivityBatch(supabase: SupabaseClient, inputs: ActivityInput[]) {
  if (inputs.length === 0) return;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("activity_log").insert(
    inputs.map((input) => ({
      entity_type: input.entity_type,
      entity_id: input.entity_id ?? null,
      request_id: input.request_id ?? null,
      action: input.action,
      field_name: input.field_name ?? null,
      old_value: input.old_value ?? null,
      new_value: input.new_value ?? null,
      actor_id: user.id,
    }))
  );
}
