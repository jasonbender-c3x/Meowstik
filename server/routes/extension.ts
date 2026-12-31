
/**
 * Extension API Routes
 * 
 * Endpoints for the Meowstik browser extension to communicate with the backend.
 * Handles:
 * - Screen capture analysis
 * - Console log analysis
 * - Network request analysis
 * - Page content analysis
 * - Quick actions (calendar, drive, tasks, email)
 * - Chat from extension popup
 */

import { Router } from "express";
import { storage } from "../storage";
import { controlGemini, getConnectedExtensions } from "../websocket-extension";
import { v4 as uuidv4 } from 'uuid';
import { createGoogleGenAI } from "../services/google-genai";
import { sanitizeTextForTTS } from "@shared/tts";

const router = Router();
let _genAI: ReturnType<typeof createGoogleGenAI> | null = null;
function getGenAI() {
  if (!_genAI) {
    _genAI = createGoogleGenAI();
  }
  return _genAI;
}

const extensionTokens = new Map<string, { createdAt: Date; lastUsed: Date; origin?: string }>();

function generateExtensionToken(): string {
  return `ext_${uuidv4().replace(/-/g, '')}`;
}

function validateExtensionToken(token: string | undefined): boolean {
  if (!token) return false;
  const tokenData = extensionTokens.get(token);
  if (!tokenData) return false;
  
  const oneHour = 60 * 60 * 1000;
  if (Date.now() - tokenData.lastUsed.getTime() > oneHour) {
    extensionTokens.delete(token);
    return false;
  }
  
  tokenData.lastUsed = new Date();
  return true;
}

router.use((req, res, next) => {
  const origin = req.get("origin") || "";
  const isExtension = origin.startsWith("chrome-extension://") || 
                       origin.startsWith("moz-extension://") ||
                       origin === "";
  
  if (isExtension) {
    res.header("Access-Control-Allow-Origin", origin || "*");
  } else {
    res.header("Access-Control-Allow-Origin", process.env.FRONTEND_URL || "");
  }
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Extension-Token");
  
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

router.post("/register", async (req, res) => {
  try {
    const token = generateExtensionToken();
    extensionTokens.set(token, {
      createdAt: new Date(),
      lastUsed: new Date(),
      origin: req.get("origin"),
    });

    res.json({ token, expiresIn: 3600 });
  } catch (error) {
    console.error("[Extension API] Register error:", error);
    res.status(500).json({ error: "Failed to register extension" });
  }
});

router.post("/gemini/control", requireExtensionAuth, async (req, res) => {
  const action = req.body?.action;
  if (!["start_listening", "submit", "read_response"].includes(action)) {
    return res.status(400).json({ error: "Unsupported Gemini control action" });
  }

  try {
    const result = await controlGemini(action, {
      text: typeof req.body?.text === "string" ? req.body.text : undefined,
      injectDesktopCommander: req.body?.injectDesktopCommander === true,
      waitForResponse: req.body?.waitForResponse === true,
    }, typeof req.body?.tabId === "number" ? req.body.tabId : undefined);

    if (action === "submit" && req.body?.speakResponse === true && result?.responseText) {
      const { generateMultiSpeakerAudio } = await import("../integrations/expressive-tts");
      const speechText = sanitizeTextForTTS(result.responseText, "normal");
      if (speechText) {
        const audio = await generateMultiSpeakerAudio({
          text: speechText,
          speakers: [{ voice: req.body?.voice || "Kore" }],
          model: req.body?.model || "flash",
        });
        if (!audio.success) {
          return res.status(502).json({ error: audio.error || "Gemini response TTS failed" });
        }
        return res.json({ ...result, audioBase64: audio.audioBase64, mimeType: audio.mimeType });
      }
    }

    return res.json(result);
  } catch (error) {
    return res.status(502).json({
      error: error instanceof Error ? error.message : "Gemini control failed",
    });
  }
});

function requireExtensionAuth(req: any, res: any, next: any) {
  const token = req.get("X-Extension-Token") || req.body?.token;
  
  if (!validateExtensionToken(token)) {
    return res.status(401).json({ error: "Invalid or expired extension token" });
  }
  
  next();
}

/**
 * Main action endpoint for all extension requests
 */
router.post("/action", requireExtensionAuth, async (req, res) => {
  try {
    const { action, ...data } = req.body;
    console.log(`[Extension] Action: ${action}`);

    let result;

    switch (action) {
      case "ping":
        result = { message: "pong", status: "ok" };
        break;

      case "analyze_screenshot":
        result = await analyzeScreenshot(data);
        break;

      case "analyze_console":
        result = await analyzeConsoleLogs(data);
        break;

      case "analyze_network":
        result = await analyzeNetworkRequests(data);
        break;

      case "analyze_page":
        result = await analyzePageContent(data);
        break;

      case "analyze_selection":
        result = await analyzeSelection(data);
        break;

      case "explain":
        result = await explainText(data);
        break;

      case "summarize":
        result = await summarizePage(data);
        break;

      case "analyze_har":
        result = await analyzeHAR(data);
        break;

      case "devtools_question":
        result = await answerDevToolsQuestion(data);
        break;

      case "quick_action":
        result = await handleQuickAction(data);
        break;

      case "chat":
        result = await handleChat(data);
        break;

      default:
        result = { message: `Unknown action: ${action}` };
    }

    res.json(result);
  } catch (error) {
    console.error("[Extension] Error:", error);
    res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

/**
 * Analyze a screenshot using Gemini vision
 */
async function analyzeScreenshot(data: { screenshot: string; url: string; title: string }) {
  const { screenshot, url, title } = data;

  // Extract base64 data from data URL
  const base64Data = screenshot.replace(/^data:image\/\w+;base64,/, "");

  // FIX: Separate system instruction from user message
  const systemInstruction = `You are analyzing a screenshot of a web page. Identify:
1. The type of page/website
2. Main content and purpose
3. Any notable UI elements or issues
4. Suggestions if applicable

Be concise but informative.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "image/png",
              data: base64Data
            }
          },
          {
            text: `URL: ${url}
Title: ${title}

Please describe what you see on this page.`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Analyze console logs for errors and issues
 */
async function analyzeConsoleLogs(data: { logs: any[]; url: string }) {
  const { logs, url } = data;

  if (!logs || logs.length === 0) {
    return { message: "No console logs to analyze." };
  }

  const errorLogs = logs.filter(l => l.type === "error" || l.type === "warn");
  const logSummary = logs.slice(-50).map(l => `[${l.type}] ${l.message}`).join("\n");

  // FIX: Separate system instruction from user message
  const systemInstruction = `Analyze browser console logs. For each analysis:
1. Identify any critical errors
2. Explain what the errors mean
3. Suggest fixes if possible
4. Note any patterns or recurring issues

Be concise and actionable.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Console logs from ${url}:

${logSummary}

Summary:
- Total logs: ${logs.length}
- Errors: ${errorLogs.filter(l => l.type === "error").length}
- Warnings: ${errorLogs.filter(l => l.type === "warn").length}

Please analyze these logs.`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Analyze network requests for issues
 */
async function analyzeNetworkRequests(data: { requests: any[]; url: string }) {
  const { requests, url } = data;

  if (!requests || requests.length === 0) {
    return { message: "No network requests to analyze." };
  }

  const failed = requests.filter(r => r.statusCode >= 400 || r.error);
  const summary = requests.slice(-30).map(r => 
    `${r.method} ${r.url?.substring(0, 80)} - ${r.statusCode || r.error || "pending"}`
  ).join("\n");

  // FIX: Separate system instruction from user message
  const systemInstruction = `Analyze network requests for issues. For each analysis:
1. Identify any failed or problematic requests
2. Explain potential causes
3. Suggest solutions
4. Note any performance concerns

Be concise and actionable.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Network requests from ${url}:

${summary}

Summary:
- Total requests: ${requests.length}
- Failed: ${failed.length}

Please analyze these requests.`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Analyze page content
 */
async function analyzePageContent(data: { content: any; url: string; title: string }) {
  const { content, url, title } = data;

  const pageText = typeof content === "string" 
    ? content 
    : content?.text?.substring(0, 10000) || "No content";

  // FIX: Separate system instruction from user message
  const systemInstruction = `Analyze web page content. For each analysis:
1. Summary of what this page is about
2. Key information or data on the page
3. Any notable elements (forms, links, etc.)
4. Suggestions for actions the user might want to take

Be concise but helpful.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Analyze this web page:

URL: ${url}
Title: ${title}

Content:
${pageText}`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Analyze selected text
 */
async function analyzeSelection(data: { text: string; url: string }) {
  const { text, url } = data;

  // FIX: Separate system instruction from user message
  const systemInstruction = `Analyze selected text from web pages. For each analysis:
1. Explain what this text means
2. Provide relevant context or background
3. Suggest related information or actions

Be concise but informative.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Selected text from ${url}:

"${text}"`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Explain selected text
 */
async function explainText(data: { text: string; url: string }) {
  const { text, url } = data;

  // FIX: Separate system instruction from user message
  const systemInstruction = `Explain text in simple terms. Provide a clear, easy-to-understand explanation of concepts and terms.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Explain this:

"${text}"

Context: Found on ${url}`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Summarize a page
 */
async function summarizePage(data: { url: string; title: string }) {
  const { url, title } = data;

  return { 
    message: `To summarize this page, please use the "Analyze Page" button which captures the full content.` 
  };
}

/**
 * Analyze HAR data from DevTools
 */
async function analyzeHAR(data: { har: any }) {
  const { har } = data;

  if (!har || !har.entries) {
    return { message: "No HAR data to analyze." };
  }

  const summary = har.entries.slice(0, 30).map((e: any) => 
    `${e.method} ${e.url?.substring(0, 60)} - ${e.status} (${e.time}ms)`
  ).join("\n");

  // FIX: Separate system instruction from user message
  const systemInstruction = `Analyze HAR (HTTP Archive) data. For each analysis provide:
1. Overall performance assessment
2. Any slow or failed requests
3. Optimization suggestions
4. Notable patterns`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `HAR data:

Total requests: ${har.totalRequests}

Requests:
${summary}`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Answer a DevTools-related question
 */
async function answerDevToolsQuestion(data: { question: string; context: any }) {
  const { question, context } = data;

  const contextSummary = context?.recentRequests?.map((r: any) => 
    `${r.method} ${r.url?.substring(0, 50)} - ${r.status}`
  ).join("\n") || "No context";

  // FIX: Separate system instruction from user message
  const systemInstruction = `You are a developer tools assistant. Answer technical questions based on provided context. Be technical but clear.`;

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    config: {
      systemInstruction,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Developer question: ${question}

Context (recent network requests):
${contextSummary}`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

/**
 * Handle quick actions (calendar, drive, tasks, email)
 */
async function handleQuickAction(data: { type: string; pageContent: any; url: string; title: string }) {
  const { type, pageContent, url, title } = data;

  // For now, return instructions - actual integration would use Google APIs
  switch (type) {
    case "calendar":
      return { 
        message: `To add an event from this page, open the full Meowstik app and say "Add this to my calendar: ${title}"`
      };
    
    case "drive":
      return { 
        message: `To save to Drive, open the full Meowstik app and say "Save this page to Drive: ${url}"`
      };
    
    case "task":
      return { 
        message: `To create a task, open the full Meowstik app and say "Create a task for: ${title}"`
      };
    
    case "email":
      return { 
        message: `To draft an email about this page, open the full Meowstik app and share the content.`
      };
    
    default:
      return { message: `Unknown quick action: ${type}` };
  }
}

/**
 * Handle chat from extension popup
 */
async function handleChat(data: { message: string; context?: any; url: string; title: string }) {
  const { message, context, url, title } = data;

  let contextText = "";
  if (context) {
    contextText = `\nPage context:
URL: ${url}
Title: ${title}
Content: ${typeof context === "string" ? context.substring(0, 5000) : context?.text?.substring(0, 5000) || ""}`;
  }

  const result = await getGenAI().models.generateContent({
    model: "gemini-3-flash-preview-exp",
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `User message: ${message}${contextText}

Respond helpfully and concisely. If the context is relevant, use it in your answer.`
          }
        ]
      }
    ]
  });

  return { message: result.text };
}

// =============================================================================
// WEBSOCKET SUPPORT FOR REAL-TIME EXTENSION COMMUNICATION
// =============================================================================

router.get('/ws-status', (req, res) => {
  const connections = getConnectedExtensions();
  res.json({
    connected: connections.length,
    connections
  });
});

interface ExtensionSession {
  id: string;
  createdAt: Date;
  lastActivity: Date;
  messages: Array<{ role: "user" | "ai" | "system"; content: string; timestamp: Date }>;
  context: Record<string, any>;
}

const extensionSessions = new Map<string, ExtensionSession>();

router.post("/connect", async (req, res) => {
  try {
    const { source } = req.body;
    const sessionId = `ext_${uuidv4()}`;
    
    const session: ExtensionSession = {
      id: sessionId,
      createdAt: new Date(),
      lastActivity: new Date(),
      messages: [
        { role: "system", content: "Extension connected successfully", timestamp: new Date() }
      ],
      context: { source: source || "extension" },
    };
    
    extensionSessions.set(sessionId, session);
    
    res.json({ 
      sessionId,
      message: "Connected successfully",
    });
  } catch (error) {
    console.error("[Extension API] Connect error:", error);
    res.status(500).json({ error: "Failed to connect" });
  }
});

router.post("/chat", async (req, res) => {
  try {
    const { message, sessionId } = req.body;
    
    if (!sessionId || !extensionSessions.has(sessionId)) {
      const result = await handleChat({ message, url: "", title: "" });
      return res.json({ response: result.message });
    }
    
    const session = extensionSessions.get(sessionId)!;
    session.lastActivity = new Date();
    session.messages.push({ role: "user", content: message, timestamp: new Date() });
    
    const result = await handleChat({ message, url: session.context.lastUrl || "", title: session.context.lastTitle || "" });
    session.messages.push({ role: "ai", content: result.message || "", timestamp: new Date() });
    
    res.json({ response: result.message });
  } catch (error) {
    console.error("[Extension API] Chat error:", error);
    res.status(500).json({ error: "Failed to process message" });
  }
});

router.post("/screenshot", async (req, res) => {
  try {
    const { image, url, title, sessionId } = req.body;
    
    if (sessionId && extensionSessions.has(sessionId)) {
      const session = extensionSessions.get(sessionId)!;
      session.lastActivity = new Date();
      session.context.lastScreenshot = {
        url,
        title,
        capturedAt: new Date(),
        hasImage: !!image,
      };
    }
    
    console.log(`[Extension API] Screenshot received from ${url}`);
    
    res.json({ 
      success: true,
      message: "Screenshot captured",
    });
  } catch (error) {
    console.error("[Extension API] Screenshot error:", error);
    res.status(500).json({ error: "Failed to process screenshot" });
  }
});

router.post("/content", async (req, res) => {
  try {
    const { content, url, title, sessionId } = req.body;
    
    if (sessionId && extensionSessions.has(sessionId)) {
      const session = extensionSessions.get(sessionId)!;
      session.lastActivity = new Date();
      session.context.pageContent = {
        url,
        title,
        contentLength: content?.length || 0,
        extractedAt: new Date(),
      };
      session.context.lastUrl = url;
      session.context.lastTitle = title;
    }
    
    console.log(`[Extension API] Page content extracted from ${url} (${content?.length || 0} chars)`);
    
    res.json({ 
      success: true,
      message: "Content extracted",
    });
  } catch (error) {
    console.error("[Extension API] Content error:", error);
    res.status(500).json({ error: "Failed to process content" });
  }
});

router.post("/context", async (req, res) => {
  try {
    const { content, pageUrl, pageTitle, sessionId } = req.body;
    
    if (sessionId && extensionSessions.has(sessionId)) {
      const session = extensionSessions.get(sessionId)!;
      session.lastActivity = new Date();
      session.messages.push({
        role: "user",
        content: `Context from page "${pageTitle}": ${content}`,
        timestamp: new Date(),
      });
    }
    
    console.log(`[Extension API] Context received from ${pageUrl}: ${content}`);
    
    res.json({ 
      success: true,
      message: "Context received",
    });
  } catch (error) {
    console.error("[Extension API] Context error:", error);
    res.status(500).json({ error: "Failed to process context" });
  }
});

setInterval(() => {
  const now = Date.now();
  const timeout = 30 * 60 * 1000;
  
  for (const [id, session] of Array.from(extensionSessions.entries())) {
    if (now - session.lastActivity.getTime() > timeout) {
      extensionSessions.delete(id);
      console.log(`[Extension API] Session ${id} expired`);
    }
  }
}, 5 * 60 * 1000);

export default router;


