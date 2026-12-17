import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";

export function authConfigured(): boolean {
  const e = env();
  return Boolean(e.SUPABASE_URL && e.SUPABASE_PUBLISHABLE_KEY);
}

/** Authentication only. Data never goes through this client. */
export async function authClient() {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = env();
  if (!url || !key) throw new AppError("unavailable", "Sign-in is not configured.");
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. The proxy refreshes them.
        }
      },
    },
  });
}
