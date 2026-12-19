
import { Router } from "express";
import { authRouter as googleAuthRouter } from "../googleAuth.js";
import googleWorkspaceAuthRouter from "./google-auth.js";

/**
 * [💭 Analysis]
 * Identity Router - Revision 4.0.0
 * PATH: server/routes/auth.ts
 * 
 * This router is now a clean wrapper around the Google OAuth2 implementation
 * in server/googleAuth.ts. This prevents duplicate route definitions and
 * ensures consistent authentication behavior.
 */

export const authRouter = Router();

// Mount the Google Auth routes
authRouter.use("/", googleAuthRouter);
authRouter.use("/google-workspace", googleWorkspaceAuthRouter);

export { setupAuth } from "../googleAuth.js";
export default authRouter;


