import { z } from "zod";

const nutrient = z.number().finite().min(0).max(100);

export const catalogFoodSchema = z.object({
  code: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/),
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(120),
  calories: z.number().finite().min(0).max(900),
  protein: nutrient,
  carbs: nutrient,
  fat: nutrient,
  servingSize: z.literal("100 g"),
}).strict();

export const catalogImportSchema = z.object({
  attribution: z.object({
    source: z.string().max(500),
    licence: z.string().max(500),
  }).strict().optional(),
  foods: z.array(catalogFoodSchema).min(1).max(500),
}).strict().superRefine(({ foods }, ctx) => {
  const codes = new Set<string>();
  foods.forEach((food, index) => {
    if (codes.has(food.code)) {
      ctx.addIssue({ code: "custom", path: ["foods", index, "code"], message: "Duplicate food code" });
    }
    codes.add(food.code);
  });
});

export function foodSearchTerms(name: string, brand: string): string[] {
  const words = `${name} ${brand}`.toLowerCase().match(/[a-z0-9]+/g) || [];
  return Array.from(new Set(words.flatMap((word) => {
    const prefixes = [word];
    for (let length = 3; length < word.length; length += 1) prefixes.push(word.slice(0, length));
    return prefixes;
  })));
}

export function foodNumber(value: unknown): number | null {
  if ((typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function openFoodNutrients(value: Record<string, unknown>) {
  const calories = foodNumber(value["energy-kcal_100g"]);
  const protein = foodNumber(value.proteins_100g);
  const carbs = foodNumber(value.carbohydrates_100g);
  const fat = foodNumber(value.fat_100g);
  if (calories === null || protein === null || carbs === null || fat === null ||
      calories > 900 || protein > 100 || carbs > 100 || fat > 100) return null;
  return { calories, protein, carbs, fat };
}
