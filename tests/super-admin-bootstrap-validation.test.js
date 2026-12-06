const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeSuperAdminBootstrapInput } = require("../super-admin-bootstrap-validation");

test("normalizes the first Super Admin signup before verification", () => {
  assert.deepEqual(normalizeSuperAdminBootstrapInput({
    name: "  First Admin ",
    email: " ADMIN@EXAMPLE.COM ",
    password: "long-enough-password",
    termsAccepted: true,
  }), {
    name: "First Admin",
    email: "admin@example.com",
    password: "long-enough-password",
  });
});

test("rejects invalid names, emails, passwords, and missing consent", () => {
  const valid = {
    name: "First Admin",
    email: "admin@example.com",
    password: "long-enough-password",
    termsAccepted: true,
  };
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, password: "short" }), null);
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, password: "😀".repeat(11) }), null);
  assert.notEqual(normalizeSuperAdminBootstrapInput({ ...valid, password: "😀".repeat(12) }), null);
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, password: "😀".repeat(19) }), null);
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, email: "invalid" }), null);
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, termsAccepted: false }), null);
  assert.equal(normalizeSuperAdminBootstrapInput({ ...valid, name: "x".repeat(101) }), null);
});
