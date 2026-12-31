import { Router } from "express";
import driveRouter from "./drive";
import gmailRouter from "./gmail";
import calendarRouter from "./calendar";
import docsRouter from "./docs";
import sheetsRouter from "./sheets";
import tasksRouter from "./tasks";

export function createWorkspaceRouter(): Router {
  const router = Router();

  router.use("/drive", driveRouter);
  router.use("/gmail", gmailRouter);
  router.use("/calendar", calendarRouter);
  router.use("/docs", docsRouter);
  router.use("/sheets", sheetsRouter);
  router.use("/tasks", tasksRouter);

  return router;
}
