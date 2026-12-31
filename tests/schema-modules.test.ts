import { describe, expect, it } from "vitest";

import * as schema from "../shared/schema";
import { DEFAULT_AGENT_NAME, GUEST_USER_ID, ToolTypes } from "../shared/schema/constants";
import { chats, messages } from "../shared/schema/chats";
import { googleOAuthTokens } from "../shared/schema/integrations";
import { smsMessages } from "../shared/schema/media";
import { queuedTasks } from "../shared/schema/tasks";
import { users } from "../shared/schema/users";

describe("shared schema modules", () => {
  it("keeps the compatibility barrel exports identical to the domain modules", () => {
    expect(schema.users).toBe(users);
    expect(schema.chats).toBe(chats);
    expect(schema.messages).toBe(messages);
    expect(schema.queuedTasks).toBe(queuedTasks);
    expect(schema.smsMessages).toBe(smsMessages);
    expect(schema.googleOAuthTokens).toBe(googleOAuthTokens);
  });

  it("exports shared constants through both the domain module and barrel", () => {
    expect(schema.DEFAULT_AGENT_NAME).toBe(DEFAULT_AGENT_NAME);
    expect(schema.GUEST_USER_ID).toBe(GUEST_USER_ID);
    expect(schema.ToolTypes).toBe(ToolTypes);
  });
});
