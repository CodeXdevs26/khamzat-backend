import { TranslationEntity } from "@prisma/client";
import { TRequest } from "../../interface/global.interface";
import ApiError from "../../classes/ApiError";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { translationServices } from "./translation.service";
import {
  courseTranslationsQueryZod,
  entityTypeParamZod,
  exportQueryZod,
} from "./translation.validation";

const parseEntityType = (value: unknown) => {
  const parsed = entityTypeParamZod.safeParse(value);
  if (!parsed.success) throw new ApiError(400, "Invalid entity type!");
  return parsed.data as TranslationEntity;
};

const getCourseTranslations = handleAsyncRequest(async (req: TRequest, res) => {
  const query = courseTranslationsQueryZod.parse(req.query);
  const result = await translationServices.getCourseTranslations(
    req.params.id as string,
    query
  );

  sendResponse(res, {
    message: "Translations retrieved successfully!",
    data: result,
  });
});

const saveCourseTranslations = handleAsyncRequest(
  async (req: TRequest, res) => {
    const result = await translationServices.saveCourseTranslations(
      req.params.id as string,
      req.body,
      req.user?.id as string
    );

    sendResponse(res, {
      message: "Translations saved successfully!",
      data: result,
    });
  }
);

const exportCourseTranslations = handleAsyncRequest(
  async (req: TRequest, res) => {
    const { status } = exportQueryZod.parse(req.query);
    const { filename, content } = await translationServices.exportCourseCsv(
      req.params.id as string,
      status
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(content);
  }
);

const importCourseTranslations = handleAsyncRequest(
  async (req: TRequest, res) => {
    const result = await translationServices.importCourseCsv(
      req.params.id as string,
      req.file,
      req.user?.id as string
    );

    sendResponse(res, {
      message: "Translations imported successfully!",
      data: result,
    });
  }
);

const getEntityTranslations = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await translationServices.getEntityTranslations(
    parseEntityType(req.params.entityType),
    req.params.entityId as string
  );

  sendResponse(res, {
    message: "Translations retrieved successfully!",
    data: result,
  });
});

const saveEntityTranslations = handleAsyncRequest(
  async (req: TRequest, res) => {
    const result = await translationServices.saveEntityTranslations(
      parseEntityType(req.params.entityType),
      req.params.entityId as string,
      req.body,
      req.user?.id as string
    );

    sendResponse(res, {
      message: "Translations saved successfully!",
      data: result,
    });
  }
);

export const translationController = {
  getCourseTranslations,
  saveCourseTranslations,
  exportCourseTranslations,
  importCourseTranslations,
  getEntityTranslations,
  saveEntityTranslations,
};
