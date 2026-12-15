
const fs = require("fs");
const path = require("path");

const files = [
  "src/config/database.js",
  "src/models/User.js",
  "src/controllers/authController.js",
  "src/routes/authRoutes.js",
  "src/middleware/authMiddleware.js",
  "src/services/authService.js",
  "src/utils/helpers.js",
  "src/integrations/whatsapp.js",
  "src/app.js",
  "src/server.js"
];

files.forEach(file => {
  const fullPath = path.join(__dirname, file);

  fs.mkdirSync(path.dirname(fullPath), {
    recursive: true
  });

  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, "");
  }

  console.log("Created:", file);
});

console.log("\nWhatsApp Business Suite setup completed!");
