const { isPlannerDate } = require("./planner-validation");

function normalizeHomeFamilyDetails(kind, input) {
  const schemas = {
    profile: {
      strings: { ageBand: 30, grade: 60, curriculum: 120, learningPreference: 120, note: 2000 },
      required: ["grade", "curriculum"],
    },
    academic_plan: {
      strings: {
        academicYear: 20,
        semester: 80,
        curriculum: 120,
        board: 120,
        schoolName: 120,
        grade: 60,
        subjects: 3000,
        books: 3000,
        syllabusUrl: 500,
        sourceLabel: 160,
        promotionTarget: 80,
        annualGoal: 2000,
        chapter: 180,
        objectives: 2000,
      },
      numbers: { weeklyHours: [1, 60] },
      required: ["academicYear", "semester", "curriculum", "grade", "subjects", "annualGoal"],
    },
    material: {
      strings: { format: 80, subject: 120, grade: 60, chapter: 180, source: 1000, note: 2000 },
      required: ["format", "subject", "grade", "chapter"],
    },
    reward: {
      strings: { milestone: 160, rewardType: 100, note: 1000 },
      required: ["milestone", "rewardType"],
    },
    library: {
      strings: { format: 80, subject: 120, grade: 60, source: 1000, note: 2000 },
      required: ["format", "subject", "grade"],
    },
    portfolio_activity: {
      strings: { area: 120, reflection: 2000, activityDate: 10 },
      numbers: { minutes: [1, 600] },
      required: ["area"],
    },
    tutor_request: {
      strings: { subject: 120, supportDetails: 2000, preferredTimes: 300, preferredMode: 80 },
      required: ["subject", "supportDetails"],
    },
    competition_entry: {
      strings: { competition: 120, category: 80, ageGroup: 80, accessibility: 100, guardianParticipation: 100, note: 1000 },
      required: ["competition", "category", "ageGroup"],
    },
    experiential_project: {
      strings: { category: 80, goal: 500, skills: 300, rubric: 160, reflection: 2000 },
      required: ["category", "goal", "skills"],
    },
  };
  const schema = schemas[kind];
  if (!schema || !input || typeof input !== "object" || Array.isArray(input)) return null;
  const keys = new Set([...Object.keys(schema.strings), ...Object.keys(schema.numbers || {})]);
  if (Object.keys(input).some((key) => !keys.has(key))) return null;
  const normalized = {};
  for (const [key, limit] of Object.entries(schema.strings)) {
    if (input[key] === undefined || input[key] === null || input[key] === "") {
      if (schema.required.includes(key)) return null;
      continue;
    }
    if (typeof input[key] !== "string" || input[key].trim().length > limit) return null;
    normalized[key] = input[key].trim();
  }
  for (const [key, [minimum, maximum]] of Object.entries(schema.numbers || {})) {
    if (input[key] === undefined || input[key] === null || input[key] === "") continue;
    const number = Number(input[key]);
    if (!Number.isInteger(number) || number < minimum || number > maximum) return null;
    normalized[key] = number;
  }
  if (schema.required.some((key) => !normalized[key])) return null;
  if (kind === "portfolio_activity" && normalized.activityDate && !isPlannerDate(normalized.activityDate)) return null;
  if (kind === "academic_plan" && normalized.syllabusUrl) {
    try {
      if (new URL(normalized.syllabusUrl).protocol !== "https:") return null;
    } catch {
      return null;
    }
  }
  return normalized;
}

module.exports = { normalizeHomeFamilyDetails };
