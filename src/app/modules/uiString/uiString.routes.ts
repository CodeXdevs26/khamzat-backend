import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { uiStringController } from "./uiString.controller";
import {
  bulkUiStringsZod,
  createUiStringZod,
  updateUiStringZod,
} from "./uiString.validation";

const router = Router();

router.get("/", authorize(UserRole.ADMIN), uiStringController.getUiStrings);

router.post(
  "/",
  authorize(UserRole.ADMIN),
  validate(createUiStringZod),
  uiStringController.createUiString
);

router.post(
  "/bulk",
  authorize(UserRole.ADMIN),
  validate(bulkUiStringsZod),
  uiStringController.bulkUpsert
);

router.patch(
  "/:id",
  authorize(UserRole.ADMIN),
  validate(updateUiStringZod),
  uiStringController.updateUiString
);

router.delete(
  "/:id",
  authorize(UserRole.ADMIN),
  uiStringController.deleteUiString
);

export const uiStringRoutes = router;

// Public interface-text bundle for the mobile app, mounted at /i18n.
const i18nRouter = Router();
i18nRouter.get("/:languageCode", uiStringController.getBundle);
export const i18nRoutes = i18nRouter;
