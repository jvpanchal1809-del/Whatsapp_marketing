const express = require("express");
const widgetController = require("../controllers/widgetController");

const router = express.Router();

// Publicly accessible endpoints for the external chatbot widget & email tracking clicks
router.get("/config", widgetController.getWidgetConfig);
router.post("/validate-group", widgetController.validateWidgetGroup);
router.post("/track-action", widgetController.trackWidgetAction);
router.post("/chat-lead", widgetController.submitChatLead);

module.exports = router;
