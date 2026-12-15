const express = require("express");
const multer = require("multer");
const path = require("path");
const contactController = require("../controllers/contactController");
const segmentationController = require("../controllers/segmentationController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const xlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (ext === ".xlsx") cb(null, true);
    else cb(new Error("Only Excel (.xlsx) files are allowed."), false);
  },
});

const batchUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (ext === ".xlsx" || ext === ".csv") cb(null, true);
    else cb(new Error("Only Excel (.xlsx) and CSV (.csv) files are allowed."), false);
  },
});

const router = express.Router();

router.use(authenticate, requireCompany, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "AGENT"));
router.get("/", contactController.list);
router.post("/", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.create);
router.post("/import", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.importContacts);
router.post("/import-xlsx/inspect", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), xlsxUpload.single("file"), contactController.inspectXlsx);
router.post("/import-xlsx", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), xlsxUpload.single("file"), contactController.importXlsx);
router.post("/import-xlsx-batch", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), batchUpload.array("files", 10), contactController.importXlsxBatch);
router.get("/import-history", contactController.listImportHistory);
router.get("/import-history/:jobId/errors.csv", contactController.downloadImportErrorCsv);
router.post("/check-duplicates", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.checkDuplicates);
router.post("/bulk-group", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.bulkAssignGroup);
router.post("/bulk-attach-campaigns", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.bulkAttachCampaigns);
router.post("/bulk-delete", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.bulkDelete);
router.post("/bulk-restore", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.bulkRestore);
router.post("/bulk-tag", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.bulkTagContacts);
router.post("/merge", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.mergeContacts);
router.get("/segments", segmentationController.listSegments);
router.post("/segments", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.createSegment);
router.post("/segments/preview", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.previewSegment);
router.delete("/segments/:segmentId", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.deleteSegment);
router.get("/suppression", authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.listSuppression);
router.post("/suppression", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.addSuppression);
router.delete("/suppression/:id", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), segmentationController.deleteSuppression);
router.get("/custom-field-keys", contactController.getCustomFieldKeys);
router.post("/custom-fields", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.createCustomField);
router.delete("/custom-fields/:key", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.deleteCustomField);
router.get("/agents", authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.agents);
router.get("/groups", contactController.groups);
router.post("/groups", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.createGroup);
router.delete("/groups/:name", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.deleteGroup);
router.get("/tags", contactController.tags);
router.post("/tags", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.createTag);
router.get("/group-campaigns", contactController.listGroupCampaigns);
router.post("/seed-demo", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.seedDemoContacts);
router.get("/templates", contactController.templates);
router.get("/:contactId/engagement", contactController.getEngagementProfile);
router.get("/:contactId/timeline", contactController.getContactTimeline);
router.post("/:contactId/attach-campaigns", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.attachCampaigns);
router.post("/:contactId/notes", verifyClientOrigin, contactController.addContactNote);
router.get("/:contactId/messages", contactController.messages);
router.post("/:contactId/messages/templates", verifyClientOrigin, contactController.sendTemplate);
router.post("/:contactId/verify", verifyClientOrigin, contactController.verify);
router.put("/:contactId/restore", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.restore);
router.put("/:contactId", verifyClientOrigin, contactController.update);
router.put("/:contactId/assignment", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.assign);
router.delete("/:contactId", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), contactController.remove);

module.exports = router;
