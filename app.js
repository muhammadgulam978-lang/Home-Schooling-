const navigation = [
  { label: "Overview", icon: "grid", route: "dashboard" },
  { label: "Course catalog", icon: "book", route: "courses" },
  { label: "My courses", icon: "book", route: "learner-catalog" },
  { label: "AI tutor", icon: "sparkles", route: "tutor" },
  { label: "Study plan", icon: "calendar", route: "study-plan" },
  { label: "Assessments", icon: "clipboard", route: "assessments" },
  { label: "Live classes", icon: "video", route: "live-classes" },
  { label: "Progress", icon: "chart", route: "progress" },
  { label: "Support", icon: "help", route: "support" },
];

const workspaceScreenAreas = {
  "Student learning": ["Student learning", "Assessment", "Live learning", "Shared communication", "Identity"],
  "Parent portal": ["Parent portal", "Shared communication", "Identity"],
  "Home School learner": [],
  "Tutor portal": ["Tutor portal", "Live learning", "Shared communication", "Identity"],
  "Content operations": ["Content operations", "Shared communication", "Identity", "Academy operations"],
  "Academy operations": ["Academy operations", "System operations", "Shared communication", "Identity"],
  "Finance operations": ["Finance operations", "Shared communication", "Identity"],
  "System operations": ["System operations", "Academy operations", "Shared communication", "Identity"],
};

const workspaceExtraRoutes = {
  "Parent portal": ["courses", "course-detail", "results", "progress", "checkout"],
  "Content operations": ["assessment-blueprint"],
  "Academy operations": ["content-ingestion"],
  "Finance operations": ["invoices"],
};

const workspaceHomeRoutes = {
  "Student learning": "dashboard",
  "Parent portal": "parent-dashboard",
  "Home School learner": "home-today",
  "Tutor portal": "tutor-dashboard",
  "Content operations": "curriculum-catalog",
  "Academy operations": "academy-overview",
  "Finance operations": "finance-reconciliation",
  "System operations": "audit-integrations",
};

const screenCatalog = [
  ["A01", "Identity", "Sign in", "login", "All users"],
  ["A02", "Identity", "Account recovery", "forgot", "All users"],
  ["A03", "Identity", "Registration and role setup", "signup", "Parent and adult users"],
  ["A04", "Identity", "Child linking and consent", "family-setup", "Parent"],
  ["A05", "Identity", "Profile and accessibility settings", "account-profile", "All users"],
  ["A06", "Student learning", "Student dashboard", "dashboard", "Student"],
  ["A07", "Student learning", "Course catalog", "courses", "Student and parent"],
  ["A08", "Student learning", "Course detail and enrollment", "course-detail", "Student and parent"],
  ["A09", "Student learning", "Diagnostic introduction", "diagnostic", "Student"],
  ["A10", "Student learning", "Diagnostic attempt", "diagnostic-question", "Student"],
  ["A11", "Student learning", "Diagnostic results", "results", "Student and linked parent"],
  ["A12", "Student learning", "My courses and chapters", "learner-catalog", "Student"],
  ["A13", "Student learning", "Lesson workspace", "lesson", "Student"],
  ["A14", "Student learning", "AI tutor workspace", "tutor", "Student"],
  ["A15", "Student learning", "Source evidence viewer", "source-viewer", "Student"],
  ["A16", "Student learning", "Guided practice session", "practice", "Student"],
  ["A17", "Student learning", "Study plan and revision", "study-plan", "Student"],
  ["A18", "Student learning", "Mastery and evidence", "progress", "Student and linked parent"],
  ["A19", "Assessment", "Assessments list", "assessments", "Student"],
  ["A20", "Assessment", "Exam readiness", "exam-readiness", "Student"],
  ["A21", "Assessment", "Exam attempt and submission", "assessment-attempt", "Student"],
  ["A22", "Assessment", "Verified result and review request", "result-review", "Student and linked parent"],
  ["A23", "Live learning", "Live class calendar", "live-classes", "Student and tutor"],
  ["A24", "Live learning", "Class details and device check", "class-details", "Student and tutor"],
  ["A25", "Live learning", "Live classroom", "classroom", "Student and assigned tutor"],
  ["A26", "Live learning", "Attendance and recordings", "recordings", "Student and tutor"],
  ["A27", "Parent portal", "Parent dashboard", "parent-dashboard", "Parent"],
  ["A28", "Parent portal", "Child progress report", "parent-report", "Parent"],
  ["A29", "Parent portal", "Plans and subscription", "plan-subscription", "Parent"],
  ["A30", "Parent portal", "Checkout and payment status", "checkout", "Parent"],
  ["A31", "Parent portal", "Invoices and payment detail", "invoices", "Parent and finance admin"],
  ["A32", "Shared communication", "Notifications", "notifications", "Student, parent, tutor, admin"],
  ["A33", "Shared communication", "Academic support and escalation", "support", "Student, parent, tutor, admin"],
  ["A34", "Tutor portal", "Tutor dashboard", "tutor-dashboard", "Tutor"],
  ["A35", "Tutor portal", "Assigned roster and learner detail", "tutor-roster", "Tutor"],
  ["A36", "Tutor portal", "Class preparation and scheduling", "tutor-scheduling", "Tutor"],
  ["A37", "Tutor portal", "Marking review queue", "marking-queue", "Tutor and assigned assessor"],
  ["A38", "Tutor portal", "Rubric marking workspace", "rubric-workspace", "Tutor and assigned assessor"],
  ["A39", "Content operations", "Curriculum and objective catalog", "curriculum-catalog", "Subject expert"],
  ["A40", "Content operations", "Content upload and ingestion", "content-ingestion", "Subject expert and academy admin"],
  ["A41", "Content operations", "Content approval workspace", "content-approval", "Subject expert"],
  ["A42", "Content operations", "Question bank", "question-bank", "Subject expert"],
  ["A43", "Content operations", "Question editor and approval", "question-editor", "Subject expert"],
  ["A44", "Academy operations", "Assessment blueprint and publishing", "assessment-blueprint", "Academy admin and subject expert"],
  ["A45", "Academy operations", "Academy overview", "academy-overview", "Academy admin"],
  ["A46", "Academy operations", "Enrollment and access administration", "enrollment-admin", "Academy admin"],
  ["A47", "Academy operations", "Tutor assignments and class coverage", "tutor-assignments", "Academy admin"],
  ["A48", "Finance operations", "Payments and reconciliation", "finance-reconciliation", "Finance admin"],
  ["A49", "Finance operations", "Refund and subscription administration", "refund-admin", "Finance admin"],
  ["A50", "System operations", "Roles and access administration", "access-admin", "System admin"],
  ["A51", "System operations", "Safety incident review", "safety-review", "System admin and assigned safety reviewer"],
  ["A52", "System operations", "AI usage and service monitoring", "ai-monitoring", "System admin"],
  ["A53", "System operations", "Integrations and audit trail", "audit-integrations", "System admin"],
];

const specScreenByRoute = Object.fromEntries(
  screenCatalog.map(([id, area, title, route, audience]) => [
    route,
    { id, area, title, audience },
  ]),
);

let diagnosticQuestionIndex = 0;
let diagnosticAnswers = [];
let demoResultKind = "assessment";
let lastWorkspaceArea = sessionStorage.getItem("edupilotWorkspace") === "Home School parent"
  ? "Parent portal"
  : sessionStorage.getItem("edupilotWorkspace") ?? "Student learning";
const homeschoolDefaults = {
  enrollmentStatus: "Draft",
  guardianVerified: false,
  consentComplete: false,
  consents: {},
  baselineComplete: false,
  ilpStatus: "Draft",
  blocks: [
    { time: "08:30", title: "Morning planning and check-in", subject: "Daily goals", status: "Planned" },
    { time: "08:45", title: "Mathematics concepts and practice", subject: "Mathematics · Fractions", status: "Planned" },
    { time: "09:30", title: "Reading and writing", subject: "Language arts", status: "Planned" },
    { time: "10:15", title: "Movement and outdoor break", subject: "Offline activity", status: "Planned" },
    { time: "10:45", title: "Science investigation", subject: "Science · observations", status: "Planned" },
    { time: "11:30", title: "Creative project", subject: "STEAM · build and reflect", status: "Planned" },
    { time: "12:00", title: "Daily reflection", subject: "Review and plan", status: "Planned" },
  ],
  portfolio: [],
  mentorRequests: [],
  examPathway: { jurisdiction: "", board: "", eligibility: "Not verified", source: "", reviewedOn: "" },
  reportExports: [],
};

function readHomeschoolState() {
  try {
    return { ...JSON.parse(JSON.stringify(homeschoolDefaults)), ...JSON.parse(sessionStorage.getItem("edupilotHomeschool") ?? "{}") };
  } catch (error) {
    console.error("Unable to read Home School demo state.", error);
    return { ...homeschoolDefaults };
  }
}

function writeHomeschoolState(state) {
  sessionStorage.setItem("edupilotHomeschool", JSON.stringify(state));
}

function downloadDemoCsv(filename, rows) {
  const csv = rows.map((row) => row.map((value) => {
    const text = String(value);
    const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  const downloadUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
}

function readAcademyDemoActions() {
  try {
    return JSON.parse(sessionStorage.getItem("edupilotAcademyActions") ?? "{}");
  } catch (error) {
    console.error("Unable to read Academy demo actions.", error);
    return {};
  }
}

const academyDemoActionStatuses = {
  "family-setup": "Family setup saved (demo)",
  "account-profile": "Preferences saved (demo)",
  "class-details": "Readiness check complete (demo)",
  checkout: "Checkout preview saved · no payment taken",
  "content-ingestion": "Received locally",
  "content-approval": "Approval recorded · demo",
  "curriculum-catalog": "Objective saved (demo)",
  "enrollment-admin": "Enrollment review saved (demo)",
  "tutor-scheduling": "Class schedule saved (demo)",
  "marking-queue": "Review opened (demo)",
  "rubric-workspace": "Review saved · provisional",
  "question-editor": "Submitted (demo)",
  "assessment-blueprint": "Submitted for review · demo",
  "finance-reconciliation": "Reconciliation note saved · demo",
  "refund-admin": "Decision recorded",
  "access-admin": "Access review recorded · demo",
  "safety-review": "Triage recorded · demo",
  "ai-monitoring": "Demo usage summary exported",
  "audit-integrations": "Demo audit report exported",
  notifications: "Notification preferences saved (demo)",
  "result-review": "Review request saved · not sent",
  support: "Support request saved · not sent",
  "assessment-attempt": "Response saved · not graded",
  "live-classes": "Reminder saved (demo)",
};

const academyWorkflowLinks = {
  "tutor-dashboard": ["tutor-roster", "tutor-scheduling", "marking-queue", "audit-integrations"],
  "tutor-roster": ["tutor-dashboard", "tutor-assignments", "audit-integrations"],
  "tutor-scheduling": ["tutor-dashboard", "live-classes", "recordings", "audit-integrations"],
  "marking-queue": ["tutor-dashboard", "rubric-workspace", "audit-integrations"],
  "rubric-workspace": ["tutor-dashboard", "marking-queue", "tutor-roster", "progress", "parent-report", "audit-integrations"],
  "curriculum-catalog": ["content-ingestion", "content-approval", "academy-overview", "audit-integrations"],
  "content-ingestion": ["content-approval", "curriculum-catalog", "audit-integrations"],
  "content-approval": ["curriculum-catalog", "question-bank", "academy-overview", "audit-integrations"],
  "question-bank": ["question-editor", "assessment-blueprint", "audit-integrations"],
  "question-editor": ["question-bank", "content-approval", "assessment-blueprint", "audit-integrations"],
  "assessment-blueprint": ["question-bank", "academy-overview", "assessments", "audit-integrations"],
  "academy-overview": ["enrollment-admin", "tutor-assignments", "assessment-blueprint", "audit-integrations"],
  "enrollment-admin": ["academy-overview", "tutor-assignments", "parent-report", "audit-integrations"],
  "tutor-assignments": ["tutor-dashboard", "tutor-roster", "tutor-scheduling", "audit-integrations"],
  "finance-reconciliation": ["refund-admin", "invoices", "audit-integrations"],
  "refund-admin": ["finance-reconciliation", "invoices", "audit-integrations"],
  "access-admin": ["audit-integrations", "safety-review"],
  "safety-review": ["audit-integrations", "support"],
  support: ["safety-review", "audit-integrations", "notifications"],
  notifications: ["support", "tutor-dashboard", "audit-integrations"],
  "ai-monitoring": ["audit-integrations"],
  "audit-integrations": ["access-admin", "finance-reconciliation", "safety-review", "ai-monitoring"],
};

function readAcademyWorkflowEvents() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem("edupilotAcademyWorkflow") ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Unable to read academy workflow demo state.", error);
    return [];
  }
}

function writeAcademyWorkflowEvent(route, status, summary, values) {
  if (!(route in academyWorkflowLinks)) return;
  const events = readAcademyWorkflowEvents();
  const sharedFieldsByRoute = {
    "tutor-scheduling": ["class-topic", "date", "start-time-pkt", "assigned-roster", "lesson-resource"],
    "tutor-assignments": ["subject", "grade", "available-tutor", "learner-group"],
    "rubric-workspace": ["awarded-sample-points", "reviewer-feedback", "marking-status"],
    "curriculum-catalog": ["objective-name", "board-grade-subject", "topic-or-chapter", "objective-status"],
    "content-ingestion": ["board", "grade", "subject", "chapter-and-edition", "license-reference", "resource-file"],
    "content-approval": ["content-item", "approval-decision", "reviewer-note"],
    "question-editor": ["question-prompt", "board-grade-and-subject", "learning-objective", "reviewer", "source-reference"],
    "assessment-blueprint": ["blueprint-name", "version", "reviewing-expert", "release-note"],
    "finance-reconciliation": ["settlement-date", "payment-reference", "invoice-reference", "reconciliation-note"],
    "refund-admin": ["request-reference", "decision", "finance-note"],
    "access-admin": ["user-or-service-identity", "tenant", "role", "permission-review-note"],
    "safety-review": ["case-reference", "case-action", "private-case-note"],
  };
  const sharedValues = route === "enrollment-admin"
    ? { courseId: String(values.courseId ?? ""), decision: String(values.decision ?? "") }
    : Object.fromEntries((sharedFieldsByRoute[route] ?? [])
      .filter((key) => values[key])
      .map((key) => [key, String(values[key])]));
  const sharedSummary = route === "enrollment-admin"
    ? summary
    : Object.values(sharedValues).filter(Boolean).join(" · ") || summary;
  events.push({ route, status, summary: sharedSummary, values: sharedValues, savedAt: new Date().toISOString() });
  sessionStorage.setItem("edupilotAcademyWorkflow", JSON.stringify(events.slice(-100)));
}

function saveAcademyDemoAction(route, summary, values = {}) {
  const actions = readAcademyDemoActions();
  const submittedDecision = String(values["marking-status"] ?? values.decision ?? "");
  const approvalDecision = String(values["approval-decision"] ?? "");
  const status = route === "rubric-workspace"
    ? submittedDecision.toLowerCase().includes("second review") ? "Awaiting second review · demo" : "Reviewed · provisional demo"
    : route === "refund-admin" && values.decision
      ? values.decision === "Approve demo"
        ? "Approved · demo only"
        : values.decision === "Decline demo"
          ? "Declined · demo"
          : "Needs evidence · demo"
      : route === "content-approval" && approvalDecision
        ? approvalDecision === "Approve demo record"
          ? "Approved · demo record only"
          : approvalDecision === "Request source and rights evidence"
            ? "Evidence requested · demo"
            : "Revision requested · demo"
      : academyDemoActionStatuses[route] ?? "Saved (demo)";
  actions[route] = {
    status,
    summary,
    savedAt: new Date().toISOString(),
    values,
  };
  sessionStorage.setItem("edupilotAcademyActions", JSON.stringify(actions));
  writeAcademyWorkflowEvent(route, status, summary, values);
}

function readLiveLearningState() {
  const defaults = {
    reminderSet: false,
    readinessChecked: false,
    joined: false,
    cameraOn: false,
    microphoneOn: false,
    equationsAttendance: "Upcoming",
  };
  try {
    return { ...defaults, ...JSON.parse(sessionStorage.getItem("edupilotLiveLearning") ?? "{}") };
  } catch (error) {
    console.error("Unable to read live learning demo state.", error);
    return defaults;
  }
}

function writeLiveLearningState(state) {
  sessionStorage.setItem("edupilotLiveLearning", JSON.stringify(state));
}

function readParentPortalState() {
  const defaults = { learnerLinked: true, learnerName: "Ayaan Siddiqui", selectedPlan: "Academy Core · sample", checkout: null };
  try {
    return { ...defaults, ...JSON.parse(sessionStorage.getItem("edupilotParentDemo") ?? "{}") };
  } catch (error) {
    console.error("Unable to read parent portal demo state.", error);
    return defaults;
  }
}

function writeParentPortalState(state) {
  sessionStorage.setItem("edupilotParentDemo", JSON.stringify(state));
}

function applyAcademyPreferences() {
  const preferences = readAcademyDemoActions()["account-profile"]?.values ?? {};
  document.body.classList.toggle("demo-text-large", preferences["text-size"] === "Large");
  document.body.classList.toggle("demo-text-xlarge", preferences["text-size"] === "Extra large");
  document.body.classList.toggle("demo-reduced-motion", Boolean(preferences["reduce-motion"]));
}

const learningDemoDefaults = {
  courseEnrollment: "Not requested",
  courseEnrollmentRequests: {},
  selectedCourses: ["math", "science", "english", "computer"],
  lessonCompleted: false,
  planItems: [],
  practiceIndex: 0,
  practiceAnswers: [],
  tutorMessages: [],
};

function readLearningDemoState() {
  try {
    return { ...learningDemoDefaults, ...JSON.parse(sessionStorage.getItem("edupilotLearningDemo") ?? "{}") };
  } catch (error) {
    console.error("Unable to read student learning demo state.", error);
    return { ...learningDemoDefaults };
  }
}

function writeLearningDemoState(state) {
  sessionStorage.setItem("edupilotLearningDemo", JSON.stringify(state));
}

function summarizeCourseEnrollmentRequests(requests = {}) {
  const statuses = Object.values(requests);
  if (statuses.includes("Requested")) return "Requested";
  if (statuses.some((status) => status !== "Not requested")) return "Decision recorded · demo";
  return "Not requested";
}

const practiceQuestions = [
  { prompt: "Solve for x: 2x + 4 = 12. What should you do first?", options: ["Add 4 to both sides", "Subtract 4 from both sides", "Divide both sides by 2"], answer: 1, hint: "Undo the addition before undoing multiplication." },
  { prompt: "After subtracting 4, what equation remains?", options: ["2x = 8", "2x = 16", "x + 4 = 12"], answer: 0, hint: "Subtract 4 from the right side as well." },
  { prompt: "What is x when 2x = 8?", options: ["x = 2", "x = 4", "x = 6"], answer: 1, hint: "Divide both sides by the coefficient of x." },
];

function renderPracticeSession() {
  const state = readLearningDemoState();
  const index = Math.min(state.practiceIndex, practiceQuestions.length);
  if (index >= practiceQuestions.length) {
    return `<section class="panel question-panel"><span class="tag tag-blue">SAMPLE PRACTICE COMPLETE</span><h2>Nice work sticking with it.</h2><p>You answered ${state.practiceAnswers.length} sample questions. This activity is not graded and does not update mastery.</p><div class="mock-form-footer"><span>${state.practiceAnswers.filter((answer) => answer.correct).length} sample answers matched the practice key.</span><button class="button button-primary" type="button" data-action="restart-practice">Try the set again ${icon("arrow")}</button></div></section>`;
  }
  const question = practiceQuestions[index];
  const previous = state.practiceAnswers[index];
  return `<div class="question-layout practice-layout"><form class="panel question-panel" data-form="practice"><div class="question-top"><span class="tag tag-blue">QUESTION ${index + 1} · SAMPLE</span><span>${index + 1} <span class="question-total">of ${practiceQuestions.length}</span></span></div><div class="question-progress"><i style="width:${((index + 1) / practiceQuestions.length) * 100}%"></i></div><h2>${escapeHtml(question.prompt)}</h2><p class="question-hint">Choose one step. Responses stay in this browser session and are not graded.</p><div class="answer-options">${question.options.map((option, optionIndex) => `<label><input type="radio" name="practice-answer" value="${optionIndex}" ${previous?.choice === optionIndex ? "checked" : ""}><span class="option-letter">${String.fromCharCode(65 + optionIndex)}</span><span>${escapeHtml(option)}</span></label>`).join("")}</div><div class="hint-box" data-practice-hint hidden>${icon("sparkles")} <span>${escapeHtml(question.hint)}</span></div><div class="question-actions"><a class="secondary-button" href="#lesson">Review the lesson</a><div><button class="secondary-button" type="button" data-action="practice-hint">Show hint</button> <button class="button button-primary" type="submit">${index === practiceQuestions.length - 1 ? "Finish sample practice" : "Check and continue"} ${icon("arrow")}</button></div></div><p class="inline-feedback" role="status" aria-live="polite">${previous ? (previous.correct ? "That matches the sample practice key." : "Review the hint, then continue when ready.") : ""}</p><p class="demo-disclaimer">Sample exercise only. Responses do not update mastery or produce a grade.</p></form><aside class="panel practice-side"><span class="side-kicker">WHAT YOU'RE PRACTISING</span><h3>Keep an equation balanced</h3><p>Use the same operation on both sides. Your aim is to get the variable by itself.</p><div class="practice-equation">2x + 4 = 12<br><span>↓ subtract 4 from both sides</span><br>2x = 8<br><span>↓ divide both sides by 2</span><br><strong>x = 4</strong></div><a class="text-link" href="#tutor">${icon("sparkles")} Ask the tutor for help</a></aside></div>`;
}

function renderTutorMessages() {
  const messages = readLearningDemoState().tutorMessages;
  if (!messages.length) return "";
  return messages.map((message) => `<div class="chat-row student-message"><span class="chat-avatar">AS</span><div><small>YOU · DEMO</small><div class="chat-bubble">${escapeHtml(message.prompt)}</div></div></div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>SAMPLE TUTOR RESPONSE · NOT AI</small><div class="chat-bubble">${escapeHtml(message.response)}</div></div></div>`).join("");
}

function renderEditableStudyPlan() {
  const items = readLearningDemoState().planItems;
  return `<section class="panel student-plan-editor">${cardHeader("Your saved study plan")}<p class="demo-disclaimer">Add or complete sample plan activities. These changes are local to this browser session.</p>${items.length ? `<div class="spec-record-list">${items.map((item,index)=>`<div class="spec-record"><span class="spec-record-mark">${icon(item.status === "Complete" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(item.day)} · ${escapeHtml(item.topic)}</strong><small>${escapeHtml(item.minutes)} minutes · ${escapeHtml(item.status)}</small></span>${item.status !== "Complete" ? `<button class="secondary-button" type="button" data-action="complete-plan-item" data-plan-index="${index}">Complete</button>` : ""}<button class="icon-button" type="button" aria-label="Remove plan activity" data-action="remove-plan-item" data-plan-index="${index}">${icon("close")}</button></div>`).join("")}</div>` : '<p class="empty-state">No custom activities yet. Add one to personalize your sample week.</p>'}<form class="mock-form" data-form="study-plan"><div class="mock-fields"><label class="mock-field"><span>Day</span><select name="day" required><option>Monday</option><option>Tuesday</option><option>Wednesday</option><option>Thursday</option><option>Friday</option><option>Saturday</option><option>Sunday</option></select></label><label class="mock-field"><span>Activity</span><select name="topic" required><option>Mathematics · practice</option><option>Science · review</option><option>English · reading</option><option>Weekly reflection</option></select></label><label class="mock-field"><span>Minutes</span><input type="number" name="minutes" min="5" max="180" value="20" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Add to my plan ${icon("arrow")}</button></div></form></section>`;
}

const assessmentQuestions = [
  { prompt: "Which equation is equivalent to 4x + 3 = 15?", options: ["4x = 18", "4x = 12", "x + 3 = 15", "4x = 15"], answer: 1 },
  { prompt: "Evaluate 3x + 5 when x = 2.", options: ["8", "11", "13", "16"], answer: 1 },
  { prompt: "What should you subtract first in 2x + 4 = 12?", options: ["2x", "4", "12", "2"], answer: 1 },
  { prompt: "Solve 2x = 8.", options: ["x = 2", "x = 4", "x = 6", "x = 16"], answer: 1 },
  { prompt: "Simplify 4a + 3a.", options: ["7", "7a", "12a", "a"], answer: 1 },
  { prompt: "Which equation means “a number increased by 5 is 12”?", options: ["x − 5 = 12", "5x = 12", "x + 5 = 12", "x + 12 = 5"], answer: 2 },
  { prompt: "If x − 3 = 9, what is x?", options: ["6", "9", "12", "27"], answer: 2 },
  { prompt: "How can you check a proposed solution?", options: ["Substitute it in the original equation", "Change only one side", "Skip the original equation", "Always divide by 2"], answer: 0 },
];

function readAssessmentDemoState() {
  try {
    return { currentIndex: 0, answers: [], completed: false, ...JSON.parse(sessionStorage.getItem("edupilotAssessmentDemo") ?? "{}") };
  } catch (error) {
    console.error("Unable to read assessment demo state.", error);
    return { currentIndex: 0, answers: [], completed: false };
  }
}

function writeAssessmentDemoState(state) {
  sessionStorage.setItem("edupilotAssessmentDemo", JSON.stringify(state));
}

function renderAssessmentAttempt() {
  const state = readAssessmentDemoState();
  if (state.completed) {
    return `<section class="panel timed-test"><span class="tag tag-blue">SAMPLE ATTEMPT COMPLETE</span><h2>Your answers are saved.</h2><p class="question-hint">This sample result is illustrative only and does not update mastery or official grades.</p><div class="test-footer"><a class="button button-primary" href="#results">View sample result ${icon("arrow")}</a><button class="secondary-button" type="button" data-action="assessment-restart">Start again</button></div></section>`;
  }
  const index = Math.min(state.currentIndex, assessmentQuestions.length - 1);
  const question = assessmentQuestions[index];
  const answer = state.answers[index];
  return `<form class="panel timed-test" data-form="assessment-attempt"><div class="test-top"><span class="tag tag-blue">LOW-STAKES SAMPLE ASSESSMENT</span><span class="test-timer">${icon("clock")} No timer in this demo</span></div><div class="question-progress"><i style="width:${((index + 1) / assessmentQuestions.length) * 100}%"></i></div><div class="test-count">QUESTION ${index + 1} <span>OF ${assessmentQuestions.length}</span></div><h2>${escapeHtml(question.prompt)}</h2><p class="question-hint">Choose one answer. Your response is saved in this browser session.</p><div class="answer-options">${question.options.map((option, optionIndex) => `<label><input type="radio" name="test-answer" value="${optionIndex}" ${answer?.choice === optionIndex ? "checked" : ""}><span class="option-letter">${String.fromCharCode(65 + optionIndex)}</span><span>${escapeHtml(option)}</span></label>`).join("")}</div><div class="test-footer"><a class="secondary-button" href="#assessments">Save and exit</a><div>${index > 0 ? '<button class="secondary-button" type="button" data-action="assessment-previous">Previous</button>' : ""} <button class="button button-primary" type="submit">${index === assessmentQuestions.length - 1 ? "Finish sample attempt" : "Save and continue"} ${icon("arrow")}</button></div></div><p class="inline-feedback" role="status" aria-live="polite">${answer ? "Answer saved for this session. You can change it before finishing." : ""}</p><p class="demo-disclaimer">This is a sample assessment. The result is illustrative and does not update mastery or official grades.</p></form>`;
}

function saveAssessmentAnswer(choice) {
  const state = readAssessmentDemoState();
  const index = Math.min(state.currentIndex, assessmentQuestions.length - 1);
  state.answers[index] = { choice };
  writeAssessmentDemoState(state);
}

function renderLiveLearningPage(route) {
  if (!["live-classes", "class-details", "classroom", "recordings"].includes(route)) return null;
  const state = readLiveLearningState();
  const attendanceStatus = state.equationsAttendance;
  const readinessStatus = state.readinessChecked ? "Ready · demo check" : "Not checked";
  const calendar = `<div class="sample-banner">${icon("shield")}<span>Live learning is simulated in this browser. No meeting, recording, camera, microphone, or attendance service is connected.</span></div>
    <section class="panel live-feature"><div class="live-date-block"><span>FRI</span><strong>16</strong><small>OCT</small></div><div class="live-details"><span class="tag tag-blue">${attendanceStatus === "Attended · sample" ? "COMPLETED · SAMPLE" : "UPCOMING · SAMPLE"}</span><h2>Mathematics: equations clinic</h2><p>Small-group session with Ms. Sara Khan · Grade 9</p><div class="live-meta"><span>${icon("clock")} 4:30–5:15 PM PKT</span><span>${icon("video")} Online class</span><span>${icon("users")} Assigned group</span></div></div><div class="live-feature-actions"><button class="secondary-button" type="button" data-action="class-reminder" aria-pressed="${state.reminderSet}">${state.reminderSet ? "Reminder set" : "Set a reminder"} ${icon(state.reminderSet ? "check" : "bell")}</button><a class="button button-primary" href="#class-details">${attendanceStatus === "Attended · sample" ? "View class details" : "Prepare to join"} ${icon("arrow")}</a></div></section>
    <section class="panel">${cardHeader("This week's classes", '<span class="subtle-label">SAMPLE TIMETABLE</span>')}<div class="class-row"><span class="class-date">TUE <strong>13</strong></span><span class="class-info"><strong>Mathematics · Algebra foundations</strong><small>4:30 PM · Ms. Sara Khan</small></span><span class="status-chip status-complete">Attended · sample</span><a class="plain-link" href="#recordings">Attendance ${icon("arrow")}</a></div><div class="class-row"><span class="class-date">FRI <strong>16</strong></span><span class="class-info"><strong>Mathematics · Equations clinic</strong><small>4:30 PM · Ms. Sara Khan</small></span><span class="status-chip ${attendanceStatus === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(attendanceStatus)}</span><a class="plain-link" href="#class-details">${attendanceStatus === "Attended · sample" ? "Details" : "Prepare"} ${icon("arrow")}</a></div><div class="class-row"><span class="class-date">MON <strong>19</strong></span><span class="class-info"><strong>General Science · Ask and explore</strong><small>5:00 PM · Assigned teacher</small></span><span class="status-chip status-locked">Scheduled · sample</span></div></section>`;
  const details = `<div class="sample-banner">${icon("shield")}<span>Readiness checks are simulated. No camera or microphone permission is requested or accessed.</span></div>
    <div class="spec-stats"><article class="spec-stat-card"><span class="spec-stat-icon stat-blue">${icon("calendar")}</span><strong>Fri, Oct 16</strong><small>Sample session</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-teal">${icon("clock")}</span><strong>4:30 PM PKT</strong><small>Start time</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-gold">${icon("video")}</span><strong>45 min</strong><small>Planned duration</small></article></div>
    <section class="panel live-workflow-panel">${cardHeader("Mathematics · Equations clinic", '<span class="subtle-label">GRADE 9 · SAMPLE CLASS</span>')}<p class="live-workflow-description">Ms. Sara Khan · Assigned Grade 9 learner group · Friday, October 16</p><div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("video")}</span><span class="spec-record-copy"><strong>Camera and microphone</strong><small>No device permission is requested by this demo.</small></span><span class="status-chip status-locked">Not accessed</span></div><div class="spec-record"><span class="spec-record-mark">${icon("wifi")}</span><span class="spec-record-copy"><strong>Connection and browser</strong><small>Simulated readiness status only; no network test is run.</small></span><span class="status-chip ${state.readinessChecked ? "status-complete" : "status-locked"}">${readinessStatus}</span></div><div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>Accessibility and text help</strong><small>Captions and a text help option remain available in the planned experience.</small></span><span class="status-chip status-complete">Available</span></div></div><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="run-class-readiness">${state.readinessChecked ? "Run check again" : "Run demo readiness check"}</button>${state.readinessChecked && attendanceStatus !== "Attended · sample" ? `<a class="button button-primary" href="#classroom">Join sample classroom ${icon("arrow")}</a>` : ""}</div></section>
    <div class="result-actions"><a class="secondary-button" href="#live-classes">Back to calendar</a><a class="text-link" href="#recordings">Attendance and recordings ${icon("arrow")}</a></div>`;
  const classroom = `<div class="sample-banner">${icon("shield")}<span>This is a visual mock classroom. No live meeting or device access is active.</span></div><section class="panel classroom-demo-panel">${cardHeader("Equations clinic · sample classroom", '<span class="subtle-label">45 MIN · GRADE 9</span>')}<div class="classroom-status"><span class="status-chip ${state.joined ? "status-complete" : "status-progress"}">${state.joined ? "In sample classroom" : "Not joined"}</span><p>${state.joined ? "You are viewing the mock room. No participants or live session are connected." : state.readinessChecked ? "Your simulated readiness check is complete. Join to preview classroom controls." : "Complete the simulated readiness check before joining this sample room."}</p></div><div class="classroom-controls"><div class="classroom-control"><span class="classroom-control-icon">${icon("video")}</span><span><strong>Camera</strong><small>${state.cameraOn ? "On · simulated" : "Off · no device access"}</small></span><button class="secondary-button" type="button" data-action="toggle-class-camera" aria-pressed="${state.cameraOn}" ${state.joined ? "" : "disabled"}>${state.cameraOn ? "Turn off" : "Turn on"}</button></div><div class="classroom-control"><span class="classroom-control-icon">${icon("mic")}</span><span><strong>Microphone</strong><small>${state.microphoneOn ? "On · simulated" : "Muted · no device access"}</small></span><button class="secondary-button" type="button" data-action="toggle-class-microphone" aria-pressed="${state.microphoneOn}" ${state.joined ? "" : "disabled"}>${state.microphoneOn ? "Mute" : "Unmute"}</button></div><div class="classroom-control"><span class="classroom-control-icon">${icon("book")}</span><span><strong>Class resources</strong><small>Approved worksheet preview · sample only</small></span><a class="secondary-button" href="#lesson">Open lesson</a></div></div><div class="spec-record-actions">${state.joined ? `<button class="button button-primary" type="button" data-action="leave-sample-class">Leave sample classroom ${icon("arrow")}</button>` : state.readinessChecked ? `<button class="button button-primary" type="button" data-action="join-sample-class">Join sample classroom ${icon("arrow")}</button>` : `<a class="button button-primary" href="#class-details">Return to readiness check ${icon("arrow")}</a>`}</div></section><div class="result-actions"><a class="secondary-button" href="#class-details">Class details</a><a class="text-link" href="#recordings">Attendance and recordings ${icon("arrow")}</a></div>`;
  const recordingCount = attendanceStatus === "Attended · sample" ? 2 : 1;
  const tutorClasses = readAcademyWorkflowEvents().filter((entry) => entry.route === "tutor-scheduling");
  const tutorSchedulePanel = tutorClasses.length
    ? `<section class="panel">${cardHeader("Tutor-scheduled classes", '<span class="subtle-label">SHARED DEMO CALENDAR</span>')}<div class="spec-record-list">${tutorClasses.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(entry.values["class-topic"] || "Tutor-scheduled class")}</strong><small>${escapeHtml(entry.values.date || "Date not set")} · ${escapeHtml(entry.values["start-time-pkt"] || "Time not set")} PKT · tutor-created demo</small></span><span class="status-chip status-progress">Scheduled · demo</span><a class="icon-button record-link" href="#tutor-scheduling" aria-label="Open tutor schedule">${icon("arrow")}</a></div>`).join("")}</div><p class="demo-disclaimer">Local sample schedule only; no meeting or attendance reservation was created.</p></section>`
    : "";
  const attendance = `<div class="sample-banner">${icon("shield")}<span>Attendance entries and recording availability are fictional. No recording is available or playable in this prototype.</span></div><div class="spec-stats"><article class="spec-stat-card"><span class="spec-stat-icon stat-teal">${icon("check")}</span><strong>${recordingCount}</strong><small>Sample attended classes</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-blue">${icon("video")}</span><strong>0</strong><small>Recordings available</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-gold">${icon("wifi")}</span><strong>Demo only</strong><small>Attendance service</small></article></div><section class="panel">${cardHeader("Attendance and approved recordings", '<span class="subtle-label">SAMPLE RECORDS</span>')}<div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>Algebra foundations</strong><small>Tue, Oct 13 · sample attendance mark</small></span><span class="status-chip status-complete">Attended · sample</span></div><div class="spec-record"><span class="spec-record-mark">${icon(attendanceStatus === "Attended · sample" ? "check" : "clock")}</span><span class="spec-record-copy"><strong>Equations clinic</strong><small>Fri, Oct 16 · 4:30 PM PKT · sample session</small></span><span class="status-chip ${attendanceStatus === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(attendanceStatus)}</span>${attendanceStatus !== "Attended · sample" ? `<a class="icon-button record-link" href="#class-details" aria-label="Prepare for Equations clinic">${icon("arrow")}</a>` : ""}</div><div class="spec-record"><span class="spec-record-mark">${icon("video")}</span><span class="spec-record-copy"><strong>Chapter 3 revision</strong><small>No approved recording supplied in this prototype.</small></span><span class="status-chip status-locked">Unavailable</span></div></div><div class="spec-record-actions"><a class="secondary-button" href="#live-classes">Open class calendar ${icon("arrow")}</a></div></section>${tutorSchedulePanel}`;
  const content = route === "live-classes" ? `${calendar}${tutorSchedulePanel}`
    : route === "class-details" ? details
      : route === "classroom" ? classroom : attendance;
  return { content, subtitle: route === "live-classes" ? "YOUR SCHEDULED LEARNING SESSIONS" : "SAMPLE CLASS · MOCK WORKFLOW" };
}

function renderParentPortalPage(route) {
  if (!["parent-dashboard", "parent-report", "family-setup", "plan-subscription", "checkout", "invoices"].includes(route)) return null;
  const state = readParentPortalState();
  const learning = readLearningDemoState();
  const live = readLiveLearningState();
  const assessment = readAssessmentDemoState();
  const home = readHomeschoolState();
  const tutorReview = readAcademyDemoActions()["rubric-workspace"];
  const scheduledTutorClasses = readAcademyWorkflowEvents().filter((entry) => entry.route === "tutor-scheduling");
  const scheduledTutorPanel = scheduledTutorClasses.length
    ? `<section class="panel">${cardHeader("Tutor-scheduled sample classes", '<span class="subtle-label">SHARED SESSION DATA</span>')}<div class="spec-record-list">${scheduledTutorClasses.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(entry.values["class-topic"] || "Tutor-scheduled class")}</strong><small>${escapeHtml(entry.values.date || "Date not set")} · ${escapeHtml(entry.values["start-time-pkt"] || "Time not set")} PKT</small></span><span class="status-chip status-progress">Scheduled · demo</span></div>`).join("")}</div><p class="demo-disclaimer">No real meeting, invitation, attendance, or recording was created.</p></section>`
    : "";
  const learnerName = escapeHtml(state.learnerName);
  const linkedNotice = state.learnerLinked
    ? `${learnerName} · Grade 9 · Sindh Board`
    : "No learner is currently linked to this demo guardian profile.";
  const attention = learning.practiceAnswers.filter((answer) => !answer.correct).length;
  const courseRequests = Object.entries(learning.courseEnrollmentRequests ?? {}).filter(([, status]) => status && status !== "Not requested");
  const progress = `<section class="panel">${cardHeader("Learning snapshot", '<span class="subtle-label">SESSION DEMO DATA</span>')}<div class="report-stat-row"><div><strong>${learning.lessonCompleted ? "1" : "0"}</strong><span>Lessons completed</span></div><div><strong>${learning.practiceAnswers.length}</strong><span>Practice responses</span></div><div><strong>${assessment.completed ? `${assessment.answers.filter(Boolean).length}/8` : "Not taken"}</strong><span>Assessment attempt</span></div></div><p class="report-copy">${attention ? `${attention} practice response${attention === 1 ? "" : "s"} may benefit from review.` : "No new practice responses are recorded in this session."} These are activity counts, not verified mastery or official grades.</p>${tutorReview ? `<p class="report-copy">Tutor review: ${escapeHtml(tutorReview.status)}. This provisional mock decision is not a verified grade or mastery update.</p>` : ""}${courseRequests.length ? `<div class="family-enrollment-requests"><strong>Course enrollment requests · demo</strong>${courseRequests.map(([courseId, status]) => `<p>${escapeHtml({ math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId] ?? courseId)} · ${escapeHtml(status)}</p>`).join("")}</div>` : ""}</section>`;
  const homeFamilyOverview = `<section class="panel unified-home-family">${cardHeader("Home School family learning", '<span class="subtle-label">SAME PARENT PORTAL</span>')}<p>Use the same family portal to manage home-learning setup, consent, a guardian-approved plan, weekly activities, portfolio and exam-pathway guidance.</p><div class="home-family-status"><span class="status-chip status-progress">${escapeHtml(home.enrollmentStatus)}</span><span class="status-chip ${home.ilpStatus === "Approved" ? "status-complete" : "status-locked"}">Plan · ${escapeHtml(home.ilpStatus)}</span><span class="status-chip status-locked">${home.blocks.filter((block) => block.status === "Complete").length} / ${home.blocks.length} sample activities done</span></div><div class="spec-record-actions"><a class="secondary-button" href="#home-parent-dashboard">Home learning overview ${icon("arrow")}</a><a class="secondary-button" href="#home-reports">Family reports ${icon("arrow")}</a><a class="secondary-button" href="#home-exams">Exam pathways ${icon("arrow")}</a></div></section>`;
  const dashboard = `<div class="sample-banner">${icon("shield")}<span>Parent portal overview · fictional learner data, session-only actions, no live billing or services.</span></div><section class="panel family-header"><span class="avatar avatar-student">AS</span><span><small>LINKED LEARNER · GRADE 9 · SINDH BOARD</small><h2>${learnerName}</h2><p>${linkedNotice}</p></span><span class="status-chip ${state.learnerLinked ? "status-complete" : "status-locked"}">${state.learnerLinked ? "Linked demo learner" : "Not linked"}</span></section>${state.learnerLinked ? `<div class="spec-stats"><article class="spec-stat-card"><span class="spec-stat-icon stat-blue">${icon("chart")}</span><strong>${learning.lessonCompleted ? "1" : "0"}</strong><small>Lessons completed this session</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-teal">${icon("video")}</span><strong>${escapeHtml(live.equationsAttendance)}</strong><small>Equations clinic attendance</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-gold">${icon("credit")}</span><strong>${escapeHtml(state.checkout?.status ?? "Preview only")}</strong><small>Checkout · no payment taken</small></article></div><div class="dashboard-grid">${progress}<section class="panel">${cardHeader("Family actions")}<div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>Next class · Equations clinic</strong><small>Fri, Oct 16 · 4:30 PM PKT · sample schedule</small></span><span class="status-chip ${live.equationsAttendance === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(live.equationsAttendance)}</span><a class="icon-button record-link" href="#live-classes" aria-label="Open class calendar">${icon("arrow")}</a></div><div class="spec-record"><span class="spec-record-mark">${icon("credit")}</span><span class="spec-record-copy"><strong>${escapeHtml(state.selectedPlan)}</strong><small>Demo plan selection · no entitlement changes</small></span><a class="icon-button record-link" href="#plan-subscription" aria-label="Review plans">${icon("arrow")}</a></div></div><div class="spec-record-actions"><a class="secondary-button" href="#parent-report">Open family report ${icon("arrow")}</a><a class="secondary-button" href="#invoices">View invoices ${icon("arrow")}</a></div></section></div>` : `<section class="panel"><h2>Link a learner to view family information</h2><p>Use the child access screen to link the sample learner. No real identity or relationship is verified.</p><a class="button button-primary" href="#family-setup">Manage demo learner link ${icon("arrow")}</a></section>`}`;
  const report = `<div class="sample-banner">${icon("shield")}<span>This report is assembled from session demo activity and fictional schedule data. It is not verified academic evidence.</span></div>${state.learnerLinked ? `<section class="panel family-header"><span class="avatar avatar-student">AS</span><span><small>LEARNER · GRADE 9 · SINDH BOARD</small><h2>${learnerName}</h2><p>Family learning report · session snapshot</p></span><span class="status-chip status-progress">Demo report</span></section><div class="dashboard-grid">${progress}<section class="panel">${cardHeader("Classes and attendance")}<div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>Algebra foundations</strong><small>Tue, Oct 13 · sample attendance</small></span><span class="status-chip status-complete">Attended · sample</span></div><div class="spec-record"><span class="spec-record-mark">${icon(live.equationsAttendance === "Attended · sample" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>Equations clinic</strong><small>Fri, Oct 16 · 4:30 PM PKT · sample</small></span><span class="status-chip ${live.equationsAttendance === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(live.equationsAttendance)}</span></div></div><a class="secondary-button report-message" href="#live-classes">Open class calendar ${icon("arrow")}</a></section></div><section class="panel">${cardHeader("Study plan activity")}<div class="spec-record-list">${learning.planItems.length ? learning.planItems.map((item) => `<div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(item.day)} · ${escapeHtml(item.topic)}</strong><small>${escapeHtml(item.minutes)} minutes · added in student demo</small></span><span class="status-chip ${item.status === "Complete" ? "status-complete" : "status-progress"}">${escapeHtml(item.status)}</span></div>`).join("") : '<p class="empty-state">No custom study-plan activities added in this session.</p>'}</div><a class="secondary-button" href="#study-plan">Review learner study plan ${icon("arrow")}</a></section>` : '<section class="panel"><p>No learner is linked. Add a demo learner link to view a family report.</p><a class="button button-primary" href="#family-setup">Manage learner link</a></section>'}`;
  const familySetup = `<div class="sample-banner">${icon("shield")}<span>This simulated link is only for the prototype. It does not verify a guardian identity, relationship, consent, or real child account.</span></div><section class="panel family-link-panel">${cardHeader("Child access and learner link", '<span class="subtle-label">LOCAL DEMO · NO INVITATION SENT</span>')}<div class="spec-record"><span class="spec-record-mark">${icon("users")}</span><span class="spec-record-copy"><strong>${learnerName}</strong><small>Grade 9 · Sindh Board · fictional learner profile</small></span><span class="status-chip ${state.learnerLinked ? "status-complete" : "status-locked"}">${state.learnerLinked ? "Linked" : "Not linked"}</span></div><form class="mock-form parent-demo-form" data-form="parent-demo" data-parent-flow="link-learner"><div class="mock-fields"><label class="mock-field"><span>Learner profile</span><select name="learner" required><option value="Ayaan Siddiqui">Ayaan Siddiqui · Grade 9 (demo)</option></select></label><label class="mock-field"><span>Relationship</span><select name="relationship" required><option value="">Choose relationship</option><option>Parent / guardian (demo)</option></select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${state.learnerLinked ? "Confirm demo link" : "Link demo learner"} ${icon("arrow")}</button></div></form>${state.learnerLinked ? '<div class="spec-record-actions"><button class="secondary-button" type="button" data-parent-action="unlink-learner">Remove demo link</button></div>' : ""}</section>`;
  const plans = `<div class="sample-banner">${icon("shield")}<span>Plan names are mock options only. Selection does not purchase or activate access.</span></div><section class="panel">${cardHeader("Plans and learning access", '<span class="subtle-label">DEMO OPTIONS · NO PRICES</span>')}<div class="spec-record-list">${["Academy Core · sample", "Live Learning · sample"].map((plan) => `<div class="spec-record"><span class="spec-record-mark">${icon(plan.startsWith("Live") ? "video" : "book")}</span><span class="spec-record-copy"><strong>${plan}</strong><small>${plan.startsWith("Live") ? "Sample access concept for assigned small-group classes." : "Sample access concept for lessons and guided practice."}</small></span><span class="status-chip ${state.selectedPlan === plan ? "status-complete" : "status-locked"}">${state.selectedPlan === plan ? "Selected · demo" : "Not selected"}</span><button class="secondary-button" type="button" data-parent-action="select-plan" data-plan="${plan}">${state.selectedPlan === plan ? "Selected" : "Choose plan"}</button></div>`).join("")}</div><p class="demo-disclaimer">No live price, subscription, or entitlement is configured.</p><div class="spec-record-actions"><a class="button button-primary" href="#checkout">Preview checkout ${icon("arrow")}</a><a class="secondary-button" href="#invoices">View invoices ${icon("arrow")}</a></div></section>`;
  const checkout = `<div class="sample-banner">${icon("shield")}<span>No payment details are requested. This preview never charges money or activates a plan.</span></div><section class="panel spec-form-panel">${cardHeader("Non-binding checkout preview", '<span class="subtle-label">NO PAYMENT PROVIDER')}</span>${state.checkout ? `<div class="sample-banner">${icon("check")}<span>Latest preview: ${escapeHtml(state.checkout.plan)} · ${escapeHtml(state.checkout.status)}. No payment was taken.</span></div>` : ""}<form class="mock-form parent-demo-form" data-form="parent-demo" data-parent-flow="checkout"><div class="mock-fields"><label class="mock-field"><span>Plan</span><select name="plan" required>${["Academy Core · sample", "Live Learning · sample"].map((plan) => `<option ${state.selectedPlan === plan ? "selected" : ""}>${plan}</option>`).join("")}</select></label><label class="mock-field"><span>Learner</span><input type="text" name="learner" value="${learnerName}" readonly></label><label class="mock-field"><span>Guardian email (optional demo)</span><input type="email" name="email" placeholder="guardian@example.com"></label></div><label class="mock-check"><input type="checkbox" name="acknowledgement" required><span>This is a demo preview; no payment will be taken.</span></label><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save checkout preview ${icon("arrow")}</button></div></form></section><div class="result-actions"><a class="secondary-button" href="#plan-subscription">Back to plans</a><a class="text-link" href="#invoices">View invoice history ${icon("arrow")}</a></div>`;
  const financeEvents = readAcademyWorkflowEvents().filter((entry) => academyWorkflowLinks[entry.route]?.includes("invoices"));
  const financeRows = financeEvents.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("credit")}</span><span class="spec-record-copy"><strong>${escapeHtml(specScreenByRoute[entry.route]?.title ?? "Finance demo action")}</strong><small>Demo-only finance action · ${new Date(entry.savedAt).toLocaleString()}</small></span><span class="status-chip status-progress">${escapeHtml(entry.status)}</span><a class="icon-button record-link" href="#${entry.route}" aria-label="Review related finance action">${icon("arrow")}</a></div>`).join("");
  const invoices = `<div class="sample-banner">${icon("shield")}<span>All invoice/order references are fictional. A saved checkout preview is not a payment, invoice, or entitlement.</span></div><section class="panel">${cardHeader("Invoice and checkout history", '<span class="subtle-label">SESSION DEMO')}</span><div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("file")}</span><span class="spec-record-copy"><strong>INV-DEMO-2026-010 · Academy Core</strong><small>Fictional sample record · PKR 0.00 · no real charge</small></span><span class="status-chip status-locked">Sample · unpaid</span></div><div class="spec-record"><span class="spec-record-mark">${icon("file")}</span><span class="spec-record-copy"><strong>INV-DEMO-2026-009 · void sample</strong><small>Placeholder invoice record · no payment method stored</small></span><span class="status-chip status-locked">Void demo</span></div>${state.checkout ? `<div class="spec-record"><span class="spec-record-mark">${icon("credit")}</span><span class="spec-record-copy"><strong>Checkout preview · ${escapeHtml(state.checkout.plan)}</strong><small>${escapeHtml(state.checkout.createdAt)} · no invoice issued; no payment taken</small></span><span class="status-chip status-progress">${escapeHtml(state.checkout.status)}</span></div>` : ""}${financeRows}</div><div class="spec-record-actions"><a class="button button-primary" href="#checkout">Preview a plan checkout ${icon("arrow")}</a><a class="secondary-button" href="#plan-subscription">Review plans</a></div></section>`;
  const pages = {
    "parent-dashboard": { title: "Parent & family overview", subtitle: "YOUR UNIFIED FAMILY LEARNING SPACE", content: `${dashboard}${scheduledTutorPanel}${homeFamilyOverview}` },
    "parent-report": { title: "Child report", subtitle: "FAMILY LEARNING REPORT · DEMO DATA", content: `${report}${scheduledTutorPanel}` },
    "family-setup": { title: "Child access", subtitle: "MANAGE A DEMO LEARNER LINK", content: familySetup },
    "plan-subscription": { title: "Plans", subtitle: "SAMPLE PLANS · NO PAYMENT REQUIRED", content: plans },
    checkout: { title: "Checkout preview", subtitle: "NON-BINDING DEMO · NO PAYMENT TAKEN", content: checkout },
    invoices: { title: "Invoices", subtitle: "FICTIONAL PAYMENT HISTORY", content: invoices },
  };
  return pages[route];
}

const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  house: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5v13A2.5 2.5 0 0 1 6.5 16H20"/>',
  sparkles: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5h6a1.5 1.5 0 0 0-1.5-1.5h-3A1.5 1.5 0 0 0 9 4.5ZM9 11h6M9 15h6"/>',
  video: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-3v10l-4-3z"/>',
  chart: '<path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 8v6m3-3h-6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1.1-1.8 1.4-1.8 3M12 17.5v.1"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  play: '<path d="m9 6 10 6-10 6z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4L5.3 15a8 8 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1L9 7.4h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.1 2z"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z"/><path d="M13 3v7h7M8 14h8M8 17h8"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
  warning: '<path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0z"/><path d="M12 9v4m0 4h.01"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 17.5 6L20 12M4 12l2.5 6A7 7 0 0 0 18.4 15"/>',
  credit: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5m-4 0h8"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
  message: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 4a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
};

function icon(name, className = "") {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] ?? ""}</svg>`;
}

function renderShell(content, title, subtitle = "Your learning space") {
  const activeRoute = window.location.hash.slice(1) || "dashboard";
  const activeScreen = specScreenByRoute[activeRoute];
  const workspaceAreas = Object.keys(workspaceScreenAreas);
  const homeSchoolArea = activeRoute.startsWith("home-")
    ? activeRoute.startsWith("home-parent") || ["home-onboarding", "home-consents", "home-baseline", "home-ilp", "home-calendar", "home-portfolio", "home-reports", "home-mentor", "home-exams"].includes(activeRoute)
      ? "Parent portal"
      : "Home School learner"
    : null;
  if (activeScreen?.area && workspaceAreas.includes(activeScreen.area)) {
    lastWorkspaceArea = activeScreen.area;
    sessionStorage.setItem("edupilotWorkspace", lastWorkspaceArea);
  }
  let navArea = homeSchoolArea ?? activeScreen?.area ?? lastWorkspaceArea;
  if (homeSchoolArea) {
    lastWorkspaceArea = homeSchoolArea;
    sessionStorage.setItem("edupilotWorkspace", homeSchoolArea);
  }
  if (!workspaceAreas.includes(navArea) || activeRoute === "screen-index") navArea = lastWorkspaceArea;
  if (activeRoute === "family-setup") navArea = "Parent portal";
  const workspace = navArea.startsWith("Parent") ? "Parent & family workspace"
    : navArea === "Home School learner" ? "Home School · Learner"
    : navArea.startsWith("Tutor") ? "Tutor workspace"
      : navArea.startsWith("Content") ? "Content review"
        : navArea.startsWith("Finance") ? "Finance operations"
          : navArea.startsWith("System") ? "System operations"
            : navArea.startsWith("Academy") ? "Academy operations"
              : "Learning space";
  const actor = navArea.startsWith("Parent") ? ["Parent & family workspace", "Parent account · Demo", "PG"]
    : navArea === "Home School learner" ? ["Ayaan Siddiqui", "Home learner · Demo", "AS"]
    : navArea.startsWith("Tutor") ? ["Ms. Sara Khan", "Assigned tutor · Demo", "SK"]
      : navArea.startsWith("Content") ? ["Subject expert", "Sindh Board · Grade 9", "SE"]
        : navArea.startsWith("Finance") ? ["Finance admin", "Limited finance access", "FA"]
          : navArea.startsWith("Academy") ? ["Academy admin", "Demo tenant", "AD"]
            : navArea.startsWith("System") ? ["System admin", "Privileged demo role", "AD"]
              : ["Ayaan Siddiqui", "Grade 9 · Sindh Board", "AS"];
  const roleNavigation = {
    "Home School learner": [
      ["My day", "grid", "home-today"], ["Today's lesson", "book", "home-lesson"],
      ["Projects & activities", "sparkles", "home-projects"], ["My portfolio", "file", "home-child-portfolio"],
      ["Ask for help", "help", "home-child-help"],
    ],
    "Parent portal": [
      ["Parent & family overview", "grid", "parent-dashboard"], ["Child report", "chart", "parent-report"],
      ["Child access", "users", "family-setup"], ["Plans", "credit", "plan-subscription"],
      ["Checkout", "credit", "checkout"], ["Invoices", "file", "invoices"],
      ["Notifications", "bell", "notifications"], ["Support", "help", "support"],
      ["Home learning overview", "house", "home-parent-dashboard"], ["Home learner setup", "users", "home-onboarding"],
      ["Home consent & permissions", "shield", "home-consents"], ["Home baseline checks", "clipboard", "home-baseline"],
      ["Home learning plan", "calendar", "home-ilp"], ["Home weekly calendar", "calendar", "home-calendar"],
      ["Home portfolio", "file", "home-portfolio"], ["Home family reports", "chart", "home-reports"],
      ["Home mentor support", "help", "home-mentor"], ["Exam pathways", "book", "home-exams"],
    ],
    "Tutor portal": [
      ["Tutor dashboard", "grid", "tutor-dashboard"], ["My learners", "users", "tutor-roster"],
      ["Classes", "video", "tutor-scheduling"], ["Marking queue", "clipboard", "marking-queue"],
      ["Rubric review", "check", "rubric-workspace"], ["Notifications", "bell", "notifications"],
      ["Support", "help", "support"],
    ],
    "Content operations": [
      ["Curriculum", "book", "curriculum-catalog"], ["Ingestion", "upload", "content-ingestion"],
      ["Approvals", "check", "content-approval"], ["Question bank", "clipboard", "question-bank"],
      ["Question editor", "file", "question-editor"], ["Blueprints", "clipboard", "assessment-blueprint"],
      ["Notifications", "bell", "notifications"],
    ],
    "Academy operations": [
      ["Academy overview", "grid", "academy-overview"], ["Enrollments", "users", "enrollment-admin"],
      ["Tutor coverage", "calendar", "tutor-assignments"], ["Access control", "lock", "access-admin"],
      ["Safety review", "warning", "safety-review"], ["AI monitoring", "chart", "ai-monitoring"],
      ["Audit & integrations", "settings", "audit-integrations"],
    ],
    "Finance operations": [
      ["Reconciliation", "credit", "finance-reconciliation"], ["Refunds", "refresh", "refund-admin"],
      ["Invoices", "file", "invoices"], ["Plans", "credit", "plan-subscription"],
    ],
    "System operations": [
      ["Academy overview", "grid", "academy-overview"], ["Access control", "lock", "access-admin"],
      ["Safety review", "warning", "safety-review"], ["AI monitoring", "chart", "ai-monitoring"],
      ["Audit & integrations", "settings", "audit-integrations"],
    ],
  };
  const screenNavigation = roleNavigation[navArea] ?? navigation.map(({ label, icon: itemIcon, route }) => [label, itemIcon, route]);
  const primaryRoutes = new Set(screenNavigation.map(([, , route]) => route));
  const allowedAreas = new Set(workspaceScreenAreas[navArea] ?? workspaceScreenAreas["Student learning"]);
  const allowedRoutes = new Set(workspaceExtraRoutes[navArea] ?? []);
  const groupedScreens = new Map();
  for (const screen of screenCatalog) {
    const [id, area, label, route, audience] = screen;
    if (["login", "forgot", "signup"].includes(route) || primaryRoutes.has(route)) continue;
    const audienceText = audience.toLowerCase();
    const audienceMatchesWorkspace = area === "Shared communication"
      || route === "account-profile"
      || (navArea === "Parent portal" && audienceText.includes("parent"))
      || (navArea === "Tutor portal" && audienceText.includes("tutor"))
      || (navArea === "Content operations" && audienceText.includes("subject expert"))
      || (navArea === "Academy operations" && audienceText.includes("academy admin"))
      || (navArea === "Finance operations" && audienceText.includes("finance admin"))
      || (navArea === "System operations" && (audienceText.includes("system admin") || audienceText.includes("safety reviewer")))
      || (navArea === "Student learning" && audienceText.includes("student"));
    if (!allowedAreas.has(area) && !allowedRoutes.has(route)) continue;
    if (!audienceMatchesWorkspace && !allowedRoutes.has(route)) continue;
    if (!groupedScreens.has(area)) groupedScreens.set(area, []);
    groupedScreens.get(area).push({ id, label, route });
  }
  const areaIcons = {
    "Identity": "settings",
    "Student learning": "book",
    "Assessment": "clipboard",
    "Live learning": "video",
    "Parent portal": "users",
    "Shared communication": "bell",
    "Tutor portal": "users",
    "Content operations": "file",
    "Academy operations": "grid",
    "Finance operations": "credit",
    "System operations": "shield",
  };
  const extraNavigation = [...groupedScreens].map(([area, screens]) => `
    <details class="nav-section" ${screens.some(({ route }) => route === activeRoute) ? "open" : ""}>
      <summary>${area}<span>${screens.length}</span></summary>
      <div class="nav-section-links">
        ${screens.map(({ id, label, route }) => `
          <a class="nav-link nav-link-secondary ${activeRoute === route ? "active" : ""}" href="#${route}" title="${id} · ${label}" ${activeRoute === route ? 'aria-current="page"' : ""}>
            ${icon(areaIcons[area] ?? "grid")}<span>${label}</span><small>${id}</small>
          </a>`).join("")}
      </div>
    </details>`).join("");
  const sidebarPlanCard = navArea === "Parent portal"
    ? `<div class="plan-card"><div class="plan-icon">${icon("users")}</div><strong>Your Parent &amp; Family account</strong><p>Manage Academy and Home School learning in one place.</p><a href="#parent-dashboard">Open family overview ${icon("arrow")}</a></div>`
    : navArea === "Student learning"
      ? `<div class="plan-card"><div class="plan-icon">${icon("sparkles")}</div><strong>Your learning plan</strong><p>You're making steady progress this week.</p><a href="#study-plan">View study plan ${icon("arrow")}</a></div>`
      : `<div class="plan-card"><div class="plan-icon">${icon("grid")}</div><strong>${workspace}</strong><p>Review your role-specific workspace and sample records.</p><a href="#${screenNavigation[0]?.[2] ?? "login"}">Open overview ${icon("arrow")}</a></div>`;
  const activeTitle = activeScreen ? `${activeScreen.id} · ${activeScreen.title}` : title;
  return `
    <div class="app-shell">
      <div class="sidebar-backdrop" data-action="close-menu"></div>
      <aside class="sidebar" id="sidebar" aria-label="Main navigation">
        <a class="brand" href="#dashboard" aria-label="EduPilot Academy home">
          <img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" />
        </a>
        <div class="workspace-label">${workspace.toUpperCase()}</div>
        <a class="learner-switcher" href="#${screenNavigation[0]?.[2] ?? "dashboard"}" aria-label="Open workspace home">
          <span class="avatar avatar-student">${actor[2]}</span>
          <span class="learner-info"><strong>${actor[0]}</strong><small>${actor[1]}</small></span>
          ${icon("chevron", "switch-chevron")}
        </a>
        <nav class="side-nav">
          <span class="nav-caption">${navArea.toUpperCase()}</span>
          ${screenNavigation.map(([label, itemIcon, route]) => `
            <a class="nav-link ${activeRoute === route ? "active" : ""}" href="#${route}" ${activeRoute === route ? 'aria-current="page"' : ""}>
              ${icon(itemIcon)}<span>${label}</span>${route === "support" ? '<span class="nav-dot"></span>' : ""}
            </a>`).join("")}
          ${extraNavigation}
        </nav>
        <div class="sidebar-bottom">
          ${sidebarPlanCard}
          <button class="logout-button" type="button" data-action="logout">${icon("logout")}<span>Log out</span></button>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <button class="icon-button menu-button" type="button" data-action="open-menu" aria-label="Open navigation">${icon("menu")}</button>
          <div class="breadcrumb"><span>Academy</span><span class="breadcrumb-slash">/</span><strong>${activeTitle}</strong></div>
          <div class="topbar-actions">
            <label class="search-box">${icon("search")}<input type="search" placeholder="Search this portal..." aria-label="Search this portal"><kbd>⌘ K</kbd></label>
            <a class="icon-button notification-button" href="#notifications" aria-label="Notifications">${icon("bell")}<span class="notification-dot"></span></a>
            <div class="topbar-divider"></div>
            <a class="profile-button" href="#account-profile" aria-label="Account settings">
              <span class="avatar avatar-student">${actor[2]}</span><span class="profile-name">${actor[0]}</span>${icon("chevron", "profile-chevron")}
            </a>
          </div>
          <div id="workspace-search-results" class="workspace-search-results" role="listbox" aria-label="Portal search results" hidden></div>
        </header>
        <div class="page-content">
          <div class="page-heading"><div><p class="eyebrow">${subtitle}</p><h1>${title}</h1></div><div class="heading-date">${icon("calendar")} Thursday, October 15</div></div>
          ${content}
        </div>
      </main>
    </div>`;
}

const demoAuthAccounts = [
  { portal: "student", role: "student", label: "Student", account: "ayaan@student.demo", password: "Learn123!", route: "dashboard", workspace: "Student learning" },
  { portal: "parent", role: "parent", label: "Parent / guardian", account: "guardian@family.demo", password: "Family123!", route: "parent-dashboard", workspace: "Parent portal" },
  { portal: "staff", role: "adult-educator", label: "Tutor", account: "sara@tutor.demo", password: "Tutor123!", route: "tutor-dashboard", workspace: "Tutor portal" },
  { portal: "staff", role: "admin", label: "Academy admin", account: "admin@academy.demo", password: "Admin123!", route: "academy-overview", workspace: "Academy operations" },
  { portal: "staff", role: "admin", label: "Content expert", account: "content@academy.demo", password: "Content123!", route: "curriculum-catalog", workspace: "Content operations" },
  { portal: "staff", role: "admin", label: "Finance admin", account: "finance@academy.demo", password: "Finance123!", route: "finance-reconciliation", workspace: "Finance operations" },
  { portal: "staff", role: "admin", label: "System admin", account: "system@academy.demo", password: "System123!", route: "audit-integrations", workspace: "System operations" },
];

function renderAuth(route) {
  const demoAccountsFor = (portal) => demoAuthAccounts
    .filter((account) => account.portal === portal)
    .map((account) => `<div class="demo-account-row"><span><strong>${escapeHtml(account.label)}</strong><small>${escapeHtml(account.account)} · ${escapeHtml(account.password)}</small></span><button class="text-link" type="button" data-action="use-demo-login" data-account="${escapeHtml(account.account)}" data-password="${escapeHtml(account.password)}">Use</button></div>`)
    .join("");
  const loginForm = (role, title, subtitle, accountLabel, accountType, accountPlaceholder, forgotRoute, signupLink = "") => `
    <section class="auth-layout">
      <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">${role === "parent" ? icon("users") : role === "admin" ? icon("shield") : icon("book")}</span><h2>${role === "parent" ? "A clearer view of your child's learning." : role === "admin" ? "The right tools for a well-run academy." : "Your next learning step starts here."}</h2><p>${role === "parent" ? "Stay connected to progress, classes, plans and family access." : role === "admin" ? "Manage academy operations from a dedicated staff workspace." : "Continue your courses, practise skills and get support when you need it."}</p></div><div class="auth-panel-footer">Demo sign-in for ${role === "admin" ? "academy staff" : role + "s"} · prototype only</div></div>
      <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#login">← Choose a portal</a><p class="eyebrow">${role === "parent" ? "PARENT PORTAL" : role === "admin" ? "STAFF PORTAL" : "STUDENT PORTAL"}</p><h1>${title}</h1><p class="auth-subtitle">${subtitle}</p>
        <form class="auth-form" data-form="login" data-role="${role}"><label>${accountLabel}<input type="${accountType}" name="account" placeholder="${accountPlaceholder}" autocomplete="${role === "student" ? "username" : "email"}" required></label><label>Password<span class="password-label"><a href="#${forgotRoute}">Forgot password?</a></span><input type="password" name="password" placeholder="Enter your password" autocomplete="current-password" required minlength="6"></label><label class="remember-row"><input type="checkbox" name="remember" checked><span>Keep me signed in for this browser session</span></label><p class="form-feedback auth-feedback" role="status" aria-live="polite"></p><button class="button button-primary button-full" type="submit">Sign in to ${role === "admin" ? "staff portal" : role + " portal"} ${icon("arrow")}</button></form>
        <section class="demo-accounts" aria-label="Demo login accounts"><div class="demo-accounts-heading"><strong>Try a demo login</strong><small>These sample credentials work only in this prototype.</small></div>${demoAccountsFor(role === "admin" ? "staff" : role)}</section>
        ${signupLink}<p class="auth-legal">Demo-only sign-in. No password or account data is sent to a server.</p>
      </div></div>
    </section>`;
  const recoveryForm = (role, label) => `
    <section class="auth-layout">
      <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">${icon("lock")}</span><h2>Getting back on track starts with one step.</h2><p>We'll help you find your way back to your ${role === "staff" ? "staff" : role} portal.</p></div><div class="auth-panel-footer">Demo recovery only · no email is sent.</div></div>
      <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#${role === "staff" ? "staff" : role}-login">← Back to ${role} sign in</a><p class="eyebrow">${label} ACCOUNT RECOVERY</p><h1>Reset your password</h1><p class="auth-subtitle">Enter the email address linked to your ${role} account.</p>
        <form class="auth-form" data-form="forgot" data-role="${role}"><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label><button class="button button-primary button-full" type="submit">Send reset link ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
        <p class="auth-legal">Prototype only — no email will be sent and no password will be changed.</p>
      </div></div>
    </section>`;
  const authScreens = {
    splash: `
      <section class="splash-screen">
        <div class="splash-orbit orbit-one"></div><div class="splash-orbit orbit-two"></div>
        <div class="splash-content">
          <a class="brand splash-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a>
          <div class="splash-main">
            <div class="splash-pill"><span></span> YOUR PERSONAL LEARNING COMPANION</div>
            <h1>Learning that<br>moves <span>you forward.</span></h1>
            <p>Board-aligned lessons, a helpful AI tutor, and real teachers in your corner. Your next step starts here.</p>
            <div class="splash-actions"><a class="button button-white" href="#login">Sign in ${icon("arrow")}</a><a class="button button-splash-outline" href="#signup">Create family account</a></div>
            <div class="splash-trust"><span class="trust-avatars"><i>AS</i><i>MK</i><i>ZH</i></span><span>Built for your learning journey</span><span class="trust-separator">·</span><span>Grades 9–10</span></div>
          </div>
          <div class="splash-footer"><span>© 2026 EduPilot Academy</span><span>Learn with confidence.</span></div>
        </div>
        <div class="splash-art" aria-hidden="true">
          <div class="art-glow"></div>
          <div class="floating-note note-top"><span class="note-icon teal">${icon("check")}</span><span><strong>One step at a time</strong><small>Your study plan is ready</small></span></div>
          <div class="learning-card">
            <div class="learning-card-top"><span class="live-badge"><i></i> YOUR LEARNING SPACE</span><span class="card-more">${icon("more")}</span></div>
            <div class="learning-avatar">A</div>
            <p class="card-welcome">GOOD MORNING, AYAAN</p>
            <h2>Ready to learn<br>something new?</h2>
            <div class="card-course"><span class="course-icon math-icon">x²</span><span><small>UP NEXT · MATHEMATICS</small><strong>Linear equations</strong></span><span class="course-arrow">${icon("arrow")}</span></div>
            <div class="card-progress"><span>WEEKLY GOAL</span><strong>3 of 5 study days</strong><div class="progress-track"><i></i></div></div>
          </div>
          <div class="floating-note note-bottom"><span class="note-icon purple">${icon("sparkles")}</span><span><strong>Your AI tutor is here</strong><small>Ask, explore, understand</small></span></div>
          <div class="art-decoration decoration-one"></div><div class="art-decoration decoration-two"></div>
        </div>
      </section>`,
    login: `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">“</span><h2>Small steps today.<br>Big possibilities tomorrow.</h2><p>A learning space designed around you, your goals, and the way you grow.</p></div><div class="auth-panel-footer">Made for learners. Supported by people.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><p class="eyebrow">WELCOME TO EDUPILOT</p><h1>Choose your portal</h1><p class="auth-subtitle">Sign in through the portal that matches your role.</p>
          <div class="portal-choice-list">
            <a class="portal-choice-card" href="#student-login">${icon("book")}<span><strong>Student portal</strong><small>Courses, practice, tutor, study plan and progress</small></span>${icon("arrow")}</a>
            <a class="portal-choice-card" href="#parent-login">${icon("users")}<span><strong>Parent &amp; family portal</strong><small>Academy progress, billing, home learning, portfolio and exam pathways</small></span>${icon("arrow")}</a>
            <a class="portal-choice-card portal-choice-staff" href="#staff-login">${icon("shield")}<span><strong>Staff / admin portal</strong><small>Academy, content, finance and system operations</small></span>${icon("arrow")}</a>
          </div>
          <p class="auth-switch">New to EduPilot? <a href="#signup">Create a parent or educator account</a></p><p class="auth-legal">Demo portals only. Sign-in is simulated and does not connect to an authentication service.</p>
        </div></div>
      </section>`,
    "home-login": loginForm("parent", "Parent sign in", "Manage Academy learning and your Home School family from one portal.", "Parent email address", "email", "you@example.com", "parent-forgot"),
    "student-login": loginForm("student", "Student sign in", "Continue to your personal learning space.", "Student email or learner ID", "text", "Enter your email or learner ID", "student-forgot", '<p class="auth-switch">Need learner access? Ask your parent or guardian to set it up.</p>'),
    "parent-login": loginForm("parent", "Parent sign in", "Manage Academy learning and your Home School family from one portal.", "Parent email address", "email", "you@example.com", "parent-forgot", '<p class="auth-switch">One parent portal for Academy and Home School family features. <a href="#signup">Create a parent account</a></p>'),
    "staff-login": loginForm("admin", "Staff and admin sign in", "Open your academy operations workspace.", "Staff email address", "email", "staff@example.com", "staff-forgot"),
    "student-forgot": recoveryForm("student", "STUDENT"),
    "parent-forgot": recoveryForm("parent", "PARENT"),
    "staff-forgot": recoveryForm("staff", "STAFF"),
    signup: `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">✦</span><h2>A brighter path<br>to learning starts here.</h2><p>Create a family account to explore a supported, board-aligned learning experience.</p></div><div class="auth-panel-footer">A parent or guardian manages learner accounts.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><p class="eyebrow">GET STARTED</p><h1>Create your account</h1><p class="auth-subtitle">A parent or guardian can set up a learner profile.</p>
          <form class="auth-form" data-form="signup"><label>Account role<select name="role" required><option value="">Choose your role</option><option>Parent or guardian</option><option>Adult educator</option></select></label><div class="form-row"><label>Parent or guardian name<input type="text" name="name" placeholder="Your full name" autocomplete="name" required></label><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label></div><label>Create password<input type="password" name="password" placeholder="At least 8 characters" autocomplete="new-password" required minlength="8"></label><label class="remember-row"><input type="checkbox" required><span>I agree to the Terms and Privacy Policy. If I am a parent or guardian, I manage learner access.</span></label><button class="button button-primary button-full" type="submit">Create account ${icon("arrow")}</button></form>
          <p class="auth-switch">Setting up a learner? <a href="#family-setup">Continue to family linking</a></p><p class="auth-switch">Already have an account? <a href="#login">Sign in</a></p><p class="auth-legal">This is a UI prototype. Account creation is not connected to a service.</p>
        </div></div>
      </section>`,
    forgot: `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">↗</span><h2>Getting back on track<br>starts with one step.</h2><p>We'll help you find your way back to your learning space.</p></div><div class="auth-panel-footer">Your learning journey is waiting.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#login">← Back to sign in</a><p class="eyebrow">ACCOUNT RECOVERY</p><h1>Forgot your password?</h1><p class="auth-subtitle">Enter the email address linked to your account. We'll show a confirmation here.</p>
          <form class="auth-form" data-form="forgot"><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label><button class="button button-primary button-full" type="submit">Send reset link ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
          <p class="auth-legal">Prototype only — no email will be sent.</p>
        </div></div>
      </section>`,
  };
  return authScreens[route] ?? authScreens.splash;
}

function cardHeader(title, action = "") {
  return `<div class="section-heading"><h2>${title}</h2>${action}</div>`;
}

const diagnosticQuestions = [
  ["Which expression equals 3x + 5 when x = 2?", ["8", "11", "13", "16"]],
  ["What should you subtract from both sides first: 2x + 4 = 12?", ["2x", "4", "12", "2"]],
  ["What is the value of x in 2x = 8?", ["2", "4", "6", "8"]],
  ["Which step checks x = 4 in 2x + 4 = 12?", ["Replace x with 4", "Add 4 to x", "Divide 12 by 4 only", "Remove both x terms"]],
  ["Simplify 4a + 3a.", ["7", "7a", "12a", "a"]],
  ["Which equation represents 'a number increased by 5 is 12'?", ["x − 5 = 12", "5x = 12", "x + 5 = 12", "x + 12 = 5"]],
  ["If x − 3 = 9, what is x?", ["6", "9", "12", "27"]],
  ["How can you check a proposed solution?", ["Substitute it in the original equation", "Change only one side", "Skip the original equation", "Always divide by 2"]],
];

function renderDiagnosticAttempt() {
  const [prompt, options] = diagnosticQuestions[diagnosticQuestionIndex] ?? diagnosticQuestions[0];
  const current = diagnosticQuestionIndex + 1;
  const progress = (current / diagnosticQuestions.length) * 100;
  return `<div class="question-layout"><section class="panel question-panel"><div class="question-top"><span class="tag tag-blue">ALGEBRAIC THINKING</span><span>Question ${current} <span class="question-total">of ${diagnosticQuestions.length}</span></span></div><div class="question-progress"><i style="width:${progress}%"></i></div><h2>${prompt}</h2><p class="question-hint">Choose one answer. This sample starting check is not graded.</p><div class="answer-options">${options.map((answer, index) => `<label><input type="radio" name="diagnostic-answer" value="${index}" ${diagnosticAnswers[current - 1] === index ? "checked" : ""}><span class="option-letter">${String.fromCharCode(65 + index)}</span><span>${answer}</span></label>`).join("")}</div><div class="question-actions"><button class="secondary-button" type="button" data-action="back-diagnostic">Save and exit</button><div class="question-next-actions">${current > 1 ? '<button class="secondary-button" type="button" data-action="previous-diagnostic">Back</button>' : ""}<button class="button button-primary" type="button" data-action="next-diagnostic">${current === diagnosticQuestions.length ? "Finish sample check" : "Continue"} ${icon("arrow")}</button></div></div><p class="inline-feedback" role="status" aria-live="polite"></p><p class="demo-disclaimer">Prototype interaction only; selections are held in memory and are not sent or scored.</p></section><aside class="panel question-aside"><span class="side-kicker">A QUICK REMINDER</span><p>This is a learning check, not an exam. Your responses help illustrate how a starting summary might be shown.</p>${icon("sparkles")}<div class="diagnostic-aside-progress"><strong>${current} of ${diagnosticQuestions.length}</strong><small>sample questions viewed</small></div></aside></div>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]);
}

function renderHomeBlocks(blocks, controls = true) {
  return `<div class="home-block-list">${blocks.map((block, index) => `<article class="home-block ${block.status === "Complete" ? "home-block-complete" : ""}">
    <span class="home-block-time">${escapeHtml(block.time)}</span><span class="home-block-copy"><strong>${escapeHtml(block.title)}</strong><small>${escapeHtml(block.subject)} · ${escapeHtml(block.status)}</small></span>
    ${controls && block.status !== "Complete" ? `<span class="home-block-actions"><button class="secondary-button" type="button" data-home-block="${index}" data-home-action="complete-block">Complete</button><button class="icon-button" type="button" aria-label="Reschedule activity" data-home-block="${index}" data-home-action="reschedule-block">${icon("calendar")}</button></span>` : ""}
  </article>`).join("")}</div>`;
}

function renderHomeSchoolPage(route) {
  const state = readHomeschoolState();
  const unfinished = state.blocks.filter((block) => block.status !== "Complete").length;
  const approvedEntries = state.portfolio.filter((entry) => entry.status === "Parent verified").length;
  const pendingEntries = state.portfolio.filter((entry) => entry.status !== "Parent verified").length;
  const pages = {
    "home-parent-dashboard": {
      title: "Home School family overview",
      subtitle: "PARENT-SUPERVISED HOME LEARNING · DEMO DATA",
      content: `<section class="welcome-banner"><div class="welcome-copy"><span class="banner-kicker">HOME SCHOOL FAMILY</span><h2>Build a steady, supported learning day.</h2><p>Plan lessons, offline activities, and family check-ins around your child.</p><a class="button button-white" href="#home-onboarding">Continue family setup ${icon("arrow")}</a></div></section>
        <div class="sample-banner">${icon("help")}<span>Home learning is one section of the Parent portal. This screen does not verify legal eligibility, family relationships, or official school status.</span></div>
        <div class="spec-record-actions"><a class="secondary-button" href="#parent-dashboard">Academy family overview ${icon("arrow")}</a><a class="secondary-button" href="#parent-report">Academy learner report ${icon("arrow")}</a></div>
        <div class="stat-grid"><article class="stat-card"><strong class="stat-value">${state.enrollmentStatus}</strong><span class="stat-label">Family setup</span><div class="stat-foot">Status saved in this browser session</div></article><article class="stat-card"><strong class="stat-value">${unfinished}</strong><span class="stat-label">Activities remaining</span><div class="stat-foot">Illustrative daily schedule</div></article><article class="stat-card"><strong class="stat-value">${approvedEntries}</strong><span class="stat-label">Verified portfolio entries</span><div class="stat-foot">${pendingEntries} awaiting parent review</div></article><article class="stat-card"><strong class="stat-value">${escapeHtml(state.ilpStatus)}</strong><span class="stat-label">Learning plan</span><div class="stat-foot">Guardian/mentor approval required</div></article></div>
        <div class="home-workflow-grid"><section class="panel">${cardHeader("Today's family learning plan", `<a class="text-link" href="#home-calendar">Manage calendar ${icon("arrow")}</a>`)}${renderHomeBlocks(state.blocks.slice(0, 4), false)}<a class="secondary-button" href="#home-today">Open learner day ${icon("arrow")}</a></section><section class="panel">${cardHeader("Setup checklist")}<div class="home-checklist">${[["Parent profile", state.guardianVerified], ["Required consent choices", state.consentComplete], ["Baseline learning checks", state.baselineComplete], ["Parent-approved ILP", state.ilpStatus === "Approved"]].map(([label, done]) => `<div><span class="home-check ${done ? "is-done" : ""}">${done ? icon("check") : icon("clock")}</span><span>${label}</span><strong>${done ? "Done" : "Next"}</strong></div>`).join("")}</div><a class="secondary-button" href="#home-onboarding">Continue setup ${icon("arrow")}</a></section></div>
        <section class="panel home-child-entry">${cardHeader("Learner view")}<p>When your family setup and learning plan are ready, open the child-facing day view.</p><a class="button button-primary ${state.ilpStatus !== "Approved" ? "is-disabled" : ""}" href="#${state.ilpStatus === "Approved" ? "home-today" : "home-ilp"}">${state.ilpStatus === "Approved" ? "Open learner view" : "Approve the learning plan first"} ${icon("arrow")}</a></section>`,
    },
    "home-onboarding": {
      title: "Family and learner setup",
      subtitle: "HOME SCHOOL ENROLLMENT · GUARDIAN-MANAGED",
      content: `<div class="sample-banner">${icon("shield")}<span>Collect only necessary information. Eligibility and examination guidance must be verified with the relevant local authority.</span></div><section class="panel home-workflow-panel">${cardHeader("Create a demo learner profile")}<form class="mock-form" data-form="home-workflow" data-home-flow="onboarding"><div class="mock-fields"><label class="mock-field"><span>Child display name</span><input name="childName" value="Ayaan Siddiqui" required></label><label class="mock-field"><span>Age band</span><select name="ageBand"><option>8–10</option><option selected>11–14</option><option>15–17</option></select></label><label class="mock-field"><span>Learning pathway</span><select name="pathway"><option selected>Home education core</option><option>Hybrid schooling</option><option>Tuition support</option><option>Exam preparation</option></select></label><label class="mock-field"><span>Curriculum / level</span><input name="curriculum" value="Sindh Board · Grade 7 equivalent"></label><label class="mock-field"><span>Languages</span><input name="languages" value="English, Urdu"></label><label class="mock-field"><span>Adult supervision availability</span><select name="supervision"><option>Parent available for key activities</option><option>Scheduled caregiver support</option></select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save learner profile ${icon("arrow")}</button></div></form><p class="home-state-note">Enrollment state: <strong>${escapeHtml(state.enrollmentStatus)}</strong></p></section>`,
    },
    "home-consents": {
      title: "Consent and family permissions",
      subtitle: "SEPARATE, REVOCABLE GUARDIAN CHOICES",
      content: `<div class="sample-banner">${icon("shield")}<span>Each consent is a separate demo choice; nothing is recorded by a service. In production, policy versions, grant/revoke times, and child-specific settings must be auditable.</span></div><section class="panel home-workflow-panel">${cardHeader("Choose demo permissions")}<form class="mock-form" data-form="home-workflow" data-home-flow="consents"><div class="home-consent-list">${[["childAccount","Child account and learning profile"],["aiLearning","AI-assisted learning within age policies"],["teacherSessions","Teacher and mentor sessions"],["recordings","Class recordings (optional)"],["messaging","Platform messaging"],["dataRetention","Learning record retention policy"]].map(([name,label]) => `<label class="home-consent"><input type="checkbox" name="${name}" ${state.consents[name] ? "checked" : ""}><span><strong>${label}</strong><small>Can be reviewed or changed by the guardian in this demo.</small></span></label>`).join("")}</div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save consent choices ${icon("arrow")}</button></div></form><p class="home-state-note">Current state: <strong>${escapeHtml(state.enrollmentStatus)}</strong></p></section>`,
    },
    "home-baseline": {
      title: "Baseline learning check",
      subtitle: "SAMPLE STARTING POINT · NOT A GRADE",
      content: `<div class="sample-banner">${icon("help")}<span>These checks only mark the demo baseline step complete; they do not score a child or create validated academic evidence.</span></div><div class="home-workflow-grid"><section class="panel">${cardHeader("Choose baseline areas")}<form class="mock-form" data-form="home-workflow" data-home-flow="baseline"><div class="home-baseline-list">${["Literacy and reading", "Numeracy", "Science reasoning", "Language and writing"].map((label,index)=>`<label class="home-baseline-item"><input type="checkbox" name="baseline-${index}" checked><span><strong>${label}</strong><small>Short age-appropriate activity · sample only</small></span>${icon("arrow")}</label>`).join("")}</div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Complete sample baseline ${icon("arrow")}</button></div></form></section><section class="panel">${cardHeader("Optional observations")}<p>Parents and teachers can add context without turning observations into formal test scores.</p><form class="mock-form" data-form="home-workflow" data-home-flow="observation"><label class="mock-field"><span>Learning context note</span><textarea name="observation" rows="4" placeholder="Optional support or learning context"></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Save demo note</button></div></form></section></div>`,
    },
    "home-ilp": {
      title: "Individual Learning Plan",
      subtitle: "DRAFT GOALS · GUARDIAN / MENTOR APPROVAL",
      content: `<div class="sample-banner">${icon("help")}<span>Goals and workload are fictional. An approved ILP must map goals to an approved, versioned curriculum and account for accommodations.</span></div><section class="panel home-workflow-panel">${cardHeader("Propose a weekly plan", `<span class="subtle-label">STATUS · ${escapeHtml(state.ilpStatus.toUpperCase())}</span>`)}<form class="mock-form" data-form="home-workflow" data-home-flow="ilp"><div class="mock-fields"><label class="mock-field"><span>Curriculum objective</span><select name="objective"><option>Mathematics · fractions</option><option>Reading · comprehension</option><option>Science · observations</option></select></label><label class="mock-field"><span>Weekly learning time (minutes)</span><input type="number" name="weeklyMinutes" min="30" max="1800" value="900"></label><label class="mock-field"><span>Target review date</span><input type="date" name="reviewAt" value="2026-11-01"></label><label class="mock-field"><span>Offline activity target per week</span><input type="number" name="offlineTargets" min="0" max="14" value="3"></label><label class="mock-check"><input type="checkbox" name="support" checked><span>Include parent-supervised project and accessibility supports</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save proposed ILP ${icon("arrow")}</button></div></form><div class="home-approval-row"><span>Parent approval</span><strong>${escapeHtml(state.ilpStatus)}</strong><button class="secondary-button" type="button" data-home-action="approve-ilp">Approve sample plan</button></div><div class="home-state-note">Required steps: guardian profile, consent choices, and baseline check.</div></section>`,
    },
    "home-calendar": {
      title: "Family learning calendar",
      subtitle: "FLEXIBLE DAILY BLOCKS · DEMO SCHEDULE",
      content: `<div class="sample-banner">${icon("calendar")}<span>Illustrative schedule only. Real plans should adapt to family routines, holidays, accommodations, adult supervision, and screen-time preferences.</span></div><section class="panel">${cardHeader("Today's learning blocks")}<div class="home-calendar-actions"><button class="secondary-button" type="button" data-home-action="reschedule-all">Reschedule unfinished blocks</button><button class="secondary-button" type="button" data-home-action="pause-day">Pause remaining day</button></div>${renderHomeBlocks(state.blocks)}</section>`,
    },
    "home-today": {
      title: "My learning day",
      subtitle: "CHILD VIEW · GUARDIAN-SUPERVISED",
      content: state.ilpStatus !== "Approved" ? `<section class="panel home-gate">${icon("lock")}<h2>Your family is finishing setup</h2><p>A parent or guardian needs to approve the learning plan before opening the child learning day.</p><a class="button button-primary" href="#home-parent-dashboard">Return to family workspace ${icon("arrow")}</a></section>` : `<section class="welcome-banner"><div class="welcome-copy"><span class="banner-kicker">MY DAY · SAMPLE</span><h2>One activity at a time.</h2><p>Take breaks, ask a trusted adult for help, and choose a hands-on activity away from the screen.</p><a class="button button-white" href="#home-lesson">Start next lesson ${icon("arrow")}</a></div></section><div class="sample-banner">${icon("help")}<span>Activities are examples. Completion here does not imply attendance, a grade, or mastery.</span></div><section class="panel">${cardHeader("Today's plan", `<span class="subtle-label">${state.blocks.filter((block) => block.status === "Complete").length} COMPLETE · ${unfinished} TO GO</span>`)}${renderHomeBlocks(state.blocks)}<a class="secondary-button" href="#home-child-portfolio">My portfolio ${icon("arrow")}</a></section>`,
    },
    "home-lesson": {
      title: "Guided home lesson",
      subtitle: "MATHEMATICS · FRACTIONS · SAMPLE CONTENT",
      content: state.ilpStatus !== "Approved" ? `<section class="panel home-gate">${icon("lock")}<h2>Learning plan approval needed</h2><p>Ask your parent or guardian to approve your plan before opening lessons.</p><a class="button button-primary" href="#home-ilp">Review plan setup ${icon("arrow")}</a></section>` : !state.consents.aiLearning ? `<section class="panel home-gate">${icon("lock")}<h2>AI learning is not enabled</h2><p>Your guardian has not enabled AI-assisted learning for this demo account. You can still use offline activities.</p><a class="button button-primary" href="#home-consents">Review family permissions ${icon("arrow")}</a></section>` : `<div class="home-workflow-grid"><section class="panel">${cardHeader("A fraction is part of a whole")}<p>Imagine sharing one roti equally between four people. Each person receives one out of four equal parts: <strong>1/4</strong>.</p><div class="home-example">If two of the four equal parts are shaded, what fraction is shaded?</div><form class="mock-form" data-form="home-workflow" data-home-flow="lesson"><div class="home-answer-options"><label><input type="radio" name="answer" value="1/2">1/2</label><label><input type="radio" name="answer" value="1/4">1/4</label><label><input type="radio" name="answer" value="2/4">2/4</label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Check my thinking ${icon("arrow")}</button></div></form><p class="demo-disclaimer">Practice feedback is illustrative only and does not update mastery.</p></section><aside class="panel">${cardHeader("Need a hint?")}<p>Count the equal parts in the whole, then count how many are shaded.</p><button class="secondary-button" type="button" data-home-action="lesson-hint">Show hint</button><p class="home-hint" hidden>There are four equal parts in total. Two are shaded.</p></aside></div>`,
    },
    "home-projects": {
      title: "Offline projects and activities",
      subtitle: "HANDS-ON LEARNING · ADULT SUPERVISION",
      content: `<div class="sample-banner">${icon("shield")}<span>Choose a safe activity with an adult. No camera, location, or device monitoring is used by this demo.</span></div><div class="home-workflow-grid"><section class="panel">${cardHeader("Choose a project")}<div class="home-project-options"><article><strong>Measure a household object</strong><small>Practice length, units, and careful observation.</small></article><article><strong>Read aloud and retell</strong><small>Share a short story with a caregiver.</small></article><article><strong>Build a paper model</strong><small>Sketch a design, make it, and explain what changed.</small></article></div><form class="mock-form" data-form="home-workflow" data-home-flow="project"><label class="mock-field"><span>What did you do?</span><input name="projectTitle" placeholder="Activity or project name" required></label><label class="mock-field"><span>Reflection (optional)</span><textarea name="reflection" rows="3" placeholder="What did you notice or learn?"></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Add to demo portfolio ${icon("arrow")}</button></div></form></section><aside class="panel">${cardHeader("Safety reminder")}<p>Ask an adult before using tools, ingredients, going outdoors, or sharing a photo. A written reflection is enough for this demo.</p></aside></div>`,
    },
    "home-portfolio": {
      title: "Family learning portfolio",
      subtitle: "PARENT REVIEW · EVIDENCE PROVENANCE",
      content: `<div class="sample-banner">${icon("file")}<span>Portfolio entries are learner or guardian submissions. Parent verification is an attestation, not a formal grade or official qualification.</span></div><section class="panel">${cardHeader("Submitted activities", `<span class="subtle-label">${state.portfolio.length} ENTRIES</span>`)}${state.portfolio.length ? `<div class="home-portfolio-list">${state.portfolio.map((entry,index)=>`<article><div><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(entry.reflection || "No reflection added")} · ${escapeHtml(entry.createdAt)}</small></div><span class="status-chip ${entry.status === "Parent verified" ? "status-complete" : "status-progress"}">${escapeHtml(entry.status)}</span>${entry.status !== "Parent verified" ? `<button class="secondary-button" type="button" data-home-action="verify-entry" data-entry="${index}">Verify offline activity</button>` : ""}</article>`).join("")}</div>` : `<p>No demo entries yet. A learner can add a project or offline activity.</p>`}<a class="secondary-button" href="#home-projects">Add a project ${icon("arrow")}</a></section>`,
    },
    "home-child-portfolio": {
      title: "My learning portfolio",
      subtitle: "CHILD VIEW · FAMILY-REVIEWED",
      content: `<div class="sample-banner">${icon("file")}<span>These are your submitted activities. A parent can review offline activities with you.</span></div><section class="panel">${cardHeader("My activities")}${state.portfolio.length ? `<div class="home-portfolio-list">${state.portfolio.map((entry)=>`<article><div><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(entry.reflection || "Activity submitted")} · ${escapeHtml(entry.createdAt)}</small></div><span class="status-chip ${entry.status === "Parent verified" ? "status-complete" : "status-progress"}">${escapeHtml(entry.status)}</span></article>`).join("")}</div>` : `<p>You haven't added an activity yet.</p>`}<a class="button button-primary" href="#home-projects">Choose a project ${icon("arrow")}</a></section>`,
    },
    "home-reports": {
      title: "Weekly family report",
      subtitle: "VERIFIED RECORDS ONLY · SAMPLE SUMMARY",
      content: `<div class="sample-banner">${icon("chart")}<span>This summary uses only demo activity completion and parent-verified portfolio entries. No test marks or mastery scores are invented.</span></div><div class="stat-grid"><article class="stat-card"><strong class="stat-value">${state.blocks.filter((block)=>block.status==="Complete").length}</strong><span class="stat-label">Activities marked complete</span></article><article class="stat-card"><strong class="stat-value">${approvedEntries}</strong><span class="stat-label">Parent-verified portfolio items</span></article><article class="stat-card"><strong class="stat-value">${pendingEntries}</strong><span class="stat-label">Awaiting family review</span></article><article class="stat-card"><strong class="stat-value">Not measured</strong><span class="stat-label">Academic mastery</span></article></div><section class="panel">${cardHeader("Learning activity")}<div class="spec-record-list">${state.blocks.map((block) => `<div class="spec-record"><span class="spec-record-mark">${icon(block.status === "Complete" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(block.time)} · ${escapeHtml(block.title)}</strong><small>${escapeHtml(block.subject)}</small></span><span class="status-chip ${block.status === "Complete" ? "status-complete" : "status-progress"}">${escapeHtml(block.status)}</span></div>`).join("") || '<p class="empty-state">No scheduled activity is available.</p>'}${state.portfolio.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("file")}</span><span class="spec-record-copy"><strong>${escapeHtml(entry.title)}</strong><small>Portfolio activity · ${escapeHtml(entry.createdAt)}</small></span><span class="status-chip ${entry.status === "Parent verified" ? "status-complete" : "status-progress"}">${escapeHtml(entry.status)}</span></div>`).join("")}</div></section><section class="panel">${cardHeader("Evidence summary")}<p>Activity completion is not proof of mastery. Academic objectives require validated assessment evidence and appropriate teacher review.</p><div class="spec-record-actions"><a class="secondary-button" href="#home-portfolio">Review portfolio evidence ${icon("arrow")}</a><button class="button button-primary" type="button" data-action="download-home-report">Download demo activity report ${icon("arrow")}</button></div>${state.reportExports.length ? `<div class="home-export-history"><strong>Generated in this session</strong>${state.reportExports.map((item) => `<p>${escapeHtml(item.format)} · ${escapeHtml(item.createdAt)} · ${escapeHtml(item.status)}</p>`).join("")}</div>` : ""}</section>`,
    },
    "home-mentor": {
      title: "Request mentor support",
      subtitle: "HUMAN REVIEW · FAMILY-INITIATED",
      content: `<div class="sample-banner">${icon("help")}<span>This is not an emergency or monitoring service. For immediate danger, contact a trusted adult and local emergency services.</span></div><section class="panel home-workflow-panel">${cardHeader("Ask for an academic check-in")}<form class="mock-form" data-form="home-workflow" data-home-flow="mentor"><div class="mock-fields"><label class="mock-field"><span>Topic</span><select name="topic"><option>Learning plan review</option><option>Subject learning support</option><option>Wellbeing or workload concern</option><option>Offline learning ideas</option></select></label><label class="mock-field"><span>Preferred contact window</span><select name="window"><option>This week</option><option>Next week</option></select></label></div><label class="mock-field"><span>What would you like help with?</span><textarea name="details" rows="4" placeholder="Share only necessary information"></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save demo support request ${icon("arrow")}</button></div></form><div class="home-mentor-list">${state.mentorRequests.map((request)=>`<p><strong>${escapeHtml(request.topic)}</strong> · ${escapeHtml(request.status)}</p>`).join("")}</div></section>`,
    },
    "home-child-help": {
      title: "Ask a trusted adult for help",
      subtitle: "CHILD SUPPORT · DEMO REQUEST",
      content: `<div class="sample-banner">${icon("help")}<span>If you feel unsafe or need urgent help, talk to a trusted adult now. This demo does not monitor messages or contact anyone.</span></div><section class="panel home-workflow-panel">${cardHeader("Request a check-in")}<form class="mock-form" data-form="home-workflow" data-home-flow="mentor"><label class="mock-field"><span>What do you need help with?</span><select name="topic"><option>Help with a lesson</option><option>I need a break or schedule change</option><option>I want to talk to my parent or mentor</option></select></label><label class="mock-field"><span>Optional note</span><textarea name="details" rows="3" placeholder="Keep it simple"></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save demo request ${icon("arrow")}</button></div></form></section>`,
    },
    "home-exams": {
      title: "External exam pathways",
      subtitle: "INFORMATIONAL ONLY · VERIFY WITH PROVIDERS",
      content: `<div class="sample-banner">${icon("shield")}<span>EduPilot is not automatically a registered school or exam body. Eligibility, syllabus availability, practical requirements, and registration must be checked directly with the relevant provider and local authority.</span></div><section class="panel home-workflow-panel">${cardHeader("Record an exam-pathway check")}<form class="mock-form" data-form="home-workflow" data-home-flow="exam-pathway"><div class="mock-fields"><label class="mock-field"><span>Jurisdiction</span><input name="jurisdiction" value="${escapeHtml(state.examPathway?.jurisdiction ?? "")}" placeholder="Country or region" required></label><label class="mock-field"><span>Exam board / provider</span><input name="board" value="${escapeHtml(state.examPathway?.board ?? "")}" placeholder="Name of board or provider" required></label><label class="mock-field"><span>Eligibility status recorded</span><select name="eligibility"><option ${!state.examPathway?.eligibility || state.examPathway.eligibility === "Not verified" ? "selected" : ""}>Not verified</option><option ${state.examPathway?.eligibility === "Contacted provider" ? "selected" : ""}>Contacted provider</option><option ${state.examPathway?.eligibility === "Provider confirmed" ? "selected" : ""}>Provider confirmed</option></select></label><label class="mock-field"><span>Official source or contact reference</span><input name="source" value="${escapeHtml(state.examPathway?.source ?? "")}" placeholder="URL or office/contact reference" required></label><label class="mock-field"><span>Last checked</span><input name="reviewedOn" type="date" value="${escapeHtml(state.examPathway?.reviewedOn ?? "")}" required></label></div><p class="demo-disclaimer">This only saves your own note. EduPilot does not verify the source or eligibility claim.</p><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save pathway notes ${icon("arrow")}</button></div></form><div class="home-checklist">${[["Jurisdiction and exam board recorded", Boolean(state.examPathway?.jurisdiction && state.examPathway?.board)],["Private-candidate eligibility status", state.examPathway?.eligibility === "Provider confirmed"],["Provider source and review date recorded", Boolean(state.examPathway?.source && state.examPathway?.reviewedOn)]].map(([label, done])=>`<div><span class="home-check ${done ? "is-done" : ""}">${done ? icon("check") : icon("help")}</span><span>${label}</span><strong>${done ? "Recorded · not verified" : "Needs review"}</strong></div>`).join("")}</div><p>Portfolio exports from this platform are learning records, not state-recognized qualifications.</p></section>`,
    },
  };
  return pages[route] ?? null;
}

function renderLearningPage(route) {
  const screens = {
    dashboard: {
      subtitle: "THURSDAY, OCTOBER 15, 2026",
      content: `
        <section class="welcome-banner">
          <div class="welcome-copy"><span class="banner-kicker">YOUR LEARNING JOURNEY</span><h2>You're building great momentum, Ayaan.</h2><p>A little progress each day adds up. Here's your learning snapshot.</p><a class="button button-white" href="#study-plan">See today's plan ${icon("arrow")}</a></div>
          <div class="welcome-art" aria-hidden="true"><div class="welcome-sun"></div><div class="welcome-hill hill-back"></div><div class="welcome-hill hill-front"></div><div class="welcome-star star-one">✦</div><div class="welcome-star star-two">✦</div><div class="welcome-book">✎</div></div>
        </section>
        <div class="sample-banner">${icon("help")} <span>Prototype preview — the scores and activity below are sample data, not a real learner record.</span></div>
        <div class="stat-grid">
          <article class="stat-card"><div class="stat-top"><span class="stat-icon stat-blue">${icon("book")}</span><span class="stat-trend">THIS TERM</span></div><strong class="stat-value">${readLearningDemoState().selectedCourses.length}</strong><span class="stat-label">Selected demo courses</span><div class="stat-foot">Sindh Board · Grade 9</div></article>
          <article class="stat-card"><div class="stat-top"><span class="stat-icon stat-teal">${icon("clock")}</span><span class="stat-trend trend-good">↑ 2 this week</span></div><strong class="stat-value">6.5<span> hrs</span></strong><span class="stat-label">Study time</span><div class="stat-foot">Across 4 study days</div></article>
          <article class="stat-card"><div class="stat-top"><span class="stat-icon stat-gold">${icon("check")}</span><span class="stat-trend">THIS WEEK</span></div><strong class="stat-value">12<span> / 16</span></strong><span class="stat-label">Practice questions</span><div class="mini-progress"><i style="width:75%"></i></div></article>
          <article class="stat-card"><div class="stat-top"><span class="stat-icon stat-purple">${icon("chart")}</span><span class="stat-trend">DEMO ONLY</span></div><strong class="stat-value">3</strong><span class="stat-label">Objectives in progress</span><div class="stat-foot">Evidence-based mastery</div></article>
        </div>
        <div class="dashboard-grid">
          <section class="panel today-panel">${cardHeader("Continue learning", '<a class="text-link" href="#courses">All courses ' + icon("arrow") + "</a>")}
            <a class="continue-card" href="#lesson"><span class="subject-icon math-subject">x²</span><span class="continue-info"><small>MATHEMATICS · CHAPTER 3</small><strong>Linear equations in one variable</strong><span>Lesson 2 · Solving equations with variables on both sides</span><span class="lesson-progress"><i></i></span></span><span class="continue-action">${icon("play")}</span></a>
            <div class="up-next"><span class="up-next-dot"></span><span><strong>Up next</strong> · Practice: balance method <small> · 10 min</small></span><a href="#practice">Start ${icon("arrow")}</a></div>
          </section>
          <section class="panel weekly-panel">${cardHeader("This week's rhythm", '<span class="subtle-label">SAMPLE</span>')}
            <div class="week-summary"><strong>4 <span>of 5 days</span></strong><span class="week-success">A steady week ${icon("check")}</span></div>
            <div class="week-days">${["M", "T", "W", "T", "F", "S", "S"].map((d, i) => `<div class="week-day ${i < 4 ? "day-done" : ""}"><span>${d}</span><i>${i < 4 ? icon("check") : ""}</i></div>`).join("")}</div>
            <div class="week-note">Your plan leaves room for breaks and revision.</div>
          </section>
        </div>
        <div class="dashboard-grid lower-grid">
          <section class="panel subject-panel">${cardHeader("Your subjects", '<a class="text-link" href="#courses">View all ' + icon("arrow") + "</a>")}
            <div class="subject-list">
              ${subjectRow("math", "Mathematics", "Chapter 3 · Linear equations", "4 of 8 lessons", "62%")}
              ${subjectRow("science", "General Science", "Chapter 2 · Cells and tissues", "2 of 6 lessons", "38%")}
              ${subjectRow("english", "English", "Unit 4 · Reading and writing", "3 of 7 lessons", "45%")}
            </div>
          </section>
          <section class="panel support-panel">${cardHeader("Your learning team")}
            <div class="mentor-card"><span class="mentor-avatar">SK</span><span><strong>Ms. Sara Khan</strong><small>Mathematics tutor</small></span><span class="available-pill"><i></i> Available</span></div>
            <p>Need a hand with a tricky topic? Your tutor can help you work through it.</p><a class="secondary-button" href="#support">Ask for academic help ${icon("arrow")}</a>
          </section>
        </div>`,
    },
    courses: {
      subtitle: "YOUR LEARNING SPACE",
      content: `<div class="sample-banner">${icon("help")} <span>Sample course information for the Grade 9 Sindh Board pilot. Curriculum coverage and availability need academic approval.</span></div>
        <section class="panel course-overview">${cardHeader("Select your demo courses", `<span class="subtle-label">${readLearningDemoState().selectedCourses.length} SELECTED · GRADE 9</span>`)}
          <form class="course-filter-bar" data-course-filters aria-label="Filter demo courses">
            <label class="mock-field">Search courses<input type="search" name="query" placeholder="Course, topic, or objective" aria-label="Search demo courses"></label>
            <label class="mock-field">Board<select name="board"><option value="">All boards</option><option>Sindh Board</option></select></label>
            <label class="mock-field">Grade<select name="grade"><option value="">All grades</option><option>Grade 9</option></select></label>
            <label class="mock-field">Subject<select name="subject"><option value="">All subjects</option><option>Mathematics</option><option>General Science</option><option>English</option><option>Computer Science</option></select></label>
            <label class="mock-field">Language<select name="language"><option value="">All languages</option><option>English</option><option>Urdu</option></select></label>
          </form>
          <div class="course-grid">
            ${courseCard("math", "Mathematics", "Algebra, geometry and number systems", "Chapter 3 · Linear equations", "8", "5", "62%", "course-detail")}
            ${courseCard("science", "General Science", "Core concepts, inquiry and practice", "Chapter 2 · Cells and tissues", "6", "2", "38%", "course-detail")}
            ${courseCard("english", "English", "Reading, writing and language skills", "Unit 4 · Reading and writing", "7", "3", "45%", "course-detail")}
            ${courseCard("computer", "Computer Science", "Digital systems and computational thinking", "Chapter 1 · Problem solving", "5", "1", "20%", "course-detail")}
          </div>
          <p class="inline-feedback course-filter-feedback" role="status" aria-live="polite"></p>
        </section>`,
    },
    "course-detail": {
      subtitle: "GRADE 9 · SINDH BOARD · SAMPLE COURSE",
      content: `<section class="course-hero"><div class="subject-icon math-subject large-subject">x²</div><div class="course-hero-info"><div class="tag-row"><span class="tag tag-blue">MATHEMATICS</span><span class="tag tag-muted">GRADE 9</span></div><h2>Algebra &amp; linear equations</h2><p>Build a strong foundation in expressions, equations and the reasoning behind each step.</p><div class="course-meta"><span>${icon("book")} 8 lessons</span><span>${icon("clock")} About 3 hours</span><span>${icon("check")} 3 objectives</span></div></div><a class="button button-primary" href="#diagnostic">Continue learning ${icon("arrow")}</a></section>
        <section class="panel enrollment-gate"><span class="enrollment-gate-icon">${icon("shield")}</span><span><strong>Mathematics enrollment · ${escapeHtml(readLearningDemoState().courseEnrollmentRequests?.math ?? "Not requested")}</strong><small>Requesting enrollment only changes this browser demo. It does not activate paid access or verify guardian consent.</small></span><a class="secondary-button" href="#family-setup">Review family consent ${icon("arrow")}</a><button class="secondary-button" type="button" data-action="request-enrollment">${readLearningDemoState().courseEnrollmentRequests?.math === "Requested" ? "Cancel demo request" : ["Approved · demo", "Declined · demo"].includes(readLearningDemoState().courseEnrollmentRequests?.math) ? "Request again" : "Request demo enrollment"}</button></section>
        <div class="sample-banner">${icon("help")} <span>Proposed lesson sequence and progress are sample UI data; the actual approved Sindh Board syllabus should be mapped before launch.</span></div>
        <section class="panel chapter-panel">${cardHeader("Course outline", '<span class="subtle-label">CHAPTER 3 · ALGEBRA</span>')}
          <div class="chapter-item chapter-complete"><span class="chapter-state">${icon("check")}</span><span class="chapter-copy"><strong>1. Algebraic expressions</strong><small>4 lessons · Completed</small></span><span class="status-chip status-complete">Reviewed</span></div>
          <div class="chapter-item chapter-active"><span class="chapter-state">2</span><span class="chapter-copy"><strong>2. Linear equations in one variable</strong><small>3 lessons · In progress</small><a href="#lesson">Continue: solving equations ${icon("arrow")}</a></span><span class="status-chip status-progress">In progress</span></div>
          <div class="chapter-item"><span class="chapter-state">3</span><span class="chapter-copy"><strong>3. Word problems and applications</strong><small>1 lesson · Follows chapter 2</small></span><span class="status-chip status-locked">Up next</span></div>
        </section>
        <section class="panel objective-panel">${cardHeader("Learning objectives", "<span class=\"subtle-label\">SAMPLE MAPPING</span>")}
          <div class="objective-list"><div>${icon("check")} <span>Translate a word statement into an algebraic equation.</span><span class="objective-level">Developing</span></div><div>${icon("clock")} <span>Solve a one-variable equation using balanced steps.</span><span class="objective-level">In progress</span></div><div>${icon("clock")} <span>Check a solution by substituting it into the original equation.</span><span class="objective-level">Not started</span></div></div>
        </section>`,
    },
    diagnostic: {
      subtitle: "MATHEMATICS · CHAPTER 3",
      content: `<div class="diagnostic-layout"><section class="panel diagnostic-intro"><span class="diagnostic-icon">${icon("chart")}</span><span class="tag tag-blue">LEARNING CHECK</span><h2>Let's see what you already know.</h2><p>This short starting check helps shape a study plan around your current understanding. It's not a graded exam.</p><div class="diagnostic-facts"><div>${icon("clock")}<span><strong>About 10 minutes</strong><small>Take your time</small></span></div><div>${icon("clipboard")}<span><strong>8 questions</strong><small>Expressions and equations</small></span></div><div>${icon("shield")}<span><strong>Not graded</strong><small>Used to suggest next steps</small></span></div></div><div class="diagnostic-note"><strong>Just do your best.</strong> It's okay if you're unsure — this helps us find a useful starting point.</div><a class="button button-primary" href="#diagnostic-question" data-action="begin-diagnostic">Begin diagnostic ${icon("arrow")}</a></section><aside class="panel diagnostic-side"><span class="side-kicker">WHAT HAPPENS NEXT?</span><div class="step-list"><div><i>1</i><span><strong>Answer a few questions</strong><small>Work at your own pace</small></span></div><div><i>2</i><span><strong>See a starting summary</strong><small>Not a final grade</small></span></div><div><i>3</i><span><strong>Get suggested practice</strong><small>You can revisit topics anytime</small></span></div></div><p class="small-note">A teacher may review uncertain responses. Any marks requiring review will be clearly labelled.</p></aside></div>`,
    },
    "diagnostic-question": {
      subtitle: "MATHEMATICS · SAMPLE QUESTION 1 OF 8",
      content: renderDiagnosticAttempt(),
    },
    lesson: {
      subtitle: "MATHEMATICS · CHAPTER 3 · LESSON 2",
      content: `<div class="lesson-layout"><article class="panel lesson-reader"><div class="lesson-toolbar"><a class="back-link" href="#course-detail">← Course outline</a><span class="tag tag-muted">SAMPLE LESSON</span></div><div class="lesson-body"><div class="lesson-kicker">LINEAR EQUATIONS · 8 MIN READ</div><h2>Solving equations with variables on both sides</h2><p class="lesson-lead">An equation is like a balanced scale. Whatever we do to one side, we do to the other to keep it balanced.</p><div class="lesson-callout"><span>${icon("sparkles")}</span><p><strong>Today's goal</strong><br>Use inverse operations to isolate the variable, then check your answer in the original equation.</p></div><h3>Let's work through an example</h3><p>Solve <span class="math-text">3x + 5 = 2x + 12</span>. We want to gather the terms with <em>x</em> on one side and the numbers on the other.</p><div class="worked-example"><div><span class="step-number">1</span><span>Subtract <span class="math-text">2x</span> from both sides</span><strong class="math-text">x + 5 = 12</strong></div><div><span class="step-number">2</span><span>Subtract <span class="math-text">5</span> from both sides</span><strong class="math-text">x = 7</strong></div><div><span class="step-number">3</span><span>Check: substitute <span class="math-text">x = 7</span></span><strong class="math-text">26 = 26 ✓</strong></div></div><div class="lesson-callout callout-teal"><span>${icon("help")}</span><p><strong>Pause and think</strong><br>Why does doing the same operation to both sides keep the equation balanced?</p></div><p class="source-reference">Curriculum reference: sample lesson · Chapter 3 · Page reference pending expert approval.</p></div><div class="lesson-footer"><span>${readLearningDemoState().lessonCompleted ? "Lesson complete · sample" : "Lesson 2 of 3"}</span><button class="secondary-button" type="button" data-action="complete-lesson">${readLearningDemoState().lessonCompleted ? "Undo completion" : "Mark lesson complete"} ${icon(readLearningDemoState().lessonCompleted ? "refresh" : "check")}</button><a class="button button-primary" href="#practice">Try a practice question ${icon("arrow")}</a></div></article>
        <aside class="lesson-rail"><section class="panel lesson-progress-panel">${cardHeader("Chapter progress")}<div class="progress-ring"><strong>${readLearningDemoState().lessonCompleted ? "3" : "2"}<span>/3</span></strong><small>lessons</small></div><p>${readLearningDemoState().lessonCompleted ? "This sample lesson is marked complete." : "Two lessons completed in this sample chapter."}</p><a href="#course-detail">View chapter outline ${icon("arrow")}</a></section><section class="panel lesson-help-panel">${cardHeader("Need a hand?")}<p>Ask the AI tutor to explain a step in a different way, using the approved lesson context.</p><a class="secondary-button" href="#tutor">${icon("sparkles")} Ask the AI tutor</a><a class="plain-link" href="#support">Talk to your tutor ${icon("arrow")}</a></section></aside></div>`,
    },
    tutor: {
      subtitle: "YOUR CURRICULUM-GROUNDED LEARNING ASSISTANT",
      content: `<div class="tutor-layout"><section class="panel tutor-panel"><div class="tutor-top"><div class="tutor-identity"><span class="tutor-avatar">${icon("sparkles")}</span><span><strong>Your AI tutor</strong><small><i></i> Ready to help you learn</small></span></div><button class="icon-button" type="button" aria-label="More tutor options">${icon("more")}</button></div><div class="tutor-context"><span>${icon("book")} MATHEMATICS</span><span>Chapter 3 · Linear equations</span><button type="button" data-action="open-source">Source context ${icon("chevron")}</button></div><div class="tutor-chat"><div class="chat-date">TODAY · SAMPLE CONVERSATION</div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>AI TUTOR · SAMPLE RESPONSE</small><div class="chat-bubble">Hi Ayaan! I'm here to help you understand, not just give answers. What part of solving equations would you like to explore together?</div></div></div><div class="chat-row student-message"><span class="chat-avatar">AS</span><div><small>YOU · SAMPLE</small><div class="chat-bubble">Why do we subtract the same number from both sides?</div></div></div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>AI TUTOR · SAMPLE RESPONSE</small><div class="chat-bubble">Think of an equation like a balanced scale. If you take 5 units off the left side, the scale tips. Taking 5 off the right side too keeps it balanced.<div class="math-worked">3x + <mark>5</mark> = 2x + 12<br>3x + 5 <mark>− 5</mark> = 2x + 12 <mark>− 5</mark><br>Now: 3x = 2x + 7</div>What could we subtract from both sides next to get the <em>x</em> terms together?</div><div class="source-chip">${icon("book")} Sample lesson · Chapter 3 ${icon("check")}</div><div class="message-actions"><button type="button">${icon("check")} Helpful</button><button type="button" data-action="report-answer">${icon("help")} Report a concern</button></div></div></div>${renderTutorMessages()}</div><form class="chat-composer" data-form="chat"><textarea name="message" placeholder="Ask about a step, idea, or example..." rows="1" aria-label="Message your AI tutor" required></textarea><button class="send-button" type="submit" aria-label="Send message">${icon("arrow")}</button></form><p class="tutor-disclaimer">AI can make mistakes. Check explanations against your lesson and ask your teacher when unsure. Sample conversation only — no AI service is connected.</p></section>
        <aside class="tutor-rail"><section class="panel tutor-rail-card">${cardHeader("Learn together")}<p>Your tutor can offer a hint, explain an idea, or help you revisit a prerequisite.</p><div class="prompt-list"><button type="button" data-prompt="Give me a small hint">${icon("sparkles")}<span>Give me a hint</span>${icon("arrow")}</button><button type="button" data-prompt="Show me another worked example">${icon("book")}<span>Show another example</span>${icon("arrow")}</button><button type="button" data-prompt="Help me practise this idea">${icon("clipboard")}<span>Help me practise</span>${icon("arrow")}</button></div></section><section class="panel tutor-rail-card source-card">${cardHeader("Learning context")}<div class="context-detail"><small>ACTIVE OBJECTIVE</small><strong>Solving one-variable equations</strong><small>BOARD &amp; GRADE</small><strong>Sindh Board · Grade 9</strong><small>CONTENT STATUS</small><span class="status-chip status-progress">Sample · approval pending</span></div></section><a class="support-link" href="#support">${icon("help")} Ask your teacher for help</a></aside></div>`,
    },
    practice: {
      subtitle: "MATHEMATICS · LINEAR EQUATIONS",
      content: `<div class="practice-header panel"><span class="practice-badge">${icon("sparkles")} GUIDED PRACTICE</span><h2>Let's try one together.</h2><p>Take it one step at a time. You can ask for a hint whenever you need it.</p><div class="practice-meta"><span>${icon("clock")} About 5 minutes</span><span>${icon("clipboard")} ${practiceQuestions.length} sample questions</span><span class="tag tag-muted">NOT GRADED</span></div></div>${renderPracticeSession()}`,
    },
    "study-plan": {
      subtitle: "A FLEXIBLE PLAN FOR YOUR WEEK",
      content: `<div class="plan-overview"><section class="panel plan-intro"><div><span class="plan-icon-large">${icon("calendar")}</span><span class="tag tag-blue">SAMPLE PLAN</span><h2>Your week, one step at a time.</h2><p>A suggested rhythm based on the current sample learning evidence. Your teacher or guardian can help adjust it.</p></div><div class="plan-hours"><strong>3.5 <small>hrs</small></strong><span>suggested this week</span></div></section><section class="panel plan-week">${cardHeader("October 12–18", '<span class="subtle-label">SAMPLE SCHEDULE</span>')}<div class="plan-day"><span class="day-date">MON<small>12</small></span><span class="day-mark mark-done">${icon("check")}</span><span class="day-task"><strong>Math · Linear equations</strong><small>Lesson · 20 min</small></span><span class="status-chip status-complete">Done</span></div><div class="plan-day"><span class="day-date">TUE<small>13</small></span><span class="day-mark mark-done">${icon("check")}</span><span class="day-task"><strong>Science · Cells and tissues</strong><small>Review notes · 25 min</small></span><span class="status-chip status-complete">Done</span></div><div class="plan-day plan-today"><span class="day-date">THU<small>15</small></span><span class="day-mark">${icon("play")}</span><span class="day-task"><strong>Math · Balance method practice</strong><small>Guided practice · 15 min</small></span><a class="text-link" href="#practice">Start ${icon("arrow")}</a></div><div class="plan-day"><span class="day-date">FRI<small>16</small></span><span class="day-mark">${icon("book")}</span><span class="day-task"><strong>English · Reading response</strong><small>Lesson · 25 min</small></span><span class="status-chip status-locked">Planned</span></div><div class="plan-day"><span class="day-date">SAT<small>17</small></span><span class="day-mark">${icon("clock")}</span><span class="day-task"><strong>Weekly review</strong><small>Short revision · 20 min</small></span><span class="status-chip status-locked">Planned</span></div></section></div>${renderEditableStudyPlan()}<p class="plan-footnote">${icon("help")} This suggested schedule is sample UI data. A plan should reflect learner, guardian and teacher input—not just automated recommendations.</p>`,
    },
    assessments: {
      subtitle: "CHECK YOUR UNDERSTANDING",
      content: `<div class="assessment-intro"><div><span class="eyebrow">LOW-STAKES LEARNING CHECKS</span><h2>Practice, reflect, and keep growing.</h2><p>Results that need human review are labelled clearly. A practice check is not a board examination.</p></div><span class="tag tag-muted">SAMPLE ASSESSMENTS</span></div>
        <section class="panel assessment-panel">${cardHeader("Your assessments", '<span class="subtle-label">SINDH BOARD · GRADE 9</span>')}
          <div class="assessment-row"><span class="assessment-icon assess-blue">${icon("clipboard")}</span><span class="assessment-info"><span class="tag tag-blue">PRACTICE</span><strong>Linear equations · Quick check</strong><small>Mathematics · Chapter 3 · 8 questions · About 10 minutes</small></span><span class="assessment-status">Ready when you are</span><a class="secondary-button" href="#assessment-attempt">Start ${icon("arrow")}</a></div>
          <div class="assessment-row"><span class="assessment-icon assess-teal">${icon("book")}</span><span class="assessment-info"><span class="tag tag-muted">REVIEW</span><strong>Cells and tissues · Topic review</strong><small>General Science · Chapter 2 · 6 questions</small></span><span class="status-chip status-complete">Completed</span><a class="plain-link" href="#results">View result ${icon("arrow")}</a></div>
          <div class="assessment-row"><span class="assessment-icon assess-gold">${icon("clock")}</span><span class="assessment-info"><span class="tag tag-muted">PREPARATION</span><strong>Algebra foundations · Diagnostic</strong><small>Mathematics · Starting check · 8 questions</small></span><span class="assessment-status">Not graded</span><a class="plain-link" href="#diagnostic">Review ${icon("arrow")}</a></div>
        </section>
        <section class="assessment-note panel">${icon("shield")}<span><strong>How results work</strong><small>Deterministic questions can be auto-checked. Subjective or uncertain responses may be marked provisional until reviewed by a teacher.</small></span></section>`,
    },
    "assessment-attempt": {
      subtitle: "MATHEMATICS · PRACTICE CHECK · SAMPLE",
      content: renderAssessmentAttempt(),
    },
    results: {
      subtitle: "SAMPLE LEARNING CHECK · NOT A VERIFIED GRADE",
      content: `<div class="result-banner"><div class="result-icon">${icon("check")}</div><div><span class="tag tag-blue">SAMPLE RESULT</span><h2>You've completed a learning check.</h2><p>This demo result is illustrative only and is not an academic mark or official assessment.</p></div></div>
        <section class="result-summary panel"><div class="result-score"><span>DEMO SCORE</span><strong>6 <small>/ 8</small></strong><span class="status-chip status-progress">Sample · not verified</span></div><div class="result-divider"></div><div class="result-details"><div><small>TOPIC</small><strong>Linear equations</strong></div><div><small>BOARD &amp; GRADE</small><strong>Sindh Board · Grade 9</strong></div><div><small>REVIEW STATUS</small><strong><span class="review-dot"></span> Provisional sample</strong></div><p>Scores from real assessments may require teacher review before appearing as verified evidence.</p></div></section>
        <section class="panel result-review">${cardHeader("A good next step", '<span class="subtle-label">SAMPLE RECOMMENDATION</span>')}<div class="next-step"><span class="subject-icon math-subject">x²</span><span><strong>Practise keeping equations balanced</strong><small>Try a short guided set, then revisit any step that felt tricky.</small></span><a class="button button-primary" href="#practice">Try practice ${icon("arrow")}</a></div></section>
        <section class="panel answer-review">${cardHeader("Review a sample question", '<span class="subtle-label">EXPLANATION PREVIEW</span>')}<div class="review-question"><span class="review-mark review-correct">${icon("check")}</span><span><strong>2x + 4 = 12. What is the first step?</strong><small>Sample answer: subtract 4 from both sides to keep the equation balanced.</small></span><span class="status-chip status-progress">Example only</span></div></section>
        <div class="result-actions"><a class="secondary-button" href="#assessments">Back to assessments</a><a class="text-link" href="#result-review">Request a result review ${icon("arrow")}</a><a class="text-link" href="#progress">View learning evidence ${icon("arrow")}</a></div>`,
    },
    progress: {
      subtitle: "LEARNING EVIDENCE · SAMPLE DATA",
      content: `<div class="sample-banner">${icon("help")} <span>All scores, dates and mastery statuses shown here are fabricated prototype content. Mastery must be updated only from validated learning evidence.</span></div>
        <div class="progress-summary-grid"><section class="panel progress-score-card"><span class="eyebrow">SAMPLE LEARNING EVIDENCE</span><h2>Growing understanding, one objective at a time.</h2><p>Progress is based on reviewed attempts, not lesson views or AI explanations.</p><div class="evidence-legend"><span><i class="legend-verified"></i> Teacher-reviewed sample</span><span><i class="legend-pending"></i> Needs review</span></div></section><section class="panel progress-stat"><span class="stat-icon stat-teal">${icon("check")}</span><strong>8</strong><small>Validated attempts <br><em>sample only</em></small></section><section class="panel progress-stat"><span class="stat-icon stat-gold">${icon("clock")}</span><strong>2</strong><small>Awaiting review <br><em>sample only</em></small></section></div>
        <section class="panel mastery-panel">${cardHeader("Mathematics · Chapter 3", '<span class="subtle-label">SAMPLE OBJECTIVES</span>')}
          <div class="mastery-row"><span class="mastery-dot mastery-strong"></span><span class="mastery-info"><strong>Evaluate algebraic expressions</strong><small>Evidence: 3 checked practice attempts · reviewed sample</small></span><span class="mastery-level">Secure</span><div class="mastery-bar"><i style="width:82%"></i></div><span class="evidence-label">Reviewed sample</span></div>
          <div class="mastery-row"><span class="mastery-dot mastery-growing"></span><span class="mastery-info"><strong>Solve one-variable equations</strong><small>Evidence: 2 practice attempts · needs more evidence</small></span><span class="mastery-level">Developing</span><div class="mastery-bar"><i style="width:54%"></i></div><span class="evidence-label">Sample evidence</span></div>
          <div class="mastery-row"><span class="mastery-dot mastery-pending"></span><span class="mastery-info"><strong>Check a solution by substitution</strong><small>Evidence: 1 response · pending teacher review</small></span><span class="mastery-level">Pending</span><div class="mastery-bar"><i style="width:28%"></i></div><span class="evidence-label">Not verified</span></div>
        </section>
        <div class="dashboard-grid"><section class="panel">${cardHeader("Recent learning evidence")}<div class="evidence-event"><span class="event-icon">${icon("check")}</span><span><strong>Practice attempt · Linear equations</strong><small>Sample · reviewed by tutor · Oct 14</small></span><span class="status-chip status-complete">Reviewed</span></div><div class="evidence-event"><span class="event-icon event-pending">${icon("clock")}</span><span><strong>Short response · Substitution check</strong><small>Sample · teacher review required · Oct 14</small></span><span class="status-chip status-locked">Pending</span></div></section><section class="panel family-report-card">${cardHeader("Family learning report")}<p>Linked guardians can view verified progress, attendance and suggested support.</p><a class="secondary-button" href="#parent-report">Preview sample parent report ${icon("arrow")}</a></section></div>`,
    },
    "parent-report": {
      subtitle: "GUARDIAN VIEW · SAMPLE DATA",
      content: `<div class="sample-banner">${icon("shield")} <span>This is a sample linked-family report. In the real product, parent access requires a verified guardian–learner relationship and server-side authorization.</span></div><section class="panel family-header"><span class="avatar avatar-student">AS</span><span><small>LEARNER · GRADE 9 · SINDH BOARD</small><h2>Ayaan Siddiqui</h2><p>Weekly learning update · Sample week, October 12–18</p></span><span class="status-chip status-progress">Sample report</span></section><div class="dashboard-grid report-grid"><section class="panel">${cardHeader("Learning summary")}<div class="report-stat-row"><div><strong>4 <small>/ 5</small></strong><span>Study days · sample</span></div><div><strong>6.5 <small>hrs</small></strong><span>Learning time · sample</span></div><div><strong>8</strong><span>Reviewed attempts · sample</span></div></div><h3 class="report-subheading">What is going well</h3><p class="report-copy">Sample observation: Ayaan has practised evaluating expressions and is building confidence with balanced steps.</p><h3 class="report-subheading">Suggested support</h3><p class="report-copy">A short review of inverse operations may help reinforce the next objective. Confirm recommendations with the assigned tutor.</p></section><section class="panel">${cardHeader("Attendance &amp; next steps")}<div class="attendance-row"><span>${icon("check")}</span><span><strong>Live class · sample</strong><small>Mathematics · Tue Oct 13 · attended</small></span></div><div class="attendance-row"><span class="attendance-upcoming">${icon("calendar")}</span><span><strong>Next class · sample</strong><small>Mathematics · Fri Oct 16 · 4:30 PM PKT</small></span></div><a class="secondary-button report-message" href="#support">Contact the assigned tutor ${icon("arrow")}</a><p class="report-footnote">Reports must use verified academic events. AI summaries may not invent marks or imply unreviewed results are final.</p></section></div>`,
    },
    "live-classes": {
      subtitle: "YOUR SCHEDULED LEARNING SESSIONS",
      content: `<div class="sample-banner">${icon("help")} <span>Sample schedule only. No meeting link, attendance tracking or video service is connected in this prototype.</span></div><section class="panel live-feature"><div class="live-date-block"><span>FRI</span><strong>16</strong><small>OCT</small></div><div class="live-details"><span class="tag tag-blue">UPCOMING · SAMPLE</span><h2>Mathematics: equations clinic</h2><p>Small-group session with Ms. Sara Khan · Grade 9</p><div class="live-meta"><span>${icon("clock")} 4:30–5:15 PM PKT</span><span>${icon("video")} Online class</span><span>${icon("users")} Assigned group</span></div></div><button class="secondary-button" type="button" data-action="class-reminder">Set a reminder ${icon("bell")}</button></section><section class="panel">${cardHeader("This week's classes", '<span class="subtle-label">SAMPLE TIMETABLE</span>')}<div class="class-row"><span class="class-date">TUE <strong>13</strong></span><span class="class-info"><strong>Mathematics · Algebra foundations</strong><small>4:30 PM · Ms. Sara Khan</small></span><span class="status-chip status-complete">Attended · sample</span></div><div class="class-row"><span class="class-date">FRI <strong>16</strong></span><span class="class-info"><strong>Mathematics · Equations clinic</strong><small>4:30 PM · Ms. Sara Khan</small></span><span class="status-chip status-progress">Upcoming</span></div><div class="class-row"><span class="class-date">MON <strong>19</strong></span><span class="class-info"><strong>General Science · Ask and explore</strong><small>5:00 PM · Assigned teacher</small></span><span class="status-chip status-locked">Scheduled</span></div></section>`,
    },
    support: {
      subtitle: "HUMAN HELP IS PART OF LEARNING",
      content: `<div class="support-intro panel"><span class="support-hero-icon">${icon("help")}</span><span><h2>It’s okay to ask for help.</h2><p>Your assigned teacher can review a learning question or suggest a next step. If someone is in immediate danger, contact a trusted adult or local emergency services.</p></span></div><div class="support-options"><a class="panel support-option" href="#tutor"><span class="support-option-icon">${icon("sparkles")}</span><strong>Ask the AI tutor</strong><small>Explore a topic with lesson-grounded guidance.</small><span class="text-link">Open tutor ${icon("arrow")}</span></a><button class="panel support-option" type="button" data-action="contact-teacher"><span class="support-option-icon support-green">${icon("users")}</span><strong>Contact your teacher</strong><small>Request help from your assigned academic tutor.</small><span class="text-link">Request a check-in ${icon("arrow")}</span></button><a class="panel support-option" href="#parent-report"><span class="support-option-icon support-amber">${icon("book")}</span><strong>Family learning report</strong><small>Review sample learning evidence with a linked guardian.</small><span class="text-link">View report ${icon("arrow")}</span></a></div><section class="panel support-request-panel" id="support-request">${cardHeader("Request an academic check-in")}<form class="mock-form" data-form="support-request"><div class="mock-fields"><label class="mock-field"><span>What do you need help with?</span><select name="topic" required><option value="">Choose a topic</option><option>Understanding a lesson</option><option>Study plan or workload</option><option>Assessment review</option><option>Other academic support</option></select></label><label class="mock-field"><span>Message for your assigned tutor</span><textarea name="message" rows="3" maxlength="500" placeholder="Share only the information needed for a check-in." required></textarea></label><label class="mock-check"><input type="checkbox" name="confirm" required><span>I understand this is a local demo request and will not be sent.</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite">${readAcademyDemoActions().support ? "A previous sample request is saved in this browser session." : ""}</p><button class="button button-primary" type="submit">Save demo request ${icon("arrow")}</button></div></form></section><p class="demo-disclaimer">This prototype does not send messages or support requests.</p>`,
    },
  };
  return screens[route] ?? null;
}

const specPageData = {
  "family-setup": {
    description: "Link a learner using a guardian-managed profile and record permission before the Academy enables learner access.",
    notice: "Demo only. A real relationship needs identity checks, consent records and server-side access enforcement.",
    stats: [["1", "Demo learner"], ["Pending", "Relationship check"], ["Not recorded", "Consent"]],
    section: "Learner profile and consent",
    fields: [["Learner's name", "text", "e.g. Ayaan Siddiqui"], ["Grade", "select", "Grade 9|Grade 10"], ["Board", "select", "Sindh Board"], ["Relationship", "select", "Parent|Legal guardian"], ["Guardian consent", "checkbox", "I am authorized to manage this learner's account and consent to the proposed Academy experience.", true], ["Contact preference", "select", "Email|SMS|In-app"]],
    items: [["Learner account status", "Invited learner · sample profile", "Pending"], ["Curriculum pathway", "Grade 9 · Sindh Board · subject selection pending", "Needs setup"]],
    action: "Save demo family setup",
    links: [["Learner profile settings", "account-profile"], ["Course catalog", "courses"]],
  },
  "account-profile": {
    description: "Review a demo account profile, language, accessibility preferences and notification choices.",
    notice: "Accessibility settings below affect only this browser prototype and are not saved to an account.",
    section: "Profile and preferences",
    fields: [["Display name", "text", "Ayaan Siddiqui"], ["Preferred language", "select", "English|Urdu"], ["Text size", "select", "Default|Large|Extra large"], ["Reduce motion", "checkbox", "Prefer reduced motion"], ["Captions", "checkbox", "Show captions when available"], ["Weekly summary", "select", "Email|In-app|Off"]],
    items: [["Learning workspace", "Student · Grade 9 · Sindh Board", "Sample"], ["Family access", "Guardian-managed recovery and purchasing", "Policy"]],
    action: "Save demo preferences",
    links: [["Family and consent", "family-setup"], ["Notifications", "notifications"]],
  },
  "learner-catalog": {
    description: "Return to a learner's active subjects and chapters, with their next lesson and prerequisite notes.",
    stats: [["4", "Sample courses"], ["12", "Chapters in plan"], ["3", "Active objectives"]],
    section: "Active courses and chapters",
    items: [["Mathematics · Chapter 3", "Linear equations · continue at Lesson 2", "In progress", "course-detail"], ["General Science · Chapter 2", "Cells and tissues · 2 sample lessons", "In progress", "course-detail"], ["English · Unit 4", "Reading and writing · sample unit", "Planned", "course-detail"], ["Computer Science · Chapter 1", "Problem solving · sample chapter", "Planned", "course-detail"]],
    action: "Open course outline",
    links: [["Browse the course catalog", "courses"], ["Today's study plan", "study-plan"]],
  },
  "source-viewer": {
    description: "Inspect the material used to ground a learning explanation, including approval state, edition and source location.",
    notice: "The sample reference below is illustrative. Only licensed, reviewed, current material may be used for real tutoring.",
    stats: [["Pending", "Content approval"], ["Edition 1", "Sample version"], ["Page 42", "Sample citation"]],
    section: "Source passage and provenance",
    items: [["Source", "Sample Grade 9 mathematics lesson · Linear equations", "Approval pending"], ["Passage", "An equation remains equivalent when the same operation is applied to both sides.", "Sample excerpt"], ["Scope", "Sindh Board · Grade 9 · Algebra · English", "Metadata"], ["License and review", "License record and subject-expert approval required before publication.", "Not verified"]],
    action: "Flag source for expert review",
    links: [["Open the lesson", "lesson"], ["Return to AI tutor", "tutor"]],
  },
  "exam-readiness": {
    description: "Prepare for a low-stakes mock assessment and check scope, conditions and learner readiness before starting.",
    notice: "This Academy prototype does not claim that an assessment is an official board examination.",
    stats: [["8", "Sample questions"], ["20 min", "Suggested time"], ["Not started", "Attempt status"]],
    section: "Readiness checklist",
    items: [["Content scope", "Algebraic expressions and one-variable linear equations", "Sample"], ["Learning supports", "Accessible text and a non-timed practice option", "Available"], ["Attempt rules", "One sample attempt · answer review after submission", "Demo"], ["Results", "May remain provisional until a teacher reviews uncertain answers", "Review policy"]],
    action: "Start sample attempt",
    links: [["Start sample assessment", "assessment-attempt"], ["Review preparation resources", "source-viewer"]],
  },
  "result-review": {
    description: "Review a result's evidence and ask an assigned assessor to check an answer when appropriate.",
    notice: "Review requests in this prototype are not sent. Verified status must come from a permitted human review or deterministic marking rule.",
    stats: [["6 / 8", "Sample score"], ["Provisional", "Verification"], ["No request", "Review status"]],
    section: "Result evidence and review request",
    fields: [["Question to review", "select", "Question 3 · sample response|Question 6 · sample response"], ["Reason", "select", "I think my response was misunderstood|I'd like the marking explained|Possible question issue"], ["Details for the reviewer", "textarea", "Describe the part you would like checked"], ["Confirm", "checkbox", "I understand this sends a request to an assigned reviewer in the real product."]],
    items: [["Score basis", "Six sample responses matched a deterministic key; no actual grade awarded.", "Provisional"], ["Reviewer", "Assigned assessor not yet recorded.", "Pending"]],
    action: "Save demo review request",
    links: [["See assessment list", "assessments"], ["Read learning evidence", "progress"]],
  },
  "class-details": {
    description: "Check the assigned live-class details and device readiness before joining a teacher-led session.",
    notice: "The link and device results are simulated. No camera or microphone is requested by this prototype.",
    stats: [["Fri, Oct 16", "Sample session"], ["4:30 PM PKT", "Start time"], ["45 min", "Planned duration"]],
    section: "Class details and readiness",
    items: [["Mathematics · Equations clinic", "Ms. Sara Khan · Assigned Grade 9 learner group", "Upcoming"], ["Camera and microphone", "Optional; request permissions only after the learner or guardian chooses to join.", "Not checked"], ["Connection", "Run a check on the approved class provider before joining.", "Not checked"], ["Accessibility", "Captions and a text help option should remain available.", "Available"]],
    action: "Run demo device check",
    links: [["Join sample classroom", "classroom"], ["Return to class calendar", "live-classes"]],
  },
  classroom: {
    description: "Preview the teacher-led classroom layout with participant controls, class context and a safe exit.",
    notice: "This is a visual mock room. No meeting, recording, camera, microphone or real participants are connected.",
    stats: [["Mathematics", "Subject"], ["45 min", "Planned"], ["Ms. Sara Khan", "Assigned tutor"]],
    section: "Sample classroom",
    items: [["Session", "Equations clinic · Grade 9 · sample class", "Demo"], ["Your controls", "Camera off · microphone muted · leave room", "No device access"], ["Class resources", "Approved worksheet and source references should appear here.", "Sample"]],
    action: "Leave sample classroom",
    links: [["Class details and device check", "class-details"], ["Attendance and recordings", "recordings"]],
  },
  recordings: {
    description: "View sample attendance and any approved recordings for sessions to which this learner is assigned.",
    notice: "Real recordings need consent, appropriate retention limits and role-scoped access.",
    stats: [["1", "Sample attended class"], ["0", "Recordings available"], ["Not connected", "Attendance service"]],
    section: "Attendance and approved recordings",
    items: [["Algebra foundations", "Tue, Oct 13 · sample attendance mark", "Sample attended"], ["Equations clinic", "Fri, Oct 16 · scheduled session", "Upcoming"], ["Chapter 3 revision", "No recording supplied in this prototype.", "Unavailable"]],
    action: "Export sample attendance",
    links: [["Open class calendar", "live-classes"], ["See class details", "class-details"]],
  },
  "parent-dashboard": {
    description: "Give a verified guardian a concise overview of linked learners, verified progress, upcoming classes and billing.",
    notice: "All figures and observations are fabricated samples. A guardian must only see children explicitly linked to their account.",
    stats: [["1", "Linked demo learner"], ["4 / 5", "Study days · sample"], ["1", "Upcoming class"]],
    section: "Family overview",
    items: [["Ayaan Siddiqui", "Grade 9 · Sindh Board · sample learning summary", "Demo learner", "parent-report"], ["Mathematics · weekly progress", "Validated evidence only; unresolved marks stay labelled provisional.", "Sample", "progress"], ["Next class", "Mathematics · Fri, Oct 16 · 4:30 PM PKT", "Scheduled", "live-classes"], ["Subscription", "Demo plan · no purchase or payment processed.", "Prototype", "plan-subscription"]],
    action: "Open child learning report",
    links: [["Child progress report", "parent-report"], ["Plans and billing", "plan-subscription"], ["Manage child consent", "family-setup"]],
  },
  "plan-subscription": {
    description: "Compare demo course entitlements and subscription status without treating an unverified payment redirect as access.",
    notice: "No prices are approved offers. These are plan concepts only; entitlements do not change after a demo action.",
    stats: [["Demo", "Current plan"], ["Grade 9", "Sample pathway"], ["Not connected", "Billing provider"]],
    section: "Plans and entitlements",
    items: [["Academy Core · sample concept", "Course lessons, guided practice and limited tutor usage.", "Demo only"], ["Live Learning · sample concept", "Assigned small-group classes subject to teacher availability.", "Not selected"], ["Tutor Plus · pricing unapproved", "Any fair-use limit and human support terms require product approval.", "Not available"], ["Current access", "No payment provider or production entitlements are configured.", "Prototype"]],
    action: "Review demo plan",
    links: [["Continue to demo checkout", "checkout"], ["View invoices", "invoices"]],
  },
  checkout: {
    description: "Preview parent-managed checkout and payment status while keeping course access tied to verified payment confirmation.",
    notice: "No payment details should be entered here. This prototype does not take payments or activate entitlements.",
    stats: [["Sample plan", "Academy Core"], ["PKR —", "No live price"], ["Unpaid", "Demo status"]],
    section: "Checkout preview",
    fields: [["Plan", "select", "Academy Core · sample|Live Learning · sample"], ["Learner", "select", "Ayaan Siddiqui · linked demo learner"], ["Billing contact email", "email", "guardian@example.com"], ["Terms acknowledgement", "checkbox", "I understand this is a non-binding demo; no payment will be taken.", true]],
    items: [["Order status", "Demo order only. Wait for a verified provider webhook in the real product.", "Not paid"], ["Access", "No redirect can grant a course entitlement without server-side payment verification.", "Not activated"]],
    action: "Preview demo checkout",
    links: [["Return to plans", "plan-subscription"], ["View payment history", "invoices"]],
  },
  invoices: {
    description: "Review demo invoices and payment detail with finance information separated from broad learning records.",
    notice: "Invoice identifiers, dates and amounts below are fictional. No funds were charged.",
    stats: [["2", "Demo invoices"], ["PKR 0", "Real charges"], ["No action", "Refund status"]],
    section: "Invoice history",
    items: [["INV-DEMO-2026-010", "Academy Core · sample period · PKR 0.00", "Sample · unpaid"], ["INV-DEMO-2026-009", "Sample invoice record · not a real payment.", "Void demo"], ["Payment method", "No card or bank details stored in this browser prototype.", "Not connected"]],
    action: "Download sample invoice",
    links: [["Review plan", "plan-subscription"], ["Request demo billing support", "support"]],
  },
  notifications: {
    description: "Review class reminders, academic feedback and family updates without exposing another learner's private data.",
    notice: "Notifications are sample events and are not delivered to email, SMS or a real device.",
    stats: [["3", "Sample updates"], ["1", "Class reminder"], ["On", "Demo preferences"]],
    section: "Recent notifications",
    fields: [["Delivery preference", "select", "In-app|Email|SMS|Off"], ["Weekly learning summary", "checkbox", "Receive a weekly summary as the linked guardian or learner"]],
    items: [["Class reminder", "Equations clinic · Fri, Oct 16 · 4:30 PM PKT", "Upcoming"], ["Learning update", "One reviewed sample attempt was added to Mathematics.", "Sample"], ["Content update", "A revised lesson edition is waiting for subject-expert approval.", "Review pending"]],
    action: "Save demo notification settings",
    links: [["Open live-class calendar", "live-classes"], ["Review learning progress", "progress"]],
  },
  "tutor-dashboard": {
    description: "Give a tutor a workbench for assigned learners, marking, upcoming classes and escalated academic questions.",
    notice: "The roster and workload are fictional. Tutors should only receive access to learners and classes assigned to them.",
    stats: [["12", "Assigned learners · demo"], ["5", "Reviews due · demo"], ["2", "Upcoming classes"]],
    section: "Tutor workbench",
    items: [["Short-response marking", "2 assigned sample answers awaiting rubric review.", "Due", "marking-queue"], ["Learner support", "Ayaan Siddiqui · request on inverse operations.", "Open", "tutor-roster"], ["Class preparation", "Equations clinic · Fri, Oct 16 · Grade 9 group.", "Upcoming", "tutor-scheduling"], ["Content review", "Linear equation question · source approval pending.", "Needs review", "content-approval"]],
    action: "Open marking queue",
    links: [["Assigned learner roster", "tutor-roster"], ["Prepare a class", "tutor-scheduling"]],
  },
  "tutor-roster": {
    description: "Review only the tutor's assigned learner records, scoped academic evidence and intervention notes.",
    notice: "A learner search must never return an unassigned child. This roster is only safe fabricated data.",
    stats: [["12", "Assigned learners"], ["3", "Need follow-up"], ["1", "Selected demo learner"]],
    section: "Assigned learner roster",
    fields: [["Find assigned learner", "search", "Search this assigned roster"]],
    items: [["Ayaan Siddiqui · Grade 9", "Math · equation balancing · sample mastery evidence", "Assigned", "progress"], ["Hiba Malik · Grade 9", "English · reading practice · sample evidence", "Assigned"], ["Rayan Ahmed · Grade 10", "Mathematics · assessment review requested", "Review"], ["Noor Fatima · Grade 9", "Science · guardian-requested check-in", "Follow up"]],
    action: "Open selected learner record",
    links: [["Tutor workbench", "tutor-dashboard"], ["Marking queue", "marking-queue"]],
  },
  "tutor-scheduling": {
    description: "Plan an assigned class, check teacher coverage and review attendance expectations.",
    stats: [["3", "Demo classes this week"], ["1", "Coverage gap"], ["PKT", "Timezone"]],
    section: "Class preparation and schedule",
    fields: [["Class topic", "text", "Equations clinic"], ["Date", "date", ""], ["Start time · PKT", "time", ""], ["Assigned roster", "select", "Grade 9 · Algebra group"], ["Lesson resource", "select", "Approved resources only"]],
    items: [["Fri, Oct 16 · 4:30 PM", "Mathematics clinic · 10 learner seats · sample", "Scheduled"], ["Mon, Oct 19 · 5:00 PM", "Science question session · sample", "Teacher needed"]],
    action: "Save sample class schedule",
    links: [["Open assigned roster", "tutor-roster"], ["Review class attendance", "recordings"]],
  },
  "marking-queue": {
    description: "Separate deterministic automatic scoring from subjective responses that must remain provisional until reviewed.",
    notice: "Sample marks here are not real grades. Reviews and feedback are not sent or persisted by the prototype.",
    stats: [["5", "Items in demo queue"], ["2", "Subjective responses"], ["0", "Published grades"]],
    section: "Assigned marking queue",
    items: [["Ayaan · substitution explanation", "Math · 2-point rubric · submitted Oct 14", "Needs review", "rubric-workspace"], ["Hiba · reading response", "English · 4-point rubric · submitted Oct 14", "Needs review", "rubric-workspace"], ["Rayan · question wording", "Math · content-quality flag", "Escalated", "question-editor"]],
    action: "Open next assigned review",
    links: [["Tutor workbench", "tutor-dashboard"], ["Assigned learners", "tutor-roster"]],
  },
  "rubric-workspace": {
    description: "Mark an assigned response against an approved rubric, save reviewer reasoning and keep the verification state visible.",
    notice: "The response and score are made up. Submitting a sample review does not alter real mastery or publish a grade.",
    stats: [["2 points", "Sample rubric"], ["Unreviewed", "Current state"], ["Assigned tutor", "Review scope"]],
    section: "Response and marking rubric",
    items: [["Learner response", "Subtract 4 from both sides, then divide both sides by 2.", "Demo response"], ["Criterion 1", "Uses a valid inverse operation on both sides · 1 point.", "0–1 point"], ["Criterion 2", "Solves and checks the resulting value · 1 point.", "0–1 point"]],
    fields: [["Awarded sample points", "select", "0 · needs evidence|1 · partially demonstrated|2 · meets rubric"], ["Reviewer feedback", "textarea", "Give specific, supportive next-step feedback"], ["Marking status", "select", "Save as provisional|Submit for second review"]],
    action: "Save sample rubric review",
    links: [["Return to marking queue", "marking-queue"], ["View mastery evidence", "progress"]],
  },
  "curriculum-catalog": {
    description: "Browse the proposed board, grade, subject and objective map used to scope lessons, retrieval and assessments.",
    notice: "The sample objective mapping is not an approved or complete Sindh Board syllabus.",
    stats: [["1", "Sample board"], ["2", "Grades in pilot"], ["Edition pending", "Curriculum version"]],
    section: "Curriculum and objectives",
    fields: [["Objective name", "text", "Solve a one-variable equation"], ["Board · grade · subject", "select", "Sindh Board · Grade 9 · Mathematics|Sindh Board · Grade 9 · General Science|Sindh Board · Grade 10 · Mathematics"], ["Topic or chapter", "text", "Algebra · Linear equations"], ["Objective status", "select", "Draft|Needs review"]],
    items: [["Sindh Board · Grade 9 · Mathematics", "Algebra · Linear equations · 3 sample objectives", "Draft"], ["Sindh Board · Grade 9 · General Science", "Cells and tissues · objectives to be reviewed", "Draft"], ["Sindh Board · Grade 10 · Mathematics", "Pilot scope candidate · coverage requires review", "Not mapped"]],
    action: "Save sample objective",
    links: [["Review content ingestion", "content-ingestion"], ["Open approval queue", "content-approval"]],
  },
  "content-ingestion": {
    description: "Submit a licensed learning resource to a safe ingestion pipeline before review and publication.",
    notice: "Do not upload personal or licensed content in this static demo. No file leaves your device.",
    stats: [["0", "Files uploaded"], ["Malware scan", "Required"], ["Expert approval", "Before publish"]],
    section: "Resource intake and metadata",
    fields: [["Resource file", "file", "Choose a licensed PDF or notes file"], ["Board", "select", "Sindh Board"], ["Grade", "select", "Grade 9|Grade 10"], ["Subject", "select", "Mathematics|General Science|English|Computer Science"], ["Chapter and edition", "text", "Chapter 3 · sample edition"], ["License reference", "text", "Required permission or license record"]],
    items: [["Pipeline", "Malware scan → parse/OCR → quality check → metadata → expert approval.", "Not started"], ["Retrieval", "Only approved, licensed, current content may be embedded and retrieved.", "Gated"]],
    action: "Queue sample intake",
    links: [["Review curriculum objectives", "curriculum-catalog"], ["Review content approvals", "content-approval"]],
  },
  "content-approval": {
    description: "Review source quality, license, board/grade metadata and edition before publishing approved learning content.",
    notice: "Approval in a production system requires a named subject expert and a recorded review decision.",
    stats: [["3", "Demo items awaiting review"], ["0", "Published from this demo"], ["License", "Required check"]],
    section: "Subject-expert approval queue",
    fields: [["Content item", "select", "Linear equations lesson · v1|Chapter 2 reading notes|Worked example: substitution"], ["Approval decision", "select", "Request source and rights evidence|Request revisions|Approve demo record"], ["Reviewer note", "textarea", "Record a sample content-quality decision"]],
    items: [["Linear equations lesson · v1", "Sindh Board · Grade 9 · source pages and license pending", "Pending"], ["Chapter 2 reading notes", "English · edition check required before use", "Needs review"], ["Worked example: substitution", "Check answer, citations, and approved learning objective.", "Needs review"]],
    action: "Record sample approval decision",
    links: [["Open source and provenance", "source-viewer"], ["Open curriculum catalog", "curriculum-catalog"]],
  },
  "question-bank": {
    description: "Search teacher-reviewed questions with objective alignment, answer keys, rubrics and version status.",
    notice: "Question wording and answer keys below are examples, not a verified board question bank.",
    stats: [["24", "Demo questions"], ["3", "Need review"], ["By objective", "Sample filters"]],
    section: "Approved and draft questions",
    fields: [["Search questions", "search", "Objective, chapter, question ID"], ["Question status", "select", "All statuses|Draft|In review|Approved"]],
    items: [["Q-MATH-G9-003", "Evaluate 3x + 5 when x = 2 · ALG-EXP-01", "Draft"], ["Q-MATH-G9-014", "Solve 2x + 4 = 12 · ALG-LIN-02", "In review"], ["Q-SCI-G9-008", "Identify a cell structure · SCI-CELL-01", "Approved"]],
    action: "Create sample question",
    links: [["Open question editor", "question-editor"], ["Assessment blueprint", "assessment-blueprint"]],
  },
  "question-editor": {
    description: "Author a versioned question and answer key, align it to an objective and submit it for subject-expert review.",
    notice: "A published question must have a reviewed answer, source provenance, difficulty and accessibility checks.",
    stats: [["Draft", "Version status"], ["ALG-LIN-02", "Sample objective"], ["Not published", "Release status"]],
    section: "Question content and review",
    fields: [["Question prompt", "textarea", "Write an accessible question and provide any needed context"], ["Board, grade and subject", "select", "Sindh Board · Grade 9 · Mathematics"], ["Learning objective", "select", "Solve a one-variable equation"], ["Answer key and method", "textarea", "Provide the verified expected answer and reasoning"], ["Reviewer", "select", "Assign a subject expert"], ["Source reference", "text", "Approved content ID and page"]],
    items: [["Quality gate", "Check ambiguity, language, accessibility, answer correctness and curriculum version.", "Required"]],
    action: "Save and submit sample question",
    links: [["Browse question bank", "question-bank"], ["Review content approvals", "content-approval"]],
  },
  "assessment-blueprint": {
    description: "Define a teacher-reviewed assessment blueprint and publish only a version whose coverage and marking rules are checked.",
    notice: "A blueprint is not an official exam claim. Real publication needs academic approval and a versioned question set.",
    stats: [["8", "Sample items"], ["3", "Objectives"], ["Draft", "Approval state"]],
    section: "Blueprint coverage and publication",
    items: [["Algebraic expressions", "2 questions · deterministic marking", "Mapped"], ["Linear equations", "4 questions · include worked reasoning", "Mapped"], ["Substitution checks", "2 questions · rubric review for explanation", "Needs review"]],
    fields: [["Blueprint name", "text", "Grade 9 · Algebra check"], ["Version", "text", "v1.0"], ["Reviewing expert", "select", "Assign subject expert"], ["Release note", "textarea", "Summarize coverage and limitations"]],
    action: "Submit blueprint for approval",
    links: [["Question bank", "question-bank"], ["Academy overview", "academy-overview"]],
  },
  "academy-overview": {
    description: "Give academy administrators a tenant-scoped view of enrollment, curriculum coverage, classes and service health.",
    notice: "Operational metrics are fictional, tenant-scoped demonstration values.",
    stats: [["186", "Demo learner seats"], ["12", "Assigned tutors"], ["4", "Curriculum drafts"]],
    section: "Academy operations overview",
    items: [["Enrollment coverage", "Grade 9 and 10 sample cohorts · access checks required", "Review"], ["Curriculum publishing", "4 sample resources waiting for academic review", "Pending"], ["Teaching coverage", "2 sample class slots need tutor assignment", "Action needed"], ["Service alerts", "No live service or operational telemetry connected.", "Demo only"]],
    action: "Review academy enrollments",
    links: [["Enrollment administration", "enrollment-admin"], ["Tutor coverage", "tutor-assignments"], ["AI service monitoring", "ai-monitoring"]],
  },
  "enrollment-admin": {
    description: "Manage tenant-scoped enrollments, assigned courses and access status without trusting client-supplied role or plan claims.",
    notice: "Learner records are fictional. Direct identifiers, consent and enrollment entitlements must be verified server-side.",
    stats: [["186", "Demo learners"], ["14", "Enrollment reviews"], ["9", "Access checks due"]],
    section: "Enrollment and access review",
    fields: [["Find learner in this tenant", "search", "Name or demo enrollment ID"], ["Cohort", "select", "Grade 9 · Sindh Board|Grade 10 · Sindh Board"], ["Enrollment status", "select", "All|Active|Pending|Suspended"]],
    items: [["ENR-DEMO-0204 · Ayaan Siddiqui", "Grade 9 · Mathematics · guardian consent demo", "Review"], ["ENR-DEMO-0205 · Hiba Malik", "Grade 9 · English · relationship check pending", "Pending"], ["ENR-DEMO-0198 · Rayan Ahmed", "Grade 10 · assessment access review", "Active"]],
    action: "Save sample enrollment action",
    links: [["Family linking and consent", "family-setup"], ["Role administration", "access-admin"]],
  },
  "tutor-assignments": {
    description: "Match qualified tutors to assigned learner groups and class slots while exposing only roster data needed for teaching.",
    stats: [["12", "Demo tutors"], ["2", "Uncovered class slots"], ["1", "Assignment request"]],
    section: "Tutor assignments and class coverage",
    fields: [["Subject", "select", "Mathematics|General Science|English|Computer Science"], ["Grade", "select", "Grade 9|Grade 10"], ["Available tutor", "select", "Ms. Sara Khan · Mathematics"], ["Learner group", "select", "Grade 9 · Algebra group"], ["Assignment note", "textarea", "Record why this assignment fits"]],
    items: [["Grade 9 · Algebra group", "12 sample learners · currently assigned to Ms. Sara Khan", "Covered"], ["Grade 10 · Mathematics clinic", "Sample Friday slot · tutor confirmation required", "Uncovered"]],
    action: "Save sample tutor assignment",
    links: [["Tutor dashboard", "tutor-dashboard"], ["Class schedule", "tutor-scheduling"]],
  },
  "finance-reconciliation": {
    description: "Match payment-provider events to demo invoices while limiting finance access to payment information.",
    notice: "No gateway is connected. Payment completion must come from verified, idempotent server-side webhooks, not redirects.",
    stats: [["PKR 0", "Real transactions"], ["3", "Sample rows"], ["0", "Verified payments"]],
    section: "Payment reconciliation",
    fields: [["Settlement date", "date", ""], ["Payment reference", "text", "DEMO-REF-2026-001"], ["Invoice reference", "text", "INV-DEMO-2026-010"], ["Reconciliation note", "textarea", "Explain a sample unmatched item"]],
    items: [["DEMO-TXN-001", "INV-DEMO-010 · test event, no funds", "Unmatched"], ["DEMO-TXN-002", "No verified webhook received in prototype", "Pending"], ["Audit", "Finance actions must be logged; learning records are not exposed here.", "Policy"]],
    action: "Save demo reconciliation note",
    links: [["Invoices", "invoices"], ["Refund administration", "refund-admin"]],
  },
  "refund-admin": {
    description: "Review subscription changes and refund requests with an auditable decision trail and least-privilege finance access.",
    notice: "The displayed requests are fictional. No cancellation, refund or subscription change can happen here.",
    stats: [["2", "Sample requests"], ["PKR 0", "Refunded"], ["Needs review", "Finance queue"]],
    section: "Refund and subscription requests",
    fields: [["Request reference", "select", "REQ-DEMO-008 · parent refund request|REQ-DEMO-009 · cancel renewal"], ["Decision", "select", "Needs evidence|Approve demo|Decline demo"], ["Finance note", "textarea", "Record the policy reason and next step"]],
    items: [["REQ-DEMO-008", "Sample guardian asks about an unused course period.", "Review"], ["REQ-DEMO-009", "Sample renewal cancellation request · future access terms pending.", "Open"]],
    action: "Record sample finance decision",
    links: [["Reconcile payments", "finance-reconciliation"], ["Plan entitlements", "plan-subscription"]],
  },
  "access-admin": {
    description: "Review tenant roles, narrowly-scoped permissions and privileged access before approving role changes.",
    notice: "Never treat a role, tenant ID, learner ID or plan supplied by a browser as authorization.",
    stats: [["7", "Proposed roles"], ["2", "Pending changes"], ["Audited", "Privileged access"]],
    section: "Roles and access matrix",
    fields: [["User or service identity", "text", "DEMO-USER-103"], ["Tenant", "select", "Demo academy tenant"], ["Role", "select", "Student|Parent|Tutor|Subject expert|Academy admin|Finance admin|System admin"], ["Permission review note", "textarea", "State the scope and reason for this role"]],
    items: [["Student", "Own records and enrolled courses only", "Restricted"], ["Parent", "Only verified linked-child records and billing", "Linked family"], ["Tutor", "Assigned roster and assigned marking queue", "Assigned roster"], ["Finance admin", "Invoices, payment and refund workflow only", "Least privilege"], ["System admin", "Privileged configuration with audited access", "High risk"]],
    action: "Save sample access review",
    links: [["Enrollment and consent", "enrollment-admin"], ["Audit trail", "audit-integrations"]],
  },
  "safety-review": {
    description: "Triage a safety report with restricted access, a clear escalation path and careful separation of support from automated decisions.",
    notice: "This prototype is not an emergency service. For immediate danger, contact a trusted adult and local emergency services.",
    stats: [["2", "Fictional reports"], ["Restricted", "Case access"], ["Not connected", "Escalation service"]],
    section: "Assigned safety and quality reports",
    items: [["CASE-DEMO-014", "Student flagged a tutor response for review · no real child data", "Assigned"], ["CASE-DEMO-011", "Question-content concern · subject expert review requested", "Academic"], ["Escalation policy", "Provide a safe human handoff; do not promise unconfigured monitoring.", "Policy"]],
    fields: [["Case reference", "select", "CASE-DEMO-014|CASE-DEMO-011"], ["Case action", "select", "Assign reviewer|Request academic review|Escalate to designated safeguarding lead"], ["Private case note", "textarea", "Record only necessary factual information"], ["Confirm assigned scope", "checkbox", "I am authorized to access this sample case", true]],
    action: "Record sample triage step",
    links: [["Review audit events", "audit-integrations"], ["Academic support", "support"]],
  },
  "ai-monitoring": {
    description: "Inspect fictional AI cost, quality, quota and service-health indicators without exposing learner prompts in broad admin views.",
    notice: "No telemetry, prompt logging, provider, model or quota service is connected; all metrics below are fabricated.",
    stats: [["PKR 0", "Real AI spend"], ["0", "Live requests"], ["Provider off", "Current status"]],
    section: "AI usage and service controls",
    items: [["Tutor requests", "Demo aggregate: 148 requests this week · not live telemetry.", "Sample"], ["Fair-use limits", "Plan and quota must be checked server-side before a provider call.", "Required"], ["Quality checks", "Grounding, source version, safety and cost evaluation are not connected.", "Not configured"], ["Privacy", "Avoid broad prompt retention; redact operational logs.", "Review policy"]],
    action: "Export demo usage summary",
    links: [["System audit trail", "audit-integrations"], ["Safety review", "safety-review"]],
  },
  "audit-integrations": {
    description: "Review ERP integration health and an append-only view of administrative events with actor and tenant context.",
    notice: "Connection states and audit entries are samples; no external ERP, identity provider or payment integration is configured.",
    stats: [["3", "Demo integrations"], ["0", "Live sync jobs"], ["Append only", "Audit principle"]],
    section: "Integration status and audit events",
    items: [["Student and guardian mapping", "Adapter health is not connected to the EduPilot ERP.", "Not connected"], ["Timetable and examination", "No live schedule or exam result exchange configured.", "Not connected"], ["Fees and communication", "Payment and notification events are demo-only.", "Not connected"], ["AUD-DEMO-2094", "Academy admin · sample access review · actor and tenant scope required.", "Sample"]],
    action: "Export sample audit report",
    links: [["Access administration", "access-admin"], ["Finance reconciliation", "finance-reconciliation"]],
  },
};

function renderScreenIndex() {
  const groups = [...new Set(screenCatalog.map((screen) => screen[1]))];
  const featureStatus = [
    { label: "Student learning", status: "Implemented", tone: "complete", summary: "Course catalog, enrollment, study plan, diagnostics, and progress flow are mocked and connected." },
    { label: "Assessment", status: "Implemented", tone: "complete", summary: "Practice attempts and demo result/review flows are in place." },
    { label: "Live learning", status: "Implemented", tone: "complete", summary: "Calendar, readiness, class controls, and recordings are wired in the mock demo state." },
    { label: "Parent & family", status: "Implemented", tone: "complete", summary: "Unified parent portal includes academy progress, billing, family setup, and home-school views." },
    { label: "Tutor portal", status: "Mock flow", tone: "partial", summary: "Roster, schedule, marking queue, and rubric review are connected to shared demo records." },
    { label: "Content & admin", status: "Mock flow", tone: "partial", summary: "Curriculum, approval, question bank, blueprint, and enrollment views are mapped and state-aware." },
    { label: "Finance & operations", status: "Mock flow", tone: "partial", summary: "Reconciliation, refunds, access, safety, and audit flows exist as demo states." },
    { label: "Home School shared behavior", status: "Partial", tone: "partial", summary: "Family reports, exam pathways, and cross-screen support actions are included but still intentionally demo-only." },
  ];
  return `<div class="screen-index-intro panel"><span class="tag tag-blue">ACADEMY UI SPECIFICATION</span><h2>53 Academy screens · demo navigation</h2><p>Browse the complete proposed Academy screen inventory. Home School is another family workflow within the unified Parent portal, outside this 53-screen Academy scope; ERP integrations are not connected.</p><div class="screen-index-count"><strong>${screenCatalog.length}</strong><span>specification screens mapped</span></div></div>
    <section class="panel feature-status-panel">
      <div class="section-heading"><h2>Feature status overview</h2><span class="subtle-label">IMPLEMENTED VS. REMAINING MOCK FLOWS</span></div>
      <div class="feature-status-grid">
        ${featureStatus.map(({ label, status, tone, summary }) => `
          <article class="feature-status-card ${tone}">
            <div class="feature-status-head"><span class="status-chip ${tone === "complete" ? "status-complete" : "status-progress"}">${status}</span><strong>${label}</strong></div>
            <p>${summary}</p>
          </article>
        `).join("")}
      </div>
    </section>
    ${groups.map((group) => `<section class="screen-index-group"><div class="section-heading"><h2>${group}</h2><span class="subtle-label">${screenCatalog.filter((screen) => screen[1] === group).length} SCREENS</span></div><div class="screen-index-grid">${screenCatalog.filter((screen) => screen[1] === group).map(([id, area, title, route, audience]) => `<a class="screen-index-card" href="#${route}"><span class="screen-index-category">${icon(relatedLinkIcon(area))}<small>${id}</small></span><span class="screen-index-copy"><strong>${title}</strong><small>${audience}</small></span>${icon("arrow")}</a>`).join("")}</div></section>`).join("")}`;
}

function renderMockField([label, type, value, required], savedValues = {}) {
  const name = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const savedValue = savedValues[name];
  const fieldLabel = `<span>${label}</span>`;
  if (type === "checkbox") return `<label class="mock-check"><input name="${name}" type="checkbox" ${savedValue ? "checked" : ""} ${required ? "required" : ""}><span>${value}</span></label>`;
  if (type === "select") {
    const options = value.split("|");
    const optionalFilter = ["cohort", "question status", "enrollment status"].includes(label.toLowerCase());
    return `<label class="mock-field">${fieldLabel}<select name="${name}" ${optionalFilter ? "" : "required"}><option value="" ${savedValue ? "" : "selected"}>Choose an option</option>${options.map((option) => `<option ${savedValue === option ? "selected" : ""}>${option}</option>`).join("")}</select></label>`;
  }
  if (type === "textarea") return `<label class="mock-field">${fieldLabel}<textarea name="${name}" placeholder="${value}" rows="3" required>${escapeHtml(savedValue ?? "")}</textarea></label>`;
  if (type === "file") return `<label class="mock-field">${fieldLabel}<input name="${name}" type="file" accept=".pdf,.doc,.docx,.txt"><small class="field-hint">${value}</small></label>`;
  return `<label class="mock-field">${fieldLabel}<input name="${name}" type="${type}" placeholder="${value}" ${savedValue ? `value="${escapeHtml(savedValue)}"` : ""} ${type === "search" || type === "date" || type === "time" ? "" : "required"}></label>`;
}

function renderSpecPage(route) {
  const screen = specScreenByRoute[route];
  const data = specPageData[route];
  if (!screen || !data) return null;
  const statCards = (data.stats ?? []).map(([value, label], index) => `<article class="spec-stat-card"><span class="spec-stat-icon stat-${["blue", "teal", "gold", "purple"][index % 4]}">${icon(["grid", "chart", "clock", "check"][index % 4])}</span><strong>${value}</strong><small>${label}</small></article>`).join("");
  const savedAction = readAcademyDemoActions()[route];
  const workflowSummaryItems = (() => {
    const events = readAcademyWorkflowEvents();
    if (route === "tutor-dashboard") {
      return events.filter((entry) => ["tutor-scheduling", "tutor-assignments", "marking-queue", "rubric-workspace"].includes(entry.route)).slice(-3).map((entry) => [
        specScreenByRoute[entry.route]?.title ?? "Planner record",
        entry.summary || "Shared demo state",
        entry.status,
      ]);
    }
    if (route === "academy-overview") {
      return events.filter((entry) => ["enrollment-admin", "tutor-assignments", "content-approval", "assessment-blueprint"].includes(entry.route)).slice(-4).map((entry) => [
        specScreenByRoute[entry.route]?.title ?? "Operational record",
        entry.summary || "Shared workflow record",
        entry.status,
      ]);
    }
    if (route === "finance-reconciliation") {
      return events.filter((entry) => ["finance-reconciliation", "refund-admin", "invoices"].includes(entry.route)).slice(-3).map((entry) => [
        specScreenByRoute[entry.route]?.title ?? "Finance record",
        entry.summary || "Shared finance summary",
        entry.status,
      ]);
    }
    if (route === "access-admin") {
      return events.filter((entry) => ["access-admin", "safety-review", "audit-integrations"].includes(entry.route)).slice(-3).map((entry) => [
        specScreenByRoute[entry.route]?.title ?? "Access record",
        entry.summary || "Access decision",
        entry.status,
      ]);
    }
    return [];
  })();
  const dynamicItems = route === "enrollment-admin"
    ? Object.entries(readLearningDemoState().courseEnrollmentRequests ?? {})
      .filter(([, status]) => status && status !== "Not requested")
      .map(([courseId, status]) => {
        const subject = { math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId];
        return [`COURSE-REQUEST · Ayaan Siddiqui · ${subject}`, "Grade 9 · Sindh Board · learner-submitted demo request", status === "Requested" ? "Pending" : status];
      })
    : route === "curriculum-catalog" && readAcademyDemoActions()["curriculum-catalog"]?.values["objective-name"]
      ? [[
        `Demo objective · ${readAcademyDemoActions()["curriculum-catalog"].values["objective-name"]}`,
        `${readAcademyDemoActions()["curriculum-catalog"].values["board-grade-subject"]} · ${readAcademyDemoActions()["curriculum-catalog"].values["topic-or-chapter"]}`,
        "Saved · demo",
      ]]
      : route === "tutor-dashboard" || route === "academy-overview" || route === "finance-reconciliation" || route === "access-admin"
        ? workflowSummaryItems
        : [];
  const itemRows = [...(data.items ?? []), ...dynamicItems].map(([title, detail, initialStatus = "Sample", routeLink], index) => {
    const rubricStatus = route === "marking-queue" && index === 0 ? readAcademyDemoActions()["rubric-workspace"]?.status : null;
    const approvalItem = savedAction?.values?.["content-item"];
    const selectedRefund = savedAction?.values?.["request-reference"];
    const selectedSafetyCase = savedAction?.values?.["case-reference"];
    const actionMatchesItem = route === "content-approval"
      ? Boolean(approvalItem && title.includes(approvalItem))
      : route === "curriculum-catalog"
        ? index === (data.items?.length ?? 0)
        : route === "refund-admin"
          ? Boolean(selectedRefund && title.includes(selectedRefund.split(" · ")[0]))
          : route === "safety-review"
            ? Boolean(selectedSafetyCase && title.includes(selectedSafetyCase))
            : index === 0;
    const status = actionMatchesItem && savedAction?.status ? savedAction.status : rubricStatus ?? initialStatus;
    const rowDetail = actionMatchesItem && savedAction?.summary ? `${detail} · ${escapeHtml(savedAction.summary)}` : detail;
    return `<div class="spec-record"><span class="spec-record-mark">${icon(status.toLowerCase().includes("pending") || status.toLowerCase().includes("review") ? "clock" : "file")}</span><span class="spec-record-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(rowDetail)}</small></span><span class="status-chip ${demoStatusClass(status)}">${escapeHtml(status)}</span>${routeLink ? `<a class="icon-button record-link" href="#${escapeHtml(routeLink)}" aria-label="Open ${escapeHtml(title)}">${icon("arrow")}</a>` : ""}</div>`;
  }).join("");
  const fieldContent = data.fields?.length ? `<section class="panel spec-form-panel">${cardHeader(data.section ?? "Demo workspace action", '<span class="subtle-label">LOCAL UI DEMO · NO DATA SENT</span>')}<form class="mock-form" data-form="mock-screen"><div class="mock-fields">${data.fields.map((field) => renderMockField(field, savedAction?.values)).join("")}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${data.action ?? "Save demo changes"} ${icon("arrow")}</button></div></form></section>` : "";
  const enrollmentControls = route === "enrollment-admin"
    ? `<div class="enrollment-review-actions">${Object.entries(readLearningDemoState().courseEnrollmentRequests ?? {}).filter(([, status]) => status && status !== "Not requested").map(([courseId, status]) => `<div><span>${escapeHtml({ math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId] ?? courseId)} · ${escapeHtml(status)}</span>${status === "Requested" ? `<button class="secondary-button" type="button" data-action="review-course-request" data-course-id="${courseId}" data-decision="Approved · demo">Approve demo</button><button class="secondary-button" type="button" data-action="review-course-request" data-course-id="${courseId}" data-decision="Declined · demo">Decline demo</button>` : `<button class="secondary-button" type="button" data-action="review-course-request" data-course-id="${courseId}" data-decision="Requested">Reopen request</button>`}</div>`).join("")}</div>`
    : "";
  const recordAction = route === "audit-integrations"
    ? `<button class="secondary-button" type="button" data-action="download-audit-report">${icon("download")} Download demo audit CSV</button>`
    : route === "ai-monitoring"
      ? `<button class="secondary-button" type="button" data-action="download-ai-summary">${icon("download")} Download fabricated usage summary</button>`
      : `<button class="secondary-button" type="button" data-action="mock-action" data-message="${data.action ?? "Demo action"}">${icon("check")} ${data.action ?? "Continue"}</button>`;
  const rowContent = itemRows ? `<section class="panel spec-record-panel">${cardHeader(data.section ?? "Sample records", `<span class="subtle-label">${screen.id} · FICTIONAL DATA</span>`)}<div class="spec-record-list">${itemRows}</div>${enrollmentControls}${!data.fields?.length ? `<div class="spec-record-actions">${recordAction}</div>` : ""}</section>` : "";
  const linkedEvents = readAcademyWorkflowEvents()
    .filter((entry) => entry.route === route || academyWorkflowLinks[entry.route]?.includes(route))
    .slice(-5)
    .reverse();
  const workflowContent = linkedEvents.length
    ? `<section class="panel connected-workflow-panel">${cardHeader("Connected demo workflow", '<span class="subtle-label">SESSION-ONLY ACTIVITY</span>')}<div class="spec-record-list">${linkedEvents.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>${escapeHtml(specScreenByRoute[entry.route]?.title ?? "Related demo action")}</strong><small>${entry.summary ? `${escapeHtml(entry.summary)} · ` : ""}Saved ${new Date(entry.savedAt).toLocaleString()}</small></span><span class="status-chip ${demoStatusClass(entry.status)}">${escapeHtml(entry.status)}</span><a class="icon-button record-link" href="#${entry.route}" aria-label="Open related workspace">${icon("arrow")}</a></div>`).join("")}</div></section>`
    : "";
  const related = (data.links ?? []).map(([label, link]) => `<a href="#${link}" class="spec-related-link">${icon(relatedLinkIcon(label), "related-link-icon")}<span>${label}</span>${icon("arrow", "related-link-arrow")}</a>`).join("");
  return `<div class="spec-page-intro"><div><span class="tag tag-blue">${screen.area.toUpperCase()} · ${screen.id}</span><p class="spec-audience">DEMO VIEW FOR ${screen.audience.toUpperCase()}</p><h2>${screen.title}</h2><p>${data.description}</p></div><a class="secondary-button index-return" href="#${workspaceHomeRoutes[screen.area] ?? workspaceHomeRoutes[lastWorkspaceArea] ?? "dashboard"}">${icon("grid")} Back to workspace</a></div>
    ${data.notice ? `<div class="sample-banner">${icon("shield")}<span>${data.notice}</span></div>` : ""}
    ${savedAction ? `<div class="sample-banner">${icon("check")}<span>Latest demo action: ${escapeHtml(savedAction.status)} · session-only state, not sent to a service.</span></div>` : ""}
    ${statCards ? `<div class="spec-stats">${statCards}</div>` : ""}
    <div class="spec-page-grid"><div class="spec-main-column">${fieldContent}${rowContent}${workflowContent}</div><aside class="spec-side-column"><section class="panel spec-context">${cardHeader("Prototype context")}<div class="context-detail"><small>SCREEN REFERENCE</small><strong>${screen.id} · ${screen.title}</strong><small>AUTHORIZED AUDIENCE</small><strong>${screen.audience}</strong><small>DATA STATUS</small><span class="status-chip status-locked">Fictional demo data</span><small>BACKEND STATUS</small><span class="status-chip status-locked">Not connected</span></div></section><section class="panel spec-related">${cardHeader("Related screens")}<nav>${related}</nav></section></aside></div>`;
}

function relatedLinkIcon(label) {
  const text = label.toLowerCase();
  if (text.includes("course") || text.includes("lesson") || text.includes("source")) return "book";
  if (text.includes("progress") || text.includes("mastery") || text.includes("report")) return "chart";
  if (text.includes("class") || text.includes("recording") || text.includes("attendance")) return "video";
  if (text.includes("assessment") || text.includes("exam") || text.includes("question") || text.includes("mark")) return "clipboard";
  if (text.includes("plan") || text.includes("billing") || text.includes("invoice") || text.includes("payment")) return "credit";
  if (text.includes("family") || text.includes("child") || text.includes("consent") || text.includes("learner")) return "users";
  if (text.includes("tutor") || text.includes("teacher") || text.includes("support") || text.includes("help")) return "help";
  if (text.includes("notification")) return "bell";
  return "grid";
}

function demoStatusClass(status) {
  const value = String(status).toLowerCase();
  if (/(approved|active|reviewed|attended|covered|complete|reconciled)/.test(value)) return "status-complete";
  if (/(pending|needs|uncovered|review|submitted|saved|recorded|requested|received|provisional|decision|declined|triage)/.test(value)) return "status-progress";
  return "status-locked";
}

function subjectRow(type, title, detail, lessons, progress) {
  return `<a class="subject-row" href="#course-detail"><span class="subject-icon ${type}-subject">${type === "math" ? "x²" : type === "science" ? "◌" : "Aa"}</span><span class="subject-row-copy"><strong>${title}</strong><small>${detail}</small></span><span class="subject-row-progress"><strong>${progress}</strong><small>${lessons}</small></span>${icon("arrow", "row-chevron")}</a>`;
}

function courseCard(type, title, description, chapter, total, completed, progress, route) {
  const state = readLearningDemoState();
  const selected = state.selectedCourses.includes(type);
  const subject = { math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[type];
  const enrollmentStatus = state.courseEnrollmentRequests?.[type] ?? "Not requested";
  const requested = enrollmentStatus === "Requested";
  const enrollmentLabel = requested ? "Cancel request" : enrollmentStatus === "Not requested" ? "Request enrollment" : "Request again";
  return `<div class="course-card-option" data-course-board="Sindh Board" data-course-grade="Grade 9" data-course-subject="${subject}" data-course-language="English Urdu"><a class="course-card" href="#${route}" data-course-id="${type}"><div class="course-card-top"><span class="subject-icon ${type}-subject">${type === "math" ? "x²" : type === "science" ? "◌" : type === "english" ? "Aa" : "</>"}</span><span class="tag tag-muted">GRADE 9 · SINDH BOARD</span></div><h3>${title}</h3><p>${description}</p><div class="course-card-chapter"><small>CONTINUE LEARNING</small><strong>${chapter}</strong></div><div class="course-card-progress"><div><span>${completed} of ${total} lessons complete</span><strong>${progress}</strong></div><div class="progress-track"><i style="width:${progress}"></i></div></div><span class="course-card-link">Open course ${icon("arrow")}</span></a><div class="course-card-actions"><button class="secondary-button course-select-button" type="button" data-action="toggle-course" data-course-id="${type}" aria-pressed="${selected}">${selected ? "Selected · remove" : "Select course"}</button><button class="text-link" type="button" data-action="course-enrollment" data-course-id="${type}">${enrollmentLabel}</button><span class="course-enrollment-status" role="status">${enrollmentStatus === "Not requested" ? "" : escapeHtml(enrollmentStatus)}</span></div></div>`;
}

function render() {
  const app = document.querySelector("#app");
  const route = window.location.hash.slice(1) || "splash";
  applyAcademyPreferences();
  if (route === "home-login") {
    window.location.hash = "parent-login";
    return;
  }
  if (["splash", "login", "home-login", "student-login", "parent-login", "staff-login", "student-forgot", "parent-forgot", "staff-forgot", "signup", "forgot"].includes(route)) {
    document.body.classList.remove("menu-open");
    app.innerHTML = renderAuth(route);
    return;
  }
  const pageTitles = {
    dashboard: "Overview",
    courses: "Course catalog",
    "course-detail": "Course overview",
    diagnostic: "Diagnostic",
    lesson: "Lesson",
    tutor: "AI tutor",
    practice: "Guided practice",
    assessments: "Assessments",
    results: "Results",
    progress: "Progress",
    "study-plan": "Study plan",
    "live-classes": "Live classes",
    support: "Academic support",
    "diagnostic-question": "Starting check",
    "assessment-attempt": "Practice check",
    "parent-report": "Family report",
    "parent-dashboard": "Parent & family overview",
    "learner-catalog": "My courses and chapters",
    "screen-index": "All Academy screens",
    "home-parent-dashboard": "Home School family overview",
    "home-onboarding": "Family and learner setup",
    "home-consents": "Consent and family permissions",
    "home-baseline": "Baseline learning check",
    "home-ilp": "Individual Learning Plan",
    "home-calendar": "Family learning calendar",
    "home-today": "My learning day",
    "home-lesson": "Guided home lesson",
    "home-projects": "Offline projects and activities",
    "home-portfolio": "Family learning portfolio",
    "home-child-portfolio": "My learning portfolio",
    "home-reports": "Weekly family report",
    "home-mentor": "Request mentor support",
    "home-child-help": "Ask for help",
    "home-exams": "External exam pathways",
  };
  const homePage = renderHomeSchoolPage(route);
  if (homePage) {
    app.innerHTML = renderShell(homePage.content, homePage.title, homePage.subtitle);
    return;
  }
  if (route === "screen-index") {
    app.innerHTML = renderShell(renderScreenIndex(), "All Academy screens", "53 DOCUMENTED ACADEMY SCREENS · DUMMY DATA");
    return;
  }
  const page = renderParentPortalPage(route) ?? renderLiveLearningPage(route) ?? renderLearningPage(route);
  const specPage = page ? null : renderSpecPage(route);
  app.innerHTML = renderShell(
    page?.content ?? specPage ?? `<section class="placeholder-card"><div class="placeholder-icon">${icon("grid")}</div><h2>Screen not found</h2><p>Use the screen index to open a documented Academy view.</p><a class="button button-primary" href="#screen-index">Open screen index ${icon("arrow")}</a></section>`,
    pageTitles[route] ?? specScreenByRoute[route]?.title ?? "Overview",
    page?.subtitle,
  );
  const assessmentState = readAssessmentDemoState();
  if (route === "results" && assessmentState.completed) {
    const scoreValue = assessmentState.answers.reduce(
      (score, answer, index) => score + (answer?.choice === assessmentQuestions[index].answer ? 1 : 0),
      0,
    );
    const heading = app.querySelector(".result-banner h2");
    const description = app.querySelector(".result-banner p");
    const scoreLabel = app.querySelector(".result-score > span:first-child");
    const score = app.querySelector(".result-score > strong");
    const verification = app.querySelector(".result-score .status-chip");
    const reviewStatus = app.querySelector(".result-details > div:nth-child(3) strong");
    if (heading) heading.textContent = "You've completed the sample assessment.";
    if (description) description.textContent = `You answered ${assessmentState.answers.filter(Boolean).length} of ${assessmentQuestions.length} questions. This illustrative result is not an official grade.`;
    if (scoreLabel) scoreLabel.textContent = "ILLUSTRATIVE SCORE";
    if (score) score.innerHTML = `${scoreValue} <small>/ ${assessmentQuestions.length}</small>`;
    if (verification) verification.textContent = "Sample · not verified";
    if (reviewStatus) reviewStatus.textContent = "Sample result · not verified";
  }
  const savedRouteAction = readAcademyDemoActions()[route];
  if (savedRouteAction && page && route !== "results" && !route.startsWith("home-")) {
    const pageContent = app.querySelector(".page-content");
    if (pageContent) {
      pageContent.insertAdjacentHTML(
        "afterbegin",
        `<div class="sample-banner">${icon("check")}<span>${escapeHtml(savedRouteAction.status)} · ${escapeHtml(savedRouteAction.summary)}</span></div>`,
      );
    }
  }
  if (["dashboard", "course-detail", "progress"].includes(route)) {
    const state = readLearningDemoState();
    const practiceSummary = state.practiceAnswers.length
      ? `${state.practiceAnswers.length} practice responses saved; not graded`
      : "No practice responses saved yet";
    const message = `Course request: ${state.courseEnrollment} · Lesson: ${state.lessonCompleted ? "complete" : "in progress"} · ${practiceSummary}`;
    const pageContent = app.querySelector(".page-content");
    if (pageContent) {
      pageContent.insertAdjacentHTML("afterbegin", `<div class="sample-banner">${icon("chart")}<span>${escapeHtml(message)} · <a href="#study-plan">Edit your study plan</a></span></div>`);
      if (route === "progress") {
        const enrollmentCount = Object.values(state.courseEnrollmentRequests ?? {}).filter((status) => status === "Requested").length;
        const rubricReview = readAcademyDemoActions()["rubric-workspace"];
        pageContent.insertAdjacentHTML("beforeend", `<section class="panel student-session-evidence">${cardHeader("Activity recorded in this session", '<span class="subtle-label">NOT VERIFIED MASTERY</span>')}<div class="report-stat-row"><div><strong>${state.lessonCompleted ? "Complete" : "In progress"}</strong><span>Sample lesson</span></div><div><strong>${state.practiceAnswers.length}</strong><span>Practice responses · not graded</span></div><div><strong>${enrollmentCount}</strong><span>Enrollment requests · pending</span></div></div><p class="report-copy">Only completed demo actions appear here. These activity records are not teacher-verified academic evidence and do not change mastery.</p>${rubricReview ? `<p class="report-copy">Tutor decision: ${escapeHtml(rubricReview.status)} · sample only, not a mastery change.</p>` : ""}<div class="spec-record-actions"><a class="secondary-button" href="#courses">Review course requests ${icon("arrow")}</a><a class="secondary-button" href="#parent-report">Open family report ${icon("arrow")}</a></div></section>`);
      }
    }
  }
  if (route === "results" && demoResultKind === "diagnostic") {
    const heading = app.querySelector(".result-banner h2");
    const description = app.querySelector(".result-banner p");
    const scoreLabel = app.querySelector(".result-score > span:first-child");
    const score = app.querySelector(".result-score > strong");
    const verification = app.querySelector(".result-score .status-chip");
    if (heading) heading.textContent = "Your starting snapshot is ready.";
    if (description) description.textContent = "This sample diagnostic is a starting point for learning, not an exam score or verified grade.";
    if (scoreLabel) scoreLabel.textContent = "SAMPLE STARTING CHECK";
    if (score) score.textContent = "Not graded";
    if (verification) verification.textContent = "Sample · not graded";
  }
}

function showDemoToast(message) {
  let toast = document.querySelector(".demo-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "demo-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add("toast-visible");
  window.clearTimeout(showDemoToast.timeout);
  showDemoToast.timeout = window.setTimeout(() => toast.classList.remove("toast-visible"), 3200);
}

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action], [data-home-action], [data-parent-action]");
  const action = actionButton?.dataset.action;
  if (action === "use-demo-login") {
    const form = actionButton.closest(".auth-form-wrap")?.querySelector('form[data-form="login"]');
    if (form) {
      form.elements.account.value = actionButton.dataset.account ?? "";
      form.elements.password.value = actionButton.dataset.password ?? "";
      form.querySelector(".form-feedback").textContent = "Sample credentials filled in. Select Sign in to continue.";
    }
  }
  if (action === "open-menu") document.body.classList.add("menu-open");
  if (action === "close-menu") document.body.classList.remove("menu-open");
  if (action === "logout") {
    const role = sessionStorage.getItem("edupilotRole");
    const loginRoute = role === "parent" || role === "homeschool-parent" ? "parent-login"
      : role === "admin" ? "staff-login"
        : role === "adult-educator" ? "staff-login"
          : "student-login";
    sessionStorage.removeItem("edupilotRole");
    sessionStorage.removeItem("edupilotWorkspace");
    lastWorkspaceArea = "Student learning";
    window.location.hash = loginRoute;
  }
  if (action === "mock-action") {
    const message = event.target.closest("[data-message]")?.dataset.message ?? "Action";
    const route = window.location.hash.slice(1);
    if (academyDemoActionStatuses[route]) {
      saveAcademyDemoAction(route, message);
      render();
    }
    showDemoToast(`${message} — demo only; no data was sent.`);
  }
  if (action === "course-enrollment" || action === "request-enrollment") {
    const state = readLearningDemoState();
    const courseId = action === "request-enrollment" ? "math" : actionButton.dataset.courseId;
    if (!["math", "science", "english", "computer"].includes(courseId)) return;
    state.courseEnrollmentRequests ??= {};
    state.courseEnrollmentRequests[courseId] = state.courseEnrollmentRequests[courseId] === "Requested" ? "Not requested" : "Requested";
    state.courseEnrollment = summarizeCourseEnrollmentRequests(state.courseEnrollmentRequests);
    writeLearningDemoState(state);
    render();
  }
  if (action === "review-course-request") {
    const state = readLearningDemoState();
    const courseId = actionButton.dataset.courseId;
    const decision = actionButton.dataset.decision;
    if (!["math", "science", "english", "computer"].includes(courseId)
      || !["Requested", "Approved · demo", "Declined · demo"].includes(decision)) return;
    state.courseEnrollmentRequests ??= {};
    state.courseEnrollmentRequests[courseId] = decision;
    state.courseEnrollment = summarizeCourseEnrollmentRequests(state.courseEnrollmentRequests);
    writeLearningDemoState(state);
    const subject = { math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId];
    writeAcademyWorkflowEvent("enrollment-admin", `Enrollment ${decision}`, subject, { courseId, decision });
    render();
  }
  if (action === "back-diagnostic") window.location.hash = "diagnostic";
  if (action === "assessment-previous") {
    const state = readAssessmentDemoState();
    const selected = document.querySelector('input[name="test-answer"]:checked');
    if (selected) state.answers[state.currentIndex] = { choice: Number(selected.value) };
    state.currentIndex = Math.max(0, state.currentIndex - 1);
    writeAssessmentDemoState(state);
    render();
  }
  if (action === "assessment-restart") {
    writeAssessmentDemoState({ currentIndex: 0, answers: [], completed: false });
    render();
  }
  if (action === "begin-diagnostic") {
    event.preventDefault();
    diagnosticQuestionIndex = 0;
    diagnosticAnswers = [];
    demoResultKind = "diagnostic";
    window.location.hash = "diagnostic-question";
  }
  if (action === "previous-diagnostic") {
    const selected = document.querySelector('input[name="diagnostic-answer"]:checked');
    if (selected) diagnosticAnswers[diagnosticQuestionIndex] = Number(selected.value);
    diagnosticQuestionIndex = Math.max(0, diagnosticQuestionIndex - 1);
    render();
  }
  if (action === "next-diagnostic") {
    const selected = document.querySelector('input[name="diagnostic-answer"]:checked');
    const feedback = document.querySelector(".inline-feedback");
    if (!selected) {
      if (feedback) feedback.textContent = "Choose an answer to continue, or use Save and exit.";
      return;
    }
    diagnosticAnswers[diagnosticQuestionIndex] = Number(selected.value);
    if (diagnosticQuestionIndex === diagnosticQuestions.length - 1) {
      demoResultKind = "diagnostic";
      window.location.hash = "results";
    } else {
      diagnosticQuestionIndex += 1;
      render();
    }
  }
  if (action === "finish-diagnostic") {
    demoResultKind = "diagnostic";
    window.location.hash = "results";
  }
  if (action === "submit-assessment") {
    demoResultKind = "assessment";
    window.location.hash = "results";
  }
  if (action === "practice-hint") {
    const hint = document.querySelector("[data-practice-hint]");
    if (hint) {
      hint.hidden = !hint.hidden;
      actionButton.textContent = hint.hidden ? "Show hint" : "Hide hint";
    }
  }
  if (action === "restart-practice") {
    const state = readLearningDemoState();
    state.practiceIndex = 0;
    state.practiceAnswers = [];
    writeLearningDemoState(state);
    render();
  }
  if (action === "complete-lesson") {
    const state = readLearningDemoState();
    state.lessonCompleted = !state.lessonCompleted;
    writeLearningDemoState(state);
    render();
  }
  if (action === "toggle-course") {
    const state = readLearningDemoState();
    const courseId = actionButton.dataset.courseId;
    if (!["math", "science", "english", "computer"].includes(courseId)) return;
    state.selectedCourses = state.selectedCourses.includes(courseId)
      ? state.selectedCourses.filter((id) => id !== courseId)
      : [...state.selectedCourses, courseId];
    writeLearningDemoState(state);
    render();
  }
  if (action === "complete-plan-item" || action === "remove-plan-item") {
    const state = readLearningDemoState();
    const itemIndex = Number(actionButton.dataset.planIndex);
    if (!Number.isInteger(itemIndex) || !state.planItems[itemIndex]) return;
    if (action === "complete-plan-item") state.planItems[itemIndex].status = "Complete";
    else state.planItems.splice(itemIndex, 1);
    writeLearningDemoState(state);
    render();
  }
  if (action === "class-reminder") {
    const state = readLiveLearningState();
    state.reminderSet = !state.reminderSet;
    writeLiveLearningState(state);
    saveAcademyDemoAction("live-classes", state.reminderSet ? "Class reminder saved for this browser session." : "Class reminder removed from this browser session.");
    render();
    showDemoToast(state.reminderSet ? "Sample class reminder saved locally." : "Sample class reminder removed.");
  }
  if (action === "run-class-readiness") {
    const state = readLiveLearningState();
    state.readinessChecked = true;
    writeLiveLearningState(state);
    saveAcademyDemoAction("class-details", "Simulated readiness check complete; no devices or network were accessed.");
    render();
  }
  if (action === "join-sample-class") {
    const state = readLiveLearningState();
    if (!state.readinessChecked) {
      showDemoToast("Run the simulated readiness check before joining.");
      window.location.hash = "class-details";
      return;
    }
    state.joined = true;
    state.equationsAttendance = "In progress · sample";
    writeLiveLearningState(state);
    saveAcademyDemoAction("classroom", "Joined the sample classroom; no meeting was connected.");
    render();
  }
  if (action === "toggle-class-camera" || action === "toggle-class-microphone") {
    const state = readLiveLearningState();
    if (!state.joined) return;
    if (action === "toggle-class-camera") state.cameraOn = !state.cameraOn;
    else state.microphoneOn = !state.microphoneOn;
    writeLiveLearningState(state);
    render();
  }
  if (action === "leave-sample-class") {
    const state = readLiveLearningState();
    if (!state.joined) return;
    state.joined = false;
    state.cameraOn = false;
    state.microphoneOn = false;
    state.equationsAttendance = "Attended · sample";
    writeLiveLearningState(state);
    saveAcademyDemoAction("recordings", "Equations clinic attendance recorded in the local demo only; no recording was created.");
    render();
  }
  if (actionButton?.dataset.parentAction === "unlink-learner") {
    const state = readParentPortalState();
    state.learnerLinked = false;
    writeParentPortalState(state);
    render();
  }
  if (actionButton?.dataset.parentAction === "select-plan") {
    const plan = actionButton.dataset.plan;
    if (!["Academy Core · sample", "Live Learning · sample"].includes(plan)) return;
    const state = readParentPortalState();
    state.selectedPlan = plan;
    writeParentPortalState(state);
    render();
  }
  if (action === "contact-teacher") {
    document.querySelector("#support-request")?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelector('#support-request select[name="topic"]')?.focus();
  }
  if (action === "open-source") window.location.hash = "source-viewer";
  if (action === "open-class-details") window.location.hash = "class-details";
  if (action === "report-answer") {
    saveAcademyDemoAction("support", "Tutor response concern saved locally; no report was sent.");
    showDemoToast("Sample concern noted in this UI only. No ticket was created or sent.");
  }
  if (action === "download-home-report") {
    const state = readHomeschoolState();
    const rows = [["Record type", "Date", "Activity", "Demo status"]];
    state.blocks.forEach((block) => rows.push(["Schedule activity", "", `${block.time} · ${block.title}`, block.status]));
    state.portfolio.forEach((entry) => rows.push(["Portfolio activity", entry.createdAt, entry.title, entry.status]));
    downloadDemoCsv("edupilot-home-learning-demo-report.csv", rows);
    state.reportExports.push({
      format: "CSV",
      createdAt: new Date().toLocaleString(),
      status: "Demo activity export · not a qualification",
    });
    writeHomeschoolState(state);
    render();
  }
  if (action === "download-audit-report") {
    const events = readAcademyWorkflowEvents();
    const rows = [["Workspace", "Status", "Summary", "Saved at"]];
    events.forEach((entry) => rows.push([
      specScreenByRoute[entry.route]?.title ?? entry.route,
      entry.status,
      entry.summary,
      entry.savedAt,
    ]));
    downloadDemoCsv("edupilot-audit-demo-report.csv", rows);
    saveAcademyDemoAction("audit-integrations", "Session-only sample audit activity exported; no external systems were queried.");
    render();
  }
  if (action === "download-ai-summary") {
    downloadDemoCsv("edupilot-ai-demo-usage.csv", [
      ["Metric", "Value", "Status"],
      ["Tutor requests", "148 this week", "Fabricated sample"],
      ["AI provider spend", "PKR 0", "No live provider connected"],
      ["Safety and quality checks", "Not configured", "Not live telemetry"],
    ]);
    saveAcademyDemoAction("ai-monitoring", "Fabricated sample usage summary exported; no telemetry was queried.");
    render();
  }
  if (actionButton?.dataset.homeAction) {
    const homeAction = actionButton.dataset.homeAction;
    const state = readHomeschoolState();
    if (homeAction === "approve-ilp") {
      if (!["parent", "homeschool-parent"].includes(sessionStorage.getItem("edupilotRole"))) {
        showDemoToast("Only the guardian demo workspace can approve this learning plan.");
        return;
      }
      if (!state.guardianVerified || !state.consentComplete || !state.baselineComplete || state.ilpStatus !== "Proposed") {
        showDemoToast("Complete the family profile, consent choices, baseline, and proposed plan first.");
        return;
      }
      state.ilpStatus = "Approved";
      state.enrollmentStatus = "Active";
    } else if (homeAction === "complete-block" || homeAction === "reschedule-block") {
      const blockIndex = Number(actionButton.dataset.homeBlock);
      if (!Number.isInteger(blockIndex) || !state.blocks[blockIndex]) return;
      state.blocks[blockIndex].status = homeAction === "complete-block" ? "Complete" : "Rescheduled";
    } else if (homeAction === "reschedule-all") {
      state.blocks = state.blocks.map((block) => block.status === "Complete" ? block : { ...block, status: "Rescheduled" });
    } else if (homeAction === "pause-day") {
      state.blocks = state.blocks.map((block) => block.status === "Complete" ? block : { ...block, status: "Paused" });
    } else if (homeAction === "verify-entry") {
      const entry = state.portfolio[Number(actionButton.dataset.entry)];
      if (!entry || !["parent", "homeschool-parent"].includes(sessionStorage.getItem("edupilotRole"))) {
        showDemoToast("Only a guardian can verify a submitted offline activity.");
        return;
      }
      entry.status = "Parent verified";
    } else if (homeAction === "lesson-hint") {
      const hint = document.querySelector(".home-hint");
      if (hint) hint.hidden = !hint.hidden;
      return;
    }
    writeHomeschoolState(state);
    render();
  }
  if (event.target.closest("[data-prompt]")) {
    const prompt = event.target.closest("[data-prompt]").dataset.prompt;
    const input = document.querySelector('.chat-composer textarea[name="message"]');
    if (input) {
      input.value = prompt;
      input.focus();
    }
  }
});

function applyCourseCatalogFilters() {
  const form = document.querySelector("[data-course-filters]");
  if (!form) return;
  const values = Object.fromEntries(new FormData(form).entries());
  const query = [values.query, document.querySelector('.search-box input[type="search"]')?.value]
    .filter(Boolean)
    .join(" ")
    .trim()
    .toLowerCase();
  let visible = 0;
  document.querySelectorAll(".course-card-option").forEach((card) => {
    const matches = (!query || card.textContent.toLowerCase().includes(query))
      && (!values.board || card.dataset.courseBoard === values.board)
      && (!values.grade || card.dataset.courseGrade === values.grade)
      && (!values.subject || card.dataset.courseSubject === values.subject)
      && (!values.language || card.dataset.courseLanguage.split(" ").includes(values.language));
    card.hidden = !matches;
    if (matches) visible += 1;
  });
  const feedback = document.querySelector(".course-filter-feedback");
  if (feedback) feedback.textContent = visible ? `${visible} demo course${visible === 1 ? "" : "s"} match these filters.` : "No demo courses match. Try changing or clearing a filter.";
}

function applySpecRecordFilters(form) {
  if (!form) return;
  const query = [
    form.querySelector('input[type="search"]')?.value,
    document.querySelector('.search-box input[type="search"]')?.value,
  ].filter(Boolean).join(" ").trim().toLowerCase();
  const selectedFilters = [...form.querySelectorAll("select")]
    .map((select) => ({ value: select.value.trim(), label: select.closest("label")?.textContent.toLowerCase() ?? "" }))
    .filter(({ value }) => value && !/^choose an option$/i.test(value) && !/^all(?: statuses)?$/i.test(value));
  form.closest(".spec-main-column")?.querySelectorAll(".spec-record").forEach((record) => {
    const textMatches = !query || record.textContent.toLowerCase().includes(query);
    const status = record.querySelector(".status-chip")?.textContent.trim() ?? "";
    const filtersMatch = selectedFilters.every(({ value, label }) => {
      const haystack = label.includes("status") ? status : record.textContent;
      return haystack.toLowerCase().includes(value.toLowerCase());
    });
    record.hidden = !(textMatches && filtersMatch);
  });
}

document.addEventListener("change", (event) => {
  const input = event.target;
  if (input.matches('input[name="test-answer"]') && input.checked) {
    saveAssessmentAnswer(Number(input.value));
    const feedback = input.closest("form")?.querySelector(".inline-feedback");
    if (feedback) feedback.textContent = "Answer saved for this session. You can change it before finishing.";
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "home-workflow") {
    const state = readHomeschoolState();
    const formData = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    if (form.dataset.homeFlow === "onboarding") {
      state.childProfile = Object.fromEntries(formData.entries());
      state.guardianVerified = true;
      state.enrollmentStatus = "Parent verified";
      if (feedback) feedback.textContent = "Demo profile saved in this browser session.";
    } else if (form.dataset.homeFlow === "consents") {
      if (!state.guardianVerified) {
        if (feedback) feedback.textContent = "Create and verify the guardian-managed learner profile first.";
        return;
      }
      state.consents = Object.fromEntries(["childAccount", "aiLearning", "teacherSessions", "recordings", "messaging", "dataRetention"].map((key) => [key, formData.has(key)]));
      state.consentComplete = Boolean(state.consents.childAccount && state.consents.dataRetention);
      state.enrollmentStatus = state.consentComplete ? "Consent complete" : "Consent incomplete";
      if (feedback) feedback.textContent = state.consentComplete
        ? "Guardian choices saved. Optional permissions remain separate."
        : "Select the child account and data policy choices to finish the required demo step.";
    } else if (form.dataset.homeFlow === "baseline") {
      if (!state.guardianVerified || !state.consentComplete) {
        if (feedback) feedback.textContent = "Complete the guardian profile and required consent choices first.";
        return;
      }
      const selectedAreas = ["baseline-0", "baseline-1", "baseline-2", "baseline-3"].filter((key) => formData.has(key));
      if (!selectedAreas.length) {
        if (feedback) feedback.textContent = "Choose at least one sample area to continue.";
        return;
      }
      state.baselineComplete = true;
      state.baselineAreas = selectedAreas;
      state.enrollmentStatus = "Baseline complete";
      if (feedback) feedback.textContent = "Baseline step marked complete. No score or mastery result was created.";
    } else if (form.dataset.homeFlow === "observation") {
      state.parentObservation = String(formData.get("observation") ?? "");
      if (feedback) feedback.textContent = "Observation note saved locally for this demo.";
    } else if (form.dataset.homeFlow === "ilp") {
      if (!state.guardianVerified || !state.consentComplete || !state.baselineComplete) {
        if (feedback) feedback.textContent = "Complete guardian profile, required consent, and baseline checks before proposing an ILP.";
        return;
      }
      state.ilp = Object.fromEntries(formData.entries());
      state.ilpStatus = "Proposed";
      if (feedback) feedback.textContent = "Plan proposal saved. Guardian approval is still required.";
    } else if (form.dataset.homeFlow === "project") {
      const title = String(formData.get("projectTitle") ?? "").trim();
      if (!title) {
        if (feedback) feedback.textContent = "Add an activity name before saving.";
        return;
      }
      state.portfolio.push({
        title,
        reflection: String(formData.get("reflection") ?? "").trim(),
        createdAt: new Date().toLocaleDateString(),
        status: "Awaiting parent review",
      });
      if (feedback) feedback.textContent = "Activity added to the session-only demo portfolio.";
    } else if (form.dataset.homeFlow === "mentor") {
      state.mentorRequests.push({
        topic: String(formData.get("topic") ?? "Check-in"),
        details: String(formData.get("details") ?? "").trim(),
        status: "Demo request saved · not sent",
      });
      if (feedback) feedback.textContent = "Saved in this browser only. No mentor was contacted.";
    } else if (form.dataset.homeFlow === "exam-pathway") {
      state.examPathway = {
        jurisdiction: String(formData.get("jurisdiction") ?? "").trim(),
        board: String(formData.get("board") ?? "").trim(),
        eligibility: String(formData.get("eligibility") ?? "Not verified"),
        source: String(formData.get("source") ?? "").trim(),
        reviewedOn: String(formData.get("reviewedOn") ?? ""),
      };
      if (feedback) feedback.textContent = state.examPathway.eligibility === "Provider confirmed"
        ? "Your note is saved. Provider eligibility was not verified by EduPilot."
        : "Pathway notes saved in this browser session; confirm requirements with the provider.";
    } else if (form.dataset.homeFlow === "lesson") {
      const answer = String(formData.get("answer") ?? "");
      if (!answer) {
        if (feedback) feedback.textContent = "Choose an answer to see sample guidance.";
        return;
      }
      if (feedback) feedback.textContent = answer === "2/4"
        ? "That shows two of four equal parts. This is sample feedback only; mastery was not updated."
        : "Try counting the shaded parts and the total equal parts. This is not graded.";
      return;
    }
    writeHomeschoolState(state);
    if (form.dataset.homeFlow !== "observation") render();
    return;
  }
  if (form.dataset.form === "assessment-attempt") {
    const selected = form.querySelector('input[name="test-answer"]:checked');
    const feedback = form.querySelector(".inline-feedback");
    if (!selected) {
      if (feedback) feedback.textContent = "Choose an answer before submitting this sample response.";
      return;
    }
    const state = readAssessmentDemoState();
    state.answers[state.currentIndex] = { choice: Number(selected.value) };
    if (state.currentIndex < assessmentQuestions.length - 1) {
      state.currentIndex += 1;
      writeAssessmentDemoState(state);
      render();
      return;
    }
    state.completed = true;
    writeAssessmentDemoState(state);
    const scoreValue = state.answers.reduce(
      (score, answer, index) => score + (answer?.choice === assessmentQuestions[index].answer ? 1 : 0),
      0,
    );
    saveAcademyDemoAction("assessment-attempt", "Eight-question sample completed; illustrative score only, no official grade.", {
      answers: state.answers.map((answer) => answer?.choice ?? null),
      score: scoreValue,
      total: assessmentQuestions.length,
    });
    demoResultKind = "assessment";
    window.location.hash = "results";
    return;
  }
  if (form.dataset.form === "parent-demo") {
    const state = readParentPortalState();
    const values = Object.fromEntries(new FormData(form).entries());
    const feedback = form.querySelector(".mock-feedback");
    if (form.dataset.parentFlow === "link-learner") {
      if (!values.learner || !values.relationship) {
        if (feedback) feedback.textContent = "Choose a demo learner and relationship to continue.";
        return;
      }
      state.learnerName = String(values.learner);
      state.learnerLinked = true;
      writeParentPortalState(state);
      saveAcademyDemoAction("family-setup", "Demo learner linked locally; no identity or relationship was verified.", values);
      render();
      return;
    }
    if (form.dataset.parentFlow === "checkout") {
      if (!state.learnerLinked) {
        if (feedback) feedback.textContent = "Link a demo learner before previewing checkout.";
        return;
      }
      const plan = String(values.plan ?? "");
      if (!["Academy Core · sample", "Live Learning · sample"].includes(plan)) {
        if (feedback) feedback.textContent = "Choose one of the available sample plans.";
        return;
      }
      state.selectedPlan = plan;
      state.checkout = {
        plan,
        email: String(values.email ?? ""),
        status: "Awaiting payment · not charged",
        createdAt: new Date().toLocaleDateString(),
      };
      writeParentPortalState(state);
      saveAcademyDemoAction("checkout", `${plan} checkout preview saved; no payment taken and no access activated.`, values);
      render();
      return;
    }
  }
  if (form.dataset.form === "support-request") {
    const values = Object.fromEntries(new FormData(form).entries());
    saveAcademyDemoAction("support", "Sample academic check-in saved locally; no message was sent.", values);
    const feedback = form.querySelector(".mock-feedback");
    if (feedback) feedback.textContent = "Saved in this browser session only. No tutor was contacted.";
    showDemoToast("Demo support request saved locally. Nothing was sent.");
    return;
  }
  if (form.dataset.form === "practice") {
    const state = readLearningDemoState();
    const selected = form.querySelector('input[name="practice-answer"]:checked');
    const feedback = form.querySelector(".inline-feedback");
    if (!selected) {
      if (feedback) feedback.textContent = "Choose an answer before continuing.";
      return;
    }
    const question = practiceQuestions[state.practiceIndex];
    if (!question) return;
    state.practiceAnswers[state.practiceIndex] = {
      choice: Number(selected.value),
      correct: Number(selected.value) === question.answer,
    };
    state.practiceIndex += 1;
    writeLearningDemoState(state);
    render();
    return;
  }
  if (form.dataset.form === "study-plan") {
    const state = readLearningDemoState();
    const values = new FormData(form);
    state.planItems.push({
      day: String(values.get("day") ?? ""),
      topic: String(values.get("topic") ?? ""),
      minutes: String(values.get("minutes") ?? ""),
      status: "Planned",
    });
    writeLearningDemoState(state);
    render();
    return;
  }
  if (form.dataset.form === "forgot") {
    form.querySelector(".form-feedback").textContent =
      "Demo confirmation only. No email was sent and no password was changed.";
    return;
  }
  if (form.dataset.form === "chat") {
    const composer = form.querySelector("textarea");
    const prompt = composer.value.trim();
    if (!prompt) return;
    const state = readLearningDemoState();
    state.tutorMessages.push({
      prompt,
      response: "Try applying the same operation to both sides, then compare with the worked lesson. This fixed sample response is not generated by AI.",
    });
    writeLearningDemoState(state);
    render();
    return;
  }
  if (form.dataset.form === "mock-screen") {
    const route = window.location.hash.slice(1);
    const values = Object.fromEntries([...new FormData(form).entries()].map(([key, value]) => [
      key,
      typeof File !== "undefined" && value instanceof File
        ? `${value.name} · ${value.size} bytes · metadata only`
        : value,
    ]));
    saveAcademyDemoAction(route, Object.values(values).filter(Boolean).slice(0, 2).join(" · ") || "Form action recorded", values);
    const feedback = form.querySelector(".mock-feedback");
    if (feedback) feedback.textContent = "Demo saved locally for this view only. No service was contacted.";
    showDemoToast("Demo interaction complete. Nothing was submitted to a server.");
    if (route === "family-setup") window.location.hash = "parent-dashboard";
    else render();
    return;
  }
  if (form.dataset.form === "signup") {
    const isAdultEducator = form.elements.role.value === "Adult educator";
    const role = isAdultEducator ? "adult-educator" : "parent";
    sessionStorage.setItem("edupilotRole", role);
    sessionStorage.setItem("edupilotWorkspace", isAdultEducator ? "Tutor portal" : "Parent portal");
    lastWorkspaceArea = isAdultEducator ? "Tutor portal" : "Parent portal";
    window.location.hash = isAdultEducator ? "tutor-dashboard" : "family-setup";
    return;
  }
  if (form.dataset.form === "login") {
    const portal = form.dataset.role === "admin" ? "staff" : form.dataset.role;
    const loginData = new FormData(form);
    const accountValue = String(loginData.get("account") ?? "").trim().toLowerCase();
    const passwordValue = String(loginData.get("password") ?? "");
    const demoAccount = demoAuthAccounts.find((entry) => entry.portal === portal
      && (entry.account.toLowerCase() === accountValue || (portal === "student" && accountValue === "stu-1001"))
      && entry.password === passwordValue);
    const feedback = form.querySelector(".form-feedback");
    if (!demoAccount) {
      if (feedback) feedback.textContent = "Demo login not recognized. Use one of the sample accounts shown below.";
      return;
    }
    sessionStorage.setItem("edupilotRole", demoAccount.role);
    sessionStorage.setItem("edupilotWorkspace", demoAccount.workspace);
    lastWorkspaceArea = demoAccount.workspace;
    window.location.hash = demoAccount.route;
  }
});

document.addEventListener("input", (event) => {
  const target = event.target;
  if (target.matches('.search-box input[type="search"]')) {
    const query = target.value.trim().toLowerCase();
    document.querySelectorAll(".screen-index-card, .spec-record, .subject-row, .assessment-row").forEach((item) => {
      item.hidden = query.length > 0 && !item.textContent.toLowerCase().includes(query);
    });
    const resultPanel = document.querySelector("#workspace-search-results");
    if (resultPanel) {
      const matchingRoutes = [...document.querySelectorAll(".side-nav .nav-link")]
        .map((link) => {
          const route = link.getAttribute("href")?.slice(1) ?? "";
          const screen = specScreenByRoute[route];
          const data = specPageData[route];
          const searchable = [
            link.textContent,
            screen?.area,
            screen?.title,
            data?.description,
            ...(data?.items ?? []).flat(),
            ...(data?.fields ?? []).flat(),
          ].join(" ").toLowerCase();
          return { route, label: link.textContent.trim(), area: screen?.area ?? "Workspace", matches: searchable.includes(query) };
        })
        .filter((result) => query && result.route && result.matches)
        .slice(0, 8);
      resultPanel.hidden = !query;
      resultPanel.innerHTML = query
        ? `<strong>Search this portal</strong>${matchingRoutes.length
          ? matchingRoutes.map((result) => `<a role="option" href="#${escapeHtml(result.route)}"><span>${escapeHtml(result.label)}</span><small>${escapeHtml(result.area)}</small></a>`).join("")
          : '<p>No matching portal screens. Visible records on this page are filtered below.</p>'}`
        : "";
    }
    if (document.querySelector("[data-course-filters]")) applyCourseCatalogFilters();
  }
  if (target.matches("[data-course-filters] input, [data-course-filters] select")) applyCourseCatalogFilters();
  if (target.matches('form[data-form="mock-screen"] input[type="search"], form[data-form="mock-screen"] select')) {
    applySpecRecordFilters(target.form);
  }
});

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-course-filters] select")) applyCourseCatalogFilters();
  if (event.target.matches('form[data-form="mock-screen"] select')) applySpecRecordFilters(event.target.form);
  if (event.target.matches('.mock-field input[type="file"]')) {
    const label = event.target.closest(".mock-field");
    const hint = label?.querySelector(".field-hint");
    if (hint) hint.textContent = event.target.files?.[0]?.name ?? "No file selected. Files are not uploaded.";
  }
});

window.addEventListener("hashchange", render);
render();
