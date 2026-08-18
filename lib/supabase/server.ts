import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-side clients. The service client (cron, webhooks) bypasses RLS and
// must never be imported from a client component.

export function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function anonClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function familyId(): string {
  return process.env.FAMILY_ID ?? "00000000-0000-0000-0000-000000000001";
}
