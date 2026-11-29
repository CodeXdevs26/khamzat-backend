import { Router } from "express";
import { UserRole } from "@prisma/client";
import authorize from "../../middlewares/authorize";
import validate from "../../middlewares/validate";
import { subscriptionController } from "./subscription.controller";
import { revenueCatWebhookSchema } from "./subscription.validation";

const router = Router();

router.post(
  "/webhooks/revenuecat",
  subscriptionController.verifyWebhook,
  validate(revenueCatWebhookSchema),
  subscriptionController.revenueCatWebhook
);

router.get("/me", authorize(UserRole.USER), subscriptionController.getMyStatus);
router.post("/sync", authorize(UserRole.USER), subscriptionController.sync);

router.get("/stats", authorize(UserRole.ADMIN), subscriptionController.stats);
router.get("/", authorize(UserRole.ADMIN), subscriptionController.list);

export const subscriptionRoutes = router;
