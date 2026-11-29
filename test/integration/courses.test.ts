import request from "supertest";
import { UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app/app";
import prisma from "../../src/app/utils/prisma";
import {
  bearer,
  cleanup,
  COURSE,
  createContent,
  createCourse,
  createLanguage,
  createUser,
  LANGUAGE,
  TLevelContent,
  TTestUser,
} from "./helpers";

const API = "/api/v1";

describe("courses, enrolment and course resolution", () => {
  let admin: TTestUser;
  let tester: TTestUser;
  let learner: TTestUser;
  let content: TLevelContent[];
  // a second published course (new target language), not joined by default
  let extraCourseId: string;
  let extraContent: TLevelContent[];

  beforeAll(async () => {
    admin = await createUser({ role: UserRole.ADMIN });
    tester = await createUser({ isTester: true });
    learner = await createUser();

    content = await createContent(LANGUAGE.ce);

    const extraLanguage = await createLanguage({
      code: `x${Date.now().toString(36).slice(-4)}`,
      isTarget: true,
    });
    const extra = await createCourse({
      targetLanguageId: extraLanguage.id,
      baseLanguageId: LANGUAGE.en,
      status: "PUBLISHED",
    });
    extraCourseId = extra.id;
    extraContent = await createContent(extraLanguage.id);
  });

  afterAll(async () => {
    await cleanup();
  });

  describe("catalog", () => {
    const courseIds = (body: { data: { courses: { id: string }[] }[] }) =>
      body.data.flatMap(group => group.courses.map(c => c.id));

    it("anonymous users see only published courses", async () => {
      const res = await request(app).get(`${API}/courses/catalog`);
      expect(res.status).toBe(200);
      const ids = courseIds(res.body);
      expect(ids).toContain(COURSE.chechenEnglish);
      expect(ids).toContain(extraCourseId);
      expect(ids).not.toContain(COURSE.chechenGerman);
      expect(ids).not.toContain(COURSE.chechenRussian);
    });

    it("testers see drafts too", async () => {
      const res = await request(app)
        .get(`${API}/courses/catalog`)
        .set("Authorization", bearer(tester));
      expect(res.status).toBe(200);
      const ids = courseIds(res.body);
      expect(ids).toContain(COURSE.chechenGerman);
      expect(ids).toContain(COURSE.chechenRussian);
    });

    it("admins see drafts too", async () => {
      const res = await request(app)
        .get(`${API}/courses/catalog`)
        .set("Authorization", bearer(admin));
      expect(res.status).toBe(200);
      expect(courseIds(res.body)).toContain(COURSE.chechenGerman);
    });
  });

  describe("course resolution for learners", () => {
    it("auto-enrols a learner without a header in the default course", async () => {
      const res = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(content.length);

      const enrolment = await prisma.userCourse.findUnique({
        where: {
          authId_courseId: {
            authId: learner.id,
            courseId: COURSE.chechenEnglish,
          },
        },
      });
      expect(enrolment).not.toBeNull();
    });

    it("a draft course in the header is 404 COURSE_NOT_FOUND for a non-tester", async () => {
      const res = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenGerman);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("COURSE_NOT_FOUND");
    });

    it("a published course the learner has not joined is 403 NOT_ENROLLED", async () => {
      const res = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", extraCourseId);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NOT_ENROLLED");
    });

    it("a tester can open a draft course from the header once enrolled", async () => {
      const enrol = await request(app)
        .post(`${API}/me/courses`)
        .set("Authorization", bearer(tester))
        .send({ courseId: COURSE.chechenGerman });
      expect(enrol.status).toBe(201);

      const res = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(tester))
        .set("X-Course-Id", COURSE.chechenGerman);
      expect(res.status).toBe(200);
    });
  });

  describe("enrolment", () => {
    it("POST /me/courses is idempotent: 201 first, then 200", async () => {
      const first = await request(app)
        .post(`${API}/me/courses`)
        .set("Authorization", bearer(learner))
        .send({ courseId: extraCourseId });
      expect(first.status).toBe(201);

      const second = await request(app)
        .post(`${API}/me/courses`)
        .set("Authorization", bearer(learner))
        .send({ courseId: extraCourseId });
      expect(second.status).toBe(200);

      const count = await prisma.userCourse.count({
        where: { authId: learner.id, courseId: extraCourseId },
      });
      expect(count).toBe(1);
    });

    it("the header course is usable once enrolled", async () => {
      const res = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", extraCourseId);
      expect(res.status).toBe(200);
    });

    it("PATCH /me/courses/active switches the active course", async () => {
      const res = await request(app)
        .patch(`${API}/me/courses/active`)
        .set("Authorization", bearer(learner))
        .send({ courseId: COURSE.chechenEnglish });
      expect(res.status).toBe(200);

      const list = await request(app)
        .get(`${API}/me/courses`)
        .set("Authorization", bearer(learner));
      const active = list.body.data.find(
        (row: { isActive: boolean }) => row.isActive
      );
      expect(active.course.id).toBe(COURSE.chechenEnglish);
    });

    it("cannot switch to a course the learner has not joined", async () => {
      const other = await createUser();
      const res = await request(app)
        .patch(`${API}/me/courses/active`)
        .set("Authorization", bearer(other))
        .send({ courseId: extraCourseId });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NOT_ENROLLED");
    });
  });

  describe("per-course progress isolation", () => {
    it("advancing in one course leaves the other course's pointers unchanged", async () => {
      const headerA = COURSE.chechenEnglish;
      const headerB = extraCourseId;

      await request(app)
        .patch(`${API}/profile/reset-level`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", headerB);
      const before = await prisma.userCourse.findUnique({
        where: {
          authId_courseId: { authId: learner.id, courseId: headerB },
        },
      });

      // reset course A to its first question, then advance one question
      await request(app)
        .patch(`${API}/profile/reset-level`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", headerA);
      const advance = await request(app)
        .patch(`${API}/profile/active-question`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", headerA)
        .send({ questionId: content[0]!.sentenceQuestionIds[0] });
      expect(advance.status).toBe(200);
      expect(advance.body.data.activeQuestionId).toBe(
        content[0]!.sentenceQuestionIds[1]
      );

      const after = await prisma.userCourse.findUnique({
        where: {
          authId_courseId: { authId: learner.id, courseId: headerB },
        },
      });
      expect(after?.activeQuestionId).toBe(before?.activeQuestionId);
      expect(after?.activeLevelId).toBe(before?.activeLevelId);
      expect(after?.activeLevelId).toBe(extraContent[0]!.levelId);
    });
  });

  describe("RBAC on admin routes", () => {
    it("USER gets 403 on POST /languages, POST /courses and PATCH /app-settings", async () => {
      const headers = bearer(learner);
      const languages = await request(app)
        .post(`${API}/languages`)
        .set("Authorization", headers)
        .send({});
      const courses = await request(app)
        .post(`${API}/courses`)
        .set("Authorization", headers)
        .send({});
      const settings = await request(app)
        .patch(`${API}/app-settings`)
        .set("Authorization", headers)
        .send({ paywallEnabled: true });
      expect(languages.status).toBe(403);
      expect(courses.status).toBe(403);
      expect(settings.status).toBe(403);
    });

    it("no token gets 401 on the same routes", async () => {
      const languages = await request(app).post(`${API}/languages`).send({});
      const courses = await request(app).post(`${API}/courses`).send({});
      const settings = await request(app)
        .patch(`${API}/app-settings`)
        .send({ paywallEnabled: true });
      expect(languages.status).toBe(401);
      expect(courses.status).toBe(401);
      expect(settings.status).toBe(401);
    });
  });
});
