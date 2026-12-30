
import { Router } from "express";
import driveRouter from "./drive";
import gmailRouter from "./gmail";
import calendarRouter from "./calendar";
import docsRouter from "./docs";
import sheetsRouter from "./sheets";
import tasksRouter from "./tasks";
import speechRouter from "./speech";
import authRouter from "./auth";
import terminalRouter from "./terminal";
import musicRouter from "./music";
import imageRouter from "./image";
import pythonRouter from "./python";
import playwrightRouter from "./playwright";
// import webScraperRouter from "./web-scraper";

import statusRouter from "./status";
import feedbackRouter from "./feedback";

import queueRouter from "./queue";
import orchestrationRouter from "./orchestration";
import extensionRouter from "./extension";
import agentRouter from "./agent";
import agentsRouter from "./agents";
import liveRouter from "./live";
import computerUseRouter from "./computer-use";
import collabRouter from "./collab";
import jobsRouter from "./jobs";
import communicationsRouter from "./communications";
import readToMeRouter from "./read-to-me";
import runtimeRouter from "./runtime";
import environmentRouter from "./environment";
import logsRouter from "./logs";
import gitRouter from "./git";
import publishingRouter from "./publishing";
import deploymentsRouter from "./deployments";
import networkingRouter from "./networking";
import snapshotsRouter from "./snapshots";
import domainsRouter from "./domains";

import orchestratorRouter from "./orchestrator";
import databaseAdminRouter from "./database-admin";
import brandingRouter from "./branding";
import userAgentsRouter from "./user-agents";
import personalityPacksRouter from "./personality-packs";
import hardwareRouter from "./hardware";
import todoRouter from "./todo";
import thoughtsRouter from "./thoughts";
import promptComposerRouter from "./prompt-composer";
import experimentsRouter from "./experiments";
import mcpInspectorRouter from "./mcp-inspector";
import { errorHandler } from "./middleware";

export function createApiRouter(): Router {
  const router = Router();

  router.use("/auth", authRouter);
  router.use("/drive", driveRouter);
  router.use("/gmail", gmailRouter);
  router.use("/calendar", calendarRouter);
  router.use("/docs", docsRouter);
  router.use("/sheets", sheetsRouter);
  router.use("/tasks", tasksRouter);
  router.use("/speech", speechRouter);
  router.use("/tts", speechRouter); // Alias for compatibility with Voice Lab
  router.use("/terminal", terminalRouter);
  router.use("/music", musicRouter);
  router.use("/image", imageRouter);
  router.use("/python", pythonRouter);
  router.use("/playwright", playwrightRouter);
  // router.use("/web", webScraperRouter);

  router.use("/status", statusRouter);
  router.use("/feedback", feedbackRouter);

  router.use("/queue", queueRouter);
  router.use("/orchestration", orchestrationRouter);
  router.use("/extension", extensionRouter);
  router.use("/agent", agentRouter);
  router.use("/agents", agentsRouter);
  router.use("/live", liveRouter);
  router.use("/computer-use", computerUseRouter);
  router.use("/collab", collabRouter);
  router.use("/jobs", jobsRouter);
  router.use("/communications", communicationsRouter);
  router.use("/read-to-me", readToMeRouter);
  router.use("/runtime", runtimeRouter);
  router.use("/environment", environmentRouter);
  router.use("/logs", logsRouter);
  router.use("/git", gitRouter);
  router.use("/publishing", publishingRouter);
  router.use("/deployments", deploymentsRouter);
  router.use("/networking", networkingRouter);
  router.use("/snapshots", snapshotsRouter);
  router.use("/domains", domainsRouter);

  router.use("/orchestrator", orchestratorRouter);
  router.use("/database", databaseAdminRouter);
  router.use("/branding", brandingRouter);
  router.use("/user-agents", userAgentsRouter);
  router.use("/personality-packs", personalityPacksRouter);
  router.use("/hardware", hardwareRouter);
  router.use("/todos", todoRouter);
  router.use("/thoughts", thoughtsRouter);
  router.use("/prompt-composer", promptComposerRouter);
  router.use("/experiments", experimentsRouter);
  router.use("/mcp-inspector", mcpInspectorRouter);

  router.use(errorHandler);

  return router;
}

export { errorHandler };
