import { TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { languageServices } from "./language.service";

const parseBool = (value: unknown) =>
  value === "true" ? true : value === "false" ? false : undefined;

const getAllLanguages = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await languageServices.getAllLanguages({
    isTarget: parseBool(req.query.isTarget),
    isBase: parseBool(req.query.isBase),
  });

  sendResponse(res, {
    message: "Languages retrieved successfully!",
    data: result,
  });
});

const createLanguage = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await languageServices.createLanguage(req.body, req.file);

  sendResponse(res, {
    status: 201,
    message: "Language created successfully!",
    data: result,
  });
});

const updateLanguage = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await languageServices.updateLanguage(
    req.params.id as string,
    req.body,
    req.file
  );

  sendResponse(res, {
    message: "Language updated successfully!",
    data: result,
  });
});

const deleteLanguage = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await languageServices.deleteLanguage(req.params.id as string);

  sendResponse(res, {
    message: "Language deleted successfully!",
    data: result,
  });
});

export const languageController = {
  getAllLanguages,
  createLanguage,
  updateLanguage,
  deleteLanguage,
};
