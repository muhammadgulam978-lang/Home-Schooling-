import { icon, escapeHtml } from "../utils.js";
import { currentApiUser, currentApiUserId } from "../session.js";
import { registerDownload, downloadButton, block, chart } from "../components/document-download.js";
import {
  epActionCard, epArt, epBadge, epEmptyState, epIconBadge, epLoadingState, epNotice, epPage, epProgress, epRecord, epStat,
} from "../components/ui-kit.js";

const epLoading = (label) => epPage(epLoadingState(label));

/* `title`, `body` and `action` are trusted markup. */
function panel(title, body, action = "", iconTitle = title) {
  return `<section class="ep-panel">${window.appShared.panelHeader(title, action, iconTitle)}<div class="ep-card ep-panel-body">${body}</div></section>`;
}

function noticeLine(text, iconName = "info", tone = "blue") {
  return `<div class="ep-notice ep-notice-line ep-tone-${tone}">${icon(iconName)}<span>${text}</span></div>`;
}

function signInGate(title, text, href, linkLabel) {
  return `<section class="ep-card ep-gate">${epIconBadge("lock")}<h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p><a class="ep-button ep-button-primary" href="${href}">${escapeHtml(linkLabel)} ${icon("arrow")}</a></section>`;
}

function statusTone(status) {
  return { "status-complete": "green", "status-progress": "orange" }[window.appShared.demoStatusClass(status)] ?? "slate";
}

function statusRecord(title, detail, status, actions = "") {
  const tone = statusTone(status);
  return epRecord({ title, detail, iconName: tone === "green" ? "check" : "file", badge: status, badgeTone: tone, actions });
}

export function readLearningDemoState() {
  try {
    const defaults = JSON.parse(JSON.stringify(window.appShared.learningDemoDefaults));
    const saved = JSON.parse(sessionStorage.getItem("edupilotLearningDemo") ?? "{}");
    const serverRewards = window.appShared.getStudentRewardSnapshot()
      && String(window.appShared.getStudentRewardSnapshot().userId) === String(currentApiUserId())
      ? window.appShared.getStudentRewardSnapshot()
      : null;
    return {
      ...defaults,
      ...saved,
      rewards: {
        ...defaults.rewards,
        ...saved.rewards,
        ...(serverRewards ? {
          xp: serverRewards.xp,
          coins: serverRewards.coins,
          completedChallenges: serverRewards.completedChallenges,
          redeemedRewards: serverRewards.redeemedRewards,
          certificates: serverRewards.certificates,
        } : {}),
        completedChallenges: serverRewards
          ? serverRewards.completedChallenges
          : Array.isArray(saved.rewards?.completedChallenges) ? saved.rewards.completedChallenges : defaults.rewards.completedChallenges,
        earnedActions: Array.isArray(saved.rewards?.earnedActions) ? saved.rewards.earnedActions : defaults.rewards.earnedActions,
        redeemedRewards: serverRewards
          ? serverRewards.redeemedRewards
          : Array.isArray(saved.rewards?.redeemedRewards) ? saved.rewards.redeemedRewards : defaults.rewards.redeemedRewards,
        certificates: serverRewards
          ? serverRewards.certificates
          : Array.isArray(saved.rewards?.certificates) ? saved.rewards.certificates : defaults.rewards.certificates,
      },
      gamificationRules: {
        ...defaults.gamificationRules,
        ...(saved.gamificationRules ?? {}),
        ...(serverRewards?.policy?.rules ?? {}),
        ...(serverRewards ? {
          parentApprovalRequired: serverRewards.policy.parentApprovalRequired,
          certificatePreviews: serverRewards.policy.certificatePreviews,
        } : {}),
      },
      challengeProgress: serverRewards
        ? serverRewards.challengeProgress
        : saved.challengeProgress && typeof saved.challengeProgress === "object" ? saved.challengeProgress : defaults.challengeProgress,
      leaderboardView: { ...defaults.leaderboardView, ...(saved.leaderboardView ?? {}) },
      leaderboardOptIn: serverRewards?.leaderboardOptIn ?? saved.leaderboardOptIn ?? defaults.leaderboardOptIn,
      learningPreferences: { ...defaults.learningPreferences, ...(saved.learningPreferences ?? {}) },
      recommendationReviews: saved.recommendationReviews && typeof saved.recommendationReviews === "object" ? saved.recommendationReviews : defaults.recommendationReviews,
      // Older sessions were seeded with invented sample scores.
      learningEvidence: (Array.isArray(saved.learningEvidence) ? saved.learningEvidence : []).filter((item) => !String(item.id).startsWith("sample-")),
      experiencePreferences: { ...defaults.experiencePreferences, ...(saved.experiencePreferences ?? {}) },
      flashcards: Array.isArray(saved.flashcards) ? saved.flashcards : defaults.flashcards,
      offlinePacks: Array.isArray(saved.offlinePacks) ? saved.offlinePacks : defaults.offlinePacks,
      discussionPosts: Array.isArray(saved.discussionPosts) ? saved.discussionPosts : defaults.discussionPosts,
      virtualLabRuns: Array.isArray(saved.virtualLabRuns) ? saved.virtualLabRuns : defaults.virtualLabRuns,
      aiAssistantPreviews: Array.isArray(saved.aiAssistantPreviews) ? saved.aiAssistantPreviews : defaults.aiAssistantPreviews,
    };
  } catch (error) {
    console.error("Unable to read student learning demo state.", error);
    return JSON.parse(JSON.stringify(window.appShared.learningDemoDefaults));
  }
}


export function writeLearningDemoState(state) {
  return window.appShared.writePersistentSessionState("edupilotLearningDemo", JSON.stringify(state));
}


export function awardDemoReward(state, actionId, xp, coins = 0, ruleKey = "") {
  state.rewards ??= JSON.parse(JSON.stringify(window.appShared.learningDemoDefaults.rewards));
  state.rewards.earnedActions ??= [];
  if (state.rewards.earnedActions.includes(actionId)) return false;
  state.rewards.earnedActions.push(actionId);
  const rule = state.gamificationRules?.[ruleKey];
  const awardedXp = Number(rule?.xp ?? xp);
  const awardedCoins = Number(rule?.coins ?? coins);
  state.rewards.xp = Number(state.rewards.xp ?? 0) + (Number.isFinite(awardedXp) ? awardedXp : xp);
  state.rewards.coins = Number(state.rewards.coins ?? 0) + (Number.isFinite(awardedCoins) ? awardedCoins : coins);
  return true;
}

export function getStudentLevel(xp) {
  if (xp >= 10000) return { name: "Master", min: 10000, next: null };
  if (xp >= 5000) return { name: "Expert", min: 5000, next: 10000 };
  if (xp >= 2500) return { name: "Scholar", min: 2500, next: 5000 };
  if (xp >= 1000) return { name: "Achiever", min: 1000, next: 2500 };
  if (xp >= 500) return { name: "Explorer", min: 500, next: 1000 };
  return { name: "Beginner", min: 0, next: 500 };
}


export function getStudentChallenges() {
  return window.appShared.getStudentRewardSnapshot()?.challenges ?? [];
}


export function getStudentBadges() {
  const metrics = window.appShared.getStudentRewardSnapshot()?.metrics ?? {};
  const claimed = new Set(window.appShared.getStudentRewardSnapshot()?.lifetimeClaimedChallenges ?? []);
  const streak = Number(window.appShared.getStudentRewardSnapshot()?.challengeProgress?.["learning-streak"]?.count ?? 0);
  return [
    { title: "First lesson", detail: "Complete a published lesson in an enrolled course.", earned: Number(metrics.lessonCompletions) >= 1 },
    { title: "Lesson learner", detail: "Complete 10 published course lessons.", earned: Number(metrics.lessonCompletions) >= 10 },
    { title: "Lesson scholar", detail: "Complete 50 published course lessons.", earned: Number(metrics.lessonCompletions) >= 50 },
    { title: "Practice starter", detail: "Submit a published practice assessment.", earned: Number(metrics.practiceCompletions) >= 1 },
    { title: "Practice regular", detail: "Submit 10 published practice assessments.", earned: Number(metrics.practiceCompletions) >= 10 },
    { title: "Practice expert", detail: "Submit 25 published practice assessments.", earned: Number(metrics.practiceCompletions) >= 25 },
    { title: "Reviewed assignment", detail: "Receive an educator grade on an assignment.", earned: Number(metrics.reviewedAssignments) >= 1 },
    { title: "Assignment finisher", detail: "Receive educator grades on 10 assignments.", earned: Number(metrics.reviewedAssignments) >= 10 },
    { title: "Reviewed project", detail: "Have a project or competition entry finalized by an assigned educator.", earned: Number(metrics.reviewedFamilyActivities) >= 1 },
    { title: "Challenge collector", detail: "Claim five distinct challenge rewards earned through recorded activity.", earned: claimed.size >= 5 },
    { title: "Perfect practice", detail: "Earn 100% on a server-scored practice assessment.", earned: Number(metrics.perfectPractices) >= 1 },
    { title: "Learning streak", detail: "Complete lessons on seven consecutive days this month.", earned: streak >= 7 || claimed.has("learning-streak") },
  ];
}


export function renderStudentRewardsPanel() {
  const snapshot = window.appShared.getStudentRewardSnapshot() ?? {};
  const xp = Number(snapshot.xp ?? 0);
  const coins = Number(snapshot.coins ?? 0);
  const availableCoins = Number(snapshot.availableCoins ?? coins);
  const level = getStudentLevel(xp);
  const earned = getStudentBadges().filter((badge) => badge.earned);
  return `<div class="ep-grid ep-grid-3 ep-reward-summary">
    <article class="ep-card ep-xp-card">
      <span class="ep-xp-medal">${icon("star")}</span>
      <div><strong>${xp.toLocaleString()} XP</strong><span>Your total XP</span></div>
      <a class="ep-pill-link" href="#rewards">View rewards ${icon("arrow")}</a>
    </article>
    <article class="ep-card ep-level-card ep-tone-orange">
      <div class="ep-record">${epIconBadge("medal", "orange")}<span class="ep-record-copy"><strong>${level.name}</strong><small>${level.next ? `${(level.next - xp).toLocaleString()} XP to the next level` : "Highest level reached"}</small></span></div>
      ${epProgress(level.next ? xp - level.min : 1, level.next ? level.next - level.min : 1, level.next ? `${xp.toLocaleString()} of ${level.next.toLocaleString()} XP` : "Maximum level")}
      <p class="ep-caption">${coins.toLocaleString()} coins · ${availableCoins.toLocaleString()} available</p>
    </article>
    <article class="ep-card ep-level-card">
      <h3>My badges</h3>
      ${earned.length
    ? `<div class="ep-badge-strip">${earned.slice(0, 4).map((badge, index) => `<span class="ep-medal ep-tone-${["purple", "orange", "blue", "teal"][index]}" title="${escapeHtml(badge.title)}">${icon("award")}<span class="sr-only">${escapeHtml(badge.title)}</span></span>`).join("")}${earned.length > 4 ? `<span class="ep-badge ep-tone-slate">+${earned.length - 4}</span>` : ""}</div>`
    : '<p class="ep-caption">Finish a lesson or a practice check to earn your first badge.</p>'}
      <a class="ep-pill-link" href="#rewards">View all ${icon("arrow")}</a>
    </article>
  </div>`;
}


export function renderStudentChallengeCards(limit = Number.POSITIVE_INFINITY) {
  const tones = { DAILY: "blue", WEEKLY: "purple", MONTHLY: "teal" };
  return getStudentChallenges().slice(0, limit).map((challenge) => {
    const ready = challenge.progress >= challenge.target;
    const tone = challenge.completed ? "green" : tones[challenge.cadence] ?? "blue";
    const action = challenge.completed
      ? epBadge("Reward claimed", "green", "circle-check")
      : ready
        ? `<button class="ep-button ep-button-primary" type="button" data-action="claim-student-challenge" data-challenge-id="${escapeHtml(challenge.id)}">Claim ${Number(challenge.xp)} XP</button>`
        : `<a class="ep-button ep-button-secondary" href="#${escapeHtml(challenge.route)}">Open activity ${icon("arrow")}</a>`;
    return `<article class="ep-item-card ep-tone-${tone}">
      <div class="ep-row-head">${epBadge(challenge.cadence.toLowerCase(), tone)}${epBadge(`${challenge.xp} XP · ${challenge.coins} coins`, "orange", "zap")}</div>
      <h3>${escapeHtml(challenge.title)}</h3>
      <p>${escapeHtml(challenge.detail)}</p>
      ${epProgress(challenge.progress, challenge.target, `${challenge.progress} of ${challenge.target} ${challenge.unit}`)}
      <div class="ep-row-head ep-card-foot"><small>Ends ${escapeHtml(challenge.deadline.toLowerCase())}</small>${action}</div>
    </article>`;
  }).join("");
}

function leaderboardRows(learners) {
  if (!learners.length) return '<p class="ep-empty-line">No learners have opted in to the leaderboard yet.</p>';
  return `<ol class="ep-leaderboard">${learners.map((learner) => `<li class="${learner.current ? "is-current" : ""}">
    <span class="ep-rank">${Number(learner.rank)}</span>
    <span class="ep-leader-avatar">${learner.hasPhoto
    ? `<img src="/api/student-leaderboard/${encodeURIComponent(learner.id)}/avatar" alt="">`
    : escapeHtml(learner.displayName.split(" ").map((part) => part[0]).join("").slice(0, 2))}</span>
    <span class="ep-record-copy"><strong>${escapeHtml(learner.displayName)}</strong><small>${learner.current ? "You · shared with guardian consent" : "Shared with guardian consent"}</small></span>
    <strong>${Number(learner.xp).toLocaleString()} XP</strong>
  </li>`).join("")}</ol>`;
}

function leaderboardContent(learners, privateNotice = "") {
  return `${noticeLine("Only learners whose guardian has given consent appear here, and only signed-in EduPilot users can see this page.", "shield")}
    ${privateNotice}
    ${panel("Learning community", `${leaderboardRows(learners)}<p class="ep-caption">Ranks use XP only, never grades, course scores or assessment results. A parent or guardian can stop sharing at any time from Parent monitoring. Dates of birth, certificates, email and academic profiles are never shown.</p>`, '<span class="ep-panel-note">ALL-TIME XP · OPT-IN LEARNERS ONLY</span>', "leaderboard")}`;
}


export function renderStudentGamificationPage(route) {
  if (!window.appShared.isServerStudentRewardsEnabled()) {
    return signInGate("Student account required", "Sign in as a student to view saved XP, rewards and leaderboard records.", "#student-login", "Student sign in");
  }
  const snapshot = window.appShared.getStudentRewardSnapshot();
  if (!snapshot) return epLoadingState("Loading your saved rewards…");
  if (route === "challenges") {
    return `${noticeLine("Progress updates from lessons you finish and assessments you submit. Rewards are not grades or verified mastery.", "shield")}
      ${renderStudentRewardsPanel()}
      ${panel("Learning challenges", `<div class="ep-grid ep-grid-3">${renderStudentChallengeCards()}</div>`, '<span class="ep-panel-note">LIVE COURSE ACTIVITY</span>')}`;
  }
  if (route === "leaderboard") {
    const learners = snapshot.leaderboard ?? [];
    return leaderboardContent(learners, learners.some((learner) => learner.current) ? ""
      : epNotice("Your profile is private", "Ask your parent or guardian to enable leaderboard sharing in Parent monitoring if you want to appear here.", { iconName: "lock", tone: "purple" }));
  }
  const level = getStudentLevel(Number(snapshot.xp ?? 0));
  const availableCoins = Number(snapshot.availableCoins ?? snapshot.coins ?? 0);
  const pendingRedemptions = snapshot.pendingRedemptions ?? [];
  const items = snapshot.catalog ?? [];
  const pendingRows = pendingRedemptions.map((request) => epRecord({
    title: items.find((item) => item.id === request.rewardId)?.title || "In-app reward",
    detail: `Requested ${new Date(request.createdAt).toLocaleString()} · ${request.cost} coins reserved`,
    iconName: "clock", tone: "orange", badge: "Waiting for parent",
  })).join("");
  const badges = getStudentBadges().map((badge) => `<article class="ep-item-card ep-badge-card ep-tone-${badge.earned ? "green" : "slate"}">
    <span class="ep-medal">${icon(badge.earned ? "award" : "lock")}</span>
    <span class="ep-record-copy"><strong>${escapeHtml(badge.title)}</strong><small>${escapeHtml(badge.detail)}</small></span>
    ${epBadge(badge.earned ? "Earned" : "Locked", badge.earned ? "green" : "slate")}
  </article>`).join("");
  const store = items.map((item) => {
    const redeemed = snapshot.redeemedRewards.includes(item.id);
    const active = snapshot.activeCosmetic === item.id;
    const pending = pendingRedemptions.some((request) => request.rewardId === item.id);
    const canRedeem = availableCoins >= item.cost && !redeemed && item.active && !pending;
    const label = active ? "Active" : redeemed ? "Activate" : pending ? "Waiting for parent" : !item.active ? "Unavailable" : `Request for ${item.cost} coins`;
    const tone = item.id === "study-theme" ? "teal" : "orange";
    return `<article class="ep-item-card ep-tone-${tone}">
      <div class="ep-row-head">${epIconBadge(item.id === "study-theme" ? "layers" : "star", tone)}${epBadge(`${item.cost} coins`, tone)}</div>
      <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p>
      <button class="ep-button ${redeemed ? "ep-button-primary" : "ep-button-secondary"}" type="button" data-action="student-reward-action" data-reward-id="${escapeHtml(item.id)}" ${!redeemed && !canRedeem ? "disabled" : ""}>${label}</button>
    </article>`;
  }).join("");
  const certificates = (snapshot.certificates ?? []).map((certificate) => epRecord({
    title: certificate.title, detail: `Recorded ${new Date(certificate.date).toLocaleDateString()} · not a grade, qualification or accredited certificate`,
    iconName: "medal", tone: "orange", badge: "Non-credit",
  })).join("");
  const ledger = (snapshot.ledger ?? []).map((entry) => {
    const spent = entry.xpDelta < 0 || entry.coinDelta < 0;
    const amounts = [[entry.xpDelta, "XP"], [entry.coinDelta, "coins"]]
      .filter(([value]) => value !== 0).map(([value, unit]) => `${value > 0 ? "+" : ""}${value} ${unit}`).join(" · ") || "Progress recorded";
    return epRecord({
      title: entry.details.label || "Reward activity", detail: new Date(entry.createdAt).toLocaleString(),
      iconName: spent ? "shopping-bag" : "zap", tone: spent ? "slate" : "green", badge: amounts,
    });
  }).join("");
  const levels = [
    ["Beginner", "0–499 XP"], ["Explorer", "500–999 XP"], ["Achiever", "1,000–2,499 XP"],
    ["Scholar", "2,500–4,999 XP"], ["Expert", "5,000–9,999 XP"], ["Master", "10,000+ XP"],
  ].map(([name, range]) => epRecord({
    title: name, detail: range, iconName: level.name === name ? "star" : "chart",
    tone: level.name === name ? "orange" : "slate", badge: level.name === name ? "Current" : "",
  })).join("");
  return `${noticeLine("XP and coins come from recorded learning activity and educator-reviewed work. Rewards are in-app cosmetics with no cash value, and a parent approves each request.", "shield")}
    ${renderStudentRewardsPanel()}
    ${pendingRows ? panel("Waiting for parent approval", `<div class="ep-record-list">${pendingRows}</div>`) : ""}
    ${panel("In-app rewards", items.length ? `<div class="ep-grid ep-grid-3">${store}</div>` : '<p class="ep-empty-line">No rewards are available right now.</p>', `<span class="ep-panel-note">${availableCoins.toLocaleString()} COINS AVAILABLE</span>`, "reward store")}
    ${panel("Achievements", `<div class="ep-grid ep-grid-3">${badges}</div>`, "", "achievement")}
    <div class="ep-split ep-panel-grid">
      ${panel("Recent reward activity", `<div class="ep-record-list">${ledger || '<p class="ep-empty-line">Finish a lesson or practice check and it will appear here.</p>'}</div>`, "", "xp")}
      ${panel("XP levels", `<div class="ep-record-list">${levels}</div>`, "", "level")}
    </div>
    ${panel("Challenge completion records", `<div class="ep-record-list">${certificates || '<p class="ep-empty-line">Claim a finished challenge to create a completion record.</p>'}</div>`, '<span class="ep-panel-note">NON-CREDIT</span>', "certificate")}`;
}


export async function renderSignedInStudentLeaderboard() {
  const app = document.querySelector("#app");
  const routeAtStart = window.location.hash.slice(1);
  const title = "Learning community";
  const subtitle = "CONSENT-GATED XP LEADERBOARD";
  app.innerHTML = window.appShared.renderShell(epLoading("Loading the leaderboard…"), title, subtitle);
  try {
    const { learners } = await window.edupilotApi.request("/api/student-rewards/leaderboard");
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = window.appShared.renderShell(epPage(leaderboardContent(learners)), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = window.appShared.renderShell(learningServiceError(error.message), title, subtitle);
  }
}


export function renderLearningExperienceEditForm(item) {
  const ownerId = Number(item.ownerId);
  const isDiscussionPost = item.kind === "discussion-post";
  if (!ownerId || ownerId !== Number(currentApiUserId())
      || (isDiscussionPost && !["draft", "revision_requested"].includes(item.reviewStatus))) return "";
  const field = (label, name, value, options = {}) => {
    const type = options.type || "text";
    const maxLength = options.maxLength || 300;
    const required = options.required === false ? "" : "required";
    if (options.choices) {
      return `<label class="ep-field"><span>${escapeHtml(label)}</span><select name="${name}" ${required}>${options.choices.map((choice) => `<option ${String(value) === choice ? "selected" : ""}>${escapeHtml(choice)}</option>`).join("")}</select></label>`;
    }
    if (type === "textarea") {
      return `<label class="ep-field"><span>${escapeHtml(label)}</span><textarea name="${name}" rows="2" maxlength="${maxLength}" ${required}>${escapeHtml(String(value ?? ""))}</textarea></label>`;
    }
    return `<label class="ep-field"><span>${escapeHtml(label)}</span><input name="${name}" type="${type}" maxlength="${maxLength}" value="${escapeHtml(String(value ?? ""))}" ${required}></label>`;
  };
  let fields = "";
  if (item.kind === "preferences") {
    fields = field("Preferred interface language", "language", item.language, { choices: ["English", "Urdu", "Arabic", "Other"] })
      + field("Learning mode", "learningMode", item.learningMode, { choices: ["Online", "Text-first", "Project-based"] });
  } else if (item.kind === "flashcard") {
    fields = field("Prompt", "front", item.front, { maxLength: 100 })
      + field("Answer", "back", item.back, { type: "textarea", maxLength: 300 });
  } else if (item.kind === "discussion-post") {
    fields = field("Topic", "topic", item.topic, { choices: ["Study tips", "Project reflection", "Question for a teacher"] })
      + field("Post", "message", item.message, { type: "textarea", maxLength: 300 });
  }
  if (!fields) return "";
  const editButtons = isDiscussionPost
    ? '<button class="ep-button ep-button-secondary" type="submit" name="intent" value="draft">Save draft</button><button class="ep-button ep-button-primary" type="submit" name="intent" value="submit">Submit / resubmit for review</button>'
    : '<button class="ep-button ep-button-secondary" type="submit">Save changes</button>';
  return `<details class="ep-disclosure"><summary>Edit your record</summary><form class="ep-form" data-form="learning-experience-update" data-kind="${escapeHtml(item.kind)}" data-record-id="${escapeHtml(item.id)}"><div class="ep-fields">${fields}</div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p>${editButtons}<button class="ep-button ep-button-secondary" type="button" data-action="delete-learning-experience" data-record-id="${escapeHtml(item.id)}">Delete record</button></div></form></details>`;
}

export function renderLearningExperiencePage(records = []) {
  const state = readLearningDemoState();
  const experienceRecords = records.map((record) => ({
    ...record.payload,
    id: record.id,
    ownerId: record.owner_id,
    createdAt: record.created_at,
    actorName: record.actor_name || "",
    reviews: record.reviews || [],
  }));
  const preferenceRecord = experienceRecords.find((item) => item.kind === "preferences");
  if (preferenceRecord) state.experiencePreferences = preferenceRecord;
  state.flashcards = experienceRecords.filter((item) => item.kind === "flashcard");
  state.discussionPosts = experienceRecords.filter((item) => item.kind === "discussion-post");
  const flashcards = state.flashcards.map((item) => `<article class="learning-flashcard"><span class="ep-badge ep-tone-blue">ACCOUNT FLASHCARD</span><strong>${escapeHtml(item.front)}</strong><button class="ep-button ep-button-secondary" type="button" data-action="flip-flashcard" data-front="${escapeHtml(item.front)}" data-back="${escapeHtml(item.back)}" data-flipped="false">Show answer</button>${renderLearningExperienceEditForm(item)}</article>`).join("");
  const posts = state.discussionPosts.map((item) => {
    const reviewHistory = item.reviews.map((review) => statusRecord(
      `${review.reviewerName} · ${String(review.decision).replaceAll("_", " ")}`,
      `${review.note || "No review note."} · ${new Date(review.createdAt).toLocaleString()}`,
      "Review history",
    )).join("");
    const isModerator = ["teacher", "tutor", "admin", "system"].includes(currentApiUser()?.role);
    const actions = [
      item.flagged && isModerator && !["finalized", "removed"].includes(item.reviewStatus)
        ? `<form class="ep-form" data-form="discussion-review" data-record-id="${escapeHtml(item.id)}"><div class="ep-fields"><label class="ep-field"><span>Review note</span><textarea name="note" rows="2" maxlength="2000" ${item.reviewStatus === "revision_requested" ? "required" : ""}>${escapeHtml(item.reviews[item.reviews.length - 1]?.note || "")}</textarea></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit" name="decision" value="request_changes">Request changes</button><button class="ep-button ep-button-primary" type="submit" name="decision" value="finalize">Finalize review</button><button class="ep-button ep-button-secondary" type="submit" name="decision" value="remove">Remove post</button></div></form>`
        : "",
      item.reviewStatus ? `<span class="ep-badge ${item.reviewStatus === "finalized" ? "ep-tone-green" : item.reviewStatus === "removed" ? "ep-tone-slate" : "ep-tone-orange"}">${escapeHtml(item.reviewStatus.replaceAll("_", " "))}</span>` : "",
      renderLearningExperienceEditForm(item),
      item.ownerId !== Number(currentApiUserId()) && !item.flagged && !["finalized", "removed"].includes(item.reviewStatus)
        ? `<button class="ep-button ep-button-secondary" type="button" data-action="flag-discussion" data-record-id="${escapeHtml(item.id)}">Report for review</button>`
        : "",
    ].join("");
    return `${statusRecord(
    `${item.topic} · ${item.actorName || "Tenant learner"}`,
    `${item.message} · ${new Date(item.createdAt).toLocaleDateString()}`,
    item.flagged ? "Reported for moderator review" : item.reviewStatus === "draft" ? "Private draft" : "Tenant discussion post",
    actions,
  )}${reviewHistory ? `<section class="family-thread">${reviewHistory}</section>` : ""}`;
  }).join("");
  const selectedLanguage = state.experiencePreferences.language;
  const selectedMode = state.experiencePreferences.learningMode;
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>Your preferences and flashcards are saved to your account. Published discussion posts can be read by other signed-in members of your school. Language preferences do not translate lessons yet.</span></div>
    <div class="ep-split ep-panel-grid">
      <section class="ep-panel">${window.appShared.panelHeader("Learning preferences")}<div class="ep-card ep-panel-body"><p class="ep-caption">Save a language and learning-mode preference to your account. This does not translate or change lesson content.</p><form class="ep-form" data-form="experience-preferences" data-record-id="${escapeHtml(preferenceRecord?.id || "")}"><div class="ep-fields">
        <label class="ep-field"><span>Preferred interface language</span><select name="language">${["English", "Urdu", "Arabic", "Other"].map((item) => `<option ${selectedLanguage === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label class="ep-field"><span>Learning mode</span><select name="learningMode">${["Online", "Text-first", "Project-based"].map((item) => `<option ${selectedMode === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
      </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Save preferences</button></div></form></div></section>
      <section class="ep-panel">${window.appShared.panelHeader("Related learning experiences")}<div class="ep-card ep-panel-body"><p class="ep-caption">Continue with your projects, live classes, learning support or the lesson library.</p><div class="ep-actions"><a class="ep-button ep-button-secondary" href="#experiential-studio">Project studio ${icon("arrow")}</a><a class="ep-button ep-button-secondary" href="#live-classes">Live learning ${icon("arrow")}</a><a class="ep-button ep-button-secondary" href="#support">Learning support ${icon("arrow")}</a><a class="ep-button ep-button-secondary" href="#source-viewer">Library source preview ${icon("arrow")}</a></div></div></section>
    </div>
    <div class="ep-split ep-panel-grid">
      <section class="ep-panel">${window.appShared.panelHeader("Build a flashcard")}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="flashcard"><div class="ep-fields">
        <label class="ep-field"><span>Prompt</span><input name="front" maxlength="100" placeholder="A short question or concept" required></label>
        <label class="ep-field"><span>Answer</span><textarea name="back" rows="2" maxlength="300" placeholder="A concise answer" required></textarea></label>
      </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Add flashcard</button></div></form><div class="learning-flashcard-grid">${flashcards || '<p class="ep-empty-line">No flashcards yet. Add one to start your deck.</p>'}</div></div></section>
      <section class="ep-panel">${window.appShared.panelHeader("Class discussion")}<div class="ep-card ep-panel-body"><p class="ep-caption">Drafts are private to you. Publishing shares the post with signed-in members of your school. Reporting a post sends it to staff for review.</p><form class="ep-form" data-form="discussion-post"><div class="ep-fields">
        <label class="ep-field"><span>Topic</span><select name="topic">${["Study tips", "Project reflection", "Question for a teacher"].map((item) => `<option>${item}</option>`).join("")}</select></label>
        <label class="ep-field"><span>Post</span><textarea name="message" rows="3" maxlength="300" placeholder="Write a class discussion post (up to 300 characters)" required></textarea></label>
      </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit" name="intent" value="draft">Save private draft</button><button class="ep-button ep-button-primary" type="submit" name="intent" value="submit">Publish to class discussion</button></div></form><div class="ep-record-list">${posts || '<p class="ep-empty-line">No discussion posts yet.</p>'}</div></div></section>
    </div>`;
}

export async function renderLearningExperienceService() {
  const app = document.querySelector("#app");
  const route = "learning-experience-hub";
  const title = window.appShared.specScreenByRoute[route]?.title ?? "Learning experiences";
  const subtitle = "FLASHCARDS, PRACTICE AND DISCUSSIONS";
  app.innerHTML = window.appShared.renderShell(epLoading("Loading learning experience records…"), title, subtitle);
  try {
    const data = await window.edupilotApi.request("/api/operations/records?route=learning-experience-hub");
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = window.appShared.renderShell(epPage(renderLearningExperiencePage(data.records || [])), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = window.appShared.renderShell(epPage(`<section class="ep-card ep-message"><h2>Learning experience service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`), title, subtitle);
  }
}

export async function saveLearningExperienceRecord(kind, summary, data, recordId = "", intent = "submit") {
  const record = await window.edupilotApi.request(
    recordId ? `/api/operations/records/${encodeURIComponent(recordId)}` : "/api/operations/records",
    {
    method: recordId ? "PATCH" : "POST",
    body: JSON.stringify({
      route: "learning-experience-hub",
      summary,
      payload: {
        kind,
        ...data,
        ...(kind === "discussion-post" && !recordId ? { intent } : {}),
      },
      ...(kind === "discussion-post" ? { intent } : {}),
    }),
  });
  await renderLearningExperienceService();
  return record;
}



export const advancedRecommendationTypes = [
  "Curriculum", "Resource", "Difficulty", "Revision", "Career exploration",
  "Project", "Assessment", "Schedule", "Enrichment", "Intervention",
];


export function renderAssessmentIntelligence(data = {}) {
  const attempts = data.attempts || [];
  const rows = attempts.map((attempt) => {
    const diagnostic = attempt.assessment.kind === "diagnostic";
    const score = diagnostic
      ? "Diagnostic · not graded"
      : attempt.finalScore === null ? `${attempt.provisionalScore}% · provisional` : `${attempt.finalScore}% · teacher reviewed`;
    const status = attempt.status.replaceAll("_", " ");
    const learner = attempt.learner?.name ? ` · ${attempt.learner.name}` : "";
    const reviewer = attempt.reviewer ? ` · reviewed by ${attempt.reviewer}` : "";
    return `<article class="ep-record"><span class="ep-record-mark">${icon("clipboard")}</span><span class="ep-record-copy"><strong>${escapeHtml(attempt.assessment.title)}</strong><small>${escapeHtml(attempt.course.title)} · ${escapeHtml(attempt.course.subject)} · ${escapeHtml(attempt.assessment.kind)}${escapeHtml(learner)}</small><small>${escapeHtml(score)} · submitted ${escapeHtml(new Date(attempt.submittedAt).toLocaleString())}${escapeHtml(reviewer)}</small>${attempt.feedback ? `<small>Feedback: ${escapeHtml(attempt.feedback)}</small>` : ""}</span><span class="ep-badge ${window.appShared.demoStatusClass(status)}">${escapeHtml(status)}</span></article>`;
  }).join("");
  const role = currentApiUser()?.role;
  const educatorLink = ["teacher", "tutor", "admin"].includes(role)
    ? '<a class="ep-button ep-button-secondary" href="#marking-queue">Open assigned review queue</a>'
    : "";
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>${escapeHtml(data.notice || "Assessment summaries come from recorded course-assessment attempts. Automatically scored results remain provisional until reviewed by assigned course staff.")}</span></div>
    <div class="ep-grid ep-stats">${epStat({ value: `${Number(data.counts?.total || 0)}`, label: "Recorded attempts", iconName: "chart", tone: "blue" })}${epStat({ value: `${Number(data.counts?.pending || 0)}`, label: "Awaiting review", iconName: "clock", tone: "orange" })}${epStat({ value: `${Number(data.counts?.needsRevision || 0)}`, label: "Needs revision", iconName: "chart", tone: "blue" })}${epStat({ value: `${Number(data.counts?.reviewed || 0)}`, label: "Teacher reviewed", iconName: "chart", tone: "blue" })}</div>
    <section class="ep-panel">${window.appShared.panelHeader("Recorded assessment activity", '<span class="ep-panel-note">LIVE COURSE DATA</span>')}<div class="ep-card ep-panel-body"><div class="ep-record-list">${rows || '<p class="ep-empty-line">No recorded course-assessment attempts are available for this account.</p>'}</div><div class="ep-actions">${educatorLink}</div></div></section>`;
}

export async function renderAssessmentIntelligenceService() {
  const app = document.querySelector("#app");
  const route = "assessment-intelligence";
  const title = window.appShared.specScreenByRoute[route]?.title ?? "Assessment intelligence";
  app.innerHTML = window.appShared.renderShell(epLoading("Loading recorded assessment data…"), title, "RECORDED COURSE ASSESSMENTS");
  try {
    const data = await window.edupilotApi.request("/api/learning/assessment-intelligence");
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = window.appShared.renderShell(epPage(renderAssessmentIntelligence(data)), title, "RECORDED COURSE ASSESSMENTS · PROVISIONAL SCORES IDENTIFIED");
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = window.appShared.renderShell(epPage(`<section class="ep-card ep-message"><h2>Assessment data unavailable</h2><p role="alert">${escapeHtml(error.message)}</p></section>`), title, "RECORDED COURSE ASSESSMENTS");
  }
}




export function renderLearningSystemsHub() {
  const advanced = window.appShared.readAdvancedFeatureState();
  const scenarios = advanced.digitalTwinRuns.map((item) => {
    const change = Number(item.scenario) - Number(item.baseline);
    return epRecord({
      title: `${item.weeks}-week schedule`,
      detail: `${item.minutes} minutes/week · ${(Number(item.minutes) * Number(item.weeks)).toLocaleString()} planned minutes · ${item.baseline}% start → ${item.scenario}% assumed (${change >= 0 ? "+" : ""}${change} points)`,
      iconName: "calendar", tone: "purple", badge: "Not a forecast", badgeTone: "slate",
    });
  }).join("");
  const links = ["admin", "system"].includes(currentApiUser()?.role)
    ? `<div class="ep-actions"><a class="ep-button ep-button-secondary" href="#platform-architecture">Architecture blueprint ${icon("arrow")}</a><a class="ep-button ep-button-secondary" href="#development-roadmap">12-phase roadmap ${icon("arrow")}</a></div>` : "";
  return epPage(`${noticeLine("Compare study schedules and export your learning record. Nothing here predicts your results or issues a credential.", "shield")}
    <div class="ep-split ep-panel-grid">
      ${panel("Study schedule comparison", `<p>Enter a weekly schedule and the score you would like to compare it with. The result is simple arithmetic on your own numbers.</p>
        <form class="ep-form" data-form="advanced-digital-twin"><div class="ep-fields">
          <label class="ep-field"><span>Weekly study minutes</span><input name="minutes" type="number" min="0" max="2000" required></label>
          <label class="ep-field"><span>Number of weeks</span><input name="weeks" type="number" min="1" max="52" required></label>
          <label class="ep-field"><span>Starting score (%)</span><input name="baseline" type="number" min="0" max="100" required></label>
          <label class="ep-field"><span>Score you are assuming (%)</span><input name="scenario" type="number" min="0" max="100" required></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Save comparison</button></div></form>
        <div class="ep-record-list">${scenarios || '<p class="ep-empty-line">No comparisons saved yet.</p>'}</div>`, "", "study plan")}
      ${panel("Learning passport", `<p>Download the learning record saved on your account. It is a draft export, not a certified transcript.</p>
        <div class="ep-actions">${downloadButton("learning-passport", { tone: "primary" })}<button class="ep-button ep-button-secondary" type="button" data-action="download-learning-passport">${icon("file")} Data file (JSON)</button></div>`, "", "portfolio")}
    </div>${links}`);
}


export function renderLearningPage(route) {
  const subtitles = {
    challenges: "SMALL GOALS · RECORDED ACTIVITY",
    rewards: "XP, BADGES & REWARDS",
    leaderboard: "CONSENT-GATED XP LEADERBOARD",
  };
  if (!subtitles[route]) return null;
  return { subtitle: subtitles[route], content: epPage(renderStudentGamificationPage(route)) };
}


export const learningServiceRoutes = new Set([
  "dashboard", "courses", "course-detail", "learner-catalog", "lesson",
  "diagnostic", "diagnostic-question", "practice", "assessments",
  "assessment-attempt", "results", "progress", "parent-report",
  "marking-queue", "academic-studio", "source-viewer", "study-plan",
  "exam-readiness", "result-review",
]);

export const learningContextKeys = {
  course: "edupilotLearningCourseId",
  lesson: "edupilotLearningLessonId",
  assessment: "edupilotLearningAssessmentId",
  attempt: "edupilotLearningAttemptId",
  authorCourse: "edupilotLearningAuthorCourseId",
};

export function learningParagraphs(text) {
  return String(text || "").split(/\n\s*\n/).map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("");
}

export function learningCourseCard(course, enrolledView = false) {
  const enrolled = course.enrollment_status === "active";
  const canEnroll = !enrolledView && !enrolled && currentApiUser()?.role === "student";
  const total = Number(course.lesson_count);
  const done = Number(course.completed_lessons);
  return `<article class="ep-card ep-course-card">
    ${epArt()}
    <div class="ep-course-copy">
      <div class="ep-badges">${epBadge(`${course.subject} · ${course.grade}`)}${enrolled ? epBadge("Enrolled", "green", "circle-check") : epBadge("Free to enroll", "teal")}</div>
      <h3>${escapeHtml(course.title)}</h3>
      <p>${escapeHtml(course.description || "No course description has been provided.")}</p>
      <p class="ep-caption">${escapeHtml(course.curriculum)} · Alignment: ${escapeHtml(String(course.alignment_status).replaceAll("_", " "))}</p>
      ${enrolled && total ? epProgress(done, total, `${done} of ${total} lessons completed`) : `<p class="ep-caption">${total} lesson${total === 1 ? "" : "s"}</p>`}
      <div class="ep-actions"><button class="ep-button ep-button-primary" type="button" data-action="open-learning-course" data-course-id="${escapeHtml(course.id)}">Open course ${icon("arrow")}</button>
      ${canEnroll ? `<button class="ep-button ep-button-secondary" type="button" data-action="enroll-learning-course" data-course-id="${escapeHtml(course.id)}">Enroll</button>` : ""}</div>
    </div>
  </article>`;
}

export function renderLearningStudyPlan(data) {
  const items = Array.isArray(data.items) ? data.items : [];
  const courses = Array.isArray(data.courses) ? data.courses : [];
  const lessonOptions = courses.map((course) => {
    const lessons = Array.isArray(course.lessons) ? course.lessons : [];
    return lessons.length
      ? `<optgroup label="${escapeHtml(course.title)}">${lessons.map((lesson) =>
        `<option value="${escapeHtml(lesson.id)}">${escapeHtml(lesson.sequence)}. ${escapeHtml(lesson.title)}</option>`).join("")}</optgroup>`
      : "";
  }).join("");
  const completed = items.filter((item) => item.status === "completed").length;
  const minutes = items.reduce((total, item) => total + Number(item.planned_minutes || 0), 0);
  const rows = items.map((item) => {
    const date = new Date(`${item.planned_for}T00:00:00`);
    const done = item.status === "completed";
    return epRecord({
      title: item.title,
      detail: [Number.isNaN(date.getTime()) ? item.planned_for : date.toLocaleDateString(), `${Number(item.planned_minutes)} minutes`, item.course_title, item.lesson_title].filter(Boolean).join(" · "),
      iconName: done ? "check" : "calendar", tone: done ? "green" : "blue", badge: done ? "Complete" : "Planned", badgeTone: done ? "green" : "orange",
      actions: `<button class="ep-button ep-button-secondary" type="button" data-action="set-learning-plan-status" data-plan-id="${escapeHtml(item.id)}" data-plan-status="${done ? "planned" : "completed"}">${done ? "Reopen" : "Mark complete"}</button><button class="ep-button ep-button-secondary" type="button" data-action="delete-learning-plan-item" data-plan-id="${escapeHtml(item.id)}">Remove</button>`,
    });
  }).join("");
  return `<section class="ep-panel">${window.appShared.panelHeader(`My own activities · ${completed} of ${items.length} complete`, `<span class="ep-panel-note">${minutes} PLANNED MINUTES</span>`, "learning activity")}<div class="ep-card ep-panel-body">
      <div class="ep-record-list">${rows || '<p class="ep-empty-line">No activities yet. Add one below, or save a suggestion from the AI learning profile.</p>'}</div>
      <details class="ep-disclosure" ${items.length ? "" : "open"}><summary>Add an activity</summary><form class="ep-form" data-form="learning-study-plan"><div class="ep-fields">
        <label class="ep-field"><span>Activity</span><input name="title" maxlength="180" placeholder="What will you work on?" required></label>
        <label class="ep-field"><span>Plan for</span><input name="plannedFor" type="date" value="${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)}" required></label>
        <label class="ep-field"><span>Minutes</span><input name="plannedMinutes" type="number" min="5" max="240" value="20" required></label>
        <label class="ep-field"><span>Link to a lesson · optional</span><select name="lessonId"><option value="">Independent study</option>${lessonOptions}</select></label>
      </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Save activity</button></div></form></details>
      <p class="ep-caption">Marking an activity complete is your own update. It does not complete a course lesson or count as a grade.</p>
    </div></section>`;
}

export function renderLearningReadiness(data) {
  const assessments = Array.isArray(data.assessments) ? data.assessments : [];
  const rules = data.rules || {};
  const scheduleRule = rules.scheduledWindow ? "a scheduled exam window is configured" : "no exam schedule or opening window is configured";
  const timerRule = rules.timer ? "a timer is configured" : "no timer is configured";
  const attemptRule = Number.isInteger(rules.attemptLimit) ? `an attempt limit of ${rules.attemptLimit} is configured` : "no attempt limit is configured";
  const reviewRule = rules.teacherReviewRequired
    ? "automatic results remain provisional until educator review"
    : "educator review is not required by this assessment";
  const items = assessments.map((assessment) => {
    const objectives = Array.isArray(assessment.objectives) ? assessment.objectives : [];
    const latest = assessment.latestAttempt;
    return `<article class="ep-card ep-message"><div class="ep-row-head"><div><span class="ep-badge ep-tone-blue">${escapeHtml(assessment.course.subject)} · ${escapeHtml(assessment.course.grade)}</span><h2>${escapeHtml(assessment.title)}</h2></div><span class="ep-badge ${latest?.status === "teacher_reviewed" ? "ep-tone-green" : "ep-tone-orange"}">${latest ? escapeHtml(latest.status.replaceAll("_", " ")) : "Not attempted"}</span></div>
      <p>${escapeHtml(assessment.course.title)}${assessment.lessonTitle ? ` · ${escapeHtml(assessment.lessonTitle)}` : ""} · ${Number(assessment.questionCount)} questions</p>
      <div class="ep-record-list"><div class="ep-record"><span class="ep-record-copy"><strong>Recorded scope</strong><small>${objectives.length ? objectives.map(escapeHtml).join(" · ") : "No learning objectives are recorded for these questions."}</small></span></div>
      ${latest ? `<div class="ep-record"><span class="ep-record-copy"><strong>Most recent attempt</strong><small>${Number(assessment.attemptCount)} attempt(s) · ${latest.status === "teacher_reviewed" ? `reviewed score ${Number(latest.finalScore)}%` : `provisional automatic score ${Number(latest.autoScore)}%`} · ${new Date(latest.submittedAt).toLocaleString()}</small></span></div>` : '<div class="ep-record"><span class="ep-record-copy"><strong>Attempts</strong><small>No attempt has been submitted.</small></span></div>'}</div>
      <form class="ep-form" data-form="learning-readiness" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}"><fieldset class="ep-fields"><legend>Before you begin</legend>
        <label class="ep-check"><input type="checkbox" name="scopeReviewed" required><span>I have reviewed the recorded scope above.</span></label>
        <label class="ep-check"><input type="checkbox" name="rulesUnderstood" required><span>I understand that ${escapeHtml(scheduleRule)}, ${escapeHtml(timerRule)}, and ${escapeHtml(attemptRule)}.</span></label>
        <label class="ep-check"><input type="checkbox" name="provisionalUnderstood" required><span>I understand that ${escapeHtml(reviewRule)}.</span></label>
      </fieldset><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Begin this assessment ${icon("arrow")}</button></div></form></article>`;
  }).join("");
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("help")}<span>Only published assessments for courses you are enrolled in are listed. Readiness details come from the assessment record; individual accommodations are not configured here.</span></div>
    <section class="learning-review-list">${items || '<section class="ep-card ep-message"><h2>No published assessments available</h2><p>Enroll in a course with a published assessment to prepare here.</p><a class="ep-button ep-button-primary" href="#courses">Browse courses</a></section>'}</section>`;
}

export function renderLearningResultReview(data) {
  const attempts = Array.isArray(data.attempts) ? data.attempts : [];
  const items = attempts.map((attempt) => {
    const latest = attempt.latestRequest;
    const reviewers = Array.isArray(attempt.reviewers) ? attempt.reviewers : [];
    const eligible = attempt.status === "teacher_reviewed";
    const requestPending = latest?.status === "pending";
    const requestStatus = latest
      ? `<div class="inline-notice"><strong>Latest request: ${escapeHtml(latest.status.replaceAll("_", " "))}</strong>${latest.reviewerName ? ` · Assigned to ${escapeHtml(latest.reviewerName)}` : ""}${latest.response ? `<p>${escapeHtml(latest.response)}</p>` : ""}</div>`
      : "";
    const form = !eligible
      ? `<p class="ep-caption">${attempt.status === "pending_review" ? "This provisional result is already in the educator review queue; no recheck request is needed yet." : "A recheck can be requested after an educator has reviewed the result."}</p>`
      : requestPending
        ? '<p class="ep-caption">A recheck request is already with the assigned educator.</p>'
        : reviewers.length
          ? `<form class="ep-form" data-form="learning-result-review" data-attempt-id="${escapeHtml(attempt.id)}"><div class="ep-fields">
              <label class="ep-field"><span>Assigned educator</span><select name="reviewerId" required>${reviewers.map((reviewer) => `<option value="${escapeHtml(reviewer.id)}">${escapeHtml(reviewer.name)}</option>`).join("")}</select></label>
              <label class="ep-field"><span>Reason</span><select name="reason" required><option value="score_or_answer">I think an answer or score may be incorrect</option><option value="question_unclear">A question was unclear</option><option value="feedback_explanation">I would like the feedback explained</option><option value="other">Other</option></select></label>
              <label class="ep-field"><span>Details for the educator</span><textarea name="details" rows="3" maxlength="1000" required placeholder="Describe the question or result you would like rechecked."></textarea></label>
            </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Send recheck request ${icon("arrow")}</button></div></form>`
          : '<p class="ep-caption">No educator is assigned to this course yet. Contact the academy administrator to assign a reviewer.</p>';
    return `<article class="ep-card ep-message"><div class="ep-row-head"><div><span class="ep-badge ep-tone-blue">${escapeHtml(attempt.course.subject)} · ${escapeHtml(attempt.assessment.kind)}</span><h2>${escapeHtml(attempt.assessment.title)}</h2></div><span class="ep-badge ${eligible ? "ep-tone-green" : "ep-tone-orange"}">${escapeHtml(attempt.status.replaceAll("_", " "))}</span></div>
      <p>${escapeHtml(attempt.course.title)}${attempt.learnerName ? ` · ${escapeHtml(attempt.learnerName)}` : ""} · submitted ${new Date(attempt.submittedAt).toLocaleString()}</p>
      <p>${eligible ? `Teacher-reviewed score: ${Number(attempt.finalScore)}%` : `Provisional automatic score: ${Number(attempt.autoScore)}%`}</p>
      ${latest ? `<section class="ep-panel">${window.appShared.panelHeader("Recheck history")}<div class="ep-card ep-panel-body"><p>${escapeHtml(latest.reason.replaceAll("_", " "))} · ${escapeHtml(latest.details)}</p>${requestStatus}</div></section>` : ""}
      ${form}</article>`;
  }).join("");
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("help")}<span>Requests are sent to educators assigned to the course and appear in their review queue. Only a teacher-reviewed, non-diagnostic result can be rechecked. An educator may confirm the score, update it, or decline with an explanation.</span></div>
    <section class="learning-review-list">${items || '<section class="ep-card ep-message"><h2>No results available for review</h2><p>Submit an assessment and wait for an educator review before requesting a recheck.</p><a class="ep-button ep-button-primary" href="#assessments">Open assessments</a></section>'}</section>`;
}

export function learningServiceError(message) {
  return epPage(`<section class="ep-card ep-gate">${epIconBadge("info", "orange")}<h2>This page cannot be shown yet</h2><p role="alert">${escapeHtml(message)}</p><a class="ep-button ep-button-secondary" href="#${window.appShared.workspaceHomeRoute()}">Back to workspace ${icon("arrow")}</a></section>`);
}

const originalContentNotice = noticeLine("Courses are original EduPilot resources. A board or grade label shows the intended audience only; it does not mean official approval.");

function attemptStatus(attempt) {
  if (attempt.kind === "diagnostic") return ["Not graded", "slate"];
  return attempt.status === "teacher_reviewed" ? ["Teacher reviewed", "green"] : [String(attempt.status).replaceAll("_", " "), "orange"];
}

const recordDay = (value) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const evidenceTable = (rows) => block.table(["Date", "Subject", "Topic", "Score", "Checked by"], rows.map((entry) => [
  recordDay(entry.created_at), entry.subject, entry.topic, `${entry.score}%`, entry.verification_status === "teacher_reviewed" ? "Teacher reviewed" : "Self-reported"]), { primary: true });

registerDownload("learning-passport", async () => {
  const data = await window.edupilotApi.request("/api/interop/passport");
  return {
    title: `Learning passport · ${data.subject.name}`,
    subtitle: "Learning record",
    fileName: `Learning passport - ${data.subject.name}`,
    meta: [["Name", data.subject.name], ["Prepared", recordDay(new Date())]],
    blocks: [
      block.charts(
        chart.bars("Scores by topic", data.evidence.map((entry) => [entry.topic, entry.score, `${entry.score}%`]), { max: 100 }),
        chart.donut("Checked by", [["Teacher reviewed", data.evidence.filter((entry) => entry.verification_status === "teacher_reviewed").length, "good"], ["Self-reported", data.evidence.filter((entry) => entry.verification_status !== "teacher_reviewed").length, "neutral"]])),
      block.heading("Learning evidence"), evidenceTable(data.evidence) || block.text("No learning evidence recorded yet.")],
    footer: "A draft record made from this EduPilot account. It is not a certified transcript.",
  };
});

function learningReportDocument(report) {
  const { totals } = report;
  return {
    title: "Learning report",
    subtitle: currentApiUser()?.name || "",
    fileName: `Learning report ${currentApiUser()?.name || ""}`,
    meta: [["Prepared", recordDay(new Date())]],
    blocks: [
      block.stats([["Enrolled courses", totals.enrolledCourses], ["Lessons completed", totals.completedLessons], ["Results awaiting review", totals.pendingReviews], ["Teacher-reviewed results", totals.teacherReviewedAttempts]]),
      block.charts(
        chart.bars("Course progress", report.courses.filter((course) => Number(course.lesson_count)).map((course) => [course.title, (Number(course.completed_lessons) / Number(course.lesson_count)) * 100, `${Number(course.completed_lessons)} of ${Number(course.lesson_count)}`]), { max: 100 }),
        chart.bars("Teacher-reviewed skills (latest)", report.objectiveEvidence.map((item) => [item.objective, item.latest_score, `${item.latest_score}%`]), { max: 100, tone: "two" })),
      ...block.section("Course progress", block.table(["Course", "Subject", "Lessons completed", "Lessons"], report.courses.map((course) => [course.title, course.subject, Number(course.completed_lessons), Number(course.lesson_count)]))),
      ...block.section("Skills your teacher has reviewed", block.table(["Skill", "Course", "Latest", "Average", "Attempts"], report.objectiveEvidence.map((item) => [item.objective, item.course_title, `${item.latest_score}%`, `${item.average_score}%`, Number(item.reviewed_attempts)]))),
      ...block.section("Assessment attempts", block.table(["Assessment", "Course", "Score", "Status"], report.attempts.map((attempt) => [attempt.assessment_title, attempt.course_title,
        attempt.kind === "diagnostic" ? "" : `${attempt.status === "teacher_reviewed" ? attempt.final_score : attempt.auto_score}%`,
        attempt.kind === "diagnostic" ? "Starting check" : attempt.status === "teacher_reviewed" ? "Reviewed" : "Provisional"]))),
      ...block.section("Learning evidence", evidenceTable(report.evidence)).map((item) => (item.type === "table" ? { ...item, primary: false } : item)),
    ],
    footer: "Only teacher-reviewed results count as verified. Finishing lessons and starting checks do not prove mastery.",
  };
}

function learningStats(totals) {
  return `<div class="ep-grid ep-stats">
    ${epStat({ value: totals.enrolledCourses, label: "Enrolled courses", iconName: "graduation-cap", tone: "blue" })}
    ${epStat({ value: totals.completedLessons, label: "Lessons completed", iconName: "circle-check", tone: "green" })}
    ${epStat({ value: totals.pendingReviews, label: "Results awaiting review", iconName: "clock", tone: "orange" })}
    ${epStat({ value: totals.teacherReviewedAttempts, label: "Teacher-reviewed results", iconName: "trophy", tone: "purple" })}
  </div>`;
}

function lessonRecord(lesson, canOpen) {
  const done = lesson.progress_status === "completed";
  return epRecord({
    title: `${lesson.sequence_number}. ${lesson.title}`,
    detail: `${lesson.summary ? `${lesson.summary} · ` : ""}${lesson.estimated_minutes} min`,
    iconName: done ? "check" : canOpen ? "play" : "lock", tone: done ? "green" : "blue",
    badge: done ? "Completed" : String(lesson.progress_status).replaceAll("_", " "), badgeTone: done ? "green" : "slate",
    actions: canOpen ? `<button class="ep-button ep-button-secondary" type="button" data-action="open-learning-lesson" data-lesson-id="${escapeHtml(lesson.id)}">${done ? "Read again" : "Open lesson"}</button>` : "",
  });
}

function assessmentRecord(assessment, canStart) {
  const looks = { diagnostic: ["chart", "teal", "A starting point, not a grade"], practice: ["sparkles", "purple", "Guided practice"] };
  const [iconName, tone, detail] = looks[assessment.kind] ?? ["clipboard-check", "blue", "Checked automatically, then reviewed by a teacher"];
  return epRecord({
    title: assessment.title, detail, iconName, tone, badge: assessment.kind,
    actions: canStart ? `<button class="ep-button ep-button-primary" type="button" data-action="start-learning-assessment" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}">Start ${icon("arrow")}</button>` : "",
  });
}

function studentDashboard(courses, totals) {
  const rewards = window.appShared.isServerStudentRewardsEnabled() && window.appShared.getStudentRewardSnapshot();
  const nextLink = (href, label) => `<a class="ep-pill-link" href="${href}">${label} ${icon("arrow")}</a>`;
  return `${learningStats(totals)}
    <section class="ep-panel">${window.appShared.panelHeader("My courses", nextLink("#courses", "Course catalog"))}
      ${courses.length ? `<div class="ep-grid ep-grid-2 ep-course-grid">${courses.map((course) => learningCourseCard(course, true)).join("")}</div>`
    : epEmptyState({ title: "Start with a course", text: "Enroll in a free course to open its lessons and practice.", action: `<a class="ep-button ep-button-primary" href="#courses">Browse courses ${icon("arrow")}</a>` })}
    </section>
    ${rewards ? `<section class="ep-panel">${window.appShared.panelHeader("Rewards and achievements", nextLink("#challenges", "All challenges"), "achievement")}
      ${renderStudentRewardsPanel()}
      <div class="ep-grid ep-grid-3">${renderStudentChallengeCards(3)}</div></section>` : ""}
    <section class="ep-panel">${window.appShared.panelHeader("Study and assessments", "", "assessment")}<div class="ep-grid ep-grid-3">
      ${epActionCard({ title: "Starting check", text: "Find out what you already know. It is not graded.", iconName: "chart", tone: "teal", href: "#diagnostic", linkLabel: "Start" })}
      ${epActionCard({ title: "Study plan", text: "Plan what you will work on and when.", iconName: "calendar-check", tone: "blue", href: "#study-plan", linkLabel: "View plan" })}
      ${epActionCard({ title: "Learning report", text: "See your lessons, results and teacher reviews.", iconName: "award", tone: "purple", href: "#progress", linkLabel: "Open report" })}
    </div></section>
    <p class="ep-caption">Only your recorded activity is shown. Automatic results stay provisional until a teacher reviews them.</p>`;
}

export async function renderLearningService(route) {
  const app = document.querySelector("#app");
  const titles = {
    dashboard: "My learning",
    courses: "Course catalog",
    "course-detail": "Course overview",
    "learner-catalog": "My courses",
    lesson: "Lesson",
    diagnostic: "Starting check",
    "diagnostic-question": "Starting check",
    practice: "Guided practice",
    assessments: "Assessments",
    "assessment-attempt": "Assessment",
    results: "Learning result",
    progress: "Learning report",
    "parent-report": "Family learning report",
    "marking-queue": "Teacher review queue",
    "academic-studio": "Course authoring",
    "source-viewer": "Source evidence",
    "study-plan": "Study plan",
    "exam-readiness": "Assessment readiness",
    "result-review": "Request a result recheck",
  };
  const subtitle = "COURSES, LESSONS AND PROGRESS";
  const initialRoute = window.location.hash.slice(1) || "dashboard";
  app.innerHTML = window.appShared.renderShell(epLoading("Loading learning records…"), titles[route], subtitle);
  try {
    let content = "";
    if (route === "source-viewer") {
      const courseId = sessionStorage.getItem(learningContextKeys.course);
      const lessonId = sessionStorage.getItem(learningContextKeys.lesson);
      if (!courseId || !lessonId) throw new Error("Open a published course lesson first to view its source evidence.");
      const data = await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}`);
      const lesson = data.lessons.find((item) => item.id === lessonId);
      if (!lesson || !lesson.content) throw new Error("This lesson is unavailable. Enroll in its course or select another lesson.");
      const sourceLink = lesson.source_url
        ? `<a class="ep-button ep-button-secondary" href="${escapeHtml(lesson.source_url)}" target="_blank" rel="noopener noreferrer">Open author-provided source ${icon("arrow")}</a>`
        : "";
      const metadata = [
        ["Course", data.course.title, "book-open"],
        ["Lesson", lesson.title, "file"],
        ["Content origin", data.course.content_origin, "info"],
        ["Curriculum alignment", data.course.alignment_status, "layers"],
        ["Source", lesson.source_label, "book-open"],
        ["Edition", lesson.source_edition, "calendar"],
        ["Page or section", lesson.source_page, "file"],
        ["Rights / license reference", lesson.license_reference, "shield"],
        ["Provenance note", lesson.provenance_note, "message"],
      ].map(([title, value, iconName]) => epRecord({ title, detail: value || "Not recorded by the author", iconName, tone: value ? "blue" : "slate" })).join("");
      content = `${noticeLine("Source details are entered by the author. They are not proof of a license or official curriculum alignment, and missing details are shown as missing.")}
        <div class="ep-split ep-panel-grid">
          ${panel("Source details", `<div class="ep-record-list">${metadata}</div>${sourceLink ? `<div class="ep-actions">${sourceLink}</div>` : ""}`, "", "reference")}
          ${panel("Lesson text", `<div class="ep-reading">${learningParagraphs(lesson.content)}</div>`)}
        </div>
        <div class="ep-actions"><a class="ep-button ep-button-secondary" href="#lesson">Return to lesson</a><a class="ep-button ep-button-secondary" href="#course-detail">Course details</a></div>`;
    } else if (route === "study-plan") {
      content = signInGate("Student sign-in required", "Study plan entries belong to an individual learner account.", "#student-login", "Student sign in");
    } else if (route === "exam-readiness") {
      if (sessionStorage.getItem("edupilotRole") !== "student") {
        content = signInGate("Student sign-in required", "Assessment readiness is available to enrolled learners.", "#student-login", "Student sign in");
      } else {
        const data = await window.edupilotApi.request("/api/learning/readiness");
        content = renderLearningReadiness(data);
      }
    } else if (route === "result-review") {
      if (!["student", "parent"].includes(sessionStorage.getItem("edupilotRole"))) {
        content = signInGate("Student or linked parent sign-in required", "Assessment recheck requests are available to the learner or an actively linked parent.", "#login", "Sign in");
      } else {
        const data = await window.edupilotApi.request("/api/learning/result-review");
        content = renderLearningResultReview(data);
      }
    } else if (route === "courses" || route === "learner-catalog") {
      const data = await window.edupilotApi.request("/api/learning/courses");
      const courses = route === "learner-catalog"
        ? data.courses.filter((course) => course.enrollment_status === "active")
        : data.courses.filter((course) => course.status === "published");
      content = `${originalContentNotice}
        ${courses.length ? `<div class="ep-grid ep-grid-2 ep-course-grid">${courses.map((course) => learningCourseCard(course, route === "learner-catalog")).join("")}</div>`
    : route === "learner-catalog"
      ? epEmptyState({ title: "You have not joined a course yet", text: "Choose a free course from the catalog to see it here.", action: `<a class="ep-button ep-button-primary" href="#courses">Browse courses ${icon("arrow")}</a>` })
      : epEmptyState({ title: "No courses available yet", text: "Published courses will appear here." })}`;
    } else if (route === "dashboard") {
      const [courseData, reportData] = await Promise.all([
        window.edupilotApi.request("/api/learning/courses"),
        window.edupilotApi.request("/api/learning/report"),
      ]);
      content = studentDashboard(courseData.courses.filter((course) => course.enrollment_status === "active"), reportData.report.totals);
    } else if (route === "course-detail" || route === "lesson" || route === "diagnostic" || route === "diagnostic-question" || route === "assessment-attempt" || route === "practice" || route === "assessments") {
      let courseId = sessionStorage.getItem(learningContextKeys.course);
      if (!courseId) {
        const courses = await window.edupilotApi.request("/api/learning/courses");
        courseId = courses.courses.find((course) => course.status === "published")?.id;
        if (courseId) sessionStorage.setItem(learningContextKeys.course, courseId);
      }
      if (!courseId) throw new Error("No published learning course is available.");
      const courseData = await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}`);
      const course = courseData.course;
      const currentRole = sessionStorage.getItem("edupilotRole");
      const enrolled = Boolean(course.enrolled);
      if (route === "course-detail") {
        const canOpen = enrolled || Boolean(course.staff_access);
        const completed = courseData.lessons.filter((lesson) => lesson.progress_status === "completed").length;
        const published = courseData.assessments.filter((assessment) => assessment.status === "published");
        content = `<section class="ep-portal-hero"><div><span>${escapeHtml(course.subject)} · ${escapeHtml(course.grade)} · ${escapeHtml(course.curriculum)}</span><h2>${escapeHtml(course.title)}</h2><p>${escapeHtml(course.description)}</p>
          ${!enrolled && currentRole === "student" ? `<button class="ep-button ep-button-secondary" type="button" data-action="enroll-learning-course" data-course-id="${escapeHtml(course.id)}">Enroll in this free course ${icon("arrow")}</button><p>Enroll to unlock the lessons, practice and saved progress.</p>` : ""}</div></section>
          ${panel("Lessons", `${enrolled && courseData.lessons.length ? epProgress(completed, courseData.lessons.length, `${completed} of ${courseData.lessons.length} lessons completed`) : ""}<div class="ep-record-list">${courseData.lessons.map((lesson) => lessonRecord(lesson, canOpen)).join("") || '<p class="ep-empty-line">No published lessons are available.</p>'}</div>`, "", "course")}
          ${panel("Checks and practice", `<div class="ep-record-list">${published.map((assessment) => assessmentRecord(assessment, enrolled)).join("") || '<p class="ep-empty-line">No checks are published for this course yet.</p>'}</div>`, "", "assessment")}
          ${noticeLine(`${escapeHtml(course.content_origin)}. Curriculum alignment: ${escapeHtml(String(course.alignment_status).replaceAll("_", " "))}; no official approval is claimed.`)}`;
      } else if (route === "lesson") {
        const lessonId = sessionStorage.getItem(learningContextKeys.lesson);
        const index = courseData.lessons.findIndex((item) => item.id === lessonId);
        const lesson = courseData.lessons[index];
        if (!lesson || !lesson.content) throw new Error("Open a lesson from a course you are enrolled in.");
        const done = lesson.progress_status === "completed";
        const next = courseData.lessons[index + 1];
        content = `<div class="ep-lesson-layout">
          ${panel(`Lesson ${lesson.sequence_number}`, `<h2 class="ep-lesson-title">${escapeHtml(lesson.title)}</h2>${lesson.summary ? `<p>${escapeHtml(lesson.summary)}</p>` : ""}<div class="ep-reading">${learningParagraphs(lesson.content)}</div>
            <div class="ep-form-footer">${currentRole === "student" ? `<button class="ep-button ep-button-primary" type="button" data-action="complete-learning-lesson" data-course-id="${escapeHtml(course.id)}" data-lesson-id="${escapeHtml(lesson.id)}" ${done ? "disabled" : ""}>${icon("check")} ${done ? "Lesson completed" : "Mark lesson complete"}</button>` : ""}
            ${next && done ? `<button class="ep-button ep-button-secondary" type="button" data-action="open-learning-lesson" data-lesson-id="${escapeHtml(next.id)}">Next lesson ${icon("arrow")}</button>` : ""}</div>`, epBadge(`${lesson.estimated_minutes} min`, "blue", "clock"), "lesson")}
          <aside class="ep-stack">
            ${lesson.objectives?.length ? panel("What you will learn", `<ul class="ep-plan-features">${lesson.objectives.map((objective) => `<li>${icon("target")}${escapeHtml(objective)}</li>`).join("")}</ul>`, "", "goal") : ""}
            ${panel("Continue", `<a class="ep-button ep-button-secondary" href="#practice">${icon("sparkles")} Open practice</a><a class="ep-button ep-button-secondary" href="#tutor">${icon("message")} Ask the AI tutor</a><a class="ep-button ep-button-secondary" href="#source-viewer">${icon("file")} View lesson source</a><a class="ep-button ep-button-secondary" href="#course-detail">${icon("book-open")} Back to course</a>`, "", "workflow")}
          </aside></div>
          <p class="ep-caption">${escapeHtml(course.title)} is original teaching material, not an approved board textbook or syllabus.</p>`;
      } else if (route === "diagnostic" || route === "assessments" || route === "practice") {
        const assessments = courseData.assessments.filter((assessment) =>
          assessment.status === "published" &&
          (route === "diagnostic" ? assessment.kind === "diagnostic"
            : route === "practice" ? assessment.kind === "practice"
              : assessment.kind !== "diagnostic"),
        );
        const heading = route === "diagnostic" ? "Starting checks" : route === "practice" ? "Guided practice" : "Course assessments";
        content = `${noticeLine(route === "diagnostic" ? "A starting check shows what you already know. It is never graded." : "Your attempts are saved. Scores are provisional until a teacher reviews them.")}
          ${panel(heading, `<div class="ep-row-head"><h3>${escapeHtml(course.title)}</h3><a class="ep-pill-link" href="#courses">Choose another course ${icon("arrow")}</a></div>
          <div class="ep-record-list">${assessments.map((assessment) => assessmentRecord(assessment, enrolled)).join("") || '<p class="ep-empty-line">Nothing is published here for this course yet.</p>'}</div>
          ${!enrolled && assessments.length && currentRole === "student" ? `<div class="ep-actions"><button class="ep-button ep-button-primary" type="button" data-action="enroll-learning-course" data-course-id="${escapeHtml(course.id)}">Enroll to start</button></div>` : ""}`, "", "assessment")}
          ${route === "assessments" ? `<div class="ep-grid ep-grid-3">
            ${epActionCard({ title: "Assessment readiness", text: "Check the scope and rules before you begin.", iconName: "clipboard-list", tone: "teal", href: "#exam-readiness", linkLabel: "Get ready" })}
            ${epActionCard({ title: "Assignments", text: "Homework set by your educators.", iconName: "file-up", tone: "purple", href: "#assignments-hub", linkLabel: "Open assignments" })}
            ${epActionCard({ title: "Result recheck", text: "Ask an educator to look at a reviewed result again.", iconName: "refresh", tone: "orange", href: "#result-review", linkLabel: "Request recheck" })}
          </div>` : ""}`;
      } else {
        const assessmentId = sessionStorage.getItem(learningContextKeys.assessment);
        const assessmentData = assessmentId
          ? await window.edupilotApi.request(`/api/learning/assessments/${encodeURIComponent(assessmentId)}`)
          : null;
        if (!assessmentData) throw new Error("Choose an assessment from the course page first.");
        const assessment = assessmentData.assessment;
        content = `${noticeLine(assessment.kind === "diagnostic" ? "This is a starting check. It is not graded." : "Answers are checked automatically, then stay provisional until a teacher or tutor reviews the result.")}
          ${panel(escapeHtml(assessment.title), `<form class="ep-form" data-form="learning-assessment-attempt" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}">
          ${assessment.questions.map((question, index) => `<fieldset class="ep-question"><legend><span>${index + 1}</span>${escapeHtml(question.prompt)}</legend><div class="ep-choice-list">${question.choices.map((choice, choiceIndex) => `<label class="ep-choice"><input type="radio" name="answer-${escapeHtml(question.id)}" value="${choiceIndex}" required><span>${String.fromCharCode(65 + choiceIndex)}. ${escapeHtml(choice)}</span></label>`).join("")}</div></fieldset>`).join("")}
          <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Submit answers ${icon("arrow")}</button></div></form>`, `<span class="ep-panel-note">${assessment.questions.length} QUESTION${assessment.questions.length === 1 ? "" : "S"}</span>`, "assessment")}`;
      }
    } else if (route === "progress" || route === "results" || route === "parent-report") {
      const role = sessionStorage.getItem("edupilotRole");
      if (route === "parent-report" && role === "parent") {
        const reportData = await window.edupilotApi.request("/api/schoolwork/reports");
        content = `${window.appShared.renderSchoolworkReport(reportData.rows, "parent")}<p class="ep-caption">${escapeHtml(reportData.notice)}</p>`;
      } else if (route === "results") {
        const attemptId = sessionStorage.getItem(learningContextKeys.attempt);
        if (!attemptId) throw new Error("No submitted learning result is selected.");
        const data = await window.edupilotApi.request(`/api/learning/attempts/${encodeURIComponent(attemptId)}`);
        const attempt = data.attempt;
        const isDiagnostic = attempt.assessment.kind === "diagnostic";
        const reviewed = attempt.status === "teacher_reviewed";
        const score = Number(reviewed ? attempt.finalScore : attempt.autoScore);
        const tone = isDiagnostic ? "teal" : reviewed ? "green" : "orange";
        content = `<section class="ep-card ep-result ep-tone-${tone}">
            ${isDiagnostic ? epIconBadge("chart", tone) : `<div class="ep-ring" style="--value:${score}"><strong>${score}%</strong></div>`}
            <div>${epBadge(isDiagnostic ? "Starting check · not graded" : reviewed ? "Teacher-reviewed result" : "Provisional result", tone)}<h2>${escapeHtml(attempt.assessment.title)}</h2>
            <p>${isDiagnostic ? "A snapshot of what you know now. It does not count as a grade." : reviewed ? "A teacher or tutor has reviewed this result." : "This score was checked automatically. A teacher or tutor still needs to review it."}</p>
            <p class="ep-caption">${escapeHtml(attempt.course.title)} · ${escapeHtml(attempt.course.subject)} · Submitted ${new Date(attempt.submittedAt).toLocaleString()}</p></div></section>
          ${attempt.feedback ? epNotice("Teacher feedback", escapeHtml(attempt.feedback), { iconName: "message", tone: "purple" }) : ""}
          ${panel("Answer review", `<div class="ep-record-list">${attempt.questions.map((question, index) => {
    const correct = question.selectedIndex === question.correctIndex;
    return epRecord({
      title: `${index + 1}. ${question.prompt}`,
      detail: `Your answer: ${question.choices[question.selectedIndex] ?? "No answer"}${correct ? "" : ` · Suggested answer: ${question.choices[question.correctIndex]}`}${question.explanation ? ` · ${question.explanation}` : ""}`,
      iconName: correct ? "check" : "refresh", tone: correct ? "green" : "orange", badge: correct ? "Correct" : "Review this",
    });
  }).join("")}</div>`, "", "assessment")}
          <div class="ep-actions"><a class="ep-button ep-button-primary" href="#progress">Open learning report ${icon("arrow")}</a>${reviewed && !isDiagnostic ? '<a class="ep-button ep-button-secondary" href="#result-review">Request a result recheck</a>' : ""}<a class="ep-button ep-button-secondary" href="#course-detail">Return to course</a></div>`;      } else {
        const data = await window.edupilotApi.request("/api/learning/report");
        const report = data.report;
        const reviewedEvidence = report.evidence.filter((entry) => entry.verification_status === "teacher_reviewed");
        const selfReported = report.evidence.filter((entry) => entry.verification_status !== "teacher_reviewed");
        const list = (rows, empty = "") => `<div class="ep-record-list">${rows.join("") || `<p class="ep-empty-line">${empty}</p>`}</div>`;
        registerDownload("learning-progress", () => learningReportDocument(report));
        content = `<div class="ep-actions">${downloadButton("learning-progress")}</div>${noticeLine("This report uses your recorded activity. Only teacher-reviewed results count as verified; finishing lessons and starting checks do not prove mastery.")}
          ${learningStats(report.totals)}
          ${panel("Course progress", report.courses.length ? `<div class="ep-grid ep-grid-2">${report.courses.map((course) => `<article class="ep-item-card"><div class="ep-row-head"><h3>${escapeHtml(course.title)}</h3>${epBadge(course.subject)}</div>${epProgress(Number(course.completed_lessons), Number(course.lesson_count), `${course.completed_lessons} of ${course.lesson_count} lessons completed`)}<div class="ep-actions"><button class="ep-button ep-button-secondary" type="button" data-action="open-learning-course" data-course-id="${escapeHtml(course.id)}">Open course ${icon("arrow")}</button></div></article>`).join("")}</div>` : '<p class="ep-empty-line">You are not enrolled in a course yet.</p>', "", "course")}
          <div class="ep-split ep-panel-grid">
            ${panel("Skills your teacher has reviewed", list(report.objectiveEvidence.map((item) => epRecord({
    title: item.objective, detail: `${item.course_title} · latest ${item.latest_score}% · average ${item.average_score}% over ${item.reviewed_attempts} reviewed attempt(s)`,
    iconName: "target", tone: "green", badge: "Reviewed",
  })), "No teacher-reviewed skills yet."), "", "teacher reviewed")}
            ${panel("Assessment attempts", list(report.attempts.map((attempt) => {
    const [badge, badgeTone] = attemptStatus(attempt);
    const score = attempt.kind === "diagnostic" ? "starting check" : attempt.status === "teacher_reviewed" ? `${attempt.final_score}% reviewed` : `${attempt.auto_score}% provisional`;
    return epRecord({
      title: attempt.assessment_title, detail: `${attempt.course_title} · ${score}`, iconName: "clipboard-check", tone: "purple", badge, badgeTone,
      actions: `<button class="ep-button ep-button-secondary" type="button" data-action="open-learning-attempt" data-attempt-id="${escapeHtml(attempt.id)}">View result</button>`,
    });
  }), "You have not submitted any attempts yet."), "", "assessment")}
          </div>
          ${reviewedEvidence.length ? panel("Verified evidence", list(reviewedEvidence.map((entry) => epRecord({ title: `${entry.topic} · ${entry.subject}`, detail: `${entry.score}% · reviewed ${new Date(entry.created_at).toLocaleString()}`, iconName: "shield", tone: "green", badge: "Teacher reviewed" })))) : ""}
          ${selfReported.length ? panel("Self-reported evidence", list(selfReported.map((entry) => epRecord({ title: `${entry.topic} · ${entry.subject}`, detail: `${entry.score}% · self-reported`, iconName: "file", tone: "slate", badge: "Not verified" })))) : ""}`;
      }
    } else if (route === "marking-queue") {
      const [data, recheckData] = await Promise.all([
        window.edupilotApi.request("/api/learning/reviews"),
        window.edupilotApi.request("/api/learning/review-requests"),
      ]);
      const recheckRequests = recheckData.requests.map((request) => `<article class="ep-card ep-message"><span class="ep-badge ep-tone-blue">${escapeHtml(request.subject)} · ${escapeHtml(request.courseTitle)}</span><h2>${escapeHtml(request.learner.name)} · ${escapeHtml(request.assessmentTitle)}</h2><p>${escapeHtml(request.requesterName)} requested a recheck · current reviewed score ${Number(request.finalScore)}% · ${new Date(request.createdAt).toLocaleString()}</p><p><strong>Reason:</strong> ${escapeHtml(request.reason.replaceAll("_", " "))}</p><p>${escapeHtml(request.details)}</p>
        <form class="ep-form" data-form="learning-result-review-decision" data-review-request-id="${escapeHtml(request.id)}"><div class="ep-fields">
          <label class="ep-field"><span>Decision</span><select name="decision"><option value="no_change">Rechecked · keep current score</option><option value="score_updated">Rechecked · update score</option><option value="declined">Decline this request</option></select></label>
          <label class="ep-field"><span>Revised score · only if updating</span><input type="number" name="revisedScore" min="0" max="100" step="1"></label>
          <label class="ep-field"><span>Response to learner / parent</span><textarea name="response" rows="3" maxlength="1000" required></textarea></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Resolve recheck request ${icon("arrow")}</button></div></form></article>`).join("");
      content = `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("help")}<span>Only attempts for courses assigned to your teacher/tutor account are shown. Review decisions are recorded with your account and do not represent certified grades.</span></div>
        <section class="ep-panel">${window.appShared.panelHeader("Learner result recheck requests")}<div class="ep-card ep-panel-body"><div class="learning-review-list">${recheckRequests || '<p class="ep-empty-line">No result recheck requests are assigned to you.</p>'}</div></div></section>
        <section class="learning-review-list">${data.reviews.length ? data.reviews.map((review) => `<article class="ep-card ep-message"><span class="ep-badge ep-tone-blue">${escapeHtml(review.course.subject)} · ${escapeHtml(review.course.grade)}</span><h2>${escapeHtml(review.learner.name)} · ${escapeHtml(review.assessment.title)}</h2><p>${escapeHtml(review.course.title)} · Automatic score ${review.autoScore}% · ${new Date(review.submittedAt).toLocaleString()}</p>
          <div>${review.questions.map((question, index) => `<div class="review-question"><strong>${index + 1}. ${escapeHtml(question.prompt)}</strong><small>Selected: ${escapeHtml(question.choices[question.selectedIndex] ?? "No answer")} · Correct: ${escapeHtml(question.choices[question.answerIndex])}</small><small>${escapeHtml(question.explanation)}</small></div>`).join("")}</div>
          <form class="ep-form" data-form="learning-review" data-attempt-id="${escapeHtml(review.attemptId)}"><div class="ep-fields"><label class="ep-field"><span>Decision</span><select name="decision"><option value="approved">Approve reviewed result</option><option value="needs_revision">Return for revision</option></select></label><label class="ep-field"><span>Final score (0–100)</span><input type="number" name="finalScore" min="0" max="100" step="1" value="${review.autoScore}" required></label><label class="ep-field"><span>Review feedback</span><textarea name="feedback" rows="2" maxlength="1000" required></textarea></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-primary" type="submit">Save review ${icon("arrow")}</button></div></form></article>`).join("") : '<section class="ep-card ep-message"><h2>Review queue is clear</h2><p>No pending attempts exist for courses assigned to you.</p></section>'}</section>`;
    } else if (route === "academic-studio") {
      const [data, staffData] = await Promise.all([
        window.edupilotApi.request("/api/learning/courses"),
        sessionStorage.getItem("edupilotRole") === "admin"
          ? window.edupilotApi.request("/api/learning/staff")
          : Promise.resolve({ staff: [] }),
      ]);
      const isAdmin = sessionStorage.getItem("edupilotRole") === "admin";
      const courses = data.courses.filter((course) => isAdmin || course.status !== "published" || course.created_by === currentApiUserId());
      const selectedId = sessionStorage.getItem(learningContextKeys.authorCourse);
      const selected = courses.find((course) => course.id === selectedId);
      content = `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("help")}<span>Authors submit original content. Publishing makes it available in your organization but does not certify curriculum alignment. A separate content reviewer must publish content-authored drafts.</span></div>
        <section class="ep-panel">${window.appShared.panelHeader("Create a course draft")}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="learning-course-create"><div class="ep-fields"><label class="ep-field"><span>Course code</span><input name="courseCode" maxlength="64" required></label><label class="ep-field"><span>Title</span><input name="title" maxlength="180" required></label><label class="ep-field"><span>Subject</span><input name="subject" maxlength="100" required></label><label class="ep-field"><span>Grade</span><input name="grade" maxlength="80" required></label><label class="ep-field"><span>Curriculum mapping label</span><input name="curriculum" maxlength="180" placeholder="Mapping status remains unverified" required></label><label class="ep-field"><span>Description</span><textarea name="description" rows="2" maxlength="1200"></textarea></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-primary" type="submit">Create draft ${icon("arrow")}</button></div></form></div></section>
        <section class="ep-panel">${window.appShared.panelHeader("Drafts and authored courses")}<div class="ep-card ep-panel-body">${courses.length ? courses.map((course) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml(course.course_code)} · ${escapeHtml(course.status)} · ${escapeHtml(course.alignment_status)}${isAdmin ? ` · ${course.public_listing ? "Publicly listed" : "Private listing"}` : ""}</small></span><button class="ep-button ep-button-secondary" type="button" data-action="select-author-course" data-course-id="${escapeHtml(course.id)}">Manage content</button>${isAdmin && course.status === "published" ? `<button class="ep-button ep-button-secondary" type="button" data-action="toggle-learning-public-course" data-course-id="${escapeHtml(course.id)}" data-public-listing="${course.public_listing}">${course.public_listing ? "Remove public listing" : "List publicly"}</button>` : ""}</article>`).join("") : "<p>No drafts yet.</p>"}</div></section>
        ${selected ? `<section class="ep-panel">${window.appShared.panelHeader(`Add lesson · ${escapeHtml(selected.title)}`)}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="learning-lesson-create" data-course-id="${escapeHtml(selected.id)}"><div class="ep-fields"><label class="ep-field"><span>Sequence number</span><input type="number" name="sequence" min="1" step="1" required></label><label class="ep-field"><span>Lesson title</span><input name="title" maxlength="180" required></label><label class="ep-field"><span>Summary</span><input name="summary" maxlength="1000"></label><label class="ep-field"><span>Estimated minutes</span><input type="number" name="estimatedMinutes" min="1" max="240" value="10" required></label><label class="ep-field"><span>Objectives · one per line</span><textarea name="objectives" rows="3"></textarea></label><label class="ep-field"><span>Original lesson content</span><textarea name="content" rows="8" maxlength="20000" required></textarea></label><label class="ep-field"><span>Source title or publisher</span><input name="sourceLabel" maxlength="180"></label><label class="ep-field"><span>Source URL · HTTPS only</span><input name="sourceUrl" type="url" maxlength="1000" placeholder="https://..."></label><label class="ep-field"><span>Edition / publication date</span><input name="sourceEdition" maxlength="160"></label><label class="ep-field"><span>Page or section</span><input name="sourcePage" maxlength="120"></label><label class="ep-field"><span>Rights / license reference</span><input name="licenseReference" maxlength="1000"></label><label class="ep-field"><span>Provenance notes</span><textarea name="provenanceNote" rows="2" maxlength="1200"></textarea></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-primary" type="submit">Save draft lesson ${icon("arrow")}</button></div></form>
        <form class="ep-form" data-form="learning-assessment-create" data-course-id="${escapeHtml(selected.id)}"><h3>Add assessment</h3><label class="ep-field"><span>Assessment title</span><input name="title" maxlength="180" required></label><label class="ep-field"><span>Type</span><select name="kind"><option value="practice">Practice</option><option value="diagnostic">Diagnostic</option><option value="assessment">Assessment</option></select></label><label class="ep-field"><span>Questions JSON</span><textarea name="questions" rows="8" required placeholder='[{"prompt":"Question","choices":["A","B"],"answerIndex":0,"explanation":"Why","objective":"Skill"}]'></textarea></label><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-primary" type="submit">Save draft assessment ${icon("arrow")}</button></div></form>
        ${sessionStorage.getItem("edupilotRole") === "admin" ? `<form class="ep-form" data-form="learning-staff-assign" data-course-id="${escapeHtml(selected.id)}"><h3>Assign teacher or tutor</h3><label class="ep-field"><span>Course staff</span><select name="staffUserId" required><option value="">Choose staff</option>${staffData.staff.map((staff) => `<option value="${staff.id}">${escapeHtml(staff.name)} · ${escapeHtml(staff.role)}</option>`).join("")}</select></label><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">Assign reviewer</button></div></form>` : ""}
        ${selected.status === "draft" ? `<button class="ep-button ep-button-secondary" type="button" data-action="publish-learning-course" data-course-id="${escapeHtml(selected.id)}">Submit for publication ${icon("arrow")}</button>` : ""}</div></section>` : ""}`;
    }
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = window.appShared.renderShell(epPage(content), titles[route], subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = window.appShared.renderShell(learningServiceError(error.message), titles[route], subtitle);
  }
}

export async function handleLearningServiceClick(actionButton, action) {
  if (!action || (!action.includes("learning-") && action !== "select-author-course")) return false;
  const courseId = actionButton.dataset.courseId;
  try {
    if (action === "open-learning-course") {
      sessionStorage.setItem(learningContextKeys.course, courseId);
      window.location.hash = "course-detail";
    } else if (action === "enroll-learning-course") {
      await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}/enroll`, { method: "POST" });
      sessionStorage.setItem(learningContextKeys.course, courseId);
      window.appShared.showDemoToast("You are enrolled. Lessons and progress are saved to your account.");
      window.render();
    } else if (action === "open-learning-lesson") {
      sessionStorage.setItem(learningContextKeys.lesson, actionButton.dataset.lessonId);
      window.location.hash = "lesson";
    } else if (action === "complete-learning-lesson") {
      const progress = await window.edupilotApi.request(
        `/api/learning/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(actionButton.dataset.lessonId)}/progress`,
        { method: "POST", body: JSON.stringify({ status: "completed" }) },
      );
      const rewards = await window.appShared.refreshStudentRewardState();
      window.appShared.showDemoToast(progress.rewardRecorded && rewards
        ? `Lesson saved: +${rewards.policy.rules.lesson.xp} XP and +${rewards.policy.rules.lesson.coins} coins. This does not verify mastery.`
        : "Lesson activity saved. This does not mark mastery as verified.");
      window.render();
    } else if (action === "start-learning-assessment") {
      sessionStorage.setItem(learningContextKeys.assessment, actionButton.dataset.assessmentId);
      window.location.hash = actionButton.dataset.assessmentKind === "diagnostic" ? "diagnostic-question" : "assessment-attempt";
    } else if (action === "open-learning-attempt") {
      sessionStorage.setItem(learningContextKeys.attempt, actionButton.dataset.attemptId);
      window.location.hash = "results";
    } else if (action === "set-learning-plan-status") {
      await window.edupilotApi.request(`/api/learning/study-plan/${encodeURIComponent(actionButton.dataset.planId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: actionButton.dataset.planStatus }),
      });
      window.appShared.showDemoToast(actionButton.dataset.planStatus === "completed" ? "Study activity marked complete." : "Study activity reopened.");
      window.render();
    } else if (action === "delete-learning-plan-item") {
      await window.edupilotApi.request(`/api/learning/study-plan/${encodeURIComponent(actionButton.dataset.planId)}`, {
        method: "DELETE",
      });
      window.appShared.showDemoToast("Study activity removed from your plan.");
      window.render();
    } else if (action === "select-author-course") {
      sessionStorage.setItem(learningContextKeys.authorCourse, courseId);
      window.render();
    } else if (action === "publish-learning-course") {
      await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}/publish`, { method: "POST" });
      window.appShared.showDemoToast("Course published. Curriculum alignment remains unverified.");
      window.render();
    } else if (action === "toggle-learning-public-course") {
      const publicListing = actionButton.dataset.publicListing !== "true";
      await window.edupilotApi.request(
        `/api/learning/courses/${encodeURIComponent(courseId)}/public-listing`,
        { method: "POST", body: JSON.stringify({ publicListing }) },
      );
      window.appShared.showDemoToast(publicListing
        ? "Course listed in the public catalog. Its curriculum alignment is unchanged."
        : "Course removed from the public catalog.");
      window.render();
    } else {
      return false;
    }
    return true;
  } catch (error) {
    window.appShared.showDemoToast(error.message);
    return true;
  }
}

export async function handleLearningServiceForm(form) {
  if (![
    "learning-assessment-attempt", "learning-review", "learning-course-create",
    "learning-lesson-create", "learning-assessment-create", "learning-staff-assign",
    "learning-study-plan", "learning-readiness", "learning-result-review",
    "learning-result-review-decision",
  ].includes(form.dataset.form)) return false;
  const feedback = form.querySelector(".mock-feedback");
  const submitButton = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  if (submitButton) submitButton.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    if (form.dataset.form === "learning-readiness") {
      if (!values.has("scopeReviewed") || !values.has("rulesUnderstood") || !values.has("provisionalUnderstood")) {
        throw new Error("Confirm each readiness statement before starting.");
      }
      sessionStorage.setItem(learningContextKeys.assessment, form.dataset.assessmentId);
      window.location.hash = form.dataset.assessmentKind === "diagnostic" ? "diagnostic-question" : "assessment-attempt";
    } else if (form.dataset.form === "learning-study-plan") {
      await window.edupilotApi.request("/api/learning/study-plan", {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || "").trim(),
          plannedFor: String(values.get("plannedFor") || ""),
          plannedMinutes: Number(values.get("plannedMinutes")),
          lessonId: String(values.get("lessonId") || "") || null,
        }),
      });
      window.appShared.showDemoToast("Study activity saved to your learner account.");
      window.render();
    } else if (form.dataset.form === "learning-result-review") {
      await window.edupilotApi.request(
        `/api/learning/attempts/${encodeURIComponent(form.dataset.attemptId)}/review-requests`,
        {
          method: "POST",
          body: JSON.stringify({
            reviewerId: Number(values.get("reviewerId")),
            reason: String(values.get("reason") || ""),
            details: String(values.get("details") || "").trim(),
          }),
        },
      );
      window.appShared.showDemoToast("Recheck request sent to the assigned educator.");
      window.render();
    } else if (form.dataset.form === "learning-result-review-decision") {
      const revisedScore = String(values.get("revisedScore") || "").trim();
      await window.edupilotApi.request(
        `/api/learning/review-requests/${encodeURIComponent(form.dataset.reviewRequestId)}/decision`,
        {
          method: "POST",
          body: JSON.stringify({
            decision: String(values.get("decision") || ""),
            revisedScore: revisedScore || null,
            response: String(values.get("response") || "").trim(),
          }),
        },
      );
      window.appShared.showDemoToast("Result recheck response saved and shared.");
      window.render();
    } else if (form.dataset.form === "learning-assessment-attempt") {
      const answers = {};
      for (const [name, value] of values.entries()) {
        if (name.startsWith("answer-")) answers[name.slice("answer-".length)] = Number(value);
      }
      const data = await window.edupilotApi.request(
        `/api/learning/assessments/${encodeURIComponent(form.dataset.assessmentId)}/attempts`,
        { method: "POST", body: JSON.stringify({ answers }) },
      );
      const rewards = data.rewardRecorded ? await window.appShared.refreshStudentRewardState() : null;
      if (rewards) {
        window.appShared.showDemoToast(`Practice saved: +${rewards.policy.rules.practiceSet.xp} XP and ${rewards.policy.rules.practiceSet.coins} coins.`);
      }
      sessionStorage.setItem(learningContextKeys.attempt, data.attempt.id);
      window.location.hash = "results";
    } else if (form.dataset.form === "learning-review") {
      await window.edupilotApi.request(
        `/api/learning/attempts/${encodeURIComponent(form.dataset.attemptId)}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            decision: String(values.get("decision")),
            finalScore: Number(values.get("finalScore")),
            feedback: String(values.get("feedback") || "").trim(),
          }),
        },
      );
      window.appShared.showDemoToast("Teacher review saved to the learning record.");
      window.render();
    } else if (form.dataset.form === "learning-course-create") {
      const data = await window.edupilotApi.request("/api/learning/courses", {
        method: "POST",
        body: JSON.stringify({
          courseCode: String(values.get("courseCode") || ""),
          title: String(values.get("title") || ""),
          subject: String(values.get("subject") || ""),
          grade: String(values.get("grade") || ""),
          curriculum: String(values.get("curriculum") || ""),
          description: String(values.get("description") || ""),
        }),
      });
      sessionStorage.setItem(learningContextKeys.authorCourse, data.course.id);
      window.appShared.showDemoToast("Draft course created. Add lessons and an assessment before review.");
      window.render();
    } else if (form.dataset.form === "learning-lesson-create") {
      const objectives = String(values.get("objectives") || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
      await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/lessons`, {
        method: "POST",
        body: JSON.stringify({
          sequence: Number(values.get("sequence")),
          title: String(values.get("title") || ""),
          summary: String(values.get("summary") || ""),
          content: String(values.get("content") || ""),
          objectives,
          estimatedMinutes: Number(values.get("estimatedMinutes")),
          sourceLabel: String(values.get("sourceLabel") || "").trim(),
          sourceUrl: String(values.get("sourceUrl") || "").trim(),
          sourceEdition: String(values.get("sourceEdition") || "").trim(),
          sourcePage: String(values.get("sourcePage") || "").trim(),
          licenseReference: String(values.get("licenseReference") || "").trim(),
          provenanceNote: String(values.get("provenanceNote") || "").trim(),
        }),
      });
      window.appShared.showDemoToast("Draft lesson saved.");
      window.render();
    } else if (form.dataset.form === "learning-assessment-create") {
      let questions;
      try {
        questions = JSON.parse(String(values.get("questions") || ""));
      } catch {
        throw new Error("Questions must be valid JSON.");
      }
      await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/assessments`, {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || ""),
          kind: String(values.get("kind") || ""),
          questions,
        }),
      });
      window.appShared.showDemoToast("Draft assessment saved. Correct answers remain server-side during learner attempts.");
      window.render();
    } else if (form.dataset.form === "learning-staff-assign") {
      await window.edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/staff`, {
        method: "POST",
        body: JSON.stringify({ staffUserId: Number(values.get("staffUserId")) }),
      });
      window.appShared.showDemoToast("Teacher or tutor assigned to the course.");
      window.render();
    } else {
      if (submitButton) submitButton.disabled = false;
      return false;
    }
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (submitButton) submitButton.disabled = false;
  }
  return true;
}

export const aiAssistantOptions = [
  ["personal_tutor", "Personal tutor"],
  ["mathematics_tutor", "Mathematics tutor"],
  ["science_tutor", "Science tutor"],
  ["language_tutor", "Language tutor"],
  ["coding_mentor", "Coding mentor"],
  ["homework_assistant", "Homework assistant"],
  ["exam_coach", "Exam coach"],
  ["research_assistant", "Research assistant"],
  ["reading_assistant", "Reading assistant"],
  ["creativity_coach", "Creativity coach"],
  ["parent_assistant", "Parent assistant"],
  ["teacher_assistant", "Teacher assistant"],
];
export const aiServiceRoutes = new Set(["tutor", "ai-assistant-lab", "ai-learning-center", "tutor-agent-hub", "recommendation-center", "learning-intelligence", "adaptive-profile"]);

export function renderAiRecommendation(item, id) {
  let recommendation;
  try {
    recommendation = JSON.parse(item.response);
  } catch {
    console.error("Stored AI recommendation is not valid JSON.", id);
    return "";
  }
  if (!recommendation || typeof recommendation !== "object" || typeof recommendation.title !== "string") return "";
  const minutes = Number(recommendation.minutes);
  const details = [
    ["Suggested activity", recommendation.activity, "play"], ["Expected outcome", recommendation.expectedOutcome, "target"],
    ["Suggested resource", recommendation.resource, "book-open"], ["How you will know it worked", recommendation.successMeasure, "circle-check"],
    ["Limits of this suggestion", recommendation.evidenceLimitations, "info"],
  ].filter(([, detail]) => detail).map(([title, detail, iconName]) => epRecord({ title, detail, iconName, tone: "purple" })).join("");
  return `<article class="ep-item-card ep-tone-purple">
    <div class="ep-row-head"><div class="ep-badges">${epBadge("AI suggestion", "purple", "sparkles")}${epBadge(recommendation.difficulty || "Suggestion")}${Number.isInteger(minutes) ? epBadge(`${minutes} min`, "teal", "clock") : ""}</div><small>${escapeHtml(item.model)}</small></div>
    <h3>${escapeHtml(recommendation.title)}</h3>
    <p>${escapeHtml(recommendation.rationale || "")}</p>
    <div class="ep-record-list">${details}</div>
    <p class="ep-caption">This is a suggestion, not an assessment, placement, diagnosis or verified curriculum recommendation.</p>
    ${currentApiUser()?.role === "student" ? `<div class="ep-actions"><button class="ep-button ep-button-primary" type="button" data-action="add-ai-recommendation" data-recommendation-id="${escapeHtml(id)}" data-topic="${escapeHtml(recommendation.title)}" data-minutes="${Number.isInteger(minutes) ? minutes : 15}">Add to my study plan</button></div>` : ""}
  </article>`;
}

function aiConsent(subject) {
  return `<label class="ep-check"><input type="checkbox" name="providerConsent" required><span>I understand my ${subject} is sent to the configured AI provider and saved to my account.</span></label>`;
}

function aiAnswer(item, label) {
  return `<article class="ep-item-card"><div class="ep-row-head">${epBadge(label)}<small>${escapeHtml(item.model)} · ${new Date(item.created_at).toLocaleString()}</small></div><h3>${escapeHtml(item.prompt)}</h3><div class="ep-reading">${learningParagraphs(item.response)}</div></article>`;
}

export async function renderAIServicePage(route) {
  const app = document.querySelector("#app");
  const initialRoute = window.location.hash.slice(1);
  const pageInfo = {
    tutor: ["AI tutor", "AI-GENERATED TUTORING"],
    "ai-assistant-lab": ["AI learning assistant", "LIVE AI ASSISTANT"],
    "ai-learning-center": ["AI learning assistant", "LIVE AI ASSISTANT"],
    "tutor-agent-hub": ["Specialized tutor agents", "LIVE SPECIALIST ASSISTANTS"],
    "recommendation-center": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
    "learning-intelligence": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
    "adaptive-profile": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
  };
  const [title, subtitle] = pageInfo[route];
  app.innerHTML = window.appShared.renderShell(epLoading("Connecting to AI service…"), title, subtitle);
  try {
    const status = await window.edupilotApi.request("/api/ai/status");
    let content = "";
    if (route === "tutor") {
      const history = await window.edupilotApi.request("/api/tutor/messages");
      const messages = history.messages.map((message) => {
        const learner = message.sender === "learner";
        return `<div class="ep-chat-row ${learner ? "is-learner" : ""}"><span class="ep-record-mark">${icon(learner ? "user-round" : "sparkles")}</span><div><small>${learner ? "You" : message.source === "legacy" ? "Earlier saved response" : `AI tutor${status.model ? ` · ${escapeHtml(status.model)}` : ""}`}</small><p>${escapeHtml(message.message).replace(/\n/g, "<br>")}</p></div></div>`;
      }).join("");
      const lessonSelected = sessionStorage.getItem(learningContextKeys.course) && sessionStorage.getItem(learningContextKeys.lesson);
      const prompts = [["Give me a hint", "Give me a small hint about this idea.", "sparkles"], ["Another example", "Show me a different worked example.", "book-open"], ["Help me practise", "Ask me one practice question about this topic.", "clipboard-check"]];
      content += `<div class="ep-lesson-layout">
        ${panel("Your conversation", `<div class="ep-chat">${messages || '<p class="ep-empty-line">Ask a learning question to start. Your conversation is private to your account.</p>'}</div>
          <form class="ep-form chat-composer" data-form="ai-tutor"><div class="ep-fields">
            <label class="ep-field"><span>Subject</span><select name="subject"><option>Mathematics</option><option>General Science</option><option>English</option><option>Computer Science</option></select></label>
            <label class="ep-field"><span>Your question</span><textarea name="message" maxlength="2000" placeholder="Ask about an idea, step, or example…" rows="3" required></textarea></label>
            ${aiConsent("question")}
          </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit" ${status.configured ? "" : "disabled"}>Send ${icon("arrow")}</button></div></form>
          <p class="ep-caption">AI can make mistakes, so check answers with your teacher. It does not award grades.${lessonSelected ? " Your selected lesson is shared with the AI provider to give context." : ""}</p>`, "", "ai tutor")}
        <aside class="ep-stack">${panel("Try a prompt", prompts.map(([label, prompt, iconName]) => `<button class="ep-button ep-button-secondary" type="button" data-prompt="${prompt}">${icon(iconName)} ${label}</button>`).join(""), "", "learning activity")}
          ${panel("Need a person?", `<p>Your teacher or the support team can help too.</p><a class="ep-button ep-button-secondary" href="#support">${icon("headset")} Ask for help</a>`, "", "tutor")}</aside></div>`;
    } else if (route === "ai-assistant-lab" || route === "ai-learning-center") {
      const history = await window.edupilotApi.request("/api/ai/interactions?feature=assistant");
      content += `<section class="ep-panel">${window.appShared.panelHeader("Ask the learning assistant")}<div class="ep-card ep-panel-body"><p class="ep-caption">Use the assistant for explanations, hints, practice prompts, or help understanding a mistake. Avoid personal information.</p>
        <form class="ep-form" data-form="ai-assistant"><div class="ep-fields">
          <label class="ep-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science"].map((subject) => `<option>${subject}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Help style</span><select name="style">${["Explain a concept", "Give a hint", "Create practice questions", "Explain an incorrect answer"].map((style) => `<option>${style}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Your learning question</span><textarea name="prompt" rows="4" maxlength="2000" required></textarea></label>
          <label class="ep-check"><input type="checkbox" name="providerConsent" required><span>I understand my prompt is sent to the configured AI provider and saved to my account.</span></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit" ${status.configured ? "" : "disabled"}>Ask AI assistant ${icon("arrow")}</button></div></form></div></section>
        ${panel("Your saved answers", history.interactions.map((item) => aiAnswer(item, item.subject)).join("") || '<p class="ep-empty-line">No saved answers yet. Ask a question above.</p>')}`;
    } else if (route === "tutor-agent-hub") {
      const history = await window.edupilotApi.request("/api/ai/interactions?feature=agent");
      const parentView = currentApiUser()?.role === "parent";
      const agentOptions = parentView ? aiAssistantOptions.filter(([agent]) => agent === "parent_assistant") : aiAssistantOptions;
      content += `<section class="ep-panel">${window.appShared.panelHeader(parentView ? "Ask the parent assistant" : "Choose a specialist assistant")}<div class="ep-card ep-panel-body"><p class="ep-caption">Each role is a prompt configuration for the same provider, not a separately trained or certified agent.</p>
        <form class="ep-form" data-form="ai-agent"><div class="ep-fields">
          <label class="ep-field"><span>Assistant</span><select name="agent">${agentOptions.map(([agent, label]) => `<option value="${agent}">${escapeHtml(label)}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Coding", "Creative project", "Parent support"].map((subject) => `<option ${parentView && subject === "Parent support" ? "selected" : ""}>${subject}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Explanation style</span><select name="style">${["Step by step", "Hint first", "Worked example", "Short summary", "Ask a follow-up"].map((style) => `<option>${style}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Your learning prompt</span><textarea name="prompt" rows="4" maxlength="2000" required></textarea></label>
          <label class="ep-check"><input type="checkbox" name="providerConsent" required><span>I understand my prompt is sent to the configured AI provider and saved to my account.</span></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit" ${status.configured ? "" : "disabled"}>Ask specialist assistant ${icon("arrow")}</button></div></form></div></section>
        <section class="ep-panel">${window.appShared.panelHeader("Private assistant history")}<div class="ep-card ep-panel-body">${history.interactions.map((item) => aiAnswer(item, `${(aiAssistantOptions.find(([value]) => value === item.agent) || ["", item.agent])[1]} · ${item.subject}`)).join("") || '<p class="ep-empty-line">No assistant sessions yet.</p>'}</div></section>`;
    } else {
      const [history, learningPreferences] = await Promise.all([
        window.edupilotApi.request("/api/ai/interactions?feature=recommendation"),
        Promise.resolve(readLearningDemoState().learningPreferences),
      ]);
      content += `<section class="ep-panel">${window.appShared.panelHeader("Generate a learning recommendation")}<div class="ep-card ep-panel-body"><p class="ep-caption">Suggestions use your stated goal and, when available, teacher-reviewed assessment evidence from your account. Evidence you enter yourself is not treated as verified. Review suggestions with a teacher or guardian before changing a plan.</p>
        <form class="ep-form" data-form="ai-recommendation"><div class="ep-fields">
          <label class="ep-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science", "General learning"].map((subject) => `<option ${learningPreferences.focusSubject === subject ? "selected" : ""}>${subject}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Topic</span><input name="topic" maxlength="120" placeholder="What are you working on?" required></label>
          <label class="ep-field"><span>Your learning goal</span><textarea name="goal" rows="3" maxlength="500" placeholder="What would you like to be able to do?" required></textarea></label>
          <label class="ep-field"><span>Preferred pace</span><select name="pace">${["Step by step", "Balanced", "Challenge me", "No preference"].map((pace) => `<option ${learningPreferences.pace === pace ? "selected" : ""}>${pace}</option>`).join("")}</select></label>
          <label class="ep-check"><input type="checkbox" name="providerConsent" required><span>I understand my topic and goal are sent to the configured AI provider and saved with this recommendation.</span></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit" ${status.configured ? "" : "disabled"}>Generate AI suggestion ${icon("arrow")}</button></div></form></div></section>
        <section class="ep-panel">${window.appShared.panelHeader(`Your saved AI recommendations · ${history.interactions.length}`)}<div class="ep-card ep-panel-body"><div class="ep-record-list">${history.interactions.map((item) => renderAiRecommendation(item, item.id)).join("") || '<p class="ep-empty-line">No AI recommendations yet.</p>'}</div></div></section>`;
    }
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = window.appShared.renderShell(epPage(content), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = window.appShared.renderShell(learningServiceError(error.message), title, subtitle);
  }
}

export async function handleAiServiceForm(form) {
  const formType = form.dataset.form;
  if (!["ai-tutor", "ai-assistant", "ai-agent", "ai-recommendation"].includes(formType)) return false;
  const values = new FormData(form);
  const feedback = form.querySelector(".mock-feedback, .inline-feedback");
  const submitButton = form.querySelector('button[type="submit"]');
  if (!values.has("providerConsent")) {
    if (feedback) feedback.textContent = "Confirm that your prompt may be sent to the configured AI provider.";
    return true;
  }
  if (submitButton) submitButton.disabled = true;
  if (feedback) feedback.textContent = "Waiting for AI provider…";
  try {
    let data;
    if (formType === "ai-tutor") {
      data = await window.edupilotApi.request("/api/tutor/messages", {
        method: "POST",
        body: JSON.stringify({
          message: String(values.get("message") || "").trim(),
          subject: String(values.get("subject") || ""),
          courseId: sessionStorage.getItem(learningContextKeys.course) || undefined,
          lessonId: sessionStorage.getItem(learningContextKeys.lesson) || undefined,
        }),
      });
    } else if (formType === "ai-assistant") {
      data = await window.edupilotApi.request("/api/ai/assistant", {
        method: "POST",
        body: JSON.stringify({
          subject: String(values.get("subject") || ""),
          style: String(values.get("style") || ""),
          prompt: String(values.get("prompt") || "").trim(),
        }),
      });
    } else if (formType === "ai-agent") {
      data = await window.edupilotApi.request("/api/ai/agents", {
        method: "POST",
        body: JSON.stringify({
          agent: String(values.get("agent") || ""),
          subject: String(values.get("subject") || ""),
          style: String(values.get("style") || ""),
          prompt: String(values.get("prompt") || "").trim(),
        }),
      });
    } else {
      data = await window.edupilotApi.request("/api/recommendations", {
        method: "POST",
        body: JSON.stringify({
          subject: String(values.get("subject") || ""),
          topic: String(values.get("topic") || "").trim(),
          goal: String(values.get("goal") || "").trim(),
          pace: String(values.get("pace") || ""),
        }),
      });
    }
    if (formType === "ai-tutor") {
      window.render();
      return true;
    }
    window.appShared.showDemoToast("AI response saved to your account.");
    window.render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (submitButton) submitButton.disabled = false;
  }
  return true;
}


export function renderPrivateStudentProfile(profile = {}, certificates = []) {
  const academic = profile.academicProfile || {};
  const subjectList = Array.isArray(academic.subjects) ? academic.subjects.join(", ") : "Not provided";
  const certificateList = certificates.map((certificate) => `<a href="${escapeHtml(certificate.downloadUrl)}">${escapeHtml(certificate.title)}</a> · ${escapeHtml(certificate.issuing_organization || "Issuer not listed")} · ${escapeHtml(certificate.issue_date || "Issue date not listed")}`).join("<br>");
  return `<section class="ep-panel">${window.appShared.panelHeader("Your learner profile")}<div class="ep-card ep-panel-body">
    <div class="learner-private-profile">
      ${profile.hasProfilePhoto ? `<img src="/api/student/profile/photo" alt="Your profile photo">` : ""}
      <p><strong>Date of birth:</strong> ${escapeHtml(profile.dateOfBirth || "Not provided")} · <strong>Age:</strong> ${profile.age == null ? "—" : escapeHtml(String(profile.age))} · <strong>Gender:</strong> ${escapeHtml(profile.gender || "Not provided")}</p>
      <p><strong>Board / pathway:</strong> ${escapeHtml(academic.board || "Not provided")} · <strong>Curriculum:</strong> ${escapeHtml(academic.curriculum || "Not provided")} · <strong>Class / grade:</strong> ${escapeHtml(academic.grade || "Not provided")}</p>
      <p><strong>Academic year:</strong> ${escapeHtml(academic.academicYear || "Not provided")} · <strong>Subjects:</strong> ${escapeHtml(subjectList)}</p>
      <p><strong>Certificates:</strong> ${certificateList || "None on file"}</p>
      <p class="ep-caption">Date of birth and certificate files are private to you, your linked parent/guardian, and authorized reviewers. Leaderboard sharing reveals only the consented display name, photo, XP and rank to signed-in EduPilot users.</p>
    </div>
  </div></section>`;
}

