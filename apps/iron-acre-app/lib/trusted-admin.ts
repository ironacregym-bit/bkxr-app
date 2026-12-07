export function isTrustedAdmin(email: string | null | undefined): boolean {
  const normalised = email?.trim().toLowerCase();
  if (!normalised) return false;
  return (process.env.IRON_ACRE_ADMIN_EMAILS || "")
    .split(",")
    .some((value) => value.trim().toLowerCase() === normalised);
}
