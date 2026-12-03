const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeAdminApplicationInput } = require("../admin-application-validation");

test("admin application details are normalized before account creation", () => {
  assert.deepEqual(normalizeAdminApplicationInput({
    name: "  School Admin ",
    email: " ADMIN@EXAMPLE.COM ",
    password: "long-enough-password",
    organizationName: "  Example School  ",
    termsAccepted: true,
  }), {
    name: "School Admin",
    email: "admin@example.com",
    password: "long-enough-password",
    organizationName: "Example School",
  });
});

test("admin application rejects short passwords and missing consent or organization", () => {
  const valid = {
    name: "School Admin",
    email: "admin@example.com",
    password: "long-enough-password",
    organizationName: "Example School",
    termsAccepted: true,
  };
  assert.equal(normalizeAdminApplicationInput({ ...valid, password: "short" }), null);
  assert.equal(normalizeAdminApplicationInput({ ...valid, password: "😀".repeat(11) }), null);
  assert.notEqual(normalizeAdminApplicationInput({ ...valid, password: "😀".repeat(12) }), null);
  assert.equal(normalizeAdminApplicationInput({ ...valid, password: "😀".repeat(19) }), null);
  assert.equal(normalizeAdminApplicationInput({ ...valid, termsAccepted: false }), null);
  assert.equal(normalizeAdminApplicationInput({ ...valid, organizationName: " " }), null);
  assert.equal(normalizeAdminApplicationInput({ ...valid, password: "x".repeat(73) }), null);
});
