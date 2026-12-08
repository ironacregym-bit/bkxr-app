import type { TenantContext } from "./tenant-context";

export function canReadWorkout(data: FirebaseFirestore.DocumentData, actor: TenantContext): boolean {
  if (data.tenantId !== actor.tenantId) return false;
  if (actor.admin) return true;
  if (data.visibility === "global") return true;
  if (data.visibility !== "private") return false;
  const owner = typeof data.owner_email === "string" ? data.owner_email.trim().toLowerCase() : "";
  const assigned = Array.isArray(data.assigned_to) &&
    data.assigned_to.some((value: unknown) => typeof value === "string" && value.trim().toLowerCase() === actor.email);
  return owner === actor.email || assigned;
}

export function visibleWorkoutData(data: FirebaseFirestore.DocumentData, actor: TenantContext): FirebaseFirestore.DocumentData {
  if (actor.admin) return data;
  const { owner_email, assigned_to, ...rest } = data;
  const ownEmail = typeof owner_email === "string" && owner_email.trim().toLowerCase() === actor.email;
  return {
    ...rest,
    owner_email: ownEmail ? owner_email : null,
    assigned_to: Array.isArray(assigned_to)
      ? assigned_to.filter((value: unknown) => typeof value === "string" && value.trim().toLowerCase() === actor.email)
      : null,
  };
}
