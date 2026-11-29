import { mascotFieldNames } from "../modules/mascot/mascot.validation";
import { arrayOf, Obj, ref } from "./helpers";

const str: Obj = { type: "string" };
const id: Obj = { type: "string", format: "uuid" };
const date: Obj = { type: "string", format: "date-time" };
const nullableStr: Obj = { type: "string", nullable: true };
const nullableId: Obj = { type: "string", format: "uuid", nullable: true };
const int: Obj = { type: "integer" };

const object = (properties: Obj, description?: string): Obj => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
});

const progressFlags: Obj = {
  isCompleted: {
    type: "boolean",
    description: "Only present for the USER role",
  },
  isLocked: {
    type: "boolean",
    description: "Only present for the USER role (not on questions)",
  },
};

export const components: Obj = {
  securitySchemes: {
    bearerAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description:
        "Access token from `POST /auths/login` (`data.accessToken`). Paste only the token; Swagger adds `Bearer `.",
    },
  },
  schemas: {
    Error: object({
      success: { type: "boolean", example: false },
      message: str,
      error: { description: "Error details (shape varies)" },
      stack: { type: "string", description: "Only outside production" },
    }),
    PaginationMeta: object({
      page: int,
      limit: int,
      total: int,
    }),
    Auth: object({
      id,
      email: str,
      role: { type: "string", enum: ["ADMIN", "USER"] },
      status: {
        type: "string",
        enum: ["PENDING", "ACTIVE", "BLOCKED", "DELETED"],
      },
      loginProvider: { type: "string", enum: ["EMAIL", "GOOGLE"] },
      createdAt: date,
      updatedAt: date,
    }),
    AuthListItem: object({
      id,
      email: str,
      role: { type: "string", enum: ["ADMIN", "USER"] },
      status: { type: "string", enum: ["ACTIVE", "BLOCKED"] },
      isTester: { type: "boolean" },
      createdAt: date,
      profile: object({ name: str, image: str }),
    }),
    AuthSingle: object({
      id,
      email: str,
      status: {
        type: "string",
        enum: ["PENDING", "ACTIVE", "BLOCKED", "DELETED"],
      },
      isTester: { type: "boolean" },
      createdAt: date,
      profile: object({ name: str, image: str }),
      userProfile: {
        ...object({
          purpose: str,
          referralSource: str,
          age: { type: "integer", nullable: true },
          activeCourseId: nullableId,
        }),
        nullable: true,
      },
      userCourses: arrayOf(
        object({
          lastAccessedAt: date,
          hiddenAt: { ...date, nullable: true },
          course: object({
            id,
            title: str,
            status: { type: "string", enum: ["DRAFT", "PUBLISHED"] },
            targetLanguage: object({ code: str, nameEnglish: str }),
            baseLanguage: object({ code: str, nativeName: str }),
          }),
          activeLevel: {
            ...object({ name: str, index: int }),
            nullable: true,
          },
          vocabulary: object({ toLearn: int, known: int }),
        })
      ),
      subscription: {
        type: "object",
        nullable: true,
        description:
          "The Subscription row plus a computed `hasAccess`; null when the user never had one",
        properties: {
          status: str,
          plan: nullableStr,
          store: nullableStr,
          expiresAt: { ...date, nullable: true },
          trialEndsAt: { ...date, nullable: true },
          willRenew: { type: "boolean" },
          storeCountry: nullableStr,
          hasAccess: { type: "boolean" },
        },
      },
    }),
    Profile: object({
      id,
      authId: id,
      name: str,
      image: { type: "string", description: "S3 URL, empty if none" },
      createdAt: date,
      updatedAt: date,
    }),
    ProfileWithAuth: {
      allOf: [
        ref("Profile"),
        object({
          auth: object({
            email: str,
            status: str,
            role: str,
          }),
          activeCourse: {
            allOf: [ref("Course")],
            nullable: true,
            description: "The learner's active course (null for admins)",
          },
        }),
      ],
    },
    TranslationProgress: object({
      translated: int,
      total: int,
      percent: { type: "integer", description: "Floored; 100 when total is 0" },
    }),
    Localized: {
      type: "object",
      description:
        "USER reads only. Base-language text with English fallback. Chapters: `name`, `note`. Questions: `sentence`, `hint` (SENTENCE only), `lineTranslation` (DIALOGUE only). Levels: `name`. `missing` lists the fields that fell back to English (or are empty).",
      properties: {
        missing: { type: "array", items: { type: "string" } },
      },
      additionalProperties: { type: "string", nullable: true },
    },
    Language: object({
      id,
      code: { type: "string", example: "ce" },
      nameEnglish: str,
      nativeName: str,
      icon: { type: "string", description: "S3 URL, empty if none" },
      direction: { type: "string", enum: ["LTR", "RTL"] },
      isTarget: { type: "boolean" },
      isBase: { type: "boolean" },
      createdAt: date,
      updatedAt: date,
    }),
    Course: object({
      id,
      targetLanguageId: id,
      baseLanguageId: id,
      title: { type: "string", description: "Written in the base language" },
      icon: { type: "string", description: "S3 URL, empty if none" },
      status: { type: "string", enum: ["DRAFT", "PUBLISHED"] },
      sortIndex: int,
      publishedAt: { type: "string", format: "date-time", nullable: true },
      targetLanguage: ref("Language"),
      baseLanguage: ref("Language"),
      enrolledCount: { type: "integer", description: "Admin list only" },
      translationProgress: ref("TranslationProgress"),
      createdAt: date,
      updatedAt: date,
    }),
    CatalogGroup: object({
      targetLanguage: object({
        id,
        code: str,
        nameEnglish: str,
        nativeName: str,
        icon: str,
      }),
      courses: arrayOf(
        object({
          id,
          title: str,
          icon: str,
          status: { type: "string", enum: ["DRAFT", "PUBLISHED"] },
          baseLanguage: object({
            code: str,
            nativeName: str,
            icon: str,
            direction: { type: "string", enum: ["LTR", "RTL"] },
          }),
        })
      ),
    }),
    MyCourse: object({
      course: object({
        id,
        title: str,
        icon: str,
        status: { type: "string", enum: ["DRAFT", "PUBLISHED"] },
        targetLanguage: ref("Language"),
        baseLanguage: ref("Language"),
      }),
      isActive: { type: "boolean" },
      progress: object({
        levelIndex: { type: "integer", nullable: true },
        levelName: nullableStr,
        completedLevels: int,
        totalLevels: int,
      }),
      lastAccessedAt: date,
    }),
    UserCourse: object(
      {
        id,
        authId: id,
        courseId: id,
        activeLevelId: nullableId,
        activeChapterId: nullableId,
        activeLessonId: nullableId,
        activeQuestionId: nullableId,
        lastAccessedAt: date,
        hiddenAt: { type: "string", format: "date-time", nullable: true },
        createdAt: date,
        updatedAt: date,
      },
      "A learner's enrolment and progress pointers for one course."
    ),
    Word: object({
      id,
      targetLanguageId: id,
      text: str,
      normalizedText: str,
      translation: { ...str, description: "English translation" },
      audio: { type: "string", nullable: true },
      createdAt: date,
      updatedAt: date,
      levels: arrayOf(object({ id, name: str, index: int })),
      lessonIds: arrayOf(id),
      missingLanguages: {
        type: "array",
        items: { type: "string" },
        description:
          "Codes of the non-English base languages that have no translation yet",
      },
    }),
    UserProfile: object({
      id,
      authId: id,
      purpose: {
        type: "string",
        enum: [
          "JUST_FOR_FUN",
          "BOOST_CAREER",
          "CONNECT_WITH_PEOPLE",
          "HIGHER_EDUCATION",
          "OTHER",
        ],
      },
      referralSource: {
        type: "string",
        enum: ["FACEBOOK", "INSTAGRAM", "TIKTOK", "OTHER"],
      },
      age: { type: "integer", nullable: true },
      activeCourseId: nullableId,
      createdAt: date,
      updatedAt: date,
    }),
    Level: object({
      id,
      name: str,
      index: int,
      isFree: { type: "boolean" },
      targetLanguageId: id,
      image: { type: "string", description: "S3 URL" },
      createdAt: date,
      updatedAt: date,
      localized: ref("Localized"),
      ...progressFlags,
    }),
    Chapter: object({
      id,
      name: str,
      index: int,
      note: nullableStr,
      levelId: id,
      createdAt: date,
      updatedAt: date,
      level: object({ id, name: str, index: int }),
      lessons: arrayOf(ref("Lesson")),
      localized: ref("Localized"),
      ...progressFlags,
    }),
    Lesson: object({
      id,
      index: int,
      lessonType: { type: "string", enum: ["SENTENCE", "DIALOGUE"] },
      chapterId: id,
      chapter: object({ id, name: str, index: int, levelId: id }),
      ...progressFlags,
    }),
    Question: object({
      id,
      chapterId: id,
      lessonId: nullableId,
      index: int,
      type: { type: "string", enum: ["SENTENCE", "DIALOGUE"] },
      sentenceInEnglish: nullableStr,
      sentenceInLearningLanguage: nullableStr,
      hint: nullableStr,
      fullSentence: nullableStr,
      missingWord: nullableStr,
      speakerName: nullableStr,
      speakerAvatar: {
        type: "string",
        nullable: true,
        description: "S3 URL of the speaker avatar (dialogue lines)",
      },
      lineTranslation: {
        ...nullableStr,
        description: "English translation of a dialogue line",
      },
      audio: { type: "string", nullable: true, description: "S3 URL" },
      createdAt: date,
      updatedAt: date,
      localized: ref("Localized"),
      isCompleted: {
        type: "boolean",
        description: "Only on GET /questions/lesson/{lessonId} for USER",
      },
    }),
    Mascot: object(
      {
        id,
        key: { type: "string", example: "default" },
        ...Object.fromEntries(
          mascotFieldNames.map(name => [name, nullableStr])
        ),
        createdAt: date,
        updatedAt: date,
      },
      "Each image field is an S3 URL or null."
    ),
    Legal: object({
      id,
      privacyPolicy: str,
      termsCondition: str,
      aboutUs: str,
      updatedAt: date,
    }),
    Notification: object({
      id,
      receiverId: id,
      message: { type: "string", description: "Push title" },
      description: { type: "string", nullable: true, description: "Push body" },
      modelType: { type: "string", enum: ["Auth", "Level", "Chapter"] },
      referenceId: {
        type: "string",
        nullable: true,
        description: "Id of the Auth / Level / Chapter row it refers to",
      },
      read: { type: "boolean" },
      createdAt: date,
    }),
  },
};
