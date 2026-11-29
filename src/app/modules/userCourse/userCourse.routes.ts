import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { userCourseController } from "./userCourse.controller";
import { courseIdZod } from "./userCourse.validation";

const router = Router();

router.get("/", authorize(UserRole.USER), userCourseController.getMyCourses);

router.post(
  "/",
  authorize(UserRole.USER),
  validate(courseIdZod),
  userCourseController.enroll
);

router.patch(
  "/active",
  authorize(UserRole.USER),
  validate(courseIdZod),
  userCourseController.switchActive
);

router.delete(
  "/:courseId",
  authorize(UserRole.USER),
  userCourseController.hideCourse
);

export const userCourseRoutes = router;
