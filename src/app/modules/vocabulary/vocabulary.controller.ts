import { TCourseContext, TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { vocabularyServices } from "./vocabulary.service";
import { syncZod, vocabularyListQueryZod } from "./vocabulary.validation";

const getSummary = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await vocabularyServices.getSummary(
    req.user?.id as string,
    req.course as TCourseContext
  );
  sendResponse(res, {
    message: "Summary retrieved successfully!",
    data: result,
  });
});

const getWords = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await vocabularyServices.getWords(
    req.user?.id as string,
    req.course as TCourseContext,
    vocabularyListQueryZod.parse(req.query)
  );
  sendResponse(res, { message: "Words retrieved successfully!", data: result });
});

const updateWord = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await vocabularyServices.updateWord(
    req.user?.id as string,
    req.course as TCourseContext,
    req.params.wordId as string,
    req.body.action
  );
  sendResponse(res, { message: "Word updated successfully!", data: result });
});

const sync = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await vocabularyServices.sync(
    req.user?.id as string,
    req.course as TCourseContext,
    syncZod.parse(req.body).changes
  );
  sendResponse(res, {
    message: "Vocabulary synced successfully!",
    data: result,
  });
});

export const vocabularyController = {
  getSummary,
  getWords,
  updateWord,
  sync,
};
