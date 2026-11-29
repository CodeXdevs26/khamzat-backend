import { randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import {
  LessonType,
  LoginProvider,
  QuestionType,
  ReferralSource,
  TranslationEntity,
  UserPurpose,
  UserRole,
} from "@prisma/client";
import { vi } from "vitest";
import config from "../../src/app/config";
import prisma from "../../src/app/utils/prisma";

// External I/O: S3 and FCM never leave the process.
vi.mock("../../src/app/utils/awss3", async importOriginal => {
  const actual =
    await importOriginal<typeof import("../../src/app/utils/awss3")>();
  return {
    ...actual,
    uploadToS3: vi.fn(
      async (file: { originalname?: string }) =>
        `https://test-bucket.invalid/${file?.originalname ?? "file"}`
    ),
    deleteFromS3: vi.fn(async () => undefined),
  };
});

vi.mock("../../src/app/utils/firebase", () => ({
  getMessaging: () => null,
}));

// Seeded by the migrations. Tests never create or delete these rows.
export const LANGUAGE = {
  ce: "a0000001-0000-4000-8000-000000000001",
  en: "a0000001-0000-4000-8000-000000000002",
  de: "a0000001-0000-4000-8000-000000000003",
  ru: "a0000001-0000-4000-8000-000000000004",
} as const;

export const COURSE = {
  chechenEnglish: "c0000001-0000-4000-8000-000000000001", // PUBLISHED
  chechenGerman: "c0000001-0000-4000-8000-000000000002", // DRAFT
  chechenRussian: "c0000001-0000-4000-8000-000000000003", // DRAFT
} as const;

// Rows created by the running test file. cleanup() removes exactly these.
const created = {
  authIds: [] as string[],
  languageIds: [] as string[],
  courseIds: [] as string[],
  levelIds: [] as string[],
  wordIds: [] as string[],
  entityIds: [] as string[],
};

const tag = () => randomBytes(4).toString("hex");

export const trackWords = (ids: string[]) => {
  created.wordIds.push(...ids);
};

export type TTestUser = {
  id: string;
  email: string;
  role: UserRole;
  token: string;
};

export const createUser = async ({
  role = UserRole.USER,
  isTester = false,
}: { role?: UserRole; isTester?: boolean } = {}): Promise<TTestUser> => {
  const email = `test-${tag()}@example.test`;
  const auth = await prisma.auth.create({
    data: {
      email,
      // never used to log in during these tests; any bcrypt-looking value works
      password: "$2b$10$abcdefghijklmnopqrstuuFakeHashForTestsOnly0123456789",
      role,
      status: "ACTIVE",
      loginProvider: LoginProvider.EMAIL,
      isTester,
      profile: { create: { name: `Test ${role}`, image: "" } },
      ...(role === UserRole.USER
        ? {
            userProfile: {
              create: {
                purpose: UserPurpose.JUST_FOR_FUN,
                referralSource: ReferralSource.OTHER,
              },
            },
          }
        : {}),
    },
  });
  created.authIds.push(auth.id);

  const token = jwt.sign(
    { id: auth.id, email, role },
    config.jwt.accessSecret as string,
    { expiresIn: "1h" }
  );
  return { id: auth.id, email, role, token };
};

export const createLanguage = async ({
  code,
  isTarget = false,
  isBase = false,
}: {
  code: string;
  isTarget?: boolean;
  isBase?: boolean;
}) => {
  const language = await prisma.language.create({
    data: {
      code,
      nameEnglish: `Language ${code}`,
      nativeName: code,
      isTarget,
      isBase,
    },
  });
  created.languageIds.push(language.id);
  return language;
};

export const createCourse = async ({
  targetLanguageId,
  baseLanguageId,
  status = "PUBLISHED",
}: {
  targetLanguageId: string;
  baseLanguageId: string;
  status?: "DRAFT" | "PUBLISHED";
}) => {
  const course = await prisma.course.create({
    data: {
      targetLanguageId,
      baseLanguageId,
      title: `Test course ${tag()}`,
      status,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
    },
  });
  created.courseIds.push(course.id);
  return course;
};

export const createLevel = async ({
  targetLanguageId,
  index,
}: {
  targetLanguageId: string;
  index: number;
}) => {
  const level = await prisma.level.create({
    data: { name: `Tower ${index} ${tag()}`, index, targetLanguageId },
  });
  created.levelIds.push(level.id);
  return level;
};

export type TLevelContent = {
  levelId: string;
  index: number;
  chapterId: string;
  sentenceLessonId: string;
  dialogueLessonId: string;
  // ordered by question index: [first, second]
  sentenceQuestionIds: string[];
  dialogueQuestionIds: string[];
};

// Two towers (index 1 and 2), each with one chapter, one SENTENCE lesson and
// one DIALOGUE lesson, each lesson with two valid questions.
export const createContent = async (
  targetLanguageId: string
): Promise<TLevelContent[]> => {
  const result: TLevelContent[] = [];

  for (const index of [1, 2]) {
    const level = await createLevel({ targetLanguageId, index });

    const chapter = await prisma.chapter.create({
      data: { name: `Chapter ${index}.1`, index: 1, levelId: level.id },
    });
    created.entityIds.push(chapter.id);

    const sentenceLesson = await prisma.lesson.create({
      data: {
        index: 1,
        lessonType: LessonType.SENTENCE,
        chapterId: chapter.id,
      },
    });
    const dialogueLesson = await prisma.lesson.create({
      data: {
        index: 2,
        lessonType: LessonType.DIALOGUE,
        chapterId: chapter.id,
      },
    });

    const sentenceQuestionIds: string[] = [];
    const dialogueQuestionIds: string[] = [];

    for (const qIndex of [1, 2]) {
      const sentence = await prisma.question.create({
        data: {
          chapterId: chapter.id,
          lessonId: sentenceLesson.id,
          index: qIndex,
          type: QuestionType.SENTENCE,
          sentenceInEnglish: `English sentence ${index}.${qIndex}`,
          sentenceInLearningLanguage: `Сту ${index}.${qIndex}`,
          hint: `Hint ${index}.${qIndex}`,
        },
      });
      created.entityIds.push(sentence.id);
      sentenceQuestionIds.push(sentence.id);

      const dialogue = await prisma.question.create({
        data: {
          chapterId: chapter.id,
          lessonId: dialogueLesson.id,
          index: qIndex,
          type: QuestionType.DIALOGUE,
          fullSentence: `Full dialogue line ${index}.${qIndex}`,
          missingWord: `gap${index}${qIndex}`,
        },
      });
      created.entityIds.push(dialogue.id);
      dialogueQuestionIds.push(dialogue.id);
    }

    result.push({
      levelId: level.id,
      index,
      chapterId: chapter.id,
      sentenceLessonId: sentenceLesson.id,
      dialogueLessonId: dialogueLesson.id,
      sentenceQuestionIds,
      dialogueQuestionIds,
    });
  }

  return result;
};

// Removes what the running test file created, in FK-safe order. Seeded rows
// (languages, courses, settings, UI strings) are left alone.
export const cleanup = async () => {
  const { authIds, languageIds, courseIds, levelIds, wordIds, entityIds } =
    created;

  await prisma.translation.deleteMany({
    where: {
      OR: [
        { entityType: TranslationEntity.UI_STRING },
        { entityId: { in: [...entityIds, ...wordIds] } },
        { languageId: { in: languageIds } },
      ],
    },
  });
  await prisma.subscriptionEvent.deleteMany({
    where: { authId: { in: authIds } },
  });
  // cascades: profiles, user_courses, user_words, unlocks, subscriptions, notifications
  await prisma.auth.deleteMany({ where: { id: { in: authIds } } });
  // cascades: chapters, lessons, questions, level_words, unlocks
  await prisma.level.deleteMany({ where: { id: { in: levelIds } } });
  await prisma.word.deleteMany({ where: { id: { in: wordIds } } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.language.deleteMany({ where: { id: { in: languageIds } } });

  for (const list of Object.values(created)) list.length = 0;
};

// Seeded defaults of app_settings. Tests change settings through the API
// (which clears the 60 s in-process cache) and restore these values.
export const DEFAULT_SETTINGS = {
  paywallEnabled: false,
  freeLevelCount: 0,
  freeAccessCountries: [] as string[],
  vocabUnlockTrigger: "TOWER",
  trialReminderDaysBefore: 2,
};

export const bearer = (user: TTestUser) => `Bearer ${user.token}`;
