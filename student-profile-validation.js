function normalizeDateOfBirth(value, today = new Date()) {
  const dateOfBirth = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
  const [year, month, day] = dateOfBirth.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const currentDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (date > currentDate) return null;
  return dateOfBirth;
}

function calculateAge(dateOfBirth, today = new Date()) {
  const normalizedDate = normalizeDateOfBirth(dateOfBirth, today);
  if (!normalizedDate) return null;
  const [year, month, day] = normalizedDate.split("-").map(Number);
  let age = today.getUTCFullYear() - year;
  if (today.getUTCMonth() + 1 < month || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)) age -= 1;
  return age;
}

function normalizeStudentProfile(input = {}) {
  const dateOfBirth = normalizeDateOfBirth(input.dateOfBirth);
  const board = String(input.board || "").trim();
  const curriculum = String(input.curriculum || "").trim();
  const grade = String(input.grade || "").trim();
  const academicYear = String(input.academicYear || "").trim();
  const subjects = [...new Set(String(input.subjects || "")
    .split(/[,\n]/)
    .map((subject) => subject.trim())
    .filter(Boolean))];
  const leaderboardDisplayName = String(input.leaderboardDisplayName || "").trim();
  const leaderboardOptIn = input.leaderboardOptIn === "true";
  if (!dateOfBirth || !board || board.length > 120 || !curriculum || curriculum.length > 120
      || !grade || grade.length > 40 || academicYear.length > 20 || subjects.length < 1
      || subjects.length > 20 || subjects.some((subject) => subject.length > 80)
      || (leaderboardOptIn && (leaderboardDisplayName.length < 2 || leaderboardDisplayName.length > 40))
      || leaderboardDisplayName.length > 40) {
    return null;
  }
  return {
    dateOfBirth,
    academicProfile: {
      board,
      curriculum,
      grade,
      academicYear,
      subjects,
      source: "parent-provided-unverified",
    },
    leaderboardDisplayName,
    leaderboardOptIn,
  };
}

module.exports = { calculateAge, normalizeDateOfBirth, normalizeStudentProfile };
