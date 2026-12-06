function normalizeSuperAdminBootstrapInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || email.length > 254 || Array.from(password).length < 12 || Buffer.byteLength(password, "utf8") > 72
      || input.termsAccepted !== true) {
    return null;
  }
  return { name, email, password };
}

module.exports = { normalizeSuperAdminBootstrapInput };
