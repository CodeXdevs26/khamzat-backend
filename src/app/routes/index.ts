import { Router } from "express";
import { authRoutes } from "../modules/auth/auth.routes";
import { adminRoutes } from "../modules/admin/admin.routes";
import { fileRoutes } from "../modules/uploadFile/uploadFile.routes";
import { otpRoutes } from "../modules/otp/otp.routes";
import { legalRoutes } from "../modules/legal/legal.routes";
import { levelRoutes } from "../modules/level/level.routes";
import { chapterRoutes } from "../modules/chapter/chapter.routes";
import { lessonRoutes } from "../modules/lesson/lesson.routes";
import { questionRoutes } from "../modules/question/question.routes";
import { profileRoutes } from "../modules/profile/profile.routes";
import { mascotRoutes } from "../modules/mascot/mascot.routes";
import { notificationRoutes } from "../modules/notification/notification.routes";
import { appSettingRoutes } from "../modules/appSetting/appSetting.routes";
import { languageRoutes } from "../modules/language/language.routes";
import { courseRoutes } from "../modules/course/course.routes";
import { userCourseRoutes } from "../modules/userCourse/userCourse.routes";
import { translationRoutes } from "../modules/translation/translation.routes";
import {
  i18nRoutes,
  uiStringRoutes,
} from "../modules/uiString/uiString.routes";
import { wordRoutes } from "../modules/word/word.routes";
import { vocabularyRoutes } from "../modules/vocabulary/vocabulary.routes";
import { subscriptionRoutes } from "../modules/subscription/subscription.routes";
const router = Router();

const routes = [
  { path: "/auths", route: authRoutes },
  { path: "/admins", route: adminRoutes },
  { path: "/otps", route: otpRoutes },
  { path: "/legal", route: legalRoutes },
  { path: "/levels", route: levelRoutes },
  { path: "/chapters", route: chapterRoutes },
  { path: "/lessons", route: lessonRoutes },
  { path: "/questions", route: questionRoutes },
  { path: "/profile", route: profileRoutes },
  { path: "/mascots", route: mascotRoutes },
  { path: "/notifications", route: notificationRoutes },
  { path: "/languages", route: languageRoutes },
  { path: "/courses", route: courseRoutes },
  { path: "/", route: translationRoutes },
  { path: "/ui-strings", route: uiStringRoutes },
  { path: "/words", route: wordRoutes },
  { path: "/vocabulary", route: vocabularyRoutes },
  { path: "/i18n", route: i18nRoutes },
  { path: "/me/courses", route: userCourseRoutes },
  { path: "/subscriptions", route: subscriptionRoutes },
  { path: "/app-settings", route: appSettingRoutes },
  { path: "/upload-files", route: fileRoutes },
];

routes.forEach(route => {
  router.use(route.path, route.route);
});

export default router;
