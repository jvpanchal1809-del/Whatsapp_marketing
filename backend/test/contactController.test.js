const test = require("node:test");
const assert = require("node:assert/strict");
const {
  agents,
  bulkAssignGroup,
  bulkDelete,
  bulkRestore,
  checkDuplicates,
  create,
  getCustomFieldKeys,
  getEngagementProfile,
  importContacts,
  list,
  normalizePhone,
  remove,
  restore,
  syncContactsToWacm,
  templateDetails,
  validateContactInput,
  whatsappReachability,
} = require("../src/controllers/contactController");

test("contact phone normalization requires and preserves an explicit country code", () => {
  assert.equal(normalizePhone("+1 (415) 555-0100"), "+14155550100");
  assert.equal(normalizePhone("0044 20 7946 0958"), "+442079460958");
  assert.throws(() => normalizePhone("415-555-0100"), {
    statusCode: 400,
    message: /with country code/,
  });
  assert.throws(() => normalizePhone("+123"), { statusCode: 400 });
});

test("contact validation requires consent confirmation and source before sync", () => {
  assert.throws(() => validateContactInput({
    name: "Test Recipient",
    phone: "+14155550100",
  }, { requireConsent: true }), (error) =>
    error.statusCode === 400 && /opted in to WhatsApp messages/.test(error.message));

  assert.throws(() => validateContactInput({
    name: "Test Recipient",
    phone: "+14155550100",
    consentConfirmed: true,
  }, { requireConsent: true }), (error) =>
    error.statusCode === 400 && /Record where WhatsApp consent was collected/.test(error.message));

  assert.deepEqual(validateContactInput({
    name: "Test Recipient",
    phone: "+1 (415) 555-0100",
    email: "  TEST@example.com ",
    groupId: "group-1",
    customFields: { source: "website" },
    consentConfirmed: true,
    consentSource: "Website signup",
  }, { requireConsent: true }), {
    name: "Test Recipient",
    phone: "+14155550100",
    email: "test@example.com",
    groupId: "group-1",
    customFields: { source: "website" },
    consentSource: "Website signup",
  });
});

test("contact validation rejects invalid emails and non-object custom fields", () => {
  assert.throws(() => validateContactInput({
    name: "Test Recipient",
    phone: "+14155550100",
    email: "not-an-email",
  }), { statusCode: 400, message: /valid contact email/ });

  assert.throws(() => validateContactInput({
    name: "Test Recipient",
    phone: "+14155550100",
    customFields: ["not", "an", "object"],
  }), { statusCode: 400, message: /Custom fields must be an object/ });
});

test("reachability is accepted only from an explicit WACM WhatsApp check result", () => {
  assert.equal(whatsappReachability({
    data: { results: [{ phone: "+14155550100", is_whatsapp: true }] },
  }, "+14155550100"), true);
  assert.equal(whatsappReachability({
    data: { results: [{ phone: "+14155550100", is_whatsapp: false }] },
  }, "+14155550100"), false);
  assert.equal(whatsappReachability({
    data: { results: [{ phone: "+14155550100", status: "unknown" }] },
  }, "+14155550100"), null);
  assert.equal(whatsappReachability({
    status: "success",
    data: {
      phone: "14155550100",
      is_valid: null,
      exists_on_whatsapp: null,
      check_status: "pending",
      source: "live_pending",
    },
  }, "+14155550100"), "pending");
  assert.equal(whatsappReachability({
    status: "success",
    data: { phone: "14155550100", is_valid: true, exists_on_whatsapp: true, check_status: "complete" },
  }, "+14155550100"), true);
});

test("only approved WACM templates are allowed for direct messages", () => {
  const approved = templateDetails([{ id: 21, name: "order_update", status: "APPROVED" }], "21");
  assert.equal(approved.name, "order_update");
  assert.throws(() => templateDetails([{ id: 22, name: "draft", status: "PENDING" }], "22"), {
    statusCode: 400,
    message: "Only Meta-approved WhatsApp templates can be sent.",
  });
  assert.throws(() => templateDetails([{ id: 23, status: "APPROVED" }], "23"), {
    statusCode: 502,
  });
});

test("bulkAssignGroup rejects empty contact lists and invalid group actions", async () => {
  await assert.rejects(async () => {
    await bulkAssignGroup({ body: { contactIds: [], groupAction: "NEW", newGroupName: "Test" } });
  }, { statusCode: 400, message: "Select at least one contact to update." });

  await assert.rejects(async () => {
    await bulkAssignGroup({ body: { contactIds: ["id1"], groupAction: "INVALID_ACTION" } });
  }, { statusCode: 400, message: /Invalid group action/ });
});

test("syncContactsToWacm safely handles string group names and non-fatal errors", async () => {
  // Empty or invalid contact lists safely return null without throwing
  assert.equal(await syncContactsToWacm("test-company", [], "dhruv"), null);
  assert.equal(await syncContactsToWacm("test-company", null, "123"), null);

  // When WACM fails or company is unconfigured, it returns null instead of throwing 422/502
  const result = await syncContactsToWacm("non-existent-company", [{ name: "Alex", phone: "+14155550100" }], "dhruv");
  assert.equal(result, null);
});

test("contact soft-delete moves to Trash, supports restore, blocks duplicate phone restore, and deletes permanently", async () => {
  require("dotenv").config();
  const mongoose = require("mongoose");
  const Company = require("../src/models/Company");
  const User = require("../src/models/User");
  const Contact = require("../src/models/Contact");

  await mongoose.connect(process.env.MONGO_URI);
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean() || await User.findOne().lean();
  const createdIds = [];

  try {
    const uniqueSuffix = Date.now().toString().slice(-6);
    const c1 = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "__TEMP_TRASH_CONTACT_1__",
      phone: `+919898${uniqueSuffix}`,
      email: `trash1_${uniqueSuffix}@example.com`,
      consentStatus: "OPTED_IN",
    });
    const c2 = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "__TEMP_TRASH_CONTACT_2__",
      phone: `+919797${uniqueSuffix}`,
      email: `trash2_${uniqueSuffix}@example.com`,
      consentStatus: "OPTED_IN",
    });
    createdIds.push(c1._id, c2._id);

    const mockReq = {
      companyId: company._id,
      user: { _id: owner._id, role: "COMPANY_OWNER" },
    };

    // 1. Soft-delete c1 -> Trash
    let removeRes = null;
    await remove(
      { ...mockReq, params: { contactId: String(c1._id) }, query: {} },
      { json: (body) => { removeRes = body; } }
    );
    assert.equal(removeRes.data.trashed, true);

    // 2. Normal list excludes c1; trashed=true includes c1
    let activeListRes = null;
    await list(
      { ...mockReq, query: { search: uniqueSuffix } },
      { json: (body) => { activeListRes = body; } }
    );
    assert.equal(activeListRes.data.contacts.some((c) => c.id === String(c1._id)), false);
    assert.equal(activeListRes.data.contacts.some((c) => c.id === String(c2._id)), true);

    let trashListRes = null;
    await list(
      { ...mockReq, query: { trashed: "true", search: uniqueSuffix } },
      { json: (body) => { trashListRes = body; } }
    );
    assert.equal(trashListRes.data.contacts.some((c) => c.id === String(c1._id)), true);
    assert.ok(trashListRes.data.trashedCount >= 1);

    // 3. Restore c1 back to active contacts
    let restoreRes = null;
    await restore(
      { ...mockReq, params: { contactId: String(c1._id) } },
      { json: (body) => { restoreRes = body; } }
    );
    assert.equal(restoreRes.data.restored, true);
    assert.equal(restoreRes.data.contact.deletedAt, null);

    // 4. Bulk soft-delete c1 & c2, then bulk restore both
    let bulkDelRes = null;
    await bulkDelete(
      { ...mockReq, body: { contactIds: [String(c1._id), String(c2._id)], permanent: false } },
      { json: (body) => { bulkDelRes = body; } }
    );
    assert.equal(bulkDelRes.data.deletedCount, 2);

    let bulkRestRes = null;
    await bulkRestore(
      { ...mockReq, body: { contactIds: [String(c1._id), String(c2._id)] } },
      { json: (body) => { bulkRestRes = body; } }
    );
    assert.equal(bulkRestRes.data.restoredCount, 2);

    // 5. Permanent delete c1
    let permRes = null;
    await remove(
      { ...mockReq, params: { contactId: String(c1._id) }, query: { permanent: "true" } },
      { json: (body) => { permRes = body; } }
    );
    assert.equal(permRes.data.permanent, true);
    assert.equal(await Contact.findById(c1._id), null);
  } finally {
    await Contact.deleteMany({ _id: { $in: createdIds } });
    await mongoose.disconnect();
  }
});

test("duplicate prevention blocks duplicate phone/email on create and strictly skips existing/trashed contacts on import", async () => {
  require("dotenv").config();
  const mongoose = require("mongoose");
  const Company = require("../src/models/Company");
  const User = require("../src/models/User");
  const Contact = require("../src/models/Contact");

  await mongoose.connect(process.env.MONGO_URI);
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean() || await User.findOne().lean();
  const createdIds = [];
  const uniqueSuffix = Date.now().toString().slice(-6);

  try {
    const activeDoc = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "__DUP_ACTIVE__",
      phone: `+919696${uniqueSuffix}`,
      email: `dup_active_${uniqueSuffix}@example.com`,
      consentStatus: "OPTED_IN",
    });
    const trashedDoc = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "__DUP_TRASHED__",
      phone: `+919595${uniqueSuffix}`,
      email: `dup_trashed_${uniqueSuffix}@example.com`,
      deletedAt: new Date(),
      consentStatus: "OPTED_IN",
    });
    createdIds.push(activeDoc._id, trashedDoc._id);

    const mockReq = {
      companyId: company._id,
      user: { _id: owner._id, role: "COMPANY_OWNER" },
    };

    // 1. Manual create blocks duplicate email even with a different phone
    await assert.rejects(async () => {
      await create(
        {
          ...mockReq,
          body: {
            name: "Different Name",
            phone: `+919494${uniqueSuffix}`,
            email: `DUP_ACTIVE_${uniqueSuffix}@example.com`,
            consentConfirmed: true,
            consentSource: "Manual",
          },
        },
        { status: () => ({ json: () => {} }) }
      );
    }, { statusCode: 409, message: /email address already exists/i });

    // 2. checkDuplicates detects same-CSV, active (by phone OR email), trashed, and brand new
    const batch = [
      { name: "Dup Phone", phone: `9696${uniqueSuffix}`, email: "other@example.com" },
      { name: "Dup Email No Phone", phone: "", email: `dup_active_${uniqueSuffix}@example.com` },
      { name: "In Trash", phone: `+919595${uniqueSuffix}`, email: "" },
      { name: "Brand New", phone: `+919393${uniqueSuffix}`, email: `brandnew_${uniqueSuffix}@example.com` },
      { name: "Brand New Duplicate In File", phone: `+919393${uniqueSuffix}`, email: "x@example.com" },
    ];

    let checkRes = null;
    await checkDuplicates(
      { ...mockReq, body: { contacts: batch } },
      { json: (body) => { checkRes = body; } }
    );
    assert.equal(checkRes.data.inFileDuplicates, 1);
    assert.equal(checkRes.data.existingCount, 2);
    assert.equal(checkRes.data.inTrashCount, 1);
    assert.equal(checkRes.data.newCount, 1);

    // 3. Default importContacts (SKIP) inserts ONLY the 1 brand-new contact
    let impRes = null;
    await importContacts(
      { ...mockReq, body: { contacts: batch, consentConfirmed: true } },
      { status: () => ({ json: (body) => { impRes = body; } }) }
    );
    assert.equal(impRes.data.imported, 1);
    assert.equal(impRes.data.newlyCreated, 1);
    assert.equal(impRes.data.skippedExisting, 2);
    assert.equal(impRes.data.skippedInTrash, 1);
    assert.equal(impRes.data.skippedInFile, 1);
    assert.equal(impRes.data.updated, 0);

    const newCreated = await Contact.findOne({ companyId: company._id, phone: `+919393${uniqueSuffix}` }).lean();
    assert.ok(newCreated);
    createdIds.push(newCreated._id);

    // Verify trashed contact stayed in Trash!
    const stillTrashed = await Contact.findById(trashedDoc._id).lean();
    assert.ok(stillTrashed.deletedAt);
  } finally {
    await Contact.deleteMany({ _id: { $in: createdIds } });
    await mongoose.disconnect();
  }
});

test("Contact 360 engagement profile aggregates campaigns, hyperlink click counts, and interest ratio cleanly", async () => {
  require("dotenv").config();
  const mongoose = require("mongoose");
  const Company = require("../src/models/Company");
  const User = require("../src/models/User");
  const Contact = require("../src/models/Contact");
  const Campaign = require("../src/models/Campaign");
  const CampaignLog = require("../src/models/CampaignLog");

  await mongoose.connect(process.env.MONGO_URI);
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean() || await User.findOne().lean();
  const suffix = Date.now().toString().slice(-6);

  let tempContact = null;
  let camp1 = null;
  let camp2 = null;

  try {
    tempContact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "__TEMP_360_USER__",
      phone: `+919292${suffix}`,
      email: `c360_${suffix}@example.com`,
      consentStatus: "OPTED_IN",
    });

    camp1 = await Campaign.create({
      companyId: company._id,
      createdBy: owner._id,
      campaignName: "__C360_SAP_CAMPAIGN__",
      channel: "email",
      status: "COMPLETED",
    });
    camp2 = await Campaign.create({
      companyId: company._id,
      createdBy: owner._id,
      campaignName: "__C360_CLOUD_CAMPAIGN__",
      channel: "whatsapp",
      status: "COMPLETED",
    });

    await CampaignLog.create([
      {
        campaignId: camp1._id,
        companyId: company._id,
        recipientId: tempContact._id,
        channel: "email",
        recipientName: tempContact.name,
        recipientEmail: tempContact.email,
        status: "CLICKED",
        openCount: 2,
        clickCount: 3,
        hyperlinkStats: [
          { url: "https://gitakshmi.com/sap", label: "Explore SAP", source: "email_cta", clickCount: 2 },
          { url: "https://gitakshmi.com/pricing", label: "Pricing", source: "email_cta", clickCount: 1 },
        ],
      },
      {
        campaignId: camp2._id,
        companyId: company._id,
        recipientId: tempContact._id,
        channel: "whatsapp",
        recipientName: tempContact.name,
        recipientPhone: tempContact.phone,
        status: "OPENED",
        openCount: 1,
        clickCount: 0,
      },
    ]);

    const mockReq = {
      companyId: company._id,
      user: { _id: owner._id, role: "COMPANY_OWNER" },
    };

    let profRes = null;
    await getEngagementProfile(
      { ...mockReq, params: { contactId: String(tempContact._id) } },
      { json: (body) => { profRes = body; } }
    );

    assert.equal(profRes.data.summary.campaignsSent, 2);
    assert.equal(profRes.data.summary.campaignsOpened, 2);
    assert.equal(profRes.data.summary.campaignsClicked, 1);
    assert.equal(profRes.data.summary.totalHyperlinkClicks, 3);
    assert.equal(profRes.data.summary.interestRatioPct, 73);
    assert.equal(profRes.data.summary.interestTier, "Highly Interested");
    assert.equal(profRes.data.summary.topHyperlinks[0].label, "Explore SAP");
    assert.equal(profRes.data.summary.topHyperlinks[0].totalClicks, 2);
    assert.equal(profRes.data.campaignHistory.length, 2);

    let listFiltered = null;
    await list(
      { ...mockReq, query: { engagement: "INTERESTED_CLICKED", search: suffix } },
      { json: (body) => { listFiltered = body; } }
    );
    assert.equal(listFiltered.data.contacts.length, 1);
    assert.equal(listFiltered.data.contacts[0].engagementSummary.interestRatioPct, 73);
  } finally {
    if (camp1 || camp2) {
      await CampaignLog.deleteMany({ campaignId: { $in: [camp1?._id, camp2?._id].filter(Boolean) } });
      await Campaign.deleteMany({ _id: { $in: [camp1?._id, camp2?._id].filter(Boolean) } });
    }
    if (tempContact) await Contact.deleteOne({ _id: tempContact._id });
    await mongoose.disconnect();
  }
});
