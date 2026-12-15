const test = require("node:test");
const assert = require("node:assert/strict");
const { findConversationForPhone, normalizeConversationMessages } = require("../src/utils/wacmConversation");

test("WACM conversation matching finds nested phone numbers in normalized form", () => {
  const conversations = [
    { id: 1, contact: { phone: "919876543210" } },
    { id: 2, contact: { phone: "919999999999" } },
  ];

  assert.equal(findConversationForPhone(conversations, "+91 98765-43210").id, 1);
  assert.equal(findConversationForPhone(conversations, "+911111111111"), null);
});

test("WACM conversation messages map to inbox records without losing provider status", () => {
  const [message] = normalizeConversationMessages([{
    id: "provider-1",
    direction: "outbound",
    type: "template",
    text: { body: "Hello" },
    status: "sent",
    timestamp: "2026-11-12T06:41:09.228Z",
  }], { companyId: "company-1", contactId: "contact-1" });

  assert.equal(message.id, "provider-1");
  assert.equal(message.companyId, "company-1");
  assert.equal(message.contactId, "contact-1");
  assert.equal(message.direction, "OUTBOUND");
  assert.equal(message.content, "Hello");
  assert.equal(message.status, "SENT");
  assert.equal(message.source, "WACM");
});
