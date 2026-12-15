const test = require("node:test");
const assert = require("node:assert/strict");
const whatsappWebService = require("../src/services/whatsappWebService");

test("whatsappWebService exports expected interface functions", () => {
  assert.equal(typeof whatsappWebService.getSessionStatus, "function");
  assert.equal(typeof whatsappWebService.disconnectSession, "function");
  assert.equal(typeof whatsappWebService.sendTextMessage, "function");
  assert.equal(typeof whatsappWebService.initSession, "function");
});

test("sendTextMessage throws actionable error when WhatsApp Web is not connected", async () => {
  await assert.rejects(
    () => whatsappWebService.sendTextMessage("dummy-company-id", "9313421601", "Hello"),
    {
      statusCode: 400,
      message: /WhatsApp Web is not connected\. Please scan the QR code in Settings > WhatsApp Connection\./,
    }
  );
});

test("disconnectSession resets session state and returns connected false", async () => {
  const result = await whatsappWebService.disconnectSession("test-company-cleanup");
  assert.deepEqual(result, { connected: false });
});
