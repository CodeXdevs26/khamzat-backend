import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { uploadAudio, uploadCsv } from "../../utils/awss3";
import { wordController } from "./word.controller";
import { createWordZod, updateWordZod } from "./word.validation";

const router = Router();

router.get("/", authorize(UserRole.ADMIN), wordController.getWords);
router.get("/export", authorize(UserRole.ADMIN), wordController.exportWords);

router.post(
  "/import",
  authorize(UserRole.ADMIN),
  uploadCsv.single("file"),
  wordController.importWords
);

router.post(
  "/",
  authorize(UserRole.ADMIN),
  uploadAudio.single("audio"),
  validate(createWordZod, { formData: true }),
  wordController.createWord
);

router.patch(
  "/:id",
  authorize(UserRole.ADMIN),
  uploadAudio.single("audio"),
  validate(updateWordZod, { formData: true }),
  wordController.updateWord
);

router.delete("/:id", authorize(UserRole.ADMIN), wordController.deleteWord);

export const wordRoutes = router;
