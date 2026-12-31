
/**
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║                        API ROUTES CONFIGURATION                           ║
 * ║                     Meowstik - Express Route Handlers                  ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 *
 * This file initializes auth status and registers route groups for the
 * Meowstik application. Route implementations live in server/routes/.
 *
 * ┌─────────────────────────────────────────────────────────────────────────────┐
 * │  ROUTE CATEGORIES                                                           │
 * ├─────────────────────────────────────────────────────────────────────────────┤
 * │  1. Chats (/api/chats)            - CRUD, messages, and AI streaming       │
 * │  2. Debug (/api/debug)            - Client diagnostics and LLM debug       │
 * │  3. Utility                        - JIT, codebase, browser, and docs       │
 * │  4. Workspace                     - Drive, Gmail, Calendar, Docs, Sheets  │
 * └─────────────────────────────────────────────────────────────────────────────┘
 *
 * REQUEST/RESPONSE FLOW:
 * ┌────────────┐    ┌─────────────────┐    ┌───────────────────┐
 * │   Client   │───▶│  Express Route  │───▶│  Storage/Service  │
 * │  Request   │    │   (Validation)  │    │   (Integration)   │
 * └────────────┘    └─────────────────┘    └───────────────────┘
 *                            │                       │
 *                            ▼                       ▼
 *                   ┌─────────────────┐    ┌───────────────────┐
 *                   │   JSON Response │◀───│   Database/API    │
 *                   │   (or SSE)      │    │   (PostgreSQL/    │
 *                   └─────────────────┘    │    Google APIs)   │
 *                                          └───────────────────┘
 *
 * ERROR HANDLING STRATEGY:
 * - All routes wrapped in try/catch blocks
 * - 400 errors for validation failures (bad input)
 * - 404 errors for resource not found
 * - 500 errors for server/integration failures
 * - Detailed error logging to console for debugging
 *
 * @module routes
 * @requires express - HTTP server framework
 * @requires storage - Database abstraction layer
 * @requires ./routes/* - Domain route registrars and routers
 */

// ═══════════════════════════════════════════════════════════════════════════
// SECTION: IMPORTS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Express type for the application instance.
 * Used for registering route handlers (app.get, app.post, etc.)
 */
import type { Express } from "express";

/**
 * HTTP server creation utility and Server type.
 * The httpServer is passed through and returned to enable WebSocket attachment later.
 */
import { type Server } from "http";

/**
 * Storage abstraction layer for database operations.
 * Provides type-safe CRUD methods for chats and messages.
 */
import { storage } from "./storage";

import { createApiRouter } from "./routes/index";
import diagRouter from "./routes/diag";
import { registerChatRoutes } from "./routes/chats";
import { registerClientErrorRoute, registerDebugRoutes } from "./routes/debug";
import { registerUtilityRoutes } from "./routes/utility";

// ═══════════════════════════════════════════════════════════════════════════
// SECTION: ROUTE REGISTRATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Registers all API routes on the Express application.
 *
 * This function is called during server startup and attaches all route handlers
 * to the Express app instance. It receives the HTTP server to allow for
 * potential WebSocket server attachment later.
 *
 * @param httpServer - The HTTP server instance (passed through for WebSocket support)
 * @param app - The Express application instance to register routes on
 * @returns Promise<Server> - The same HTTP server instance (enables chaining)
 *
 * @example
 * // In server/index.ts:
 * const httpServer = createServer(app);
 * await registerRoutes(httpServer, app);
 * httpServer.listen(5000);
 */
export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  console.log("[Routes] registerRoutes entry. app defined?", !!app);
  if (!app) {
    console.error("[Routes] CRITICAL: app is undefined in registerRoutes!");
    return httpServer;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // GOOGLE AUTH SETUP
  // Sets up session management and OAuth flow with Google as the identity provider
  // ═════════════════════════════════════════════════════════════════════════
  const { isAuthenticated } = await import("./googleAuth");
  console.log("[Routes] Google Auth module imported.");
  
  // Import authentication status middleware
  console.log("[Routes] Importing auth middleware...");
  const { checkAuthStatus } = await import("./routes/middleware");
  console.log("[Routes] Auth middleware imported.");
  
  // Apply authentication check to all routes (non-blocking)
  // This determines auth status but doesn't block guest access
  app.use(checkAuthStatus);

  // Auth user endpoint - returns the current user's profile
  app.get("/api/auth/user", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.id || req.user.claims?.sub || req.user.googleId;
      if (!userId) {
         return res.status(500).json({ message: "Invalid user session" });
      }

      const user = await storage.getUser(userId);
      res.json(user);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  registerClientErrorRoute(app);

  registerChatRoutes(app);

  registerDebugRoutes(app);

  registerUtilityRoutes(app);

  // ═════════════════════════════════════════════════════════════════════════
  // MODULAR API ROUTERS
  // The following routes are organized into separate modules:
  // - /api/drive - Google Drive file operations
  // - /api/gmail - Gmail operations
  // - /api/calendar - Google Calendar operations
  // - /api/docs - Google Docs operations
  // - /api/sheets - Google Sheets operations
  // - /api/tasks - Google Tasks operations
  // - /api/speech - Speech transcription
  // - /api/drafts - Draft management
  // - /api/attachments - Attachment management
  // ═════════════════════════════════════════════════════════════════════════

  app.use("/api", createApiRouter());
  
  // Playbook routes (Project Ghost)
  const { default: playbookRouter } = await import("./routes/playbooks");
  app.use("/api/playbooks", playbookRouter);
  app.use("/api/diag", diagRouter);

  // ═════════════════════════════════════════════════════════════════════════
  // Return the HTTP server instance
  // This allows the caller to attach WebSocket servers or start listening
  // ═════════════════════════════════════════════════════════════════════════

  return httpServer;
}
