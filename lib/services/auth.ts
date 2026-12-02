import { createClient } from "@/lib/supabase/client";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import type { AppSupabaseClient } from "@/lib/types/domain";

export type AdminSignInResult =
  | { ok: true; userId: string }
  | { ok: false; error: string; reason: "validation" | "credentials" | "forbidden" };

/**
 * Authenticates an administrator using Supabase Auth and verifies `profiles.role === 'admin'`.
 * Immediately signs out non-administrator accounts.
 */
export async function signInAdmin(
  email: string,
  password: string
): Promise<AdminSignInResult> {
  const normalizedEmail = email.trim();

  if (!normalizedEmail || !password) {
    return {
      ok: false,
      error: "Please enter both email and password.",
      reason: "validation",
    };
  }

  const supabase = createClient();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error || !data.user) {
    return {
      ok: false,
      error: error?.message || "Invalid email or password.",
      reason: "credentials",
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "admin") {
    await supabase.auth.signOut();
    return {
      ok: false,
      error: "Access denied. Administrator privileges are required.",
      reason: "forbidden",
    };
  }

  return { ok: true, userId: data.user.id };
}

/**
 * Verifies the current browser session belongs to an authenticated administrator.
 */
export async function verifyClientAdminSession(): Promise<{
  authenticated: boolean;
  isAdmin: boolean;
}> {
  const supabase = createClient();

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { authenticated: false, isAdmin: false };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "admin") {
    return { authenticated: true, isAdmin: false };
  }

  return { authenticated: true, isAdmin: true };
}

/**
 * Signs out the current Supabase Auth session from the browser.
 */
export async function signOutAdmin(): Promise<void> {
  const supabase = createClient();
  await supabase.auth.signOut();
}

/**
 * Verifies administrator privilege at the service layer via `public.is_admin()`.
 */
export async function assertAdminAccess(
  supabase: AppSupabaseClient,
  context: string
): Promise<void> {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    if (error.code === "42501") {
      throw new ServiceError({
        code: "FORBIDDEN",
        status: 403,
        userMessage: "Administrator privileges are required.",
        message: `${context}: ${error.message}`,
      });
    }
    throw mapSupabaseError(error, context, {
      FORBIDDEN: "Administrator privileges are required.",
    });
  }

  if (data !== true) {
    throw new ServiceError({
      code: "FORBIDDEN",
      status: 403,
      userMessage: "Administrator privileges are required.",
    });
  }
}
