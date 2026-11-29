import { NextFunction, Response } from "express";
import { CourseStatus, UserRole } from "@prisma/client";
import ApiError from "../classes/ApiError";
import config from "../config";
import { TRequest } from "../interface/global.interface";
import prisma from "../utils/prisma";

const courseSelect = {
  id: true,
  status: true,
  targetLanguageId: true,
  baseLanguageId: true,
  baseLanguage: { select: { code: true } },
} as const;

const notFound = () =>
  new ApiError(404, "Course not found", "", "COURSE_NOT_FOUND");

const notEnrolled = () =>
  new ApiError(403, "Not enrolled in this course", "", "NOT_ENROLLED");

const findDefaultCourse = async () => {
  if (config.defaultCourseId) {
    const configured = await prisma.course.findUnique({
      where: { id: config.defaultCourseId },
      select: courseSelect,
    });
    if (configured?.status === CourseStatus.PUBLISHED) return configured;
  }
  return prisma.course.findFirst({
    where: { status: CourseStatus.PUBLISHED },
    orderBy: [{ sortIndex: "asc" }, { createdAt: "asc" }],
    select: courseSelect,
  });
};

// Resolves the course of the request: X-Course-Id header, then the user's
// active course, then the default course. Sets req.course for learners (and
// for admins who send the header). Use after `authorize`.
const resolveCourse = async (
  req: TRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const user = req.user;
    if (!user) return next();

    const rawHeader = req.headers["x-course-id"];
    const header = (
      Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
    )?.trim();

    if (user.role === UserRole.ADMIN) {
      if (!header) return next();
      const course = await prisma.course.findUnique({
        where: { id: header },
        select: courseSelect,
      });
      if (!course) throw notFound();
      req.course = {
        id: course.id,
        targetLanguageId: course.targetLanguageId,
        baseLanguageId: course.baseLanguageId,
        baseLanguageCode: course.baseLanguage.code,
        userCourseId: null,
      };
      return next();
    }

    // the tester flag is read from the database so an admin toggle applies at once
    const [auth, profile] = await Promise.all([
      prisma.auth.findUnique({
        where: { id: user.id },
        select: { isTester: true },
      }),
      prisma.userProfile.findUnique({
        where: { authId: user.id },
        select: { activeCourseId: true },
      }),
    ]);
    const isTester = auth?.isTester ?? false;

    let courseId = header || profile?.activeCourseId || undefined;
    if (!courseId) {
      const latest = await prisma.userCourse.findFirst({
        where: { authId: user.id },
        orderBy: { lastAccessedAt: "desc" },
        select: { courseId: true },
      });
      courseId = latest?.courseId;
    }

    const course = courseId
      ? await prisma.course.findUnique({
          where: { id: courseId },
          select: courseSelect,
        })
      : await findDefaultCourse();

    if (!course) throw notFound();
    if (course.status === CourseStatus.DRAFT && !isTester) throw notFound();

    let userCourse = await prisma.userCourse.findUnique({
      where: { authId_courseId: { authId: user.id, courseId: course.id } },
      select: { id: true },
    });

    if (!userCourse) {
      const hasAny = await prisma.userCourse.count({
        where: { authId: user.id },
      });
      // legacy clients and signups without a course are enrolled in the default
      if (header || hasAny > 0) throw notEnrolled();

      userCourse = await prisma.userCourse.create({
        data: { authId: user.id, courseId: course.id },
        select: { id: true },
      });
      await prisma.userProfile.updateMany({
        where: { authId: user.id },
        data: { activeCourseId: course.id },
      });
    }

    req.course = {
      id: course.id,
      targetLanguageId: course.targetLanguageId,
      baseLanguageId: course.baseLanguageId,
      baseLanguageCode: course.baseLanguage.code,
      userCourseId: userCourse.id,
    };

    void prisma.userCourse
      .update({
        where: { id: userCourse.id },
        data: { lastAccessedAt: new Date() },
      })
      .catch(() => undefined);

    next();
  } catch (error) {
    next(error);
  }
};

export default resolveCourse;
