import { parse } from "csv-parse/sync";
import { exerciseImportSchema } from "./workout-schemas";

export function parseExerciseImport(filename: string, text: string) {
  if (text.length > 80000 || text.includes("\0")) {
    throw new Error("The exercise file must be plain text and no more than 80,000 characters.");
  }
  let exercises: unknown;
  try {
    if (/\.json$/i.test(filename)) {
      exercises = JSON.parse(text);
    } else if (/\.csv$/i.test(filename)) {
      exercises = parse(text, {
        columns: true,
        bom: true,
        skip_empty_lines: true,
        relax_column_count: false,
        trim: true,
      });
    } else {
      throw new Error("Choose a JSON or CSV file.");
    }
  } catch (error) {
    if (error instanceof Error && error.message === "Choose a JSON or CSV file.") throw error;
    throw new Error("Could not parse the exercise file. Check its format.");
  }
  const parsed = exerciseImportSchema.safeParse({ exercises });
  if (!parsed.success) {
    throw new Error("Provide 1–100 exercises, each with a name and equipment string, and no other fields.");
  }
  return parsed.data.exercises;
}
