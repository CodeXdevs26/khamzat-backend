import {
  bulkUiStringsZod,
  createUiStringZod,
  updateUiStringZod,
} from "../modules/uiString/uiString.validation";
import {
  saveCourseTranslationsZod,
  saveEntityTranslationsZod,
} from "../modules/translation/translation.validation";
import {
  arrayOf,
  bearer,
  errors,
  jsonBody,
  Obj,
  ok,
  pathParam,
  paginationParams,
  queryParam,
  ref,
} from "./helpers";

const admin = "Role: **ADMIN**.";
const entityTypes = ["CHAPTER", "QUESTION", "WORD", "UI_STRING"];

const str: Obj = { type: "string" };

const itemSchema: Obj = {
  type: "object",
  properties: {
    key: {
      type: "string",
      description:
        "`<ENTITY>:<entityId>:<field>`; for UI strings the id part is the UI key, e.g. `UI_STRING:home.continue:value`",
    },
    entityType: { type: "string", enum: entityTypes },
    entityId: { type: "string", description: "UiString.id for UI strings" },
    field: str,
    english: str,
    translation: {
      type: "string",
      description:
        "Empty when missing. For an English-base course: the English text",
    },
    required: { type: "boolean" },
    context: {
      type: "string",
      description: 'Breadcrumb, e.g. "A0 › Chapter 2 › Lesson 1 › Q3"',
    },
  },
};

export const translationPaths: Obj = {
  "/courses/{id}/translations": {
    get: {
      tags: ["Translation"],
      summary: "List the translatable items of a course",
      security: bearer,
      description: `${admin} Items are the chapters, questions and UI strings of the course's target language. \`progress\` covers all items, not just the filtered page. For a course whose base language is English an item counts as translated when its English source is filled in.`,
      parameters: [
        pathParam("id", "Course id"),
        queryParam("status", "Filter by state", {
          type: "string",
          enum: ["missing", "translated", "all"],
          default: "all",
        }),
        queryParam("entityType", "Filter by entity type", {
          type: "string",
          enum: entityTypes,
        }),
        queryParam(
          "search",
          "Matches the English text, the translation or the key"
        ),
        ...paginationParams(50).slice(0, 2),
      ],
      responses: {
        ...ok("Items", {
          type: "object",
          properties: {
            meta: ref("PaginationMeta"),
            progress: ref("TranslationProgress"),
            items: arrayOf(itemSchema),
          },
        }),
        ...errors("401", "403", "404"),
      },
    },
    put: {
      tags: ["Translation"],
      summary: "Save translations (bulk)",
      security: bearer,
      description: `${admin} Upserts up to 500 values; an empty or whitespace value deletes the translation. Unknown keys, or keys outside the course's target language, return \`400\` listing them and nothing is written. A course whose base language is English returns \`400\` (\`ENGLISH_BASE_COURSE\`).`,
      parameters: [pathParam("id", "Course id")],
      requestBody: jsonBody(saveCourseTranslationsZod, {
        items: [{ key: "CHAPTER:<chapter id>:name", value: "Begrüßung" }],
      }),
      responses: {
        ...ok("Saved", {
          type: "object",
          properties: {
            saved: { type: "integer" },
            deleted: { type: "integer" },
            progress: ref("TranslationProgress"),
          },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/courses/{id}/translations/export": {
    get: {
      tags: ["Translation"],
      summary: "Export translations as CSV",
      security: bearer,
      description: `${admin} UTF-8 with a BOM; header \`key,english,translation,context\`; file name \`<target>-<base>-translations.csv\`.`,
      parameters: [
        pathParam("id", "Course id"),
        queryParam("status", "Rows to include", {
          type: "string",
          enum: ["all", "missing"],
          default: "all",
        }),
      ],
      responses: {
        "200": {
          description: "CSV file",
          content: { "text/csv": { schema: { type: "string" } } },
        },
        ...errors("401", "403", "404"),
      },
    },
  },
  "/courses/{id}/translations/import": {
    post: {
      tags: ["Translation"],
      summary: "Import translations from CSV",
      security: bearer,
      description: `${admin} Multipart, field \`file\` (.csv, max 5 MB). Needs the header columns \`key\` and \`translation\`. Valid rows are written even when other rows fail; an empty translation is skipped (never deletes); unknown keys are reported in \`errors\` (\`row\` is the spreadsheet line, header = 1). A course whose base language is English returns \`400\`.`,
      parameters: [pathParam("id", "Course id")],
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              required: ["file"],
              properties: { file: { type: "string", format: "binary" } },
            },
          },
        },
      },
      responses: {
        ...ok("Import result", {
          type: "object",
          properties: {
            updated: { type: "integer" },
            skipped: { type: "integer" },
            errors: arrayOf({
              type: "object",
              properties: {
                row: { type: "integer" },
                key: str,
                message: str,
              },
            }),
          },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/translations/{entityType}/{entityId}": {
    get: {
      tags: ["Translation"],
      summary: "Translations of one entity",
      security: bearer,
      description: `${admin} For the inline editors. \`baseLanguages\` are the non-English base languages of the courses teaching this entity's target language (for a UI string: every non-English base language that has a course). \`entityId\` of a UI string may be its id or its key. \`WORD\` is not supported yet (\`400\`).`,
      parameters: [
        {
          name: "entityType",
          in: "path",
          required: true,
          schema: { type: "string", enum: entityTypes },
        },
        pathParam("entityId", "Entity id"),
      ],
      responses: {
        ...ok("Fields and values", {
          type: "object",
          properties: {
            entityType: { type: "string", enum: entityTypes },
            entityId: str,
            fields: arrayOf({
              type: "object",
              properties: {
                field: str,
                english: str,
                required: { type: "boolean" },
                translations: {
                  type: "object",
                  additionalProperties: str,
                  description: "languageCode to value",
                },
              },
            }),
            baseLanguages: arrayOf({
              type: "object",
              properties: { id: str, code: str, nativeName: str },
            }),
          },
        }),
        ...errors("400", "401", "403", "404"),
      },
    },
    put: {
      tags: ["Translation"],
      summary: "Save translations of one entity",
      security: bearer,
      description: `${admin} An empty or whitespace value deletes the translation. Unknown language codes or fields return \`400\`. Returns the same shape as GET.`,
      parameters: [
        {
          name: "entityType",
          in: "path",
          required: true,
          schema: { type: "string", enum: entityTypes },
        },
        pathParam("entityId", "Entity id"),
      ],
      requestBody: jsonBody(saveEntityTranslationsZod, {
        translations: [
          { languageCode: "de", field: "name", value: "Begrüßung" },
        ],
      }),
      responses: {
        ...ok("Saved", { type: "object" }),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
};

const uiStringSchema: Obj = {
  type: "object",
  properties: {
    id: str,
    key: str,
    english: str,
    description: { type: "string", nullable: true },
    group: { type: "string", nullable: true },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

export const uiStringPaths: Obj = {
  "/ui-strings": {
    get: {
      tags: ["UiString"],
      summary: "List UI strings",
      security: bearer,
      description: admin,
      parameters: [
        queryParam("search", "Matches the key, English text or description"),
        queryParam("group", "Exact group"),
        ...paginationParams(50).slice(0, 2),
      ],
      responses: {
        ...ok("UI strings", {
          type: "object",
          properties: {
            meta: ref("PaginationMeta"),
            items: arrayOf(uiStringSchema),
          },
        }),
        ...errors("401", "403"),
      },
    },
    post: {
      tags: ["UiString"],
      summary: "Create a UI string",
      security: bearer,
      description: `${admin} \`key\` must match \`^[A-Za-z0-9_.-]+$\` (no colons) and be unique.`,
      requestBody: jsonBody(createUiStringZod, {
        key: "home.continue",
        english: "Continue",
        group: "home",
      }),
      responses: {
        ...ok("Created", uiStringSchema, "201"),
        ...errors("400", "401", "403"),
      },
    },
  },
  "/ui-strings/bulk": {
    post: {
      tags: ["UiString"],
      summary: "Bulk upsert UI strings",
      security: bearer,
      description: `${admin} Up to 2000 items, upserted by key. \`description\` and \`group\` are only changed when sent.`,
      requestBody: jsonBody(bulkUiStringsZod, {
        items: [{ key: "home.continue", english: "Continue", group: "home" }],
      }),
      responses: {
        ...ok("Counts", {
          type: "object",
          properties: {
            created: { type: "integer" },
            updated: { type: "integer" },
          },
        }),
        ...errors("400", "401", "403"),
      },
    },
  },
  "/ui-strings/{id}": {
    patch: {
      tags: ["UiString"],
      summary: "Update a UI string",
      security: bearer,
      description: admin,
      parameters: [pathParam("id", "UI string id")],
      requestBody: jsonBody(updateUiStringZod, { english: "Continue" }),
      responses: {
        ...ok("Updated", uiStringSchema),
        ...errors("400", "401", "403", "404"),
      },
    },
    delete: {
      tags: ["UiString"],
      summary: "Delete a UI string",
      security: bearer,
      description: `${admin} Also deletes its translations.`,
      parameters: [pathParam("id", "UI string id")],
      responses: {
        ...ok("Deleted", uiStringSchema),
        ...errors("401", "403", "404"),
      },
    },
  },
};

export const i18nPaths: Obj = {
  "/i18n/{languageCode}": {
    get: {
      tags: ["UiString"],
      summary: "Interface texts of a language",
      description:
        'Public. Every UI string key mapped to its translation in the language, else English. `version` is the ISO time of the newest change. The response carries an `ETag` (`"v-<epoch ms>-<count>"`); send it back as `If-None-Match` to get `304` when nothing changed. Unknown code: `404`.',
      parameters: [
        pathParam("languageCode", "Language code, e.g. de"),
        {
          name: "If-None-Match",
          in: "header",
          required: false,
          schema: { type: "string" },
        },
      ],
      responses: {
        ...ok("Bundle", {
          type: "object",
          properties: {
            languageCode: str,
            direction: { type: "string", enum: ["LTR", "RTL"] },
            version: { type: "string", format: "date-time" },
            strings: { type: "object", additionalProperties: str },
          },
        }),
        "304": { description: "Not modified" },
        ...errors("404"),
      },
    },
  },
};
