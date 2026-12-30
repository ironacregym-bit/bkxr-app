// `role` must come from a server session or signed token, never from request input.
export function isAdminUser(user: { email?: string | null; role?: unknown } | null | undefined): boolean {
  if (!user?.email) return false;
  return user.role === "admin" || isTrustedAdmin(user.email);
}

export function isTrustedAdmin(email: string | null | undefined): boolean {
  const normalised = email?.trim().toLowerCase();
  if (!normalised) return false;
  return (process.env.IRON_ACRE_ADMIN_EMAILS || "")
    .split(",")
    .some((value) => value.trim().toLowerCase() === normalised);
}
