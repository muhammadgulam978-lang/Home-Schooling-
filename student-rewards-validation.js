"use strict";

const studentRewardRuleDefaults = Object.freeze({
  lesson: { xp: 10, coins: 2 },
  practiceSet: { xp: 15, coins: 5 },
  studyActivity: { xp: 10, coins: 2 },
  dailyChallenge: { xp: 15, coins: 5 },
  weeklyChallenge: { xp: 40, coins: 15 },
  skillChallenge: { xp: 25, coins: 8 },
  assignmentComplete: { xp: 20, coins: 5 },
  quizPassed: { xp: 25, coins: 7 },
  scoreAbove90: { xp: 40, coins: 10 },
  learningStreak7: { xp: 50, coins: 15 },
});

const studentRewardChallengeDefinitions = Object.freeze({
  "lesson-step": {
    cadence: "DAILY", target: 1, unit: "lesson", ruleKey: "dailyChallenge", route: "courses",
    title: "Complete a course lesson", detail: "Finish a published lesson in an enrolled course.", deadline: "Today",
  },
  "practice-set": {
    cadence: "DAILY", target: 1, unit: "assessment", ruleKey: "dailyChallenge", route: "courses",
    title: "Complete a practice assessment", detail: "Submit a published practice assessment.", deadline: "Today",
  },
  "study-week": {
    cadence: "WEEKLY", target: 3, unit: "lessons", ruleKey: "weeklyChallenge", route: "courses",
    title: "Complete three course lessons", detail: "Finish three published lessons across your enrolled courses.", deadline: "This week",
  },
  "practice-week": {
    cadence: "WEEKLY", target: 3, unit: "assessments", ruleKey: "weeklyChallenge", route: "courses",
    title: "Complete three practice assessments", detail: "Submit three published practice assessments this week.", deadline: "This week",
  },
  "math-accuracy": {
    cadence: "WEEKLY", target: 80, unit: "%", ruleKey: "skillChallenge", route: "courses",
    title: "Reach 80% practice accuracy", detail: "Score at least 80% on a published practice assessment.", deadline: "This week",
  },
  "practice-pass": {
    cadence: "WEEKLY", target: 1, unit: "pass", ruleKey: "quizPassed", route: "courses",
    title: "Pass a practice assessment", detail: "Earn at least 60% on a server-scored practice assessment.", deadline: "This week",
  },
  "practice-excellence": {
    cadence: "WEEKLY", target: 1, unit: "score", ruleKey: "scoreAbove90", route: "courses",
    title: "Reach 90% on practice", detail: "Earn at least 90% on a server-scored practice assessment.", deadline: "This week",
  },
  "assignment-week": {
    cadence: "WEEKLY", target: 1, unit: "assignment", ruleKey: "assignmentComplete", route: "assignments-hub",
    title: "Complete a reviewed assignment", detail: "Submit an assignment and receive an educator grade.", deadline: "This week",
  },
  "project-month": {
    cadence: "MONTHLY", target: 1, unit: "project", ruleKey: "studyActivity", route: "experiential-studio",
    title: "Finish a reviewed learning project", detail: "Submit a project or competition entry finalized by an assigned educator.", deadline: "This month",
  },
  "learning-streak": {
    cadence: "MONTHLY", target: 7, unit: "days", ruleKey: "learningStreak7", route: "courses",
    title: "Learn on seven consecutive days", detail: "Complete a published course lesson on seven consecutive days.", deadline: "This month",
  },
});

const studentRewardCatalogDefaults = Object.freeze([
  {
    id: "avatar-frame",
    title: "Star avatar frame",
    detail: "Apply a frame to your in-app profile avatar.",
    cost: 25,
    active: true,
  },
  {
    id: "study-theme",
    title: "Ocean study theme",
    detail: "Apply the ocean color theme to your study workspace.",
    cost: 40,
    active: true,
  },
]);

function normalizeStudentRewardPolicy(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { rules, parentApprovalRequired, redemptionApprovalRequired, certificatePreviews, catalog } = input;
  if (!rules || typeof rules !== "object" || Array.isArray(rules)
      || Object.keys(rules).length !== Object.keys(studentRewardRuleDefaults).length
      || Object.keys(studentRewardRuleDefaults).some((key) => {
        const rule = rules[key];
        return !rule || typeof rule !== "object" || Array.isArray(rule)
          || !Number.isInteger(rule.xp) || rule.xp < 0 || rule.xp > 1000
          || !Number.isInteger(rule.coins) || rule.coins < 0 || rule.coins > 500;
      })
      || parentApprovalRequired !== true
      || typeof redemptionApprovalRequired !== "boolean"
      || typeof certificatePreviews !== "boolean"
      || !Array.isArray(catalog)
      || catalog.length !== studentRewardCatalogDefaults.length) {
    return null;
  }
  const catalogById = new Map(catalog.map((item) => [item?.id, item]));
  if (catalogById.size !== studentRewardCatalogDefaults.length) return null;
  const normalizedCatalog = [];
  for (const item of studentRewardCatalogDefaults) {
    const saved = catalogById.get(item.id);
    if (!saved || typeof saved.active !== "boolean"
        || !Number.isInteger(saved.cost) || saved.cost < 1 || saved.cost > 5000) {
      return null;
    }
    normalizedCatalog.push({ id: item.id, cost: saved.cost, active: saved.active });
  }
  return {
    rules: Object.fromEntries(Object.keys(studentRewardRuleDefaults).map((key) => [
      key,
      { xp: rules[key].xp, coins: rules[key].coins },
    ])),
    parentApprovalRequired: true,
    redemptionApprovalRequired,
    certificatePreviews,
    catalog: normalizedCatalog,
  };
}

module.exports = {
  normalizeStudentRewardPolicy,
  studentRewardCatalogDefaults,
  studentRewardChallengeDefinitions,
  studentRewardRuleDefaults,
};
