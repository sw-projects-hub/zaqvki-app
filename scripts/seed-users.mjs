import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const demoUsers = [
  {
    email: "admin@zaqvki.local",
    password: "admin123456",
    full_name: "Admin",
    role: "admin",
  },
  {
    email: "user@zaqvki.local",
    password: "user123456",
    full_name: "Магазин Outlet",
    role: "user",
  },
];

for (const u of demoUsers) {
  const { data: existing } = await supabase.auth.admin.listUsers({ perPage: 200 });
  const found = existing?.users?.find((x) => x.email === u.email);
  if (found) {
    console.log(`Вече съществува: ${u.email}`);
    continue;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email: u.email,
    password: u.password,
    email_confirm: true,
    user_metadata: { full_name: u.full_name, role: u.role },
  });
  if (error) {
    console.error(`Грешка при създаване на ${u.email}:`, error.message);
  } else {
    console.log(`Създаден потребител: ${u.email} (${u.role}) -> id=${data.user.id}`);
  }
}
