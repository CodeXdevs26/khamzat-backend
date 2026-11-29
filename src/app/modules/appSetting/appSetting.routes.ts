import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { AppSettingController } from "./appSetting.controller";
import { updateAppSettingsSchema } from "./appSetting.validation";

const router = Router();

router.get("/public", AppSettingController.getPublic);
router.get("/", authorize(UserRole.ADMIN), AppSettingController.get);
router.patch(
  "/",
  authorize(UserRole.ADMIN),
  validate(updateAppSettingsSchema),
  AppSettingController.update
);

export const appSettingRoutes = router;
