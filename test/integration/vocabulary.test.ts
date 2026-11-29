import request from "supertest";
import { UserRole, WordStatus } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app/app";
import prisma from "../../src/app/utils/prisma";
import {
  bearer,
  cleanup,
  COURSE,
  createContent,
  createLevel,
  createUser,
  DEFAULT_SETTINGS,
  LANGUAGE,
  TTestUser,
  trackWords,
} from "./helpers";

const API = "/api/v1";

// Tower 1: вай, хьо, дохк, ӏаш, хан. Tower 2: хан (shared), эзар.
const WORDS_CSV = [
  "word,translation_en,level_index",
  "вай,we,1",
  "хьо,you,1",
  "дохк,tree,1",
  "ӏаш,water,1",
  "хан,time,1",
  "хан,time,2",
  "эзар,thousand,2",
  "",
].join("\n");

type TWordItem = {
  id: string;
  text: string;
  status: WordStatus;
  position: number;
};

describe("vocabulary boxes and tower unlocks", () => {
  let admin: TTestUser;
  let learner: TTestUser;
  let tester: TTestUser;
  const words: Record<string, string> = {};

  const summary = (user: TTestUser, courseId: string) =>
    request(app)
      .get(`${API}/vocabulary/summary`)
      .set("Authorization", bearer(user))
      .set("X-Course-Id", courseId);

  const wordsIn = async (
    user: TTestUser,
    courseId: string,
    box: "TO_LEARN" | "KNOWN"
  ) => {
    const res = await request(app)
      .get(`${API}/vocabulary/words`)
      .query({ box })
      .set("Authorization", bearer(user))
      .set("X-Course-Id", courseId);
    expect(res.status).toBe(200);
    return res.body.data.items as TWordItem[];
  };

  const act = (
    user: TTestUser,
    courseId: string,
    wordId: string,
    action: "KNOW" | "DONT_KNOW" | "DELETE"
  ) =>
    request(app)
      .patch(`${API}/vocabulary/words/${wordId}`)
      .set("Authorization", bearer(user))
      .set("X-Course-Id", courseId)
      .send({ action });

  const progress = (
    user: TTestUser,
    path: "reset-level" | "active-level",
    courseId: string
  ) =>
    request(app)
      .patch(`${API}/profile/${path}`)
      .set("Authorization", bearer(user))
      .set("X-Course-Id", courseId);

  beforeAll(async () => {
    admin = await createUser({ role: UserRole.ADMIN });
    learner = await createUser();
    tester = await createUser({ isTester: true });
    // tower 2 is passed in the test below, so tower 3 must exist
    await createContent(LANGUAGE.ce);
    await createLevel({ targetLanguageId: LANGUAGE.ce, index: 3 });

    const settings = await request(app)
      .patch(`${API}/app-settings`)
      .set("Authorization", bearer(admin))
      .send({ vocabUnlockTrigger: "TOWER" });
    expect(settings.status).toBe(200);

    for (const user of [learner, tester]) {
      for (const courseId of [COURSE.chechenEnglish]) {
        const res = await request(app)
          .post(`${API}/me/courses`)
          .set("Authorization", bearer(user))
          .send({ courseId });
        expect(res.status).toBe(201);
      }
    }
  });

  afterAll(async () => {
    await request(app)
      .patch(`${API}/app-settings`)
      .set("Authorization", bearer(admin))
      .send(DEFAULT_SETTINGS);
    await cleanup();
  });

  it("imports words linked to towers through the CSV endpoint", async () => {
    const res = await request(app)
      .post(`${API}/words/import`)
      .set("Authorization", bearer(admin))
      .field("targetLanguageId", LANGUAGE.ce)
      .attach("file", Buffer.from(WORDS_CSV, "utf8"), {
        filename: "words.csv",
        contentType: "text/csv",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.errors).toEqual([]);

    const rows = await prisma.word.findMany({
      where: { targetLanguageId: LANGUAGE.ce },
    });
    trackWords(rows.map(r => r.id));
    for (const row of rows) words[row.text] = row.id;

    // one row per word, the shared word is linked to both towers
    expect(rows).toHaveLength(6);
    const links = await prisma.levelWord.count({
      where: { wordId: words["хан"] },
    });
    expect(links).toBe(2);
  });

  it("unlocks tower 1 words when moving from tower 1 to tower 2", async () => {
    const enrolled = await progress(
      learner,
      "reset-level",
      COURSE.chechenEnglish
    );
    expect(enrolled.status).toBe(200);

    const before = await summary(learner, COURSE.chechenEnglish);
    expect(before.body.data).toEqual({ toLearn: 0, known: 0 });

    const moved = await progress(
      learner,
      "active-level",
      COURSE.chechenEnglish
    );
    expect(moved.status).toBe(200);
    expect(moved.body.data.unlockedWords).toBe(5);

    const after = await summary(learner, COURSE.chechenEnglish);
    expect(after.body.data).toEqual({ toLearn: 5, known: 0 });
  });

  it("returns 404 WORD_NOT_UNLOCKED for a word of a tower not yet passed", async () => {
    const res = await act(
      learner,
      COURSE.chechenEnglish,
      words["эзар"] as string,
      "KNOW"
    );
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("WORD_NOT_UNLOCKED");
  });

  it("KNOW moves Box 1 to Box 2 and keeps the position", async () => {
    const box = await wordsIn(learner, COURSE.chechenEnglish, "TO_LEARN");
    const word = box.find(w => w.text === "вай") as TWordItem;

    const res = await act(learner, COURSE.chechenEnglish, word.id, "KNOW");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("KNOWN");
    expect(res.body.data.position).toBe(word.position);

    const summaryAfter = await summary(learner, COURSE.chechenEnglish);
    expect(summaryAfter.body.data).toEqual({ toLearn: 4, known: 1 });
  });

  it("DONT_KNOW moves Box 2 back to Box 1 at the end of the round", async () => {
    const known = await wordsIn(learner, COURSE.chechenEnglish, "KNOWN");
    const word = known[0] as TWordItem;
    const maxBefore = Math.max(
      ...(await wordsIn(learner, COURSE.chechenEnglish, "TO_LEARN")).map(
        w => w.position
      )
    );

    const res = await act(learner, COURSE.chechenEnglish, word.id, "DONT_KNOW");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("TO_LEARN");
    expect(res.body.data.position).toBeGreaterThan(maxBefore);
  });

  it("DONT_KNOW in Box 1 moves the word to the end (position increases)", async () => {
    const box = await wordsIn(learner, COURSE.chechenEnglish, "TO_LEARN");
    const word = box[0] as TWordItem;

    const res = await act(learner, COURSE.chechenEnglish, word.id, "DONT_KNOW");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("TO_LEARN");
    expect(res.body.data.position).toBeGreaterThan(word.position);
  });

  it("DELETE is terminal: any later action is 409 WORD_DELETED", async () => {
    const box = await wordsIn(learner, COURSE.chechenEnglish, "TO_LEARN");
    const word = box.find(w => w.text === "дохк") as TWordItem;

    const deleted = await act(
      learner,
      COURSE.chechenEnglish,
      word.id,
      "DELETE"
    );
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.status).toBe("DELETED");

    for (const action of ["KNOW", "DONT_KNOW", "DELETE"] as const) {
      const res = await act(learner, COURSE.chechenEnglish, word.id, action);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("WORD_DELETED");
    }
  });

  it("passing tower 2 adds only the new words, with no duplicates", async () => {
    const moved = await progress(
      learner,
      "active-level",
      COURSE.chechenEnglish
    );
    expect(moved.status).toBe(200);
    expect(moved.body.data.unlockedWords).toBe(1);

    const rows = await prisma.userWord.findMany({
      where: { authId: learner.id, courseId: COURSE.chechenEnglish },
    });
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map(r => r.wordId)).size).toBe(6);
  });

  it("re-unlocking after reset adds nothing and does not resurrect deleted or known words", async () => {
    const reset = await progress(learner, "reset-level", COURSE.chechenEnglish);
    expect(reset.status).toBe(200);
    const again = await progress(
      learner,
      "active-level",
      COURSE.chechenEnglish
    );
    expect(again.status).toBe(200);
    expect(again.body.data.unlockedWords).toBe(0);

    const deleted = await prisma.userWord.findFirst({
      where: {
        authId: learner.id,
        courseId: COURSE.chechenEnglish,
        wordId: words["дохк"],
      },
    });
    expect(deleted?.status).toBe(WordStatus.DELETED);

    const known = await prisma.userWord.count({
      where: {
        authId: learner.id,
        courseId: COURSE.chechenEnglish,
        status: WordStatus.KNOWN,
      },
    });
    expect(known).toBe(0);
    const total = await prisma.userWord.count({
      where: { authId: learner.id, courseId: COURSE.chechenEnglish },
    });
    expect(total).toBe(6);
  });

  it("vocabulary boxes are separate per course", async () => {
    // the tester has progress in English only, not in German
    const reset = await progress(tester, "reset-level", COURSE.chechenEnglish);
    expect(reset.status).toBe(200);
    const moved = await progress(tester, "active-level", COURSE.chechenEnglish);
    expect(moved.status).toBe(200);

    const english = await summary(tester, COURSE.chechenEnglish);
    expect(english.body.data.toLearn).toBe(5);

    await request(app)
      .post(`${API}/me/courses`)
      .set("Authorization", bearer(tester))
      .send({ courseId: COURSE.chechenGerman });
    const german = await summary(tester, COURSE.chechenGerman);
    expect(german.body.data).toEqual({ toLearn: 0, known: 0 });
  });
});
