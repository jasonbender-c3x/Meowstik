
/**
 * =============================================================================
 * MEOWSTIC CHAT - TOOL DISPATCHER SERVICE
 * =============================================================================
 * 
 * Handles the dispatch and execution of structured LLM outputs.
 * 
 * RESPONSIBILITIES:
 * -----------------
 * 1. Parse structured LLM responses into actionable operations
 * 2. Execute tool calls (API calls, file operations, searches)
 * 3. Process file creation/modification requests
 * 4. Handle autoexec script execution with security guardrails
 * 5. Format outputs using the defined delimiter system
 */

import { storage } from "../storage";
import { webSearch } from "../integrations/web-search";
import { searchDomain } from "../integrations/domain-search";
import { structuredLLMResponseSchema, type ToolCall } from "@shared/schema";
import * as chromecast from "./chromecast-service";
import * as camera from "./camera-service";
import { exec } from "child_process";
import { promisify } from "util";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { z } from "zod";
import { copilotService } from "./copilot-service";
import { ionosMcpClient, notebookLmMcpClient } from "./mcp-client";
import { googleWorkspaceMcpAdapter, type GoogleWorkspaceCaller } from "./google-workspace-mcp";
import * as gmail from "../integrations/gmail";
import * as drive from "../integrations/google-drive";
import * as calendar from "../integrations/google-calendar";
import * as docs from "../integrations/google-docs";
import * as sheets from "../integrations/google-sheets";
import * as tasks from "../integrations/google-tasks";
import * as contacts from "../integrations/google-contacts";

const execAsync = promisify(exec);

export class ToolDispatcher {
  async dispatch(response: unknown, messageId: string): Promise<DispatchResult> {
    const startTime = Date.now();
    const errors: string[] = [];
    const filesCreated: string[] = [];
    const filesModified: string[] = [];
    const toolResults: ToolExecutionResult[] = [];

    const parseResult = structuredLLMResponseSchema.safeParse(response);
    if (!parseResult.success) {
      return {
        success: false,
        chatContent: "Failed to parse structured response",
        filesCreated: [],
        filesModified: [],
        toolResults: [],
        errors: [parseResult.error.message],
        executionTime: Date.now() - startTime,
        pendingAutoexec: null
      };
    }

    const structured = parseResult.data;

    if (structured.toolCalls && structured.toolCalls.length > 0) {
      for (const toolCall of structured.toolCalls) {
        const result = await this.executeToolCall(toolCall, messageId);
        toolResults.push(result);
        if (!result.success && result.error) {
          errors.push(`Tool ${toolCall.id}: ${result.error}`);
        }
      }
    }

    let chatContent = "";
    for (const result of toolResults) {
      if (result.type === "send_chat" && result.success && result.result) {
        const sendChatResult = result.result as { content?: string };
        if (sendChatResult.content) {
          chatContent += sendChatResult.content + "\n";
        }
      }
    }

    return {
      success: errors.length === 0,
      chatContent: chatContent.trim() || undefined,
      filesCreated,
      filesModified,
      toolResults,
      errors,
      executionTime: Date.now() - startTime,
      pendingAutoexec: null
    };
  }

  async executeToolCall(toolCall: ToolCall, messageId?: string, chatId?: string, caller?: GoogleWorkspaceCaller): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    let taskId: string | null = null;
    let toolCallLogId: string | null = null;

    try {
      if (messageId) {
        const task = await storage.createToolTask({
          messageId,
          taskType: toolCall.type,
          payload: toolCall,
          status: "running"
        });
        taskId = task.id;
      }
      
      if (chatId) {
        const toolCallLog = await storage.createToolCallLog({
          chatId,
          messageId,
          toolCallId: toolCall.id,
          toolType: toolCall.type,
          status: "pending",
          request: toolCall.parameters,
        });
        toolCallLogId = toolCallLog.id;
      }

      let result: unknown;

      const workspaceResult = await googleWorkspaceMcpAdapter.execute(toolCall.type, toolCall.parameters, caller);
      if (workspaceResult.handled) {
        result = workspaceResult.result;
      } else switch (toolCall.type as any) {
        case "web_search": result = await this.executeWebSearch(toolCall); break;
        case "domain_search": result = await this.executeDomainSearch(toolCall); break;
        case "notebooklm_initialize":
        case "notebooklm_auth_status":
        case "notebooklm_manual_login":
        case "notebooklm_open_notebook":
        case "notebooklm_ask":
        case "notebooklm_add_file_source":
        case "notebooklm_close":
          result = await notebookLmMcpClient.callTool(toolCall.type, toolCall.parameters);
          break;
        case "ionos_domain_availability": result = await this.executeIonosDomainAvailability(toolCall); break;
        case "ionos_domain_recommendations": result = await this.executeIonosDomainRecommendations(toolCall); break;
        case "ionos_dns_list_zones": result = await this.executeIonosDnsListZones(); break;
        case "ionos_dns_get_zone": result = await this.executeIonosDnsGetZone(toolCall); break;
        case "ionos_dns_create_records": result = await this.executeIonosDnsCreateRecords(toolCall); break;
        case "ionos_dns_update_record": result = await this.executeIonosDnsUpdateRecord(toolCall); break;
        case "ionos_dns_delete_record": result = await this.executeIonosDnsDeleteRecord(toolCall); break;
        case "terminal": result = await this.executeTerminal(toolCall); break;
        case "file_get": case "get": result = await this.executeFileGet(toolCall); break;
        case "file_put": case "put": result = await this.executeFilePut(toolCall); break;
        case "db_tables": result = await this.executeDbTables(toolCall); break;
        case "db_query": result = await this.executeDbQuery(toolCall); break;
        case "db_insert": result = await this.executeDbInsert(toolCall); break;
        case "db_delete": result = await this.executeDbDelete(toolCall); break;
        case "say": result = await this.executeSay(toolCall); break;
        case "soundboard": result = this.executeSoundboard(toolCall); break;
        case "cast": result = await this.executeCast(toolCall); break;
        case "camera": result = await this.executeCamera(toolCall); break;
        case "append": result = await this.executeAppend(toolCall); break;
        case "gmail_list": {
          const parameters = toolCall.parameters as {
            maxResults?: number;
            labelIds?: string[];
          };
          result = await gmail.listEmails(parameters.maxResults, parameters.labelIds);
          break;
        }
        case "gmail_read": {
          const parameters = toolCall.parameters as { messageId?: string };
          if (!parameters.messageId) throw new Error("gmail_read requires messageId");
          result = await gmail.getEmail(parameters.messageId);
          break;
        }
        case "gmail_search": {
          const parameters = toolCall.parameters as {
            query?: string;
            maxResults?: number;
          };
          if (!parameters.query) throw new Error("gmail_search requires query");
          result = await gmail.searchEmails(parameters.query, parameters.maxResults);
          break;
        }
        case "gmail_send": {
          const parameters = toolCall.parameters as {
            to?: string;
            subject?: string;
            body?: string;
          };
          if (!parameters.to || !parameters.subject || !parameters.body) {
            throw new Error("gmail_send requires to, subject, and body");
          }
          result = await gmail.sendEmail(parameters.to, parameters.subject, parameters.body);
          break;
        }
        case "drive_list": {
          const parameters = toolCall.parameters as { folderId?: string; maxResults?: number };
          const query = parameters.folderId
            ? `'${parameters.folderId.replace(/'/g, "\\'")}' in parents`
            : undefined;
          result = await drive.listDriveFiles(query, parameters.maxResults);
          break;
        }
        case "drive_read": {
          const parameters = toolCall.parameters as { fileId?: string };
          if (!parameters.fileId) throw new Error("drive_read requires fileId");
          result = await drive.getDriveFileContent(parameters.fileId);
          break;
        }
        case "drive_search": {
          const parameters = toolCall.parameters as { query?: string; maxResults?: number };
          if (!parameters.query) throw new Error("drive_search requires query");
          result = await drive.searchDriveFiles(parameters.query, parameters.maxResults);
          break;
        }
        case "drive_create": {
          const parameters = toolCall.parameters as {
            name?: string;
            content?: string;
            mimeType?: string;
            folderId?: string;
          };
          if (!parameters.name || parameters.content === undefined) {
            throw new Error("drive_create requires name and content");
          }
          result = await drive.createDriveFile(
            parameters.name,
            parameters.content,
            parameters.mimeType || "text/plain",
            parameters.folderId
          );
          break;
        }
        case "drive_update": {
          const parameters = toolCall.parameters as { fileId?: string; content?: string; mimeType?: string };
          if (!parameters.fileId || parameters.content === undefined) {
            throw new Error("drive_update requires fileId and content");
          }
          result = await drive.updateDriveFile(
            parameters.fileId,
            parameters.content,
            parameters.mimeType || "text/plain"
          );
          break;
        }
        case "drive_delete": {
          const parameters = toolCall.parameters as { fileId?: string };
          if (!parameters.fileId) throw new Error("drive_delete requires fileId");
          result = await drive.deleteDriveFile(parameters.fileId);
          break;
        }
        case "calendar_list":
          result = await calendar.listCalendars();
          break;
        case "calendar_events": {
          const parameters = toolCall.parameters as {
            calendarId?: string;
            maxResults?: number;
            timeMin?: string;
            timeMax?: string;
          };
          result = await calendar.listEvents(
            parameters.calendarId || "primary",
            parameters.timeMin,
            parameters.timeMax,
            parameters.maxResults
          );
          break;
        }
        case "calendar_create": {
          const parameters = toolCall.parameters as {
            calendarId?: string;
            summary?: string;
            start?: string;
            end?: string;
            description?: string;
            location?: string;
          };
          if (!parameters.summary || !parameters.start || !parameters.end) {
            throw new Error("calendar_create requires summary, start, and end");
          }
          result = await calendar.createEvent(
            parameters.calendarId || "primary",
            parameters.summary,
            { dateTime: parameters.start },
            { dateTime: parameters.end },
            parameters.description,
            parameters.location
          );
          break;
        }
        case "calendar_update": {
          const parameters = toolCall.parameters as {
            calendarId?: string;
            eventId?: string;
            summary?: string;
            start?: string;
            end?: string;
            description?: string;
          };
          if (!parameters.eventId) throw new Error("calendar_update requires eventId");
          result = await calendar.updateEvent(parameters.calendarId || "primary", parameters.eventId, {
            summary: parameters.summary,
            description: parameters.description,
            start: parameters.start ? { dateTime: parameters.start } : undefined,
            end: parameters.end ? { dateTime: parameters.end } : undefined,
          });
          break;
        }
        case "calendar_delete": {
          const parameters = toolCall.parameters as { calendarId?: string; eventId?: string };
          if (!parameters.eventId) throw new Error("calendar_delete requires eventId");
          result = await calendar.deleteEvent(parameters.calendarId || "primary", parameters.eventId);
          break;
        }
        case "docs_read": {
          const parameters = toolCall.parameters as { documentId?: string };
          if (!parameters.documentId) throw new Error("docs_read requires documentId");
          result = await docs.getDocumentText(parameters.documentId);
          break;
        }
        case "docs_create": {
          const parameters = toolCall.parameters as { title?: string; content?: string };
          if (!parameters.title) throw new Error("docs_create requires title");
          result = await docs.createDocument(parameters.title);
          if (parameters.content && result && typeof result === "object" && "documentId" in result) {
            result = {
              document: result,
              content: await docs.appendText(result.documentId as string, parameters.content),
            };
          }
          break;
        }
        case "docs_append": {
          const parameters = toolCall.parameters as { documentId?: string; content?: string };
          if (!parameters.documentId || parameters.content === undefined) {
            throw new Error("docs_append requires documentId and content");
          }
          result = await docs.appendText(parameters.documentId, parameters.content);
          break;
        }
        case "docs_replace": {
          const parameters = toolCall.parameters as { documentId?: string; find?: string; replace?: string };
          if (!parameters.documentId || parameters.find === undefined || parameters.replace === undefined) {
            throw new Error("docs_replace requires documentId, find, and replace");
          }
          result = await docs.replaceText(parameters.documentId, parameters.find, parameters.replace);
          break;
        }
        case "sheets_read": {
          const parameters = toolCall.parameters as { spreadsheetId?: string; range?: string };
          if (!parameters.spreadsheetId || !parameters.range) {
            throw new Error("sheets_read requires spreadsheetId and range");
          }
          result = await sheets.getSheetValues(parameters.spreadsheetId, parameters.range);
          break;
        }
        case "sheets_write": {
          const parameters = toolCall.parameters as {
            spreadsheetId?: string;
            range?: string;
            values?: unknown[][];
          };
          if (!parameters.spreadsheetId || !parameters.range || !parameters.values) {
            throw new Error("sheets_write requires spreadsheetId, range, and values");
          }
          result = await sheets.updateSheetValues(parameters.spreadsheetId, parameters.range, parameters.values);
          break;
        }
        case "sheets_append": {
          const parameters = toolCall.parameters as {
            spreadsheetId?: string;
            range?: string;
            values?: unknown[][];
          };
          if (!parameters.spreadsheetId || !parameters.range || !parameters.values) {
            throw new Error("sheets_append requires spreadsheetId, range, and values");
          }
          result = await sheets.appendSheetValues(parameters.spreadsheetId, parameters.range, parameters.values);
          break;
        }
        case "sheets_create": {
          const parameters = toolCall.parameters as { title?: string };
          if (!parameters.title) throw new Error("sheets_create requires title");
          result = await sheets.createSpreadsheet(parameters.title);
          break;
        }
        case "sheets_clear": {
          const parameters = toolCall.parameters as { spreadsheetId?: string; range?: string };
          if (!parameters.spreadsheetId || !parameters.range) {
            throw new Error("sheets_clear requires spreadsheetId and range");
          }
          result = await sheets.clearSheetRange(parameters.spreadsheetId, parameters.range);
          break;
        }
        case "tasks_list": {
          const parameters = toolCall.parameters as { taskListId?: string; maxResults?: number };
          result = await tasks.listTasks(parameters.taskListId || "@default", true, parameters.maxResults);
          break;
        }
        case "tasks_get": {
          const parameters = toolCall.parameters as { taskListId?: string; taskId?: string };
          if (!parameters.taskListId || !parameters.taskId) {
            throw new Error("tasks_get requires taskListId and taskId");
          }
          result = await tasks.getTask(parameters.taskListId, parameters.taskId);
          break;
        }
        case "tasks_create": {
          const parameters = toolCall.parameters as {
            taskListId?: string;
            title?: string;
            notes?: string;
            due?: string;
          };
          if (!parameters.title) throw new Error("tasks_create requires title");
          result = await tasks.createTask(
            parameters.taskListId || "@default",
            parameters.title,
            parameters.notes,
            parameters.due
          );
          break;
        }
        case "tasks_update": {
          const parameters = toolCall.parameters as {
            taskListId?: string;
            taskId?: string;
            title?: string;
            notes?: string;
            due?: string;
          };
          if (!parameters.taskId) throw new Error("tasks_update requires taskId");
          result = await tasks.updateTask(parameters.taskListId || "@default", parameters.taskId, {
            title: parameters.title,
            notes: parameters.notes,
            due: parameters.due,
          });
          break;
        }
        case "tasks_complete": {
          const parameters = toolCall.parameters as { taskListId?: string; taskId?: string };
          if (!parameters.taskId) throw new Error("tasks_complete requires taskId");
          result = await tasks.completeTask(parameters.taskListId || "@default", parameters.taskId);
          break;
        }
        case "tasks_delete": {
          const parameters = toolCall.parameters as { taskListId?: string; taskId?: string };
          if (!parameters.taskId) throw new Error("tasks_delete requires taskId");
          result = await tasks.deleteTask(parameters.taskListId || "@default", parameters.taskId);
          break;
        }
        case "contacts_list": {
          const parameters = toolCall.parameters as { pageSize?: number; pageToken?: string; maxResults?: number };
          result = await contacts.listContacts(parameters.pageSize || parameters.maxResults || 100, parameters.pageToken);
          break;
        }
        case "contacts_search": {
          const parameters = toolCall.parameters as { query?: string; pageSize?: number };
          if (!parameters.query) throw new Error("contacts_search requires query");
          result = await contacts.searchContacts(parameters.query, parameters.pageSize);
          break;
        }
        case "contacts_get": {
          const parameters = toolCall.parameters as { resourceName?: string };
          if (!parameters.resourceName) throw new Error("contacts_get requires resourceName");
          result = await contacts.getContact(parameters.resourceName);
          break;
        }
        case "contacts_create": {
          const parameters = toolCall.parameters as {
            givenName?: string;
            familyName?: string;
            email?: string;
            emailAddress?: string;
            phoneNumber?: string;
          };
          if (!parameters.givenName) throw new Error("contacts_create requires givenName");
          result = await contacts.createContact({
            givenName: parameters.givenName,
            familyName: parameters.familyName,
            email: parameters.email || parameters.emailAddress,
            phoneNumber: parameters.phoneNumber,
          });
          break;
        }
        case "contacts_update": {
          const parameters = toolCall.parameters as {
            resourceName?: string;
            givenName?: string;
            familyName?: string;
            email?: string;
            emailAddress?: string;
            phoneNumber?: string;
          };
          if (!parameters.resourceName) throw new Error("contacts_update requires resourceName");
          result = await contacts.updateContact(parameters.resourceName, {
            givenName: parameters.givenName,
            familyName: parameters.familyName,
            email: parameters.email || parameters.emailAddress,
            phoneNumber: parameters.phoneNumber,
          });
          break;
        }
        case "contacts_delete": {
          const parameters = toolCall.parameters as { resourceName?: string };
          if (!parameters.resourceName) throw new Error("contacts_delete requires resourceName");
          result = await contacts.deleteContact(parameters.resourceName);
          break;
        }
        case "end_turn": result = { success: true, shouldEndTurn: true }; break;
        case "write": case "send_chat": {
          const { content } = toolCall.parameters as { content?: string };
          result = { content: content || "", success: true };
          break;
        }
        default: result = { message: `Tool type: ${toolCall.type} executed (fallback)` };
      }

      if (taskId) await storage.updateToolTaskStatus(taskId, "completed", result as any);
      
      if (toolCallLogId && chatId) {
        const duration = Date.now() - startTime;
        await storage.updateToolCallLog(toolCall.id, {
          status: "success",
          response: result as any,
          completedAt: new Date(),
          duration,
        });
      }

      return {
        toolId: toolCall.id,
        type: toolCall.type,
        success: true,
        result,
        duration: Date.now() - startTime
      };
    } catch (error: any) {
      if (taskId) await storage.updateToolTaskStatus(taskId, "failed", undefined, error.message);
      if (toolCallLogId && chatId) {
        const duration = Date.now() - startTime;
        await storage.updateToolCallLog(toolCall.id, {
          status: "failure",
          errorMessage: error.message,
          completedAt: new Date(),
          duration,
        });
      }
      return {
        toolId: toolCall.id,
        type: toolCall.type,
        success: false,
        error: error.message,
        duration: Date.now() - startTime
      };
    }
  }

  private async executeAppend(toolCall: ToolCall): Promise<unknown> {
    const parameters = toolCall.parameters as { name?: string; content?: string };
    if (!parameters.name || parameters.content === undefined) {
      throw new Error("append requires name and content");
    }

    const name = parameters.name.trim();
    if (!name || name === "." || name === ".." || path.basename(name) !== name || name.includes("\0")) {
      throw new Error("append name must be a single log filename");
    }

    const logsDir = path.join(process.cwd(), "logs");
    const fileName = name.endsWith(".md") ? name : `${name}.md`;
    const filePath = path.join(logsDir, fileName);
    await fs.mkdir(logsDir, { recursive: true });
    await fs.appendFile(filePath, `${parameters.content}\n`, "utf8");

    return {
      success: true,
      name: fileName,
      path: filePath,
      bytesAppended: Buffer.byteLength(`${parameters.content}\n`, "utf8"),
    };
  }

  // Database tools - SQLite optimized
  private async executeDbTables(toolCall: ToolCall): Promise<unknown> {
    try {
      const { rawDb } = await import("../db");
      const tablesList = rawDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as any[];
      const tables: Record<string, any> = {};
      for (const table of tablesList) {
        const columns = rawDb.prepare(`PRAGMA table_info("${table.name}")`).all();
        tables[table.name] = { columns };
      }
      return { type: "db_tables", success: true, tables };
    } catch (error: any) {
      return { type: "db_tables", success: false, error: error.message };
    }
  }

  private async executeDbQuery(toolCall: ToolCall): Promise<unknown> {
    try {
      const { rawDb } = await import("../db");
      const { query } = toolCall.parameters as { query: string };
      if (!query.trim().toUpperCase().startsWith("SELECT")) throw new Error("Only SELECT queries allowed");
      const rows = rawDb.prepare(query).all();
      return { type: "db_query", success: true, rows };
    } catch (error: any) {
      return { type: "db_query", success: false, error: error.message };
    }
  }

  private async executeDbInsert(toolCall: ToolCall): Promise<unknown> {
    try {
      const { rawDb } = await import("../db");
      const { table, data } = toolCall.parameters as { table: string, data: any };
      const cols = Object.keys(data).map(c => `"${c}"`).join(", ");
      const placeholders = Object.keys(data).map(() => "?").join(", ");
      const vals = Object.values(data);
      const query = `INSERT INTO "${table}" (${cols}) VALUES (${placeholders}) RETURNING *`;
      const insertedRow = rawDb.prepare(query).get(...vals);
      return { type: "db_insert", success: true, insertedRow };
    } catch (error: any) {
      return { type: "db_insert", success: false, error: error.message };
    }
  }

  private async executeDbDelete(toolCall: ToolCall): Promise<unknown> {
    try {
      const { rawDb } = await import("../db");
      const { table, where } = toolCall.parameters as { table: string, where: any };
      const conditions = Object.keys(where).map(c => `"${c}" = ?`).join(" AND ");
      const vals = Object.values(where);
      const query = `DELETE FROM "${table}" WHERE ${conditions}`;
      rawDb.prepare(query).run(...vals);
      return { type: "db_delete", success: true };
    } catch (error: any) {
      return { type: "db_delete", success: false, error: error.message };
    }
  }

  // Placeholder implementations for basic tools
  private async executeWebSearch(toolCall: ToolCall) { return webSearch(toolCall.parameters as any); }

  private async executeDomainSearch(toolCall: ToolCall) {
    const { domain } = toolCall.parameters as { domain?: string };
    if (!domain?.trim()) throw new Error("A domain explicitly supplied by the user is required.");
    return searchDomain(domain);
  }

  private async executeIonosDomainAvailability(toolCall: ToolCall) {
    const { domain } = toolCall.parameters as { domain?: string };
    if (!domain?.trim()) throw new Error("A domain explicitly supplied by the user is required.");
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("domains_check_domain_availability", { domains: [domain.trim()] }),
    };
  }

  private async executeIonosDomainRecommendations(toolCall: ToolCall) {
    const { query } = toolCall.parameters as { query?: string };
    if (!query?.trim()) throw new Error("A domain recommendation query is required.");
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("domains_get_domain_recommendations", { phrase: query.trim() }),
    };
  }

  private async executeIonosDnsListZones() {
    return { success: true, source: "ionos", result: await ionosMcpClient.callTool("dns_get_zones") };
  }

  private async executeIonosDnsGetZone(toolCall: ToolCall) {
    const { zoneId, recordName, recordType } = toolCall.parameters as {
      zoneId?: string; recordName?: string; recordType?: string;
    };
    if (!zoneId?.trim()) throw new Error("zoneId is required.");
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("dns_get_zone", {
        zone_id: zoneId,
        ...(recordName ? { record_name: recordName } : {}),
        ...(recordType ? { record_type: recordType } : {}),
      }),
    };
  }

  private async executeIonosDnsCreateRecords(toolCall: ToolCall) {
    const { zoneId, records } = toolCall.parameters as { zoneId?: string; records?: unknown[] };
    if (!zoneId?.trim() || !Array.isArray(records) || records.length === 0) {
      throw new Error("zoneId and at least one DNS record are required.");
    }
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("dns_create_records", { zone_id: zoneId, records }),
    };
  }

  private async executeIonosDnsUpdateRecord(toolCall: ToolCall) {
    const { zoneId, recordId, content, ttl, disabled, confirm } = toolCall.parameters as {
      zoneId?: string; recordId?: string; content?: string; ttl?: number; disabled?: boolean; confirm?: boolean;
    };
    if (confirm !== true) throw new Error("Explicit confirmation is required before updating a DNS record.");
    if (!zoneId?.trim() || !recordId?.trim()) throw new Error("zoneId and recordId are required.");
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("dns_update_record", {
        zone_id: zoneId, record_id: recordId,
        ...(content !== undefined ? { content } : {}),
        ...(ttl !== undefined ? { ttl } : {}),
        ...(disabled !== undefined ? { disabled } : {}),
      }),
    };
  }

  private async executeIonosDnsDeleteRecord(toolCall: ToolCall) {
    const { zoneId, recordId, confirm } = toolCall.parameters as {
      zoneId?: string; recordId?: string; confirm?: boolean;
    };
    if (confirm !== true) throw new Error("Explicit confirmation is required before deleting a DNS record.");
    if (!zoneId?.trim() || !recordId?.trim()) throw new Error("zoneId and recordId are required.");
    return {
      success: true,
      source: "ionos",
      result: await ionosMcpClient.callTool("dns_delete_record", { zone_id: zoneId, record_id: recordId }),
    };
  }
  private async executeTerminal(toolCall: ToolCall) {
    const { command } = toolCall.parameters as { command: string };
    const { stdout, stderr } = await execAsync(command);
    return { stdout, stderr };
  }
  private async executeFileGet(toolCall: ToolCall) {
    const { path: filePath } = toolCall.parameters as { path: string };
    const content = await fs.readFile(filePath, "utf8");
    return { content };
  }
  private async executeFilePut(toolCall: ToolCall) {
    const { path: filePath, content } = toolCall.parameters as { path: string, content: string };
    await fs.writeFile(filePath, content, "utf8");
    return { success: true };
  }
  private async executeSay(toolCall: ToolCall) {
     const { utterance } = toolCall.parameters as { utterance: string };
     return { success: true, utterance: utterance || "" };
  }

  private executeSoundboard(toolCall: ToolCall) {
    const { sound, volume } = toolCall.parameters as { sound: string; volume?: number };
    return { success: true, sound: sound || "", volume: volume ?? 0.8 };
  }

  private async executeCast(toolCall: ToolCall) {
    const { action, url, device, level } = toolCall.parameters as {
      action: string;
      url?: string;
      device?: string;
      level?: number;
    };
    const dev = device || "Living Room TV";
    try {
      let content: string;
      switch (action) {
        case "cast":
          if (!url) return { content: "url is required for cast action", success: false };
          content = await chromecast.castMedia(dev, url);
          break;
        case "stop":
          content = await chromecast.stopCast(dev);
          break;
        case "volume":
          if (level === undefined) return { content: "level is required for volume action", success: false };
          content = await chromecast.setVolume(dev, level);
          break;
        case "status":
          content = await chromecast.getStatus(dev);
          break;
        case "pause":
          content = await chromecast.pauseCast(dev);
          break;
        case "resume":
          content = await chromecast.resumeCast(dev);
          break;
        case "scan": {
          const devices = await chromecast.scanDevices();
          content = devices.map(d => `${d.ip} - ${d.name} - ${d.model}`).join("\n") || "No devices found";
          break;
        }
        default:
          return { content: `Unknown cast action: ${action}`, success: false };
      }
      return { content, success: true };
    } catch (error: any) {
      return { content: error.message, success: false };
    }
  }

  private async executeCamera(toolCall: ToolCall) {
    const { action, direction, speed, duration } = toolCall.parameters as {
      action: string;
      direction?: string;
      speed?: number;
      duration?: number;
    };
    try {
      let content: string;
      switch (action) {
        case "snapshot":
          content = `Live snapshot: ${camera.getSnapshotUrl()}?t=${Date.now()}\nViewer: open ~/Desktop/camera-live.html in browser`;
          break;
        case "ptz":
          if (!direction) return { content: "direction is required for ptz action", success: false };
          content = await camera.ptzMove(direction, speed ?? 5, duration ?? 500);
          break;
        case "stop":
          content = await camera.ptzStop();
          break;
        default:
          return { content: `Unknown camera action: ${action}`, success: false };
      }
      return { content, success: true };
    } catch (error: any) {
      return { content: error.message, success: false };
    }
  }
}

export const toolDispatcher = new ToolDispatcher();

export interface DispatchResult {
  success: boolean;
  chatContent?: string;
  filesCreated: string[];
  filesModified: string[];
  toolResults: ToolExecutionResult[];
  errors: string[];
  executionTime: number;
  pendingAutoexec: any | null;
}

export interface ToolExecutionResult {
  toolId: string;
  type: string;
  success: boolean;
  result?: unknown;
  error?: string;
  duration: number;
}
