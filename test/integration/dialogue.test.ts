import request from "supertest";
import { UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app/app";
import {
  bearer,
  cleanup,
  COURSE,
  createContent,
  createUser,
  LANGUAGE,
  TLevelContent,
  TTestUser,
} from "./helpers";

const API = "/api/v1";

describe("dialogue lines", () => {
  let admin: TTestUser;
  let learner: TTestUser;
  let tester: TTestUser;
  let content: TLevelContent[];
  let questionId: string;
  let lessonId: string;

  beforeAll(async () => {
    admin = await createUser({ role: UserRole.ADMIN });
    learner = await createUser();
    tester = await createUser({ isTester: true });
    content = await createContent(LANGUAGE.ce);
    lessonId = content[0]!.dialogueLessonId;

    const enrolTester = await request(app)
      .post(`${API}/me/courses`)
      .set("Authorization", bearer(tester))
      .send({ courseId: COURSE.chechenGerman });
    expect(enrolTester.status).toBe(201);
    const enrolLearner = await request(app)
      .post(`${API}/me/courses`)
      .set("Authorization", bearer(learner))
      .send({ courseId: COURSE.chechenEnglish });
    expect(enrolLearner.status).toBe(201);
  });

  afterAll(async () => {
    await cleanup();
  });

  it("creates a dialogue question with speaker and line translation via multipart", async () => {
    const res = await request(app)
      .post(`${API}/questions`)
      .set("Authorization", bearer(admin))
      .field(
        "payload",
        JSON.stringify({
          chapterId: content[0]!.chapterId,
          lessonId,
          index: 3,
          fullSentence: "Сан цӏе ву",
          missingWord: "GAPWORD",
          speakerName: "Ахмед",
          lineTranslation: "Hallo there",
        })
      );
    expect(res.status).toBe(201);
    expect(res.body.data.speakerName).toBe("Ахмед");
    questionId = res.body.data.id;
  });

  it("a German learner reads the German line translation", async () => {
    await request(app)
      .put(`${API}/translations/QUESTION/${questionId}`)
      .set("Authorization", bearer(admin))
      .send({
        translations: [
          { languageCode: "de", field: "lineTranslation", value: "Hallo Welt" },
        ],
      })
      .expect(200);

    const res = await request(app)
      .get(`${API}/questions/lesson/${lessonId}`)
      .set("Authorization", bearer(tester))
      .set("X-Course-Id", COURSE.chechenGerman);
    expect(res.status).toBe(200);
    const question = res.body.data.questions.find(
      (q: { id: string }) => q.id === questionId
    );
    expect(question.localized.lineTranslation).toBe("Hallo Welt");
    expect(question.speakerName).toBe("Ахмед");
  });

  it("an English-base learner gets the English line, and the gap answer is never a translation", async () => {
    const res = await request(app)
      .get(`${API}/questions/lesson/${lessonId}`)
      .set("Authorization", bearer(learner))
      .set("X-Course-Id", COURSE.chechenEnglish);
    expect(res.status).toBe(200);
    const question = res.body.data.questions.find(
      (q: { id: string }) => q.id === questionId
    );
    expect(question.localized.lineTranslation).toBe("Hallo there");
    expect(JSON.stringify(question.localized)).not.toContain("GAPWORD");
  });
});
