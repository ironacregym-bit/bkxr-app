import { z } from "zod";

const nullableNumber = z.number().finite().nullable().optional();
export const profileUpdateSchema = z.object({
  name: z.string().trim().max(120).optional(),
  image: z.string().max(2048).optional(),
  DOB: z.string().max(32).optional(),
  sex: z.string().trim().max(40).optional(),
  height_cm: nullableNumber,
  weight_kg: nullableNumber,
  bodyfat_pct: nullableNumber,
  activity_factor: nullableNumber,
  caloric_target: nullableNumber,
  calorie_target: nullableNumber,
  protein_target: nullableNumber,
  carb_target: nullableNumber,
  fat_target: nullableNumber,
  location: z.string().trim().max(200).optional(),
  goal_primary: z.enum(["lose", "tone", "gain", ""]).nullable().optional(),
  goal_intensity: z.enum(["small", "large", "maint", "lean", ""]).nullable().optional(),
  equipment: z.object({ bodyweight: z.boolean().optional(), kettlebell: z.boolean().optional(), dumbbell: z.boolean().optional() }).optional(),
  preferences: z.object({ boxing_focus: z.boolean().optional(), kettlebell_focus: z.boolean().optional(), schedule_days: z.number().finite().optional() }).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "No fields to update");

export function profileUpdateFields(value: z.infer<typeof profileUpdateSchema>) {
  const { calorie_target, ...fields } = value;
  return calorie_target !== undefined && fields.caloric_target === undefined
    ? { ...fields, caloric_target: calorie_target }
    : fields;
}
