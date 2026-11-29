import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { uploadImage } from "../../utils/awss3";
import { languageController } from "./language.controller";
import { createLanguageZod, updateLanguageZod } from "./language.validation";

const router = Router();

router.get("/", authorize(UserRole.ADMIN), languageController.getAllLanguages);

router.post(
  "/",
  authorize(UserRole.ADMIN),
  uploadImage.single("icon"),
  validate(createLanguageZod, { formData: true }),
  languageController.createLanguage
);

router.patch(
  "/:id",
  authorize(UserRole.ADMIN),
  uploadImage.single("icon"),
  validate(updateLanguageZod, { formData: true }),
  languageController.updateLanguage
);

router.delete(
  "/:id",
  authorize(UserRole.ADMIN),
  languageController.deleteLanguage
);

export const languageRoutes = router;
