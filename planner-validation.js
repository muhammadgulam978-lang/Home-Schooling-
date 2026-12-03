function isPlannerDate(value, optional = false) {
  if (optional && (value === "" || value == null)) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value.slice(0, 4) === "0000") return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isPlannerDateTime(value) {
  if (typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !isPlannerDate(value.slice(0, 10))) return false;
  return !Number.isNaN(new Date(value).getTime());
}

module.exports = { isPlannerDate, isPlannerDateTime };
