import { UserRole } from "@prisma/client";
import { Request } from "express";
import { TFile } from "./file.interface";

export type TAuthUser = {
  id: string;
  email: string;
  role: UserRole;
};

export type TCourseContext = {
  id: string;
  targetLanguageId: string;
  baseLanguageId: string;
  baseLanguageCode: string;
  // null when an ADMIN resolves a course without being enrolled
  userCourseId: string | null;
};

export type TRequest = Request & {
  user?: TAuthUser;
  course?: TCourseContext;
  file?: TFile;
  files?: TFile[] | Record<string, TFile[]>;
};
