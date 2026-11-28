import { z } from "zod";
import { documentIdSchema } from "./agent-schemas";

export const exerciseInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  equipment: z.string().trim().max(120),
}).strict();
export const exerciseImportSchema = z.object({
  exercises: z.array(exerciseInputSchema).min(1).max(100),
}).strict();
export const workoutRequestSchema = z.object({
  classType: z.string().trim().min(1).max(80),
  classSize: z.number().int().min(1).max(100),
  duration: z.number().int().min(5).max(180),
  format: z.string().trim().max(80),
  focus: z.string().trim().max(120),
  requirements: z.string().trim().max(2000),
}).strict();

const workoutItemSchema = z.object({
  exerciseId: documentIdSchema,
  instructions: z.string().trim().min(1).max(1000),
}).strict();

export const workoutOutputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  overview: z.string().trim().min(1).max(1000),
  warmup: z.array(workoutItemSchema).max(12),
  strength: z.array(workoutItemSchema).max(12),
  conditioning: z.array(workoutItemSchema).max(12),
  core: z.array(workoutItemSchema).max(12),
  cooldown: z.array(workoutItemSchema).max(12),
  coachNotes: z.array(z.string().trim().min(1).max(500)).max(12),
}).strict().refine(
  (workout) => [workout.warmup, workout.strength, workout.conditioning, workout.core, workout.cooldown].some((section) => section.length > 0),
  "Workout must contain at least one exercise."
);

export type Exercise = z.infer<typeof exerciseInputSchema> & { id: string };
export type Workout = z.infer<typeof workoutOutputSchema>;
export type WorkoutRequest = z.infer<typeof workoutRequestSchema>;

export function unknownExerciseIds(workout: Workout, exercises: Exercise[]) {
  const allowed = new Set(exercises.map((exercise) => exercise.id));
  const items = [workout.warmup, workout.strength, workout.conditioning, workout.core, workout.cooldown].flat();
  return [...new Set(items.map((item) => item.exerciseId).filter((id) => !allowed.has(id)))];
}
