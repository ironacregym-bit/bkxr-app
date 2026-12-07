import { z } from "zod";

const text = z.string().trim().min(1).max(4000);
const exercise = z.object({ exercise: text, instructions: text }).strict();
const strengthExercise = exercise.extend({ sets: text, reps: text }).strict();

export const agentWorkoutSchema = z.object({
  title: text,
  overview: text,
  warmup: z.array(exercise).max(50),
  strength: z.array(strengthExercise).max(50),
  conditioning: z.array(exercise).max(50),
  core: z.array(exercise).max(50),
  cooldown: z.array(exercise).max(50),
  coach_notes: z.array(text).max(50),
}).strict();
