import { z } from "zod";

export const dashboardSettingsSchema = z.object({
  minutesSavedPerRun: z.number().int().min(0).max(1440),
  hourlyCostMinor: z.number().int().min(0).max(10_000_000),
  currency: z.enum(["GBP", "EUR", "USD"]),
}).strict();
export type DashboardSettings = z.infer<typeof dashboardSettingsSchema>;

export type DashboardMetrics = {
  tenantId: string;
  days: 7 | 30 | 90;
  from: string;
  to: string;
  runs: number;
  succeeded: number;
  failed: number;
  running: number;
  successRate: number | null;
  series: { date: string; runs: number; succeeded: number; failed: number }[];
  savings: { minutes: number; amountMinor: number | null; currency: DashboardSettings["currency"] | null } | null;
  settings: DashboardSettings | null;
  canManageSettings: boolean;
};
