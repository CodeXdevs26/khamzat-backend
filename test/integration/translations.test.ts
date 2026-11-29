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
  createUser,
  DEFAULT_SETTINGS,
  LANGUAGE,
  TLevelContent,
  TTestUser,
} from "./helpers";

const API = "/api/v1";
const DE_COURSE = COURSE.chechenGerman;

type TItem = { key: string; translation: string };

describe("translations, publish gate, CSV and i18n", () => {
  let admin: TTestUser;
  let tester: TTestUser;
  let content: TLevelContent[];
  const chapterOneNameKey = () => `CHAPTER:${content[0]!.chapterId}:name`;
  const chapterTwoNameKey = () => `CHAPTER:${content[1]!.chapterId}:name`;

  // All missing items of the German course, following the pages.
  const fetchMissing = async () => {
    const items: { key: string; english: string }[] = [];
    let page = 1;
    let total = 0;
    do {
      const res = await request(app)
        .get(`${API}/courses/${DE_COURSE}/translations`)
        .query({ status: "missing", page, limit: 500 })
        .set("Authorization", bearer(admin));
      expect(res.status).toBe(200);
      total = res.body.data.meta.total;
      items.push(...res.body.data.items);
      page += 1;
    } while (items.length < total);
    return items;
  };

  const saveTranslations = async (items: TItem[]) => {
    for (let i = 0; i < items.length; i += 500) {
      const res = await request(app)
        .put(`${API}/courses/${DE_COURSE}/translations`)
        .set("Authorization", bearer(admin))
        .send({
          items: items
            .slice(i, i + 500)
            .map(item => ({ key: item.key, value: item.translation })),
        });
      expect(res.status).toBe(200);
    }
  };

  const setStatus = (status: "DRAFT" | "PUBLISHED") =>
    request(app)
      .patch(`${API}/courses/${DE_COURSE}/status`)
      .set("Authorization", bearer(admin))
      .send({ status });

  beforeAll(async () => {
    admin = await createUser({ role: UserRole.ADMIN });
    tester = await createUser({ isTester: true });
    content = await createContent(LANGUAGE.ce);
    const enrol = await request(app)
      .post(`${API}/me/courses`)
      .set("Authorization", bearer(tester))
      .send({ courseId: DE_COURSE });
    expect(enrol.status).toBe(201);
  });

  afterAll(async () => {
    // leave the seeded German course as it was
    await prisma.course.update({
      where: { id: DE_COURSE },
      data: { status: "DRAFT", publishedAt: null },
    });
    await request(app)
      .patch(`${API}/app-settings`)
      .set("Authorization", bearer(admin))
      .send(DEFAULT_SETTINGS);
    await cleanup();
  });

  it("lists the missing items of the German course", async () => {
    const missing = await fetchMissing();
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.map(m => m.key)).toContain(chapterOneNameKey());
    const res = await request(app)
      .get(`${API}/courses/${DE_COURSE}/translations`)
      .query({ status: "missing" })
      .set("Authorization", bearer(admin));
    expect(res.body.data.progress.translated).toBe(0);
  });

  it("publishing with missing items is 422 COURSE_NOT_PUBLISHABLE", async () => {
    const res = await setStatus("PUBLISHED");
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("COURSE_NOT_PUBLISHABLE");
    expect(res.body.error.missingCount).toBeGreaterThan(0);
  });

  it("a bulk save of all but one item leaves exactly one missing", async () => {
    const missing = await fetchMissing();
    const items: TItem[] = missing
      .filter(m => m.key !== chapterOneNameKey())
      .map((m, i) => ({ key: m.key, translation: `Übersetzung ${i + 1}` }));
    await saveTranslations(items);

    const remaining = await fetchMissing();
    expect(remaining.map(r => r.key)).toEqual([chapterOneNameKey()]);

    const res = await setStatus("PUBLISHED");
    expect(res.status).toBe(422);
    expect(res.body.error.missingCount).toBe(1);
  });

  it("a tester enrolled in German gets German text, with English fallback and a missing entry", async () => {
    const res = await request(app)
      .get(`${API}/chapters`)
      .query({ levelId: content[0]!.levelId })
      .set("Authorization", bearer(tester))
      .set("X-Course-Id", DE_COURSE);
    expect(res.status).toBe(200);
    const chapter = res.body.data[0];
    expect(chapter.localized.name).toBe("Chapter 1.1");
    expect(chapter.localized.missing).toContain("name");

    const second = await request(app)
      .get(`${API}/chapters`)
      .query({ levelId: content[1]!.levelId })
      .set("Authorization", bearer(tester))
      .set("X-Course-Id", DE_COURSE);
    expect(second.body.data[0].localized.name).toMatch(/^Übersetzung /);
    expect(second.body.data[0].localized.missing).not.toContain("name");
  });

  it("saving the last item (with Cyrillic and palochka) allows publishing", async () => {
    await saveTranslations([
      { key: chapterOneNameKey(), translation: "Ӏаьхка" },
    ]);
    const res = await setStatus("PUBLISHED");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("PUBLISHED");
  });

  it("CSV export starts with a UTF-8 BOM and keeps Cyrillic and palochka", async () => {
    const res = await request(app)
      .get(`${API}/courses/${DE_COURSE}/translations/export`)
      .set("Authorization", bearer(admin))
      .buffer(true)
      .parse((response, callback) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", chunk => (data += chunk));
        response.on("end", () => callback(null, data));
      });
    expect(res.status).toBe(200);
    const text = res.body as string;
    expect(text.startsWith("﻿")).toBe(true);
    expect(text).toContain("Ӏаьхка");
    expect(text).toMatch(/[А-Яа-я]/);
  });

  it("CSV import: one valid key, one unknown key, one empty translation", async () => {
    const csv = [
      "key,english,translation,context",
      `${chapterTwoNameKey()},Chapter 2.1,Kapitel zwei,`,
      "CHAPTER:00000000-0000-4000-8000-000000000000:name,Ghost,Geist,",
      `QUESTION:${content[0]!.sentenceQuestionIds[0]}:sentence,English sentence 1.1,,`,
      "",
    ].join("\n");
    const res = await request(app)
      .post(`${API}/courses/${DE_COURSE}/translations/import`)
      .set("Authorization", bearer(admin))
      .attach("file", Buffer.from(csv, "utf8"), {
        filename: "translations.csv",
        contentType: "text/csv",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.updated).toBe(1);
    expect(res.body.data.skipped).toBe(1);
    expect(res.body.data.errors).toHaveLength(1);
    expect(res.body.data.errors[0].key).toBe(
      "CHAPTER:00000000-0000-4000-8000-000000000000:name"
    );
  });

  it("GET /i18n/de returns an ETag and 304 when it is sent back", async () => {
    const first = await request(app).get(`${API}/i18n/de`);
    expect(first.status).toBe(200);
    const etag = first.headers.etag;
    expect(etag).toBeTruthy();

    const second = await request(app)
      .get(`${API}/i18n/de`)
      .set("If-None-Match", etag as string);
    expect(second.status).toBe(304);
  });
});
