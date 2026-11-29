import {
  createCourseZod,
  updateCourseStatusZod,
  updateCourseZod,
} from "../modules/course/course.validation";
import {
  createLanguageZod,
  updateLanguageZod,
} from "../modules/language/language.validation";
import { updateTesterZod } from "../modules/auth/auth.validation";
import { courseIdZod } from "../modules/userCourse/userCourse.validation";
import {
  arrayOf,
  bearer,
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
const user = "Role: **USER**.";

export const languagePaths: Obj = {
  "/languages": {
    get: {
      tags: ["Language"],
      summary: "List languages",
      security: bearer,
      description: admin,
      parameters: [
        queryParam("isTarget", "Only target languages (`true`/`false`)"),
        queryParam("isBase", "Only base languages (`true`/`false`)"),
      ],
      responses: {
        ...ok("Languages", arrayOf(ref("Language"))),
        ...errors("401", "403"),
      },
    },
    post: {
      tags: ["Language"],
      summary: "Create a language",
      security: bearer,
      description: `${admin} Multipart. \`code\` is 2-3 letters with an optional region (\`^[a-z]{2,3}(-[A-Za-z]{2,4})?$\`) and is stored in lowercase. The \`icon\` is optional (empty string by default).`,
      requestBody: multipartBody({
        payload: createLanguageZod,
        payloadExample: {
          code: "ar",
          nameEnglish: "Arabic",
          nativeName: "العربية",
          direction: "RTL",
          isTarget: false,
          isBase: true,
        },
        files: [{ name: "icon", description: "Optional badge image" }],
      }),
      responses: {
        ...ok("Language created", ref("Language"), "201"),
        ...errors("400", "401", "403"),
      },
    },
  },
  "/languages/{id}": {
    patch: {
      tags: ["Language"],
      summary: "Update a language",
      security: bearer,
      description: `${admin} Multipart; every field is optional. A new \`icon\` replaces and deletes the old S3 file.`,
      parameters: [pathParam("id", "Language id")],
      requestBody: multipartBody({
        payload: updateLanguageZod,
        payloadExample: { nativeName: "Deutsch" },
        payloadRequired: false,
        files: [{ name: "icon", description: "New badge image" }],
      }),
      responses: {
        ...ok("Language updated", ref("Language")),
        ...errors("400", "401", "403", "404"),
      },
    },
    delete: {
      tags: ["Language"],
      summary: "Delete a language",
      security: bearer,
      description: `${admin} Blocked with \`409\` while any course or level references it.`,
      parameters: [pathParam("id", "Language id")],
      responses: {
        ...ok("Language deleted", ref("Language")),
        ...errors("401", "403", "404", "409"),
      },
    },
  },
};

export const coursePaths: Obj = {
  "/courses/catalog": {
    get: {
      tags: ["Course"],
      summary: 'Course catalog for onboarding and "+ Course"',
      description:
        "Public. Send the bearer token when logged in so testers and admins also see `DRAFT` courses. Grouped by target language (languages without a visible course are omitted); courses are ordered by `sortIndex`.",
      responses: {
        ...ok("Catalog", arrayOf(ref("CatalogGroup"))),
      },
    },
  },
  "/courses": {
    get: {
      tags: ["Course"],
      summary: "List all courses",
      security: bearer,
      description: `${admin} Includes both languages, \`enrolledCount\` and \`translationProgress\` (\`{ translated, total, percent }\`).`,
      responses: {
        ...ok("Courses", arrayOf(ref("Course"))),
        ...errors("401", "403"),
      },
    },
    post: {
      tags: ["Course"],
      summary: "Create a course",
      security: bearer,
      description: `${admin} Multipart. Created as \`DRAFT\`. The target language needs \`isTarget\` and the base language \`isBase\`. A second course for the same pair returns \`409\`. \`title\` is written in the base language.`,
      requestBody: multipartBody({
        payload: createCourseZod,
        payloadExample: {
          targetLanguageId: "<target language id>",
          baseLanguageId: "<base language id>",
          title: "Chechen",
          sortIndex: 4,
        },
        files: [{ name: "icon", description: "Optional course icon" }],
      }),
      responses: {
        ...ok("Course created", ref("Course"), "201"),
        ...errors("400", "401", "403", "404", "409"),
      },
    },
  },
  "/courses/{id}": {
    get: {
      tags: ["Course"],
      summary: "Get one course",
      security: bearer,
      description: admin,
      parameters: [pathParam("id", "Course id")],
      responses: {
        ...ok("Course", ref("Course")),
        ...errors("401", "403", "404"),
      },
    },
    patch: {
      tags: ["Course"],
      summary: "Update a course",
      security: bearer,
      description: `${admin} Multipart; \`title\`, \`sortIndex\` and/or a new \`icon\`.`,
      parameters: [pathParam("id", "Course id")],
      requestBody: multipartBody({
        payload: updateCourseZod,
        payloadExample: { title: "Tschetschenisch" },
        payloadRequired: false,
        files: [{ name: "icon", description: "New course icon" }],
      }),
      responses: {
        ...ok("Course updated", ref("Course")),
        ...errors("400", "401", "403", "404"),
      },
    },
    delete: {
      tags: ["Course"],
      summary: "Delete a course",
      security: bearer,
      description: `${admin} Blocked with \`409\` (code \`COURSE_HAS_LEARNERS\`) while learners are enrolled. Unpublish it instead.`,
      parameters: [pathParam("id", "Course id")],
      responses: {
        ...ok("Course deleted", ref("Course")),
        ...errors("401", "403", "404", "409"),
      },
    },
  },
  "/courses/{id}/status": {
    patch: {
      tags: ["Course"],
      summary: "Publish or unpublish a course",
      security: bearer,
      description: `${admin} Publishing sets \`publishedAt\`. Publishing while translation is below 100% returns \`422\` with \`code: COURSE_NOT_PUBLISHABLE\` and \`error.missingCount\`.`,
      parameters: [pathParam("id", "Course id")],
      requestBody: jsonBody(updateCourseStatusZod, { status: "PUBLISHED" }),
      responses: {
        ...ok("Status changed", ref("Course")),
        ...errors("400", "401", "403", "404", "422"),
      },
    },
  },
};

export const myCoursePaths: Obj = {
  "/me/courses": {
    get: {
      tags: ["MyCourses"],
      summary: "My courses",
      security: bearer,
      description: `${user} Courses the learner has not removed, most recently used first, with progress.`,
      responses: {
        ...ok("Courses", arrayOf(ref("MyCourse"))),
        ...errors("401", "403"),
      },
    },
    post: {
      tags: ["MyCourses"],
      summary: "Add a course",
      security: bearer,
      description: `${user} Enrols in the course (\`201\`), or returns \`200\` when already enrolled (a removed course is restored). The course becomes active. A draft course is only available to testers (\`404 COURSE_NOT_FOUND\` otherwise).`,
      requestBody: jsonBody(courseIdZod, { courseId: "<course id>" }),
      responses: {
        ...ok("Enrolled", ref("UserCourse"), "201"),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/me/courses/active": {
    patch: {
      tags: ["MyCourses"],
      summary: "Switch the active course",
      security: bearer,
      description: `${user} \`403 NOT_ENROLLED\` when the learner is not enrolled.`,
      requestBody: jsonBody(courseIdZod, { courseId: "<course id>" }),
      responses: {
        ...ok("Active course changed", ref("UserCourse")),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
  "/me/courses/{courseId}": {
    delete: {
      tags: ["MyCourses"],
      summary: "Remove a course from the switcher",
      security: bearer,
      description: `${user} Progress is kept (the enrolment is hidden). If it was the active course, the most recent other course becomes active.`,
      parameters: [pathParam("courseId", "Course id")],
      responses: {
        ...ok("Course removed"),
        ...errors("401", "403"),
      },
    },
  },
};

export const testerPaths: Obj = {
  "/auths/{userId}/tester": {
    patch: {
      tags: ["Auth"],
      summary: "Mark a user as a tester",
      security: bearer,
      description: `${admin} Testers (and admins) can see and enrol in \`DRAFT\` courses. Read from the database on each request, so it applies immediately.`,
      parameters: [pathParam("userId", "Auth id of the user")],
      requestBody: jsonBody(updateTesterZod, { isTester: true }),
      responses: {
        ...ok("Tester flag changed"),
        ...errors("400", "401", "403", "404"),
      },
    },
  },
};
