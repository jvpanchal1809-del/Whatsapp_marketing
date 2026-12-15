const test = require("node:test");
const assert = require("node:assert/strict");
const { createCompany } = require("../src/controllers/platformController");

test("createCompany rejects invalid inputs", async () => {
  // Invalid company name
  await assert.rejects(
    () => createCompany({ body: { companyName: "", ownerName: "Test", email: "test@example.com", phone: "+1234567890", password: "password123" } }, {}),
    { message: "Company name must be between 2 and 120 characters." }
  );

  // Invalid owner name
  await assert.rejects(
    () => createCompany({ body: { companyName: "Acme", ownerName: "A", email: "test@example.com", phone: "+1234567890", password: "password123" } }, {}),
    { message: "Owner name must be between 2 and 120 characters." }
  );

  // Invalid email
  await assert.rejects(
    () => createCompany({ body: { companyName: "Acme", ownerName: "John", email: "not-an-email", phone: "+1234567890", password: "password123" } }, {}),
    { message: "A valid email address is required." }
  );

  // Invalid phone
  await assert.rejects(
    () => createCompany({ body: { companyName: "Acme", ownerName: "John", email: "john@example.com", phone: "123", password: "password123" } }, {}),
    { message: "A valid phone number is required." }
  );

  // Short password
  await assert.rejects(
    () => createCompany({ body: { companyName: "Acme", ownerName: "John", email: "john@example.com", phone: "+1234567890", password: "123" } }, {}),
    { message: "Password must be at least 6 characters and no more than 72 bytes." }
  );
});
