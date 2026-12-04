import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** Returns true if the user signed up with email/password or has already assigned a password. */
export function userHasPassword(user: User | null): boolean {
  if (!user) return false;
  if (user.user_metadata?.has_password === true) return true;

  const providers =
    (user.app_metadata?.providers as string[] | undefined) ?? [];
  if (providers.includes("email")) return true;

  const identities = user.identities ?? [];
  if (identities.some((id) => id.provider === "email")) return true;

  return false;
}

/** Assigns a password for a Google OAuth user (no current password needed). */
export async function assignPassword(newPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    data: { has_password: true },
  });
  if (error) throw error;
}

/** Changes an existing password after verifying the current password. */
export async function changePassword(
  email: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (verifyErr) {
    throw new Error("Current password is incorrect.");
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: newPassword,
    data: { has_password: true },
  });
  if (updateErr) throw updateErr;
}