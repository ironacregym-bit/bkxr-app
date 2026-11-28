export const ENAIBLE_TENANTS_COLLECTION = "enaible_tenants";

export function isActiveTenant(status: unknown) {
  return status === undefined || status === "active";
}
