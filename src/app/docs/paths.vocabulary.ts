import { createWordZod, updateWordZod } from "../modules/word/word.validation";
import {
  syncZod,
  wordActionZod,
} from "../modules/vocabulary/vocabulary.validation";
import {
  arrayOf,
  bearer,
  courseHeader,
  errors,
  jsonBody,
  multipartBody,
  Obj,
  ok,
  pathParam,
  queryParam,
  ref,
} from "./helpers";

const admin = "Role: **ADMIN**.";
const user = "Role: **USER**, course-scoped (`X-Course-Id`).";

const str: Obj = { type: "string" };
const int: Obj = { type: "integer" };

const pageParams = (limit: number): Obj[] => [
  queryParam("page", "Page number (starts at 1)", {
    type: "integer",
    default: 1,
  }),
  queryParam("limit", "Items per page", { type: "integer", default: limit }),
];

const metaSchema: Obj = {
  type: "object",
  properties: { page: int, limit: int, total: int },
};

const learnerWord: Obj = {
  type: "object",
  properties: {
    id: { ...str, description: "Word id" },
    text: str,
    translation: {
      ...str,
      description: "Base-language translation, English when missing",
    },
    translationIsFallback: { type: "boolean" },
    audio: { type: "string", nullable: true },
    status: { type: "string", enum: ["TO_LEARN", "KNOWN", "DELETED"] },
    position: int,
  },
};

const wordStatusEnum = { type: "string", enum: ["TO_LEARN", "KNOWN"] };

const csvResponse = {
  "200": {
    description: "CSV download (UTF-8 with BOM)",
    content: { "text/csv": { schema: str } },
  },
};

export const wordPaths: Obj = {
  "/words": {
    get: {
      tags: ["Word"],
      summary: "List words",
      security: bearer,
      description: `${admin} Each item has the linked towers (\`levels\`), the linked \`lessonIds\` and \`missingLanguages\` (codes of the non-English base languages of this target's courses that have no translation). \`search\` matches the text or the English translation.`,
      parameters: [
        queryParam("targetLanguageId", "Target language"),
        queryParam("levelId", "Only words linked to this tower"),
        queryParam("search", "Text or English translation"),
        ...pageParams(20),
      ],
      responses: {
        ...ok("Words", {
          type: "object",
          properties: { meta: metaSchema, items: arrayOf(ref("Word")) },
        }),
        ...errors("400", "401", "403"),
      },
    },
    post: {
      tags: ["Word"],
      summary: "Create a word",
      security: bearer,
      description: `${admin} Multipart. Words are unique per target language by normalised text (palochka look-alikes are folded); a duplicate returns \`409 WORD_EXISTS\` with the existing id in the message. \`levelIds\` must be towers of the target language; \`lessonId\` must belong to one of them. Other base-language translations are saved with \`PUT /translations/WORD/{id}\`.`,
      requestBody: multipartBody({
        payload: createWordZod,
        payloadExample: {
          targetLanguageId: "<target language id>",
          text: "баркалла",
          translation: "thank you",
          levelIds: ["<level id>"],
        },
        files: [{ name: "audio", description: "Optional pronunciation audio" }],
      }),
      responses: {
        ...ok("Word created", ref("Word"), "201"),
        ...errors("400", "401", "403", "404", "409"),
      },
    },
  },
  "/words/{id}": {
    patch: {
      tags: ["Word"],
      summary: "Update a word",
      security: bearer,
      description: `${admin} Multipart, all fields optional. \`levelIds\` replaces the tower links; \`lessonId\` (or \`null\`) sets or clears the lesson link. A new \`audio\` replaces the old S3 file.`,
      parameters: [pathParam("id", "Word id")],
      requestBody: multipartBody({
        payload: updateWordZod,
        payloadExample: { translation: "thanks" },
        payloadRequired: false,
        files: [{ name: "audio", description: "New pronunciation audio" }],
      }),
      responses: {
        ...ok("Word updated", ref("Word")),
        ...errors("400", "401", "403", "404", "409"),
      },
    },
    delete: {
      tags: ["Word"],
      summary: "Delete a word",
      security: bearer,
      description: `${admin} Removes its translations and tower links. Learners lose the word from their boxes (their rows cascade).`,
      parameters: [pathParam("id", "Word id")],
      responses: {
        ...ok("Word deleted", {
          type: "object",
          properties: { id: str },
        }),
        ...errors("401", "403", "404"),
      },
    },
  },
  "/words/import": {
    post: {
      tags: ["Word"],
      summary: "Import words from CSV",
      security: bearer,
      description: `${admin} Multipart: \`file\` (.csv, max 5 MB) and the form field \`targetLanguageId\`. Header: \`word\`, \`translation_en\`, \`level_index\` (required); optional \`translation_<code>\` per base language, \`chapter_index\` + \`lesson_index\` (together), \`audio_url\` (stored as is). Rows upsert the word by normalised text (the id stays stable; \`translation_en\` and \`audio_url\` update it only when non-empty; \`translation_en\` is required for a new word), upsert the tower link (\`index\` = row order within the tower in this file) and the translations of known languages. A row error never aborts the others (\`row\` is the spreadsheet line, header = 1). \`ignoredLanguageCodes\` lists \`translation_<code>\` columns that match no base language.`,
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              required: ["file", "targetLanguageId"],
              properties: {
                file: { type: "string", format: "binary" },
                targetLanguageId: str,
              },
            },
          },
        },
      },
      responses: {
        ...ok("Import result", {
          type: "object",
          properties: {
            created: int,
            updated: int,
            linked: int,
            translations: int,
            errors: arrayOf({
              type: "object",
              properties: { row: int, message: str },
            }),
            ignoredLanguageCodes: arrayOf(str),
          },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/words/export": {
    get: {
      tags: ["Word"],
      summary: "Export words as CSV",
      security: bearer,
      description: `${admin} Same columns as the import (plus one \`translation_<code>\` column per non-English base language), one row per tower link. Needs \`targetLanguageId\` or \`levelId\`.`,
      parameters: [
        queryParam("targetLanguageId", "Target language"),
        queryParam("levelId", "Only this tower"),
      ],
      responses: { ...csvResponse, ...errors("400", "401", "403", "404") },
    },
  },
};

export const vocabularyPaths: Obj = {
  "/vocabulary/summary": {
    get: {
      tags: ["Vocabulary"],
      summary: "Box counts",
      security: bearer,
      description: user,
      parameters: [courseHeader],
      responses: {
        ...ok("Counts", {
          type: "object",
          properties: { toLearn: int, known: int },
        }),
        ...errors("401", "403", "404"),
      },
    },
  },
  "/vocabulary/words": {
    get: {
      tags: ["Vocabulary"],
      summary: "List the words of a box",
      security: bearer,
      description: `${user} \`TO_LEARN\` is ordered by \`position\`, \`KNOWN\` by last change (newest first). \`search\` matches the word text, the English translation and the base-language translation (case-insensitive). Default 50 per page, max 200.`,
      parameters: [
        courseHeader,
        { ...queryParam("box", "Box", wordStatusEnum), required: true },
        queryParam("search", "Word or translation"),
        ...pageParams(50),
      ],
      responses: {
        ...ok("Words", {
          type: "object",
          properties: { meta: metaSchema, items: arrayOf(learnerWord) },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/vocabulary/words/{wordId}": {
    patch: {
      tags: ["Vocabulary"],
      summary: "Know / don't know / delete a word",
      security: bearer,
      description: `${user} \`KNOW\` moves to Box 2. \`DONT_KNOW\` moves a known word back to Box 1 and sends a Box 1 word to the end of the round (\`position\` = max + 1). \`DELETE\` is permanent. Errors: \`404 WORD_NOT_UNLOCKED\` (no row for this course), \`409 WORD_DELETED\`.`,
      parameters: [courseHeader, pathParam("wordId", "Word id")],
      requestBody: jsonBody(wordActionZod, { action: "KNOW" }),
      responses: {
        ...ok("New state", {
          type: "object",
          properties: {
            id: str,
            status: { type: "string", enum: ["TO_LEARN", "KNOWN", "DELETED"] },
            position: int,
          },
        }),
        ...errors("400", "401", "403", "404", "409"),
      },
    },
  },
  "/vocabulary/sync": {
    post: {
      tags: ["Vocabulary"],
      summary: "Apply offline changes",
      security: bearer,
      description: `${user} Max 500 changes. A change is skipped when the row is \`DELETED\`, was modified after \`clientUpdatedAt\`, or already has that status; unknown or not-unlocked words are ignored. Moving to \`TO_LEARN\` appends the word (\`position\` = max + 1). Returns the current state of every referenced word that exists.`,
      parameters: [courseHeader],
      requestBody: jsonBody(syncZod, {
        changes: [
          {
            wordId: "<word id>",
            status: "KNOWN",
            clientUpdatedAt: "2026-11-29T10:00:00Z",
          },
        ],
      }),
      responses: {
        ...ok("Authoritative state", {
          type: "object",
          properties: { items: arrayOf(learnerWord) },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
};
