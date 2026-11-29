import { CourseStatus, UserRole } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import { TAuthUser } from "../../interface/global.interface";
import { deleteFromS3, uploadToS3 } from "../../utils/awss3";
import prisma from "../../utils/prisma";
import { translationServices } from "../translation/translation.service";
import { TProgress } from "../../utils/translationKey";
import { CreateCourseZod, UpdateCourseZod } from "./course.validation";

const languageSelect = {
  id: true,
  code: true,
  nameEnglish: true,
  nativeName: true,
  icon: true,
  direction: true,
} as const;

const courseNotFound = () =>
  new ApiError(404, "Course not found!", "", "COURSE_NOT_FOUND");

const canSeeDrafts = async (authUser?: TAuthUser) => {
  if (!authUser) return false;
  if (authUser.role === UserRole.ADMIN) return true;
  // read from the database so an admin toggle applies immediately
  const auth = await prisma.auth.findUnique({
    where: { id: authUser.id },
    select: { isTester: true },
  });
  return auth?.isTester ?? false;
};

const getCatalog = async (authUser?: TAuthUser) => {
  const showDrafts = await canSeeDrafts(authUser);
  const courses = await prisma.course.findMany({
    where: showDrafts ? {} : { status: CourseStatus.PUBLISHED },
    orderBy: [{ sortIndex: "asc" }, { createdAt: "asc" }],
    include: {
      targetLanguage: { select: languageSelect },
      baseLanguage: { select: languageSelect },
    },
  });

  // grouped by target language, in the order of its first course
  const groups = new Map<
    string,
    {
      targetLanguage: {
        id: string;
        code: string;
        nameEnglish: string;
        nativeName: string;
        icon: string;
      };
      courses: unknown[];
    }
  >();

  for (const course of courses) {
    let group = groups.get(course.targetLanguageId);
    if (!group) {
      const { id, code, nameEnglish, nativeName, icon } = course.targetLanguage;
      group = {
        targetLanguage: { id, code, nameEnglish, nativeName, icon },
        courses: [],
      };
      groups.set(course.targetLanguageId, group);
    }
    group.courses.push({
      id: course.id,
      title: course.title,
      icon: course.icon,
      status: course.status,
      baseLanguage: {
        code: course.baseLanguage.code,
        nativeName: course.baseLanguage.nativeName,
        icon: course.baseLanguage.icon,
        direction: course.baseLanguage.direction,
      },
    });
  }

  return [...groups.values()];
};

const courseInclude = {
  targetLanguage: true,
  baseLanguage: true,
  _count: { select: { userCourses: true } },
} as const;

const withEnrolledCount = <T extends { _count: { userCourses: number } }>(
  course: T,
  translationProgress: TProgress | null
) => {
  const { _count, ...rest } = course;
  return {
    ...rest,
    enrolledCount: _count.userCourses,
    translationProgress,
  };
};

const getAllCourses = async () => {
  const courses = await prisma.course.findMany({
    orderBy: [{ sortIndex: "asc" }, { createdAt: "asc" }],
    include: courseInclude,
  });
  const progress = await translationServices.getProgressForCourses(courses);
  return courses.map(course =>
    withEnrolledCount(course, progress.get(course.id) ?? null)
  );
};

const getCourse = async (id: string) => {
  const course = await prisma.course.findUnique({
    where: { id },
    include: courseInclude,
  });
  if (!course) throw courseNotFound();
  const progress = await translationServices.getProgressForCourses([course]);
  return withEnrolledCount(course, progress.get(course.id) ?? null);
};

const assertLanguages = async (
  targetLanguageId: string,
  baseLanguageId: string
) => {
  const [target, base] = await Promise.all([
    prisma.language.findUnique({ where: { id: targetLanguageId } }),
    prisma.language.findUnique({ where: { id: baseLanguageId } }),
  ]);
  if (!target) throw new ApiError(404, "Target language not found!");
  if (!base) throw new ApiError(404, "Base language not found!");
  if (!target.isTarget)
    throw new ApiError(400, "Language cannot be used as a target language!");
  if (!base.isBase)
    throw new ApiError(400, "Language cannot be used as a base language!");
};

const createCourse = async (payload: CreateCourseZod, file?: TFile) => {
  await assertLanguages(payload.targetLanguageId, payload.baseLanguageId);

  const duplicate = await prisma.course.findUnique({
    where: {
      targetLanguageId_baseLanguageId: {
        targetLanguageId: payload.targetLanguageId,
        baseLanguageId: payload.baseLanguageId,
      },
    },
  });
  if (duplicate)
    throw new ApiError(409, "A course for this language pair already exists!");

  const icon = file ? await uploadToS3(file) : "";
  try {
    return await prisma.course.create({
      data: { ...payload, icon, status: CourseStatus.DRAFT },
      include: { targetLanguage: true, baseLanguage: true },
    });
  } catch (error) {
    if (icon) await deleteFromS3(icon);
    throw error;
  }
};

const updateCourse = async (
  id: string,
  payload: UpdateCourseZod,
  file?: TFile
) => {
  const course = await prisma.course.findUnique({ where: { id } });
  if (!course) throw courseNotFound();

  const icon = file ? await uploadToS3(file) : undefined;
  let result;
  try {
    result = await prisma.course.update({
      where: { id },
      data: { ...payload, ...(icon ? { icon } : {}) },
      include: { targetLanguage: true, baseLanguage: true },
    });
  } catch (error) {
    if (icon) await deleteFromS3(icon);
    throw error;
  }

  if (icon && course.icon) await deleteFromS3(course.icon);
  return result;
};

// Publish gate: every translatable item must be translated (422
// COURSE_NOT_PUBLISHABLE otherwise).
const assertPublishable = (courseId: string) =>
  translationServices.assertCoursePublishable(courseId);

const updateCourseStatus = async (id: string, status: CourseStatus) => {
  const course = await prisma.course.findUnique({ where: { id } });
  if (!course) throw courseNotFound();

  if (status === CourseStatus.PUBLISHED) await assertPublishable(id);

  return prisma.course.update({
    where: { id },
    data: {
      status,
      ...(status === CourseStatus.PUBLISHED ? { publishedAt: new Date() } : {}),
    },
    include: { targetLanguage: true, baseLanguage: true },
  });
};

const deleteCourse = async (id: string) => {
  const course = await prisma.course.findUnique({ where: { id } });
  if (!course) throw courseNotFound();

  const learners = await prisma.userCourse.count({ where: { courseId: id } });
  if (learners > 0) {
    throw new ApiError(
      409,
      "Learners are enrolled in this course. Unpublish it instead.",
      "",
      "COURSE_HAS_LEARNERS"
    );
  }

  const result = await prisma.course.delete({ where: { id } });
  if (result.icon) await deleteFromS3(result.icon);
  return result;
};

export const courseServices = {
  getCatalog,
  getAllCourses,
  getCourse,
  createCourse,
  updateCourse,
  updateCourseStatus,
  deleteCourse,
  assertPublishable,
};
