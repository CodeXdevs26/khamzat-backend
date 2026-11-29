import { Response } from "express";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { TRequest } from "../../interface/global.interface";
import { AppSettingService } from "./appSetting.service";

const get = handleAsyncRequest(async (_req: TRequest, res: Response) => {
  const result = await AppSettingService.getSettings();
  sendResponse(res, {
    message: "App settings retrieved successfully!",
    data: result,
  });
});

const getPublic = handleAsyncRequest(async (_req: TRequest, res: Response) => {
  const result = await AppSettingService.getPublicSettings();
  sendResponse(res, {
    message: "App settings retrieved successfully!",
    data: result,
  });
});

const update = handleAsyncRequest(async (req: TRequest, res: Response) => {
  const result = await AppSettingService.updateSettings(req.body);
  sendResponse(res, {
    message: "App settings updated successfully!",
    data: result,
  });
});

export const AppSettingController = {
  get,
  getPublic,
  update,
};
