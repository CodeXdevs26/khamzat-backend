import { z } from "zod";

export const courseIdZod = z.object({
  courseId: z.string().uuid("Invalid course ID"),
});

export type TCourseIdInput = z.infer<typeof courseIdZod>;
