import { nanoid } from "nanoid";
import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { DEFAULT_AGENT_NAME, DEFAULT_BRAND_COLOR, DEFAULT_DISPLAY_NAME } from "./constants";

export const sessions = sqliteTable(
  "sessions",
  {
    sid: text("sid").primaryKey(),
    sess: text("sess", { mode: "json" }).notNull(),
    expire: integer("expire", { mode: "timestamp" }).notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

/**
 * USER STORAGE TABLE
 * Stores user profiles
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  username: text("username").unique(),
  email: text("email").unique().notNull(),
  password: text("password"),
  displayName: text("display_name"),
  role: text("role").default("user"),
  googleId: text("google_id"),
  avatarUrl: text("avatar_url"),
  googleAccessToken: text("google_access_token"),
  googleRefreshToken: text("google_refresh_token"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`),
});

export type InsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;

/**
 * USER BRANDING TABLE
 * -------------------
 * Stores per-user custom branding configuration.
 * Allows users to customize agent name, signature, avatar, and domain.
 */
export const userBranding = sqliteTable("user_branding", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
  
  // Custom agent identity
  agentName: text("agent_name").default(DEFAULT_AGENT_NAME).notNull(),
  displayName: text("display_name").default(DEFAULT_DISPLAY_NAME).notNull(),
  
  // Visual branding
  avatarUrl: text("avatar_url"), // Custom avatar image URL
  brandColor: text("brand_color").default(DEFAULT_BRAND_COLOR), // Primary brand color (hex)
  
  // Signatures and metadata
  githubSignature: text("github_signature"), // Signature for GitHub commits/PRs
  emailSignature: text("email_signature"), // Signature for emails
  
  // Domain branding
  canonicalDomain: text("canonical_domain"), // e.g., "catpilot.pro"
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertUserBrandingSchema = createInsertSchema(userBranding).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertUserBranding = z.infer<typeof insertUserBrandingSchema>;
export type UserBranding = typeof userBranding.$inferSelect;

/**
 * USER AGENTS TABLE
 * -----------------
 * Stores multiple AI agent personas per user.
 * Allows users to create and switch between different agent identities.
 */
export const userAgents = sqliteTable("user_agents", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  
  // Agent identity
  name: text("name").notNull(), // e.g., "Catpilot", "CodeBot", "Researcher"
  displayName: text("display_name").notNull(), // e.g., "Catpilot Pro"
  description: text("description"), // Brief description of agent purpose
  
  // Agent type/category
  agentType: text("agent_type").default("assistant").notNull(), // assistant, coder, researcher, writer, etc.
  
  // Visual branding
  avatarUrl: text("avatar_url"),
  brandColor: text("brand_color").default(DEFAULT_BRAND_COLOR),
  
  // Personality and behavior
  personalityPrompt: text("personality_prompt"), // Custom personality description
  systemPromptOverrides: text("system_prompt_overrides"), // Additional system prompt instructions
  
  // Signatures
  githubSignature: text("github_signature"),
  emailSignature: text("email_signature"),
  
  // Settings
  isDefault: integer("is_default", { mode: "boolean" }).default(false).notNull(), // Default agent for this user
  isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(), // Can be disabled without deleting
  
  // Metadata
  canonicalDomain: text("canonical_domain"),
  tags: text("tags", { mode: "json" }).$type<string[]>(), // For categorization/search
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertUserAgentSchema = createInsertSchema(userAgents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertUserAgent = z.infer<typeof insertUserAgentSchema>;
export type UserAgent = typeof userAgents.$inferSelect;
