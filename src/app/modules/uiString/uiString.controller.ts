import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { i18nServices } from "./i18n.service";
import { uiStringServices } from "./uiString.service";
import { uiStringQueryZod } from "./uiString.validation";

const getUiStrings = handleAsyncRequest(async (req, res) => {
  const result = await uiStringServices.getUiStrings(
    uiStringQueryZod.parse(req.query)
  );
  sendResponse(res, {
    message: "UI strings retrieved successfully!",
    data: result,
  });
});

const createUiString = handleAsyncRequest(async (req, res) => {
  const result = await uiStringServices.createUiString(req.body);
  sendResponse(res, {
    status: 201,
    message: "UI string created successfully!",
    data: result,
  });
});

const bulkUpsert = handleAsyncRequest(async (req, res) => {
  const result = await uiStringServices.bulkUpsert(req.body);
  sendResponse(res, {
    message: "UI strings imported successfully!",
    data: result,
  });
});

const updateUiString = handleAsyncRequest(async (req, res) => {
  const result = await uiStringServices.updateUiString(
    req.params.id as string,
    req.body
  );
  sendResponse(res, {
    message: "UI string updated successfully!",
    data: result,
  });
});

const deleteUiString = handleAsyncRequest(async (req, res) => {
  const result = await uiStringServices.deleteUiString(req.params.id as string);
  sendResponse(res, {
    message: "UI string deleted successfully!",
    data: result,
  });
});

// Public. Answers 304 when the client's ETag still matches.
const getBundle = handleAsyncRequest(async (req, res) => {
  const result = await i18nServices.getBundle(
    req.params.languageCode as string,
    req.headers["if-none-match"]
  );

  res.setHeader("ETag", result.etag);
  res.setHeader("Cache-Control", "no-cache");
  if (result.notModified) {
    res.status(304).end();
    return;
  }
  sendResponse(res, {
    message: "Interface texts retrieved successfully!",
    data: result.data,
  });
});

export const uiStringController = {
  getUiStrings,
  createUiString,
  bulkUpsert,
  updateUiString,
  deleteUiString,
  getBundle,
};
