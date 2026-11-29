import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { uploadCsv } from "../../utils/awss3";
import { translationController } from "./translation.controller";
import {
  saveCourseTranslationsZod,
  saveEntityTranslationsZod,
} from "./translation.validation";

// Mounted at the API root: it serves both /courses/:id/translations* and
// /translations/:entityType/:entityId.
const router = Router();

router.get(
  "/courses/:id/translations",
  authorize(UserRole.ADMIN),
  translationController.getCourseTranslations
);

router.put(
  "/courses/:id/translations",
  authorize(UserRole.ADMIN),
  validate(saveCourseTranslationsZod),
  translationController.saveCourseTranslations
);

router.get(
  "/courses/:id/translations/export",
  authorize(UserRole.ADMIN),
  translationController.exportCourseTranslations
);

router.post(
  "/courses/:id/translations/import",
  authorize(UserRole.ADMIN),
  uploadCsv.single("file"),
  translationController.importCourseTranslations
);

router.get(
  "/translations/:entityType/:entityId",
  authorize(UserRole.ADMIN),
  translationController.getEntityTranslations
);

router.put(
  "/translations/:entityType/:entityId",
  authorize(UserRole.ADMIN),
  validate(saveEntityTranslationsZod),
  translationController.saveEntityTranslations
);

export const translationRoutes = router;
