import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogImportSchema, foodSearchTerms, openFoodNutrients } from "./food-catalog.ts";

const starter = JSON.parse(await readFile(new URL("../public/uk-foods-cofid-2021.json", import.meta.url), "utf8"));

test("starter contains 500 valid unique foods including UK staples", () => {
  const parsed = catalogImportSchema.parse(starter);
  assert.equal(parsed.foods.length, 500);
  for (const code of ["cofid-14-319", "cofid-12-313", "cofid-18-323"]) {
    assert.ok(parsed.foods.some((food) => food.code === code));
  }
});

test("imports reject duplicates, missing nutrients and arbitrary document paths", () => {
  const food = starter.foods[0];
  assert.equal(catalogImportSchema.safeParse({ foods: [food, food] }).success, false);
  assert.equal(catalogImportSchema.safeParse({ foods: [{ ...food, protein: null }] }).success, false);
  assert.equal(catalogImportSchema.safeParse({ foods: [{ ...food, code: "../other" }] }).success, false);
  assert.equal(catalogImportSchema.safeParse({ foods: [...starter.foods, { ...food, code: "extra" }] }).success, false);
});

test("search terms match partial words without duplicating prefixes", () => {
  const terms = foodSearchTerms("Apples, eating", "CoFID 2021");
  assert.ok(terms.includes("apple"));
  assert.ok(terms.includes("apples"));
  assert.equal(terms.length, new Set(terms).size);
});

test("Open Food Facts mapping rejects missing nutrients and kJ-only energy", () => {
  const macros = { proteins_100g: 5, carbohydrates_100g: 4, fat_100g: 2 };
  assert.equal(openFoodNutrients({ ...macros, energy_100g: 400 }), null);
  assert.equal(openFoodNutrients({ ...macros, "energy-kcal_100g": 95, fat_100g: null }), null);
  assert.equal(openFoodNutrients({ ...macros, "energy-kcal_100g": 95, fat_100g: " " }), null);
  assert.deepEqual(openFoodNutrients({ ...macros, "energy-kcal_100g": 95 }), {
    calories: 95, protein: 5, carbs: 4, fat: 2,
  });
});
