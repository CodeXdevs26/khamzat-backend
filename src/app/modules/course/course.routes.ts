import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { uploadImage } from "../../utils/awss3";
import { courseController } from "./course.controller";
import {
  createCourseZod,
  updateCourseStatusZod,
  updateCourseZod,
} from "./course.validation";

const router = Router();

router.get(
  "/catalog",
  authorize({ optional: true }),
  courseController.getCatalog
);

router.get("/", authorize(UserRole.ADMIN), courseController.getAllCourses);
router.get("/:id", authorize(UserRole.ADMIN), courseController.getCourse);

router.post(
  "/",
  authorize(UserRole.ADMIN),
  uploadImage.single("icon"),
  validate(createCourseZod, { formData: true }),
  courseController.createCourse
);

router.patch(
  "/:id/status",
  authorize(UserRole.ADMIN),
  validate(updateCourseStatusZod),
  courseController.updateCourseStatus
);

router.patch(
  "/:id",
  authorize(UserRole.ADMIN),
  uploadImage.single("icon"),
  validate(updateCourseZod, { formData: true }),
  courseController.updateCourse
);

router.delete("/:id", authorize(UserRole.ADMIN), courseController.deleteCourse);

export const courseRoutes = router;
