const mongoose = require("mongoose");
require("dotenv").config({ path: "./.env" });

async function checkAll() {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp");
  const Contact = require("../src/models/Contact");
  const Lead = require("../src/models/Lead");
  const User = require("../src/models/User");
  const Company = require("../src/models/Company");

  const contacts = await Contact.find({}).lean();
  const leads = await Lead.find({}).lean();
  const users = await User.find({}).lean();
  const companies = await Company.find({}).lean();

  console.log("ALL_CONTACTS:", contacts.length, JSON.stringify(contacts));
  console.log("ALL_LEADS:", leads.length, JSON.stringify(leads));
  console.log("ALL_COMPANIES:", companies.map(c => ({ id: c._id, name: c.name })));
  console.log("ALL_USERS:", users.map(u => ({ id: u._id, email: u.email, companyId: u.companyId })));
  await mongoose.disconnect();
}
checkAll().catch(console.error);
