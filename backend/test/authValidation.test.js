const test = require("node:test");
const assert = require("node:assert/strict");
const { teamMemberRole, validateAgent, validateLogin, validateRegistration } = require("../src/utils/authValidation");

const validRegistration = {
  name: "Riley Owner",
  companyName: "Riley Commerce",
  email: "RILEY@example.com",
  phone: "+1 (415) 555-0100",
  password: "A-strong-password-123",
};

test("registration normalizes email and always leaves role/company association to the server", () => {
  const parsed = validateRegistration({
    ...validRegistration,
    role: "SUPER_ADMIN",
    companyId: "attacker-controlled",
  });

  assert.equal(parsed.email, "riley@example.com");
  assert.equal(parsed.companyName, validRegistration.companyName);
  assert.equal(Object.hasOwn(parsed, "role"), false);
  assert.equal(Object.hasOwn(parsed, "companyId"), false);
});

test("registration rejects invalid company names and oversized bcrypt passwords", () => {
  assert.throws(
    () => validateRegistration({ ...validRegistration, companyName: " " }),
    { statusCode: 400 },
  );
  assert.throws(
    () => validateRegistration({ ...validRegistration, password: "a".repeat(73) }),
    { statusCode: 400 },
  );
});

test("login normalizes email and rejects missing credentials", () => {
  assert.deepEqual(
    validateLogin({ email: " RILEY@example.com ", password: "password" }),
    { email: "riley@example.com", password: "password" },
  );
  assert.throws(() => validateLogin({ email: "bad", password: "" }), { statusCode: 400 });
});

test("agent validation accepts only profile and credential fields, not tenant or role input", () => {
  const parsed = validateAgent({
    name: "Casey Agent",
    email: "CASEY@example.com",
    phone: "+1 415 555 0198",
    password: "A-strong-agent-password",
    companyId: "attacker-controlled",
    role: "SUPER_ADMIN",
  });

  test("company owner can create company admins and agents, while company admins can only create agents", () => {
    assert.equal(teamMemberRole("COMPANY_OWNER", undefined), "AGENT");
    assert.equal(teamMemberRole("COMPANY_OWNER", "COMPANY_ADMIN"), "COMPANY_ADMIN");
    assert.equal(teamMemberRole("COMPANY_ADMIN", "AGENT"), "AGENT");
    assert.throws(() => teamMemberRole("COMPANY_ADMIN", "COMPANY_ADMIN"), { statusCode: 403 });
    assert.throws(() => teamMemberRole("COMPANY_OWNER", "SUPER_ADMIN"), { statusCode: 403 });
    assert.throws(() => teamMemberRole("AGENT", "AGENT"), { statusCode: 403 });
  });

  assert.equal(parsed.email, "casey@example.com");
  assert.equal(Object.hasOwn(parsed, "companyId"), false);
  assert.equal(Object.hasOwn(parsed, "role"), false);
  assert.throws(
    () => validateAgent({
      name: "Casey Agent",
      email: "CASEY@example.com",
      phone: "+1 415 555 0198",
      password: "shortpass",
    }),
    { statusCode: 400 },
  );
});
