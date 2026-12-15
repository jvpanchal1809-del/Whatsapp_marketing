const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../src/models/User");
const { normalizeEmail } = require("../src/utils/helpers");

async function provisionSuperAdmin() {
  const email = normalizeEmail(process.env.SUPER_ADMIN_EMAIL || "admin@gitakshmi.com");
  const password = process.env.SUPER_ADMIN_PASSWORD || "admin123";
  const name = (process.env.SUPER_ADMIN_NAME || "Product Super Admin").trim();
  const phone = (process.env.SUPER_ADMIN_PHONE || "+10000000000").trim();

  if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("SUPER_ADMIN_PASSWORD must be at least 6 characters and no more than 72 bytes.");
  }

  await mongoose.connect(process.env.MONGO_URI);
  const email = normalizeEmail(SUPER_ADMIN_EMAIL);
  const existingUser = await User.findOne({ email });

  if (existingUser) {
    existingUser.name = SUPER_ADMIN_NAME.trim();
    existingUser.phone = SUPER_ADMIN_PHONE.trim();
    existingUser.passwordHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 12);
    existingUser.role = "SUPER_ADMIN";
    existingUser.status = "ACTIVE";
    await existingUser.save();
    console.log(`✅ Super Admin password updated to match backend/.env for ${email}.`);
    return;
  }

  await User.create({
    name: SUPER_ADMIN_NAME.trim(),
    email,
    phone: SUPER_ADMIN_PHONE.trim(),
    passwordHash: await bcrypt.hash(SUPER_ADMIN_PASSWORD, 12),
    role: "SUPER_ADMIN",
    companyId: null,
  });
  console.log(`✅ Super Admin successfully provisioned for ${email}.`);
}

provisionSuperAdmin()
  .catch((error) => {
    console.error(`Super Admin provisioning failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
