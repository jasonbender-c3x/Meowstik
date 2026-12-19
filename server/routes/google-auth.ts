
import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  getAuthUrl,
  getMissingScopes,
  handleCallback,
  isAuthenticated,
  revokeAccess,
  WORKSPACE_UNIVERSAL_SCOPES,
} from "../integrations/google-auth.js";

const router = Router();

// Rate limiter for auth endpoints (20 requests per 15 minutes per IP)
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

const statusRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many status checks. Please try again later." },
});

// Initiate Google OAuth flow
router.get("/", authRateLimiter, (_req, res, next) => {
  try {
    res.redirect(getAuthUrl());
  } catch (error) {
    next(error);
  }
});

// Handle Google OAuth callback
router.get(
  "/callback",
  authRateLimiter,
  (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    if (!code) {
      return res.redirect("/login?error=no_code");
    }
    return handleCallback(code)
      .then(() => res.redirect("/"))
      .catch((err) => {
        console.error("[Google Auth] Callback error:", err);
        res.redirect("/login?error=auth_failed");
      });
  }
);

// Check Google API auth status
router.get("/status", statusRateLimiter, async (_req, res) => {
  try {
    const authenticated = await isAuthenticated();
    const missingScopes = authenticated
      ? await getMissingScopes(WORKSPACE_UNIVERSAL_SCOPES)
      : [...WORKSPACE_UNIVERSAL_SCOPES];
    res.json({ authenticated, workspaceUniversalSearch: { missingScopes } });
  } catch (err) {
    console.error("[Google Auth] Status check error:", err);
    res.json({ authenticated: false });
  }
});

// Revoke Google API access
router.post("/revoke", async (req, res) => {
  try {
    await revokeAccess();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;



