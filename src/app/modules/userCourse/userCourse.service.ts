import { CourseStatus } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import prisma from "../../utils/prisma";

const notEnrolled = () =>
  new ApiError(403, "Not enrolled in this course", "", "NOT_ENROLLED");

const courseNotFound = () =>
  new ApiError(404, "Course not found", "", "COURSE_NOT_FOUND");

const languageSelect = {
  id: true,
  code: true,
  nameEnglish: true,
  nativeName: true,
  icon: true,
  direction: true,
} as const;

// A draft course is only reachable for testers.
const findVisibleCourse = async (authId: string, courseId: string) => {
  const [course, auth] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId } }),
    prisma.auth.findUnique({
      where: { id: authId },
      select: { isTester: true },
    }),
  ]);
  if (!course) throw courseNotFound();
  if (course.status === CourseStatus.DRAFT && !auth?.isTester)
    throw courseNotFound();
  return course;
};

const setActiveCourse = (authId: string, courseId: string | null) =>
  prisma.userProfile.updateMany({
    where: { authId },
    data: { activeCourseId: courseId },
  });

const getProgress = async (
  targetLanguageId: string,
  activeLevelId: string | null
) => {
  const [levels, activeLevel] = await Promise.all([
    prisma.level.findMany({
      where: { targetLanguageId },
      orderBy: { index: "asc" },
      select: { id: true, index: true, name: true },
    }),
    activeLevelId
      ? prisma.level.findUnique({
          where: { id: activeLevelId },
          select: { index: true, name: true },
        })
      : Promise.resolve(null),
  ]);

  const current = activeLevel ?? levels[0] ?? null;
  return {
    levelIndex: current?.index ?? null,
    levelName: current?.name ?? null,
    completedLevels: activeLevel
      ? levels.filter(level => level.index < activeLevel.index).length
      : 0,
    totalLevels: levels.length,
  };
};

const getMyCourses = async (authId: string) => {
  const [rows, profile] = await Promise.all([
    prisma.userCourse.findMany({
      where: { authId, hiddenAt: null },
      orderBy: { lastAccessedAt: "desc" },
      include: {
        course: {
          include: {
            targetLanguage: { select: languageSelect },
            baseLanguage: { select: languageSelect },
          },
        },
      },
    }),
    prisma.userProfile.findUnique({
      where: { authId },
      select: { activeCourseId: true },
    }),
  ]);

  return Promise.all(
    rows.map(async row => ({
      course: {
        id: row.course.id,
        title: row.course.title,
        icon: row.course.icon,
        status: row.course.status,
        targetLanguage: row.course.targetLanguage,
        baseLanguage: row.course.baseLanguage,
      },
      isActive: profile?.activeCourseId === row.courseId,
      progress: await getProgress(
        row.course.targetLanguageId,
        row.activeLevelId
      ),
      lastAccessedAt: row.lastAccessedAt,
    }))
  );
};

const enroll = async (authId: string, courseId: string) => {
  await findVisibleCourse(authId, courseId);

  const existing = await prisma.userCourse.findUnique({
    where: { authId_courseId: { authId, courseId } },
  });

  const data = { hiddenAt: null, lastAccessedAt: new Date() };
  const userCourse = existing
    ? await prisma.userCourse.update({ where: { id: existing.id }, data })
    : await prisma.userCourse.create({ data: { authId, courseId } });

  await setActiveCourse(authId, courseId);
  return { userCourse, created: !existing };
};

const switchActive = async (authId: string, courseId: string) => {
  const userCourse = await prisma.userCourse.findUnique({
    where: { authId_courseId: { authId, courseId } },
  });
  if (!userCourse) throw notEnrolled();
  await findVisibleCourse(authId, courseId);

  const result = await prisma.userCourse.update({
    where: { id: userCourse.id },
    data: { hiddenAt: null, lastAccessedAt: new Date() },
  });
  await setActiveCourse(authId, courseId);
  return result;
};

const hideCourse = async (authId: string, courseId: string) => {
  const userCourse = await prisma.userCourse.findUnique({
    where: { authId_courseId: { authId, courseId } },
  });
  if (!userCourse) throw notEnrolled();

  await prisma.userCourse.update({
    where: { id: userCourse.id },
    data: { hiddenAt: new Date() },
  });

  const profile = await prisma.userProfile.findUnique({
    where: { authId },
    select: { activeCourseId: true },
  });
  if (profile?.activeCourseId === courseId) {
    const next = await prisma.userCourse.findFirst({
      where: { authId, hiddenAt: null, courseId: { not: courseId } },
      orderBy: { lastAccessedAt: "desc" },
      select: { courseId: true },
    });
    await setActiveCourse(authId, next?.courseId ?? null);
  }

  return null;
};

export const userCourseServices = {
  getMyCourses,
  enroll,
  switchActive,
  hideCourse,
};
