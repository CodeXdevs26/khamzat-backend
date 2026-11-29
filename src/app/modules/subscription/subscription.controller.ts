import { TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import {
  subscriptionServices,
  verifyWebhookSecret,
} from "./subscription.service";
import { listSubscriptionsQuerySchema } from "./subscription.validation";

// Runs before body validation so a bad secret never reveals the schema.
const verifyWebhook = handleAsyncRequest(async (req: TRequest, _res, next) => {
  verifyWebhookSecret(req.headers.authorization);
  next();
});

const getMyStatus = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await subscriptionServices.getMyStatus(req.user?.id as string);
  sendResponse(res, {
    message: "Subscription retrieved successfully!",
    data: result,
  });
});

const sync = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await subscriptionServices.sync(req.user?.id as string);
  sendResponse(res, {
    message: "Subscription synced successfully!",
    data: result,
  });
});

const revenueCatWebhook = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await subscriptionServices.handleWebhook(req.body);
  sendResponse(res, { message: "Event received", data: result });
});

const list = handleAsyncRequest(async (req: TRequest, res) => {
  const query = listSubscriptionsQuerySchema.parse(req.query);
  const result = await subscriptionServices.list(query);
  sendResponse(res, {
    message: "Subscriptions retrieved successfully!",
    data: result,
  });
});

const stats = handleAsyncRequest(async (_req: TRequest, res) => {
  const result = await subscriptionServices.stats();
  sendResponse(res, {
    message: "Subscription stats retrieved successfully!",
    data: result,
  });
});

export const subscriptionController = {
  verifyWebhook,
  getMyStatus,
  sync,
  revenueCatWebhook,
  list,
  stats,
};
