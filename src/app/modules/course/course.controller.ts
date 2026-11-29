import { TRequest } from "../../interface/global.interface";
import handleAsyncRequest from "../../utils/handleAsyncRequest";
import { sendResponse } from "../../utils/sendResponse";
import { courseServices } from "./course.service";

const getCatalog = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.getCatalog(req.user);

  sendResponse(res, {
    message: "Course catalog retrieved successfully!",
    data: result,
  });
});

const getAllCourses = handleAsyncRequest(async (_req: TRequest, res) => {
  const result = await courseServices.getAllCourses();

  sendResponse(res, {
    message: "Courses retrieved successfully!",
    data: result,
  });
});

const getCourse = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.getCourse(req.params.id as string);

  sendResponse(res, {
    message: "Course retrieved successfully!",
    data: result,
  });
});

const createCourse = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.createCourse(req.body, req.file);

  sendResponse(res, {
    status: 201,
    message: "Course created successfully!",
    data: result,
  });
});

const updateCourse = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.updateCourse(
    req.params.id as string,
    req.body,
    req.file
  );

  sendResponse(res, {
    message: "Course updated successfully!",
    data: result,
  });
});

const updateCourseStatus = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.updateCourseStatus(
    req.params.id as string,
    req.body.status
  );

  sendResponse(res, {
    message: "Course status updated successfully!",
    data: result,
  });
});

const deleteCourse = handleAsyncRequest(async (req: TRequest, res) => {
  const result = await courseServices.deleteCourse(req.params.id as string);

  sendResponse(res, {
    message: "Course deleted successfully!",
    data: result,
  });
});

export const courseController = {
  getCatalog,
  getAllCourses,
  getCourse,
  createCourse,
  updateCourse,
  updateCourseStatus,
  deleteCourse,
};
