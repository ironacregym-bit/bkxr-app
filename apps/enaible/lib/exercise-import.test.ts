import { describe, expect, it } from "vitest";
import { parseExerciseImport } from "./exercise-import";

describe("exercise file preview", () => {
  it("parses JSON and quoted CSV fields including newlines", () => {
    expect(parseExerciseImport("catalogue.json", '[{"name":"Squat","equipment":""}]')).toEqual([{ name: "Squat", equipment: "" }]);
    expect(parseExerciseImport("catalogue.csv", 'name,equipment\n"Row, seated","Cable\nmachine"')).toEqual([{ name: "Row, seated", equipment: "Cable\nmachine" }]);
  });
  it.each([
    ["data.json", '[{"name":"Squat","equipment":"","tenantId":"other"}]'],
    ["data.csv", "name,equipment\nSquat"],
    ["data.json", "[]"],
    ["data.xml", "<exercise/>"],
  ])("rejects invalid import %s", (filename, text) => {
    expect(() => parseExerciseImport(filename, text)).toThrow();
  });
});
