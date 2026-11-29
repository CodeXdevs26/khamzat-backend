import { TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { userCourseServices } from "./userCourse.service";

const getMyCourses = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await userCourseServices.getMyCourses(req.user?.id as string);

  sendResponse(res, {
    message: "Courses retrieved successfully!",
    data: result,
  });
});

const enroll = handleAsyncRequest(async (req: TRequest, res) => {
  const { userCourse, created } = await userCourseServices.enroll(
    req.user?.id as string,
    req.body.courseId
  );

  sendResponse(res, {
    status: created ? 201 : 200,
    message: created ? "Course added successfully!" : "Already enrolled!",
    data: userCourse,
  });
});

const switchActive = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await userCourseServices.switchActive(
    req.user?.id as string,
    req.body.courseId
  );

  sendResponse(res, {
    message: "Active course updated successfully!",
    data: result,
  });
});

const hideCourse = handleAsyncRequest(async (req: TRequest, res) => {
  await userCourseServices.hideCourse(
    req.user?.id as string,
    req.params.courseId as string
  );

  sendResponse(res, {
    message: "Course removed successfully!",
    data: null,
  });
});

export const userCourseController = {
  getMyCourses,
  enroll,
  switchActive,
  hideCourse,
};
