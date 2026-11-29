/**
 * Seeds the base languages and courses. Idempotent: rows are matched by
 * language code / language pair and only created when missing, so it never
 * overwrites changes made in the dashboard. The ids match the ones created by
 * the `phase2b_languages_courses` migration.
 *
 * Run: npm run seed:languages
 */
import { CourseStatus, TextDirection } from "@prisma/client";
import prisma from "./app/utils/prisma";
import { BACKEND_UI_STRINGS } from "./app/utils/uiText";
import { APP_UI_STRINGS } from "./app/utils/appUiStrings";

const languages = [
  {
    id: "a0000001-0000-4000-8000-000000000001",
    code: "ce",
    nameEnglish: "Chechen",
    nativeName: "Нохчийн",
    isTarget: true,
    isBase: false,
  },
  {
    id: "a0000001-0000-4000-8000-000000000002",
    code: "en",
    nameEnglish: "English",
    nativeName: "English",
    isTarget: false,
    isBase: true,
  },
  {
    id: "a0000001-0000-4000-8000-000000000003",
    code: "de",
    nameEnglish: "German",
    nativeName: "Deutsch",
    isTarget: false,
    isBase: true,
  },
  {
    id: "a0000001-0000-4000-8000-000000000004",
    code: "ru",
    nameEnglish: "Russian",
    nativeName: "Русский",
    isTarget: false,
    isBase: true,
  },
  {
    id: "a0000001-0000-4000-8000-000000000005",
    code: "kbd",
    nameEnglish: "Circassian",
    nativeName: "Адыгэбзэ",
    isTarget: true,
    isBase: false,
  },
];

const courses = [
  {
    id: "c0000001-0000-4000-8000-000000000001",
    target: "ce",
    base: "en",
    title: "Chechen",
    status: CourseStatus.PUBLISHED,
    sortIndex: 1,
  },
  {
    id: "c0000001-0000-4000-8000-000000000002",
    target: "ce",
    base: "de",
    title: "Tschetschenisch",
    status: CourseStatus.DRAFT,
    sortIndex: 2,
  },
  {
    id: "c0000001-0000-4000-8000-000000000003",
    target: "ce",
    base: "ru",
    title: "Чеченский",
    status: CourseStatus.DRAFT,
    sortIndex: 3,
  },
  {
    id: "c0000001-0000-4000-8000-000000000004",
    target: "kbd",
    base: "en",
    title: "Circassian",
    status: CourseStatus.DRAFT,
    sortIndex: 4,
  },
];

const main = async () => {
  const idByCode = new Map<string, string>();

  for (const language of languages) {
    const row = await prisma.language.upsert({
      where: { code: language.code },
      update: {},
      create: { ...language, icon: "", direction: TextDirection.LTR },
    });
    idByCode.set(language.code, row.id);
  }

  for (const course of courses) {
    const targetLanguageId = idByCode.get(course.target) as string;
    const baseLanguageId = idByCode.get(course.base) as string;
    await prisma.course.upsert({
      where: {
        targetLanguageId_baseLanguageId: { targetLanguageId, baseLanguageId },
      },
      update: {},
      create: {
        id: course.id,
        targetLanguageId,
        baseLanguageId,
        title: course.title,
        icon: "",
        status: course.status,
        sortIndex: course.sortIndex,
        publishedAt:
          course.status === CourseStatus.PUBLISHED ? new Date() : null,
      },
    });
  }

  const uiStrings = [...BACKEND_UI_STRINGS, ...APP_UI_STRINGS];
  for (const uiString of uiStrings) {
    await prisma.uiString.upsert({
      where: { key: uiString.key },
      update: {},
      create: uiString,
    });
  }

  console.log(
    `Languages ready: ${languages.length}, courses ready: ${courses.length}, UI strings ready: ${uiStrings.length}`
  );
};

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
