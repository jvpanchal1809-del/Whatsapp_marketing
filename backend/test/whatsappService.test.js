const test = require("node:test");
const assert = require("node:assert/strict");
const Company = require("../src/models/Company");
const { requireCampaignInput, requireSendInput } = require("../src/controllers/whatsappController");
const {
  collectionFrom,
  decryptToken,
  encryptToken,
  normalizeCampaign,
  previewAudience,
  providerCompanyId,
  requestWacm,
  saveConnection,
  tokenFingerprint,
} = require("../src/services/whatsappService");

test("WACM tokens are encrypted and can be decrypted with the configured key", () => {
  const originalKey = process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const encrypted = encryptToken("wacm-secret-token");
    assert.notEqual(encrypted, "wacm-secret-token");
    assert.equal(decryptToken(encrypted), "wacm-secret-token");
  } finally {
    if (originalKey === undefined) delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = originalKey;
  }
});

test("WACM token encryption rejects a missing or invalid encryption key", () => {
  const originalKey = process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  try {
    assert.throws(() => encryptToken("wacm-secret-token"), {
      statusCode: 503,
      expose: true,
      message: /backend\/.env \(not backend\/\.env\.example\)/,
    });
    process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = "generate-a-32-byte-base64-or-64-character-hex-key";
    assert.throws(() => encryptToken("wacm-secret-token"), { statusCode: 503 });
  } finally {
    if (originalKey !== undefined) process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = originalKey;
    else delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  }
});

test("WACM collection parsing supports nested response envelopes", () => {
  assert.deepEqual(collectionFrom({ data: { templates: [{ id: 1 }] } }, ["templates", "items"]), [{ id: 1 }]);
  assert.deepEqual(collectionFrom({ data: [{ id: 2 }] }, ["templates", "items"]), [{ id: 2 }]);
});

test("WACM company ID parser accepts documented and nested profile shapes", () => {
  assert.equal(providerCompanyId({ data: { company_id: 7 } }), "7");
  assert.equal(providerCompanyId({ data: { company: { id: 8 } } }), "8");
  assert.equal(providerCompanyId({ data: { id: 9, email: "owner@example.com" } }), null);
});

test("WACM connection can be saved when /me omits company ID and blocks reuse of the same API token", async () => {
  const originalKey = process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  const originalBaseUrl = process.env.WACM_API_BASE_URL;
  const originalFindById = Company.findById;
  const originalExists = Company.exists;
  const originalFetch = global.fetch;
  process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 4).toString("base64");
  process.env.WACM_API_BASE_URL = "https://app.wacm.in/api/v1";
  const fakeCompany = {
    _id: "company-1",
    saveCount: 0,
    async save() { this.saveCount += 1; },
  };
  let duplicateConnection = false;
  Company.findById = () => ({ select: async () => fakeCompany });
  Company.exists = async (query) => {
    assert.ok(query.$or.some((condition) => condition["whatsappIntegration.wacmTokenFingerprint"]));
    return duplicateConnection ? { _id: "another-company" } : null;
  };
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      status: "success",
      data: { id: 11, name: "WACM user", email: "owner@example.com" },
    }),
  });
  try {
    const token = "valid-demo-wacm-api-token";
    const result = await saveConnection("company-1", token);
    assert.equal(result.connected, true);
    assert.equal(fakeCompany.whatsappIntegration.wacmCompanyId, undefined);
    assert.equal(fakeCompany.whatsappIntegration.wacmTokenFingerprint, tokenFingerprint(token));
    assert.equal(decryptToken(fakeCompany.whatsappIntegration.wacmTokenEncrypted), token);
    assert.equal(fakeCompany.saveCount, 1);

    duplicateConnection = true;
    await assert.rejects(() => saveConnection("company-2", token), { statusCode: 409, expose: true });
    assert.equal(fakeCompany.saveCount, 1);
  } finally {
    Company.findById = originalFindById;
    Company.exists = originalExists;
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = originalKey;
    if (originalBaseUrl === undefined) delete process.env.WACM_API_BASE_URL;
    else process.env.WACM_API_BASE_URL = originalBaseUrl;
  }
});

test("group audience preview falls back to documented group preflight on provider 404", async () => {
  const originalKey = process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  const originalBaseUrl = process.env.WACM_API_BASE_URL;
  const originalFindById = Company.findById;
  const originalFetch = global.fetch;
  process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString("base64");
  process.env.WACM_API_BASE_URL = "https://app.wacm.in/api/v1";
  const company = {
    whatsappIntegration: {
      wacmTokenEncrypted: encryptToken("wacm-api-token-for-test"),
    },
  };
  Company.findById = () => ({ select: async () => company });
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    if (requests.length === 1) {
      return { ok: false, status: 404, text: async () => '{"message":"route missing"}' };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        status: "success",
        data: { eligible_count: 1, opted_out_count: 1, invalid_phone_count: 0 },
      }),
    };
  };
  try {
    const result = await previewAudience("company-1", {
      name: "Test",
      template_id: "template-1",
      audience_type: "group",
      group_id: "1195",
      send_now: 1,
      prevent_template_duplicates: true,
    });
    assert.equal(result.source, "group-preflight");
    assert.equal(requests[0].url, "https://app.wacm.in/api/v1/campaigns/audience-preview");
    assert.equal(requests[1].url, "https://app.wacm.in/api/v1/groups/1195/preflight");
    assert.equal(requests[1].options.method, "GET");
  } finally {
    Company.findById = originalFindById;
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = originalKey;
    if (originalBaseUrl === undefined) delete process.env.WACM_API_BASE_URL;
    else process.env.WACM_API_BASE_URL = originalBaseUrl;
  }
});

test("group audience preview explains when both documented WACM preview endpoints return 404", async () => {
  const originalKey = process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
  const originalBaseUrl = process.env.WACM_API_BASE_URL;
  const originalFindById = Company.findById;
  const originalFetch = global.fetch;
  process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 6).toString("base64");
  process.env.WACM_API_BASE_URL = "https://app.wacm.in/api/v1";
  Company.findById = () => ({
    select: async () => ({
      whatsappIntegration: {
        wacmTokenEncrypted: encryptToken("wacm-api-token-for-test"),
      },
    }),
  });
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    return { ok: false, status: 404, text: async () => '{"message":"not found"}' };
  };
  try {
    await assert.rejects(
      () => previewAudience("company-1", {
        name: "Test",
        template_id: "template-1",
        audience_type: "group",
        group_id: "1195",
        send_now: 1,
      }),
      {
        statusCode: 502,
        providerStatus: 404,
        message: /both audience preview and group preflight/,
      },
    );
    assert.equal(requestCount, 2);
  } finally {
    Company.findById = originalFindById;
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.WACM_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.WACM_CREDENTIAL_ENCRYPTION_KEY = originalKey;
    if (originalBaseUrl === undefined) delete process.env.WACM_API_BASE_URL;
    else process.env.WACM_API_BASE_URL = originalBaseUrl;
  }
});

test("WACM campaign mapping preserves IDs, metrics, and API channel", () => {
  assert.deepEqual(
    normalizeCampaign({
      campaign_id: 42,
      campaign_name: "Order alerts",
      type: "api",
      status: "processing",
      sent_count: "12",
      delivered_count: 10,
    }, "WhatsApp"),
    {
      id: "42",
      name: "Order alerts",
      audience: "WhatsApp contacts",
      sent: "",
      reached: 12,
      delivered: 10,
      readCount: 0,
      failed: 0,
      status: "Sending",
      channel: "API",
      template: "",
    },
  );
});

test("WACM requests keep the token server-side and forward idempotency keys", async () => {
  const originalFetch = global.fetch;
  const originalBaseUrl = process.env.WACM_API_BASE_URL;
  const originalAuthScheme = process.env.WACM_AUTH_SCHEME;
  let request;
  process.env.WACM_API_BASE_URL = "https://app.wacm.in/api/v1";
  process.env.WACM_AUTH_SCHEME = "Bearer";
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200, text: async () => JSON.stringify({ status: "success" }) };
  };
  try {
    await requestWacm("company-token", "campaigns", {
      method: "POST",
      body: { name: "Spring offer" },
      idempotencyKey: "campaign-request-123",
    });
    assert.equal(request.url, "https://app.wacm.in/api/v1/campaigns");
    assert.equal(request.options.headers.Authorization, "Bearer company-token");
    assert.equal(request.options.headers["Idempotency-Key"], "campaign-request-123");
    assert.deepEqual(JSON.parse(request.options.body), { name: "Spring offer" });
  } finally {
    global.fetch = originalFetch;
    if (originalBaseUrl === undefined) delete process.env.WACM_API_BASE_URL;
    else process.env.WACM_API_BASE_URL = originalBaseUrl;
    if (originalAuthScheme === undefined) delete process.env.WACM_AUTH_SCHEME;
    else process.env.WACM_AUTH_SCHEME = originalAuthScheme;
  }
});

test("WACM authentication errors are returned as actionable messages without provider response details", async () => {
  const originalFetch = global.fetch;
  const originalBaseUrl = process.env.WACM_API_BASE_URL;
  global.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ message: "provider detail that should not be exposed" }),
  });
  process.env.WACM_API_BASE_URL = "https://app.wacm.in/api/v1";
  try {
    await assert.rejects(() => requestWacm("invalid-token", "me"), {
      statusCode: 502,
      expose: true,
      message: "WACM rejected the API credential. Reconnect and verify the token.",
    });
  } finally {
    global.fetch = originalFetch;
    if (originalBaseUrl === undefined) delete process.env.WACM_API_BASE_URL;
    else process.env.WACM_API_BASE_URL = originalBaseUrl;
  }
});

test("campaign payload validation scopes supported audiences and excludes caller tenant IDs", () => {
  const parsed = requireCampaignInput({
    name: "Spring offer",
    template_id: 14,
    audience_type: "group",
    group_id: "group-1",
    company_id: "untrusted-company",
    send_now: 1,
  });
  assert.deepEqual(parsed, {
    name: "Spring offer",
    template_id: "14",
    audience_type: "group",
    group_id: "group-1",
    send_now: 1,
    prevent_template_duplicates: false,
  });
  assert.throws(() => requireCampaignInput({
    name: "Spring offer",
    template_id: "template-1",
    audience_type: "group",
  }), { statusCode: 400 });
});

test("eligible audience count parser never treats total group size as eligible", () => {
  const { eligibleRecipientCount } = require("../src/controllers/whatsappController");
  assert.equal(eligibleRecipientCount({ total_contacts: 4, opted_out_count: 1 }), null);
  assert.equal(eligibleRecipientCount({ data: { eligible_count: "2" } }), 2);
  assert.equal(eligibleRecipientCount({ data: { ready_to_send: 0 } }), 0);
});

test("API campaign trigger requires a valid recipient and campaign ID", () => {
  assert.deepEqual(
    requireSendInput({ phone: "+1 415 555 0189", campaign_id: 42, data: { order_id: "A-1" } }),
    { phone: "+14155550189", campaign_id: "42", data: { order_id: "A-1" } },
  );
  assert.throws(
    () => requireSendInput({ phone: "12", campaign_id: "api-campaign" }),
    { statusCode: 400 },
  );
});
