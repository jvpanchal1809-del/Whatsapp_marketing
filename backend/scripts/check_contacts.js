const mongoose = require("mongoose");
require("dotenv").config({ path: "./.env" });

async function check() {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp");
  const Contact = require("../src/models/Contact");
  const contacts = await Contact.find({ deletedAt: null }).lean();
  console.log("CONTACTS_COUNT:", contacts.length);
  console.log("CONTACTS:", JSON.stringify(contacts.map(c => ({ id: c._id, name: c.name, phone: c.phone, email: c.email, consent: c.consentStatus, groups: c.groups }))));
  await mongoose.disconnect();
}
check().catch(console.error);
