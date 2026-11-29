import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import resolveCourse from "../../middlewares/resolveCourse";
import validate from "../../middlewares/validate";
import { vocabularyController } from "./vocabulary.controller";
import { syncZod, wordActionZod } from "./vocabulary.validation";

const router = Router();

router.use(authorize(UserRole.USER), resolveCourse);

router.get("/summary", vocabularyController.getSummary);
router.get("/words", vocabularyController.getWords);
router.patch(
  "/words/:wordId",
  validate(wordActionZod),
  vocabularyController.updateWord
);
router.post("/sync", validate(syncZod), vocabularyController.sync);

export const vocabularyRoutes = router;
