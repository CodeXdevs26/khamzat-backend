import { TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { wordServices } from "./word.service";
import {
  wordExportQueryZod,
  wordImportBodyZod,
  wordListQueryZod,
} from "./word.validation";

const getWords = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await wordServices.getWords(wordListQueryZod.parse(req.query));
  sendResponse(res, { message: "Words retrieved successfully!", data: result });
});

const createWord = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await wordServices.createWord(req.body, req.file);
  sendResponse(res, {
    status: 201,
    message: "Word created successfully!",
    data: result,
  });
});

const updateWord = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await wordServices.updateWord(
    req.params.id as string,
    req.body,
    req.file
  );
  sendResponse(res, { message: "Word updated successfully!", data: result });
});

const deleteWord = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await wordServices.deleteWord(req.params.id as string);
  sendResponse(res, { message: "Word deleted successfully!", data: result });
});

const importWords = handleAsyncRequest(async (req: TRequest, res) => {
  const { targetLanguageId } = wordImportBodyZod.parse(req.body);
  const result = await wordServices.importWords(
    targetLanguageId,
    req.file,
    req.user?.id as string
  );
  sendResponse(res, { message: "Words imported successfully!", data: result });
});

const exportWords = handleAsyncRequest(async (req: TRequest, res) => {
  const { filename, content } = await wordServices.exportWords(
    wordExportQueryZod.parse(req.query)
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(content);
});

export const wordController = {
  getWords,
  createWord,
  updateWord,
  deleteWord,
  importWords,
  exportWords,
};
