import { z } from "zod";

export const documentIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
