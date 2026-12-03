const crypto = require("node:crypto");

const checkoutUrl = "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/";
const requestHashFields = [
  "pp_Amount",
  "pp_BankID",
  "pp_BillReference",
  "pp_Description",
  "pp_IsRegisteredCustomer",
  "pp_Language",
  "pp_MerchantID",
  "pp_Password",
  "pp_ProductID",
  "pp_ReturnURL",
  "pp_TxnCurrency",
  "pp_TxnDateTime",
  "pp_TxnExpiryDateTime",
  "pp_TxnRefNo",
  "pp_TxnType",
  "pp_Version",
  "ppmpf_1",
  "ppmpf_2",
  "ppmpf_3",
  "ppmpf_4",
  "ppmpf_5",
];

function formatJazzCashDateTime(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
}

function hashFields(fields, keys, integritySalt) {
  const values = keys
    .map((key) => fields[key])
    .filter((value) => value !== undefined && value !== null && String(value) !== "")
    .map(String);
  return crypto
    .createHmac("sha256", integritySalt)
    .update([integritySalt, ...values].join("&"), "utf8")
    .digest("hex")
    .toUpperCase();
}

function safeHashEquals(expected, received) {
  if (typeof received !== "string" || !/^[0-9a-f]{64}$/i.test(received)) return false;
  const expectedBuffer = Buffer.from(expected.toUpperCase(), "hex");
  const receivedBuffer = Buffer.from(received.toUpperCase(), "hex");
  return expectedBuffer.length === receivedBuffer.length
    && crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

function createJazzCashCheckout({ merchantId, password, integritySalt, returnUrl, amountPaisa, invoiceRef, txnRef, now = new Date() }) {
  const dateTime = formatJazzCashDateTime(now);
  const expiryDateTime = formatJazzCashDateTime(new Date(now.getTime() + 60 * 60 * 1000));
  const fields = {
    pp_Version: "2.0",
    pp_TxnType: "",
    pp_Language: "EN",
    pp_MerchantID: merchantId,
    pp_SubMerchantID: "",
    pp_Password: password,
    pp_BankID: "",
    pp_ProductID: "",
    pp_TxnRefNo: txnRef,
    pp_Amount: String(amountPaisa),
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: dateTime,
    pp_BillReference: invoiceRef,
    pp_Description: "EduPilot monthly plan",
    pp_IsRegisteredCustomer: "No",
    pp_TxnExpiryDateTime: expiryDateTime,
    pp_ReturnURL: returnUrl,
    ppmpf_1: "",
    ppmpf_2: "",
    ppmpf_3: "",
    ppmpf_4: "",
    ppmpf_5: "",
  };
  fields.pp_SecureHash = hashFields(fields, requestHashFields, integritySalt);
  return { url: checkoutUrl, fields };
}

function verifyJazzCashCallback(fields, integritySalt) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return false;
  const received = fields.pp_SecureHash;
  const signedFields = Object.keys(fields)
    .filter((key) => key.startsWith("pp_") || key.startsWith("ppmpf_"))
    .filter((key) => key !== "pp_SecureHash")
    .sort();
  if (!signedFields.includes("pp_ResponseCode") || !signedFields.includes("pp_TxnRefNo")) return false;
  return safeHashEquals(hashFields(fields, signedFields, integritySalt), received);
}

function generateJazzCashTransactionRef(now = new Date()) {
  return `T${formatJazzCashDateTime(now)}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

module.exports = {
  createJazzCashCheckout,
  generateJazzCashTransactionRef,
  verifyJazzCashCallback,
};
