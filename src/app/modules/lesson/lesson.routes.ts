import { Router } from "express";
import { lessonController } from "./lesson.controller";
import authorize from "../../middlewares/authorize";
import { UserRole } from "@prisma/client";
import validate from "../../middlewares/validate";
import resolveCourse from "../../middlewares/resolveCourse";
import { createLessonZod, updateLessonInputZod } from "./lesson.validation";

const router = Router();

router.post(
  "/",
  authorize(UserRole.ADMIN),
  validate(createLessonZod),
  lessonController.createLesson
);

router.get(
  "/",
  authorize(UserRole.ADMIN, UserRole.USER),
  resolveCourse,
  lessonController.getAllLessons
);

router.patch(
  "/:id",
  authorize(UserRole.ADMIN),
  validate(updateLessonInputZod),
  lessonController.updateLesson
);

router.delete("/:id", authorize(UserRole.ADMIN), lessonController.deleteLesson);

export const lessonRoutes = router;
