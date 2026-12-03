localStorage.removeItem("edupilotApiToken");
const persistentStateKeys = new Set([
  "edupilotHomeschool",
  "edupilotHomeOperations",
  "edupilotAcademyActions",
  "edupilotAcademyWorkflow",
  "edupilotLiveLearning",
  "edupilotParentDemo",
  "edupilotAdvancedFeatures",
  "edupilotLearningDemo",
  "edupilotAssessmentDemo",
]);
let isHydratingPersistentState = false;
let persistentStateWrites = new Map();
let persistentStateHydration = Promise.resolve();
let studentRewardSnapshot = null;
let adminGamificationPolicy = null;
const edupilotApi = {
  async request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(path, { ...options, credentials: "same-origin", headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "The local server request failed.");
      error.status = response.status;
      error.code = data.code;
      error.planCode = data.planCode;
      throw error;
    }
    return data;
  },
  setSession(user) {
    const previousUserId = currentApiUserId();
    const nextUserId = user?.id == null ? null : String(user.id);
    if ((previousUserId == null ? null : String(previousUserId)) !== nextUserId) {
      publicSiteAdminState = {
        pages: {},
        inquiries: [],
        loadedAt: 0,
        loading: false,
        error: "",
        editorRoute: "public-about",
      };
    }
    if (joinedLiveClassId && String(previousUserId) !== String(user?.id ?? "")) {
      void leaveLiveClassRoom();
    }
    if (user) {
      if (String(previousUserId) !== String(user.id)) clearPersistentClientState();
      localStorage.setItem("edupilotApiUser", JSON.stringify(user));
    }
    else {
      localStorage.removeItem("edupilotApiUser");
      clearPersistentClientState();
    }
    if (realtimeSocket) {
      realtimeSocket.close();
      realtimeSocket = null;
      realtimeSocketAuthenticated = false;
    }
    connectRealtime();
  },
};

function currentApiUserId() {
  return currentApiUser()?.id ?? null;
}

function currentApiUser() {
  try {
    return JSON.parse(localStorage.getItem("edupilotApiUser") ?? "null");
  } catch (error) {
    console.error("Unable to read the signed-in account.", error);
    return null;
  }
}

async function refreshAccountProfile(user) {
  const { profile } = await edupilotApi.request("/api/auth/profile");
  const updatedUser = { ...user, profile };
  edupilotApi.setSession(updatedUser);
  return updatedUser;
}

function clearPersistentClientState() {
  isHydratingPersistentState = true;
  for (const key of persistentStateKeys) sessionStorage.removeItem(key);
  isHydratingPersistentState = false;
  persistentStateWrites = new Map();
  studentRewardSnapshot = null;
  adminGamificationPolicy = null;
}

function hydratePersistentState() {
  const hydration = persistentStateHydration.catch(() => false).then(async () => {
    const expectedUserId = currentApiUserId();
    if (!expectedUserId) return false;
    const savedState = await edupilotApi.request("/api/state", {
      headers: { "X-EduPilot-Account-ID": String(expectedUserId) },
    });
    if (currentApiUserId() !== expectedUserId) return false;
    let changed = false;
    isHydratingPersistentState = true;
    try {
      for (const key of persistentStateKeys) {
        if (persistentStateWrites.has(key)) continue;
        const storedValue = Object.prototype.hasOwnProperty.call(savedState, key)
          ? JSON.stringify(savedState[key])
          : null;
        if (storedValue === null) {
          if (sessionStorage.getItem(key) !== null) {
            sessionStorage.removeItem(key);
            changed = true;
          }
        } else if (sessionStorage.getItem(key) !== storedValue) {
          sessionStorage.setItem(key, storedValue);
          changed = true;
        }
      }
    } finally {
      isHydratingPersistentState = false;
    }
    const account = currentApiUser();
    const accountHeaders = { "X-EduPilot-Account-ID": String(expectedUserId) };
    if (account?.role === "student") {
      studentRewardSnapshot = await edupilotApi.request("/api/student-rewards", { headers: accountHeaders });
      if (currentApiUserId() !== expectedUserId) return false;
      changed = true;
    } else {
      studentRewardSnapshot = null;
    }
    if (account?.role === "admin") {
      adminGamificationPolicy = await edupilotApi.request("/api/student-rewards/policy", { headers: accountHeaders });
      if (currentApiUserId() !== expectedUserId) return false;
      changed = true;
    } else {
      adminGamificationPolicy = null;
    }
    return changed;
  });
  persistentStateHydration = hydration;
  return hydration;
}

function writePersistentSessionState(key, serializedValue) {
  sessionStorage.setItem(key, serializedValue);
  const userId = currentApiUserId();
  if (!persistentStateKeys.has(key) || isHydratingPersistentState || !userId) return Promise.resolve();

  let value;
  try {
    value = JSON.parse(serializedValue);
  } catch (error) {
    console.error(`Unable to serialize account state "${key}".`, error);
    showDemoToast("This change could not be saved to your account.");
    return;
  }

  const previousWrite = persistentStateWrites.get(key) ?? Promise.resolve();
  const write = previousWrite.catch(() => {}).then(async () => {
    if (currentApiUserId() !== userId) return;
    await edupilotApi.request(`/api/state/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "X-EduPilot-Account-ID": String(userId) },
      body: JSON.stringify(value),
    });
  });
  persistentStateWrites.set(key, write);
  write.then(
    () => {
      if (persistentStateWrites.get(key) === write) persistentStateWrites.delete(key);
      if (currentApiUserId() === userId) showDemoToast("Changes saved to your account.");
    },
    (error) => {
      if (persistentStateWrites.get(key) === write) persistentStateWrites.delete(key);
      console.error(`Unable to save account state "${key}".`, error);
      if (currentApiUserId() === userId) showDemoToast(`Account sync failed: ${error.message}`);
    },
  );
  return write;
}

let localExamTimer = null;
let liveClassesCache = [];
let activeLiveClassId = sessionStorage.getItem("edupilotActiveLiveClassId") || "";
let joinedLiveClassId = "";
let liveJoinConfirmed = false;
let liveAttendanceCache = [];
let localMediaStream = null;
let liveResourcesLoadedForClass = "";
let liveHeartbeatTimer = null;
let screenMediaStream = null;
let liveIceServers = [];
let livePeerConnections = new Map();
let pendingLiveIceCandidates = new Map();
let liveRemoteMediaStreams = new Map();
let liveClassRecording = null;
let pendingLiveRecordingAudioContext = null;
let liveRecordingsCache = [];
let liveClassResources = { notes: "", document: "", paint: { strokes: [] }, whiteboard: { strokes: [] } };
let liveResourceSaveTimers = new Map();
let liveClassParticipants = new Map();

let realtimeSocket = null;
let realtimeSocketAuthenticated = false;
let realtimeReconnectTimer = null;
let schoolworkReportRows = [];
function connectRealtime() {
  const hasSession = Boolean(localStorage.getItem("edupilotApiUser"));
  if (realtimeSocket && !hasSession) {
    realtimeSocket.close();
    realtimeSocket = null;
    realtimeSocketAuthenticated = false;
  }
  if (!hasSession || location.protocol === "file:" || !("WebSocket" in window)
    || realtimeSocket?.readyState === WebSocket.CONNECTING
    || realtimeSocket?.readyState === WebSocket.OPEN) return;
  try {
    const realtimeProtocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${realtimeProtocol}//${location.host}/ws`);
    realtimeSocket = socket;
    realtimeSocketAuthenticated = false;
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(event.data);
        const learningRoute = window.location.hash.slice(1);
        if (message.type === "connected") {
          if (realtimeSocket === socket) {
            realtimeSocketAuthenticated = true;
            if (joinedLiveClassId) socket.send(JSON.stringify({ type: "live-class-join", classId: joinedLiveClassId }));
          }
          return;
        }
        if (message.type === "live-class-list-updated") {
          void refreshLiveClasses().then(() => {
            const route = window.location.hash.slice(1);
            if (["live-classes", "class-details", "recordings"].includes(route)) render();
            if (route === "tutor-scheduling") void renderAcademyOperationsPage(route);
          }).catch((error) => {
            console.error("Unable to refresh the live class calendar.", error);
            showDemoToast(`Class list update failed: ${error.message}`);
          });
          return;
        }
        if (message.type === "schoolwork-updated") {
          const route = window.location.hash.slice(1);
          if (["assignments-hub", "exams-reports"].includes(route)) void renderSchoolworkPage(route);
          if (route === "family-insights" && currentApiUser()?.role === "parent") void renderFamilyInsightsService();
          if (["rubric-workspace", "tutor-dashboard", "academy-overview"].includes(route)) void renderAcademyOperationsPage(route);
          return;
        }
        if (message.type === "family-planner-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "family-insights") {
          void renderFamilyInsightsService();
          return;
        }
        if (message.type === "academy-operations-updated") {
          const route = window.location.hash.slice(1);
          if (academyOperationalRoutes.has(route)) void renderAcademyOperationsPage(route);
          return;
        }
        if (message.type === "home-family-record-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)) {
          const route = window.location.hash.slice(1);
          if (familyCollaborationRoutes[route]) void renderFamilyCollaborationPage(route);
          if (route === "family-insights" && currentApiUser()?.role === "parent") void renderFamilyInsightsService();
          return;
        }
        if (message.type === "learning-experience-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && learningRoute === "learning-experience-hub") {
          void renderLearningExperienceService();
          return;
        }
        if (message.type === "learning-tenant-attempt-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)) {
          if (learningRoute === "assessment-intelligence") void renderAssessmentIntelligenceService();
          if (learningRoute === "family-insights" && currentApiUser()?.role === "parent") void renderFamilyInsightsService();
          return;
        }
        if (["learning-attempt-updated", "learning-result-review-updated", "learning-review-queue-updated"].includes(message.type)
            && learningRoute === "assessment-intelligence"
            && (Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
              || Number(message.userId) === Number(currentApiUserId()))) {
          void renderAssessmentIntelligenceService();
          return;
        }
        if (message.type === "learning-review-queue-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && learningRoute === "family-insights"
            && currentApiUser()?.role === "parent") {
          void renderFamilyInsightsService();
          return;
        }
        if (message.type.startsWith("live-class-")) {
          void handleLiveRealtimeMessage(message).catch((error) => {
            console.error("Live classroom update failed.", error);
            showDemoToast(`Classroom update failed: ${error.message}`);
          });
          return;
        }
        if (message.type === "state-updated" && message.userId === currentApiUserId()
          && persistentStateKeys.has(message.key)) {
          if (persistentStateWrites.has(message.key)) return;
          void hydratePersistentState().then((changed) => {
            if (changed) {
              const route = window.location.hash.slice(1);
              if (!publicPageData[route]) render();
              showDemoToast("Workspace updated from another session.");
            }
          }).catch((error) => {
            console.error("Unable to refresh account state after a live update.", error);
            showDemoToast(`Live update failed: ${error.message}`);
          });
          return;
        }
        if (message.type === "educator-application-decision"
            && Number(message.userId) === Number(currentApiUserId())) {
          const user = currentApiUser();
          edupilotApi.setSession({
            ...user,
            educator_approval_status: message.status,
            educator_application_status: message.status,
            educator_review_note: message.reviewNote || null,
          });
          showDemoToast(message.message || "Your educator profile status changed.");
          if (message.status === "approved") {
            sessionStorage.setItem("edupilotRole", user.role);
            window.location.hash = "tutor-dashboard";
          } else {
            window.location.hash = "educator-pending";
          }
          render();
          return;
        }
        if (message.type === "educator-profile-submitted"
            && Number(message.userId) === Number(currentApiUserId())) {
          const user = currentApiUser();
          edupilotApi.setSession({
            ...user,
            educator_approval_status: message.status,
            educator_application_status: message.status,
          });
          window.location.hash = "educator-pending";
          render();
          return;
        }
        if (message.type === "family-account-decision"
            && Number(message.userId) === Number(currentApiUserId())) {
          const user = currentApiUser();
          edupilotApi.setSession({
            ...user,
            account_approval_status: message.status,
            family_application_status: message.status,
            family_review_note: message.reviewNote || null,
          });
          showDemoToast(message.status === "approved"
            ? "Your account has been approved."
            : `Your account was not approved.${message.reviewNote ? ` ${message.reviewNote}` : ""}`);
          window.location.hash = message.status === "approved"
            ? user.role === "student" ? "dashboard" : "parent-dashboard"
            : "family-onboarding";
          render();
          return;
        }
        if (message.type === "family-account-submitted"
            && Number(message.userId) === Number(currentApiUserId())) {
          edupilotApi.setSession({
            ...currentApiUser(),
            account_approval_status: message.status,
            family_application_status: message.status,
          });
          window.location.hash = "family-onboarding";
          render();
          return;
        }
        if (message.type === "student-rewards-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && currentApiUser()?.role === "student") {
          void refreshStudentRewardState().then(() => {
            if (["dashboard", "rewards", "challenges", "leaderboard"].includes(learningRoute)) render();
          }).catch((error) => {
            console.error("Unable to refresh live reward data.", error);
            showDemoToast(`Reward refresh failed: ${error.message}`);
          });
          return;
        }
        if (message.type === "student-leaderboard-updated") {
          if (currentApiUser()?.role === "student"
              && ["dashboard", "leaderboard"].includes(learningRoute)) {
            void refreshStudentRewardState().then(() => {
              if (["dashboard", "leaderboard"].includes(window.location.hash.slice(1))) render();
            }).catch((error) => {
              console.error("Unable to refresh live leaderboard data.", error);
              showDemoToast(`Leaderboard refresh failed: ${error.message}`);
            });
          }
          if (currentApiUser()?.role === "parent" && learningRoute === "parent-monitoring") {
            void loadFamilyPlannerPage("parent-monitoring", true);
          }
          return;
        }
        if (message.type === "content-intake-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["content-ingestion", "content-approval"].includes(learningRoute)) {
          void renderContentIntakePage(learningRoute);
          return;
        }
        if (["learning-progress-updated", "learning-attempt-updated"].includes(message.type)
          && Number(message.userId) === Number(currentApiUserId())) {
          if (learningServiceRoutes.has(learningRoute)) render();
          return;
        }
        if (message.type === "learning-study-plan-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "study-plan") {
          render();
          return;
        }
        if (message.type === "learning-course-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["courses", "course-detail", "assessments"].includes(learningRoute)) {
          render();
          return;
        }
        if (message.type === "learning-result-review-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["marking-queue", "result-review"].includes(learningRoute)) {
          render();
          return;
        }
        if (message.type === "learning-review-queue-updated"
            && ["marking-queue", "rubric-workspace", "tutor-dashboard"].includes(learningRoute)) {
          if (learningRoute === "marking-queue") render();
          else void renderAcademyOperationsPage(learningRoute);
          return;
        }
        if (["notification", "notification-read"].includes(message.type)
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "notifications") {
          void renderAccountServicePage("notifications");
          return;
        }
        if (["support-request-created", "support-request-updated"].includes(message.type)
            && learningRoute === "support") {
          void renderAccountServicePage("support");
          return;
        }
        if (message.type === "family-link-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "family-setup") {
          void renderAccountServicePage("family-setup");
          return;
        }
        if (["educator-application-created", "family-account-application-created"].includes(message.type)
            && learningRoute === "educator-applications") {
          void renderEducatorApplicationsPage();
          return;
        }
        if (["notification", "invoice-created", "invoice-updated", "refund-updated", "tutor-message", "evidence-updated"].includes(message.type)) {
          showDemoToast(message.type.replaceAll("-", " ").replace(/^\w/, (char) => char.toUpperCase()));
        }
      } catch {}
    });
    socket.addEventListener("close", () => {
      if (realtimeSocket === socket) {
        realtimeSocket = null;
        realtimeSocketAuthenticated = false;
        if (localStorage.getItem("edupilotApiUser") && !realtimeReconnectTimer) {
          realtimeReconnectTimer = window.setTimeout(() => {
            realtimeReconnectTimer = null;
            connectRealtime();
          }, 1500);
        }
      }
    });
  } catch {}
}
connectRealtime();

function workspaceForRole(role) {
  return {
    student: "Student learning",
    parent: "Parent portal",
    teacher: "Tutor portal",
    tutor: "Tutor portal",
    admin: "Academy operations",
    content: "Content operations",
    finance: "Finance operations",
    system: "System operations",
  }[role] ?? "Student learning";
}

async function initializeApp() {
  const cachedUserId = currentApiUserId();
  if (!cachedUserId) {
    clearPersistentClientState();
    render();
    return;
  }
  try {
    const { user } = await edupilotApi.request("/api/auth/me");
    const account = await refreshAccountProfile(user);
    sessionStorage.setItem("edupilotRole", account.role);
    const workspace = workspaceForRole(account.role);
    sessionStorage.setItem("edupilotWorkspace", workspace);
    lastWorkspaceArea = workspace;
    if (!isRestrictedEducator(account) && !isRestrictedFamilyAccount(account)) {
      await hydratePersistentState();
      try {
        await refreshLiveClasses();
      } catch (error) {
        console.error("Unable to load scheduled live classes.", error);
        showDemoToast(`Live classes could not load: ${error.message}`);
      }
      if (window.location.hash.slice(1) === "recordings" && activeLiveClassId) {
        try {
          await Promise.all([refreshLiveAttendance(), refreshLiveRecordings()]);
        } catch (error) {
          console.error("Unable to load class records.", error);
          showDemoToast(`Class records could not load: ${error.message}`);
        }
      }
    }
    render();
    if (account.role === "parent" && window.location.hash.slice(1) === "classroom" && activeLiveClassId) {
      void loadParentLiveResources(activeLiveClassId).then(() => {
        if (window.location.hash.slice(1) === "classroom") {
          render();
          updateLiveDocumentPreview();
          drawSavedLiveStrokes("whiteboard");
        }
      }).catch((error) => {
        console.error("Unable to load shared class materials.", error);
        showDemoToast(`Shared class materials could not load: ${error.message}`);
      });
    }
  } catch (error) {
    console.error("Unable to initialize the signed-in workspace.", error);
    if (error.status === 401) {
      edupilotApi.setSession(null);
      sessionStorage.removeItem("edupilotRole");
      sessionStorage.removeItem("edupilotWorkspace");
      window.location.hash = "splash";
      render();
      return;
    }
    const app = document.querySelector("#app");
    app.innerHTML = `<section class="panel"><h1>Workspace could not load</h1><p>${escapeHtml(error.message)}</p><button class="button button-primary" type="button" data-action="reload-workspace">Try again</button></section>`;
  }
}

function isRestrictedEducator(user = currentApiUser()) {
  return ["teacher", "tutor"].includes(user?.primary_role || user?.role)
    && user?.educator_approval_status !== "approved";
}

function isRestrictedFamilyAccount(user = currentApiUser()) {
  return ["parent", "student"].includes(user?.primary_role || user?.role)
    && user?.account_approval_status !== "approved";
}

window.addEventListener("storage", (event) => {
  if (event.key !== "edupilotApiUser") return;
  if (!event.newValue) {
    edupilotApi.setSession(null);
    sessionStorage.removeItem("edupilotRole");
    sessionStorage.removeItem("edupilotWorkspace");
    window.location.hash = "splash";
    render();
    return;
  }
  try {
    const user = JSON.parse(event.newValue);
    liveClassesCache = [];
    liveAttendanceCache = [];
    liveRecordingsCache = [];
    activeLiveClassId = "";
    liveResourcesLoadedForClass = "";
    edupilotApi.setSession(user);
    sessionStorage.setItem("edupilotRole", user.role);
    const workspace = workspaceForRole(user.role);
    sessionStorage.setItem("edupilotWorkspace", workspace);
    lastWorkspaceArea = workspace;
    void hydratePersistentState().then(async () => {
      if (!isRestrictedEducator(user) && !isRestrictedFamilyAccount(user)) {
        await refreshLiveClasses();
        if (window.location.hash.slice(1) === "recordings" && activeLiveClassId) {
          await Promise.all([refreshLiveAttendance(), refreshLiveRecordings()]);
        }
      }
      render();
    }).catch((error) => {
      console.error("Unable to load account state after an account switch.", error);
      showDemoToast(`Account sync failed: ${error.message}`);
    });
  } catch (error) {
    console.error("Unable to restore the account after a sign-in change.", error);
    edupilotApi.setSession(null);
    window.location.hash = "splash";
    render();
  }
});

const navigation = [
  { label: "Overview", icon: "grid", route: "dashboard" },
  { label: "Course catalog", icon: "book", route: "courses" },
  { label: "My courses", icon: "book", route: "learner-catalog" },
  { label: "AI tutor", icon: "sparkles", route: "tutor" },
  { label: "Study plan", icon: "calendar", route: "study-plan" },
  { label: "Assessments", icon: "clipboard", route: "assessments" },
  { label: "Live classes", icon: "video", route: "live-classes" },
  { label: "Progress", icon: "chart", route: "progress" },
  { label: "Learning profile", icon: "chart", route: "adaptive-profile" },
  { label: "Learning intelligence", icon: "chart", route: "learning-intelligence" },
  { label: "Recommendations", icon: "sparkles", route: "recommendation-center" },
  { label: "Learning library", icon: "book", route: "learning-experience-hub" },
  { label: "AI assistant", icon: "sparkles", route: "ai-assistant-lab" },
  { label: "Tutor agents", icon: "sparkles", route: "tutor-agent-hub" },
  { label: "Assessment engine", icon: "clipboard", route: "assessment-intelligence" },
  { label: "Project studio", icon: "book", route: "experiential-studio" },
  { label: "Learning systems", icon: "grid", route: "learning-systems" },
  { label: "Advanced analytics", icon: "chart", route: "analytics-studio" },
  { label: "Family insights", icon: "users", route: "family-insights" },
  { label: "Rewards & competitions", icon: "sparkles", route: "competition-center" },
  { label: "Challenges", icon: "clipboard", route: "challenges" },
  { label: "Rewards", icon: "sparkles", route: "rewards" },
  { label: "Leaderboard", icon: "chart", route: "leaderboard" },
  { label: "Support", icon: "help", route: "support" },
];

const workspaceScreenAreas = {
  "Student learning": ["Student learning", "Assessment", "Live learning", "Shared communication", "Identity"],
  "Parent portal": ["Parent portal", "Live learning", "Shared communication", "Identity"],
  "Home School learner": [],
  "Tutor portal": ["Tutor portal", "Live learning", "Shared communication", "Identity"],
  "Content operations": ["Content operations", "Shared communication", "Identity", "Academy operations"],
  "Academy operations": ["Academy operations", "System operations", "Shared communication", "Identity"],
  "Finance operations": ["Finance operations", "Shared communication", "Identity"],
  "System operations": ["System operations", "Academy operations", "Shared communication", "Identity"],
};

const workspaceExtraRoutes = {
  "Student learning": ["assignments-hub", "exams-reports", "family-rewards", "development-library", "ai-learning-center", "learning-intelligence", "recommendation-center", "tutor-agent-hub", "assessment-intelligence", "experiential-studio", "learning-systems", "analytics-studio", "family-insights", "competition-center"],
  "Parent portal": ["courses", "course-detail", "results", "progress", "checkout", "family-planner", "family-records", "academic-year", "learning-materials", "timetable-attendance", "assignments-hub", "exams-reports", "parent-monitoring", "family-rewards", "development-library", "tutor-management", "ai-learning-center", "learning-intelligence", "recommendation-center", "family-insights", "learning-systems", "analytics-studio", "competition-center"],
  "Tutor portal": ["educator-studio", "assessment-studio", "family-records", "academic-year", "learning-materials", "timetable-attendance", "assignments-hub", "exams-reports", "tutor-management", "learning-intelligence", "recommendation-center", "tutor-agent-hub", "assessment-intelligence", "experiential-studio", "analytics-studio"],
  "Content operations": ["assessment-blueprint", "academic-studio", "assessment-studio", "academic-year", "learning-materials", "assignments-hub", "exams-reports", "tutor-management", "assessment-intelligence"],
  "Academy operations": ["content-ingestion", "academic-studio", "assessment-studio", "gamification-admin", "analytics-overview", "academic-year", "assignments-hub", "exams-reports", "tutor-management", "assessment-intelligence", "competition-center", "analytics-studio"],
  "Finance operations": ["invoices"],
  "System operations": ["platform-controls", "interoperability-hub", "analytics-overview", "school-admin-settings", "platform-architecture", "development-roadmap", "analytics-studio", "competition-center"],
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
  ["A23", "Live learning", "Live class calendar", "live-classes", "Student, parent, teacher and tutor"],
  ["A24", "Live learning", "Class details and device check", "class-details", "Student, parent, teacher and tutor"],
  ["A25", "Live learning", "Live classroom", "classroom", "Student, parent, and assigned teacher or tutor"],
  ["A26", "Live learning", "Attendance and recordings", "recordings", "Student, parent, teacher and tutor"],
  ["A27", "Parent portal", "Parent dashboard", "parent-dashboard", "Parent"],
  ["A28", "Parent portal", "Child progress report", "parent-report", "Parent"],
  ["A29", "Parent portal", "Plans and subscription", "plan-subscription", "Parent"],
  ["A30", "Parent portal", "Checkout and payment status", "checkout", "Parent"],
  ["A31", "Parent portal", "Invoices and payment detail", "invoices", "Parent and finance admin"],
  ["A32", "Shared communication", "Notifications", "notifications", "Student, parent, teacher, tutor and admin"],
  ["A33", "Shared communication", "Academic support and escalation", "support", "Student, parent, teacher, tutor and admin"],
  ["A34", "Tutor portal", "Teacher and tutor dashboard", "tutor-dashboard", "Teacher and Tutor"],
  ["A35", "Tutor portal", "Assigned roster and learner detail", "tutor-roster", "Teacher and Tutor"],
  ["A36", "Tutor portal", "Class preparation and scheduling", "tutor-scheduling", "Teacher and Tutor"],
  ["A37", "Tutor portal", "Marking review queue", "marking-queue", "Teacher, tutor and assigned assessor"],
  ["A38", "Tutor portal", "Rubric marking workspace", "rubric-workspace", "Teacher, tutor and assigned assessor"],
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
  ["A54", "Content operations", "Academic course authoring", "academic-studio", "Subject expert and academy admin"],
  ["A55", "Assessment", "Assessment design studio", "assessment-studio", "Teacher, tutor, academy admin and subject expert"],
  ["A56", "Student learning", "Adaptive learning profile", "adaptive-profile", "Student"],
  ["A57", "Student learning", "AI learning assistant", "ai-assistant-lab", "Student"],
  ["A58", "Student learning", "Learning library and experiences", "learning-experience-hub", "Student"],
  ["A59", "Parent portal", "Family planning and wellbeing", "family-planner", "Parent"],
  ["A60", "Tutor portal", "Educator teaching studio", "educator-studio", "Teacher and Tutor"],
  ["A61", "Academy operations", "Gamification controls", "gamification-admin", "Academy admin"],
  ["A62", "Academy operations", "Learning analytics preview", "analytics-overview", "Academy admin and Finance admin"],
  ["A63", "System operations", "Platform governance controls", "platform-controls", "System admin"],
  ["A64", "System operations", "Interoperability workspace", "interoperability-hub", "System admin and Academy admin"],
  ["A65", "Parent portal", "Family and learner records", "family-records", "Parent"],
  ["A66", "Parent portal", "Curriculum and academic year", "academic-year", "Parent and Academy admin"],
  ["A67", "Student learning", "Lessons and learning materials", "learning-materials", "Student"],
  ["A68", "Parent portal", "Timetable and attendance", "timetable-attendance", "Parent"],
  ["A69", "Tutor portal", "Assignments and homework", "assignments-hub", "Teacher and Tutor"],
  ["A70", "Assessment", "Examinations and report cards", "exams-reports", "Student, parent, teacher and tutor"],
  ["A71", "Parent portal", "Parent monitoring dashboard", "parent-monitoring", "Parent"],
  ["A72", "Parent portal", "Family rewards and milestones", "family-rewards", "Parent"],
  ["A73", "Student learning", "Digital library and child development", "development-library", "Student"],
  ["A74", "Tutor portal", "Tutor profiles and management", "tutor-management", "Teacher, tutor and academy admin"],
  ["A75", "Student learning", "AI learning assistant", "ai-learning-center", "Student"],
  ["A76", "System operations", "Homeschool administration and recovery", "school-admin-settings", "System admin"],
  ["A77", "System operations", "Platform architecture blueprint", "platform-architecture", "System admin and technical stakeholders"],
  ["A78", "System operations", "Feature development roadmap", "development-roadmap", "Product and engineering teams"],
  ["A79", "Student learning", "Learning intelligence engine", "learning-intelligence", "Student, parent, teacher and tutor"],
  ["A80", "Student learning", "Recommendation decision center", "recommendation-center", "Student, parent, teacher and tutor"],
  ["A81", "Student learning", "Rewards and competition center", "competition-center", "Student, parent and academy admin"],
  ["A82", "Assessment", "Assessment intelligence engine", "assessment-intelligence", "Student, teacher, tutor and subject expert"],
  ["A83", "Student learning", "Specialized tutor agent hub", "tutor-agent-hub", "Student, parent, teacher and tutor"],
  ["A84", "Parent portal", "Family learning insights", "family-insights", "Parent"],
  ["A85", "Student learning", "Experiential project studio", "experiential-studio", "Student, parent, teacher and tutor"],
  ["A86", "Student learning", "Advanced learning analytics", "analytics-studio", "Student, parent, teacher, tutor and admin"],
  ["A87", "Student learning", "Digital twin and learning passport", "learning-systems", "Student, parent, teacher and tutor"],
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
  writePersistentSessionState("edupilotHomeschool", JSON.stringify(state));
}

const homeOperationsDefaults = {
  activeProfileId: "learner-ayaan",
  profiles: [
    { id: "learner-ayaan", name: "Ayaan Siddiqui", ageBand: "11–14", grade: "Grade 9", curriculum: "Sindh Board", guardianName: "Demo parent", relationship: "Parent / guardian · sample", emergencyName: "Demo emergency contact", emergencyPhone: "Not a real number", preferences: "Step by step", document: "No document added", permissions: { tutor: true, reports: true } },
    { id: "learner-mina", name: "Mina Siddiqui", ageBand: "8–10", grade: "Grade 5", curriculum: "Custom sample pathway", guardianName: "Demo parent", relationship: "Parent / guardian · sample", emergencyName: "Demo emergency contact", emergencyPhone: "Not a real number", preferences: "Read and practise", document: "No document added", permissions: { tutor: false, reports: true } },
  ],
  academicPlans: {},
  materials: [],
  calendar: [],
  assignments: [],
  exams: [],
  performanceBaselines: [],
  goals: [],
  expenses: [],
  tutors: [
    { id: "tutor-sara", name: "Sara Khan", qualifications: "MSc Mathematics · sample", subjects: "Mathematics", availability: "Monday and Wednesday · sample", performance: "No verified performance data", paymentNote: "No payment configured" },
    { id: "tutor-ahmed", name: "Ahmed Raza", qualifications: "BEd Science · sample", subjects: "General Science", availability: "Tuesday and Thursday · sample", performance: "No verified performance data", paymentNote: "No payment configured" },
  ],
  tutorAssignments: [
    { id: "allocation-sara-ayaan", tutorId: "tutor-sara", profileId: "learner-ayaan", subject: "Mathematics", status: "Assigned · demo" },
  ],
  tutorMessages: [],
  tutorPayments: [],
  rewardRequests: [],
  parentSettings: { notifications: "In-app preview", assignmentAlerts: true, attendanceAlerts: true, leaderboardOptIn: false },
  resources: [
    { id: "resource-algebra", title: "Linear equations · practice sheet", format: "Worksheet", subject: "Mathematics", grade: "Grade 9", access: "Preview only · no file download", bookmarked: false },
    { id: "resource-reading", title: "Short reading and reflection", format: "Reading", subject: "English", grade: "Grade 5+", access: "Sample library item", bookmarked: false },
    { id: "resource-lab", title: "Observe and record a plant", format: "Science experiment", subject: "Science", grade: "All demo grades", access: "Adult supervision required", bookmarked: false },
  ],
  development: [],
  aiPreviews: [],
  userRoles: [
    { id: "user-parent", name: "Demo parent", role: "Parent", scope: "Linked sample profiles only" },
    { id: "user-teacher", name: "Demo tutor", role: "Tutor", scope: "Assigned sample learner only" },
  ],
  roleEntries: [],
  adminSettings: {},
  recoveryEvents: [],
  auditEvents: [],
  scheduleApprovals: {},
  settings: {
    academicYear: "2026–27 · sample",
    notifications: "In-app preview",
    privacy: "Family-only demo",
    retention: "Session only",
    backup: "Not created",
  },
  audit: [],
};

function readHomeOperationsState() {
  const defaults = JSON.parse(JSON.stringify(homeOperationsDefaults));
  try {
    const saved = JSON.parse(sessionStorage.getItem("edupilotHomeOperations") ?? "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaults;
    return {
      ...defaults,
      ...saved,
      profiles: Array.isArray(saved.profiles) ? saved.profiles : defaults.profiles,
      parentSettings: { ...defaults.parentSettings, ...(saved.parentSettings ?? {}) },
      academicPlans: saved.academicPlans && typeof saved.academicPlans === "object" ? saved.academicPlans : defaults.academicPlans,
      materials: Array.isArray(saved.materials) ? saved.materials : defaults.materials,
      calendar: Array.isArray(saved.calendar) ? saved.calendar : defaults.calendar,
      assignments: Array.isArray(saved.assignments) ? saved.assignments : defaults.assignments,
      exams: Array.isArray(saved.exams) ? saved.exams : defaults.exams,
      performanceBaselines: Array.isArray(saved.performanceBaselines) ? saved.performanceBaselines : defaults.performanceBaselines,
      goals: Array.isArray(saved.goals) ? saved.goals : defaults.goals,
      expenses: Array.isArray(saved.expenses) ? saved.expenses : defaults.expenses,
      tutors: Array.isArray(saved.tutors) ? saved.tutors : defaults.tutors,
      tutorAssignments: Array.isArray(saved.tutorAssignments) ? saved.tutorAssignments : defaults.tutorAssignments,
      tutorMessages: Array.isArray(saved.tutorMessages) ? saved.tutorMessages : defaults.tutorMessages,
      tutorPayments: Array.isArray(saved.tutorPayments) ? saved.tutorPayments : defaults.tutorPayments,
      rewardRequests: Array.isArray(saved.rewardRequests) ? saved.rewardRequests : defaults.rewardRequests,
      resources: Array.isArray(saved.resources) ? saved.resources : defaults.resources,
      development: Array.isArray(saved.development) ? saved.development : defaults.development,
      aiPreviews: Array.isArray(saved.aiPreviews) ? saved.aiPreviews : defaults.aiPreviews,
      userRoles: Array.isArray(saved.userRoles) ? saved.userRoles : defaults.userRoles,
      roleEntries: Array.isArray(saved.roleEntries) ? saved.roleEntries : defaults.roleEntries,
      adminSettings: saved.adminSettings && typeof saved.adminSettings === "object" ? saved.adminSettings : defaults.adminSettings,
      recoveryEvents: Array.isArray(saved.recoveryEvents) ? saved.recoveryEvents : defaults.recoveryEvents,
      auditEvents: Array.isArray(saved.auditEvents) ? saved.auditEvents : defaults.auditEvents,
      scheduleApprovals: saved.scheduleApprovals && typeof saved.scheduleApprovals === "object" ? saved.scheduleApprovals : defaults.scheduleApprovals,
      parentSettings: { ...defaults.parentSettings, ...(saved.parentSettings ?? {}) },
      settings: { ...defaults.settings, ...(saved.settings ?? {}) },
      audit: Array.isArray(saved.audit) ? saved.audit : defaults.audit,
    };
  } catch (error) {
    console.error("Unable to read homeschool operations demo state.", error);
    return defaults;
  }
}

function writeHomeOperationsState(state) {
  return writePersistentSessionState("edupilotHomeOperations", JSON.stringify(state));
}

function homeOperationsId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function homeOperationsProfile(state, profileId = state.activeProfileId) {
  return state.profiles.find((profile) => profile.id === profileId) ?? state.profiles[0] ?? null;
}

function homeOperationsAudit(state, action, summary, values = {}) {
  state.audit.unshift({
    id: homeOperationsId("event"),
    action,
    summary,
    actor: sessionStorage.getItem("edupilotRole") ?? "demo",
    savedAt: new Date().toISOString(),
    values,
  });
  state.audit = state.audit.slice(0, 100);
}

function homeOperationsFormValues(form) {
  return Object.fromEntries([...new FormData(form).entries()].map(([key, value]) => [
    key,
    typeof File !== "undefined" && value instanceof File
      ? value.name ? `${value.name} · ${value.size} bytes · metadata only` : ""
      : value,
  ]));
}

function renderHomeOperationsRecord(title, detail, status, action = "") {
  return `<div class="spec-record"><span class="spec-record-mark">${icon(status.toLowerCase().includes("complete") || status.toLowerCase().includes("approved") ? "check" : "file")}</span><span class="spec-record-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></span><span class="status-chip ${demoStatusClass(status)}">${escapeHtml(status)}</span>${action}</div>`;
}

function renderFinanceInvoices(invoices) {
  const canVerify = ["finance", "admin", "system"].includes(currentApiUser()?.role);
  return invoices.map((invoice) => {
    const detail = [
      formatPublicPlanPrice(invoice.amount_paisa, invoice.currency),
      invoice.payment_reference ? `JazzCash ref: ${invoice.payment_reference}` : "No customer transfer reference",
      invoice.manual_reference || "No Finance note",
    ].join(" · ");
    const actions = canVerify && invoice.plan_code && invoice.status === "pending_manual" && invoice.payment_reference
      ? `<div class="spec-record-actions"><button class="secondary-button" type="button" data-action="verify-manual-invoice" data-invoice-id="${escapeHtml(invoice.id)}">Verify transfer and activate</button></div>`
      : "";
    return renderHomeOperationsRecord(invoice.invoice_ref, `${invoice.plan} · ${detail}`, invoice.status, actions);
  }).join("") || '<p class="empty-state">No local invoices found.</p>';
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

function downloadDemoJson(filename, data) {
  const downloadUrl = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" }));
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
  "result-review": "Recheck request sent to assigned educator",
  support: "Support request saved · not sent",
  "assessment-attempt": "Response saved · not graded",
  "live-classes": "Reminder saved (demo)",
  "academic-studio": "Course draft saved · demo",
  "assessment-studio": "Assessment draft saved · demo",
  "adaptive-profile": "Learning preferences saved · demo",
  "ai-assistant-lab": "Assistant preview saved · not sent",
  "learning-experience-hub": "Learning preference saved · demo",
  "family-planner": "Family plan saved · demo",
  "educator-studio": "Teaching material saved · demo",
  "gamification-admin": "Reward settings saved · demo",
  "analytics-overview": "Report configuration saved · demo",
  "platform-controls": "Platform settings saved · demo",
  "interoperability-hub": "Integration plan saved · demo",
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
  "academic-studio": ["curriculum-catalog", "content-ingestion", "content-approval", "assessment-studio", "academy-overview"],
  "assessment-studio": ["question-bank", "assessment-blueprint", "educator-studio", "assessments", "audit-integrations"],
  "adaptive-profile": ["study-plan", "progress", "tutor", "parent-report"],
  "ai-assistant-lab": ["tutor", "source-viewer", "support", "ai-monitoring"],
  "learning-experience-hub": ["lesson", "home-projects", "live-classes", "support"],
  "family-planner": ["home-calendar", "home-ilp", "home-reports", "support"],
  "educator-studio": ["tutor-roster", "tutor-scheduling", "marking-queue", "assessment-studio"],
  "gamification-admin": ["challenges", "rewards", "leaderboard", "parent-report"],
  "analytics-overview": ["progress", "parent-report", "academy-overview", "finance-reconciliation"],
  "platform-controls": ["access-admin", "audit-integrations", "ai-monitoring"],
  "interoperability-hub": ["audit-integrations", "finance-reconciliation", "tutor-scheduling"],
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
  const savedAt = new Date().toISOString();
  const recordId = route === "content-ingestion" ? `content-demo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` : undefined;
  const reviewValues = route === "content-approval"
    ? { ...sharedValues, "content-item-title": readContentDemoRecords().find((record) => record.id === sharedValues["content-item"])?.title ?? sharedValues["content-item"] }
    : sharedValues;
  const contentTitle = route === "content-approval"
    ? reviewValues["content-item-title"]
    : "";
  const sharedSummary = route === "enrollment-admin"
    ? summary
    : route === "content-approval"
      ? [contentTitle, sharedValues["approval-decision"], sharedValues["reviewer-note"]].filter(Boolean).join(" · ")
      : Object.values(sharedValues).filter(Boolean).join(" · ") || summary;
  events.push({ route, status, summary: sharedSummary, values: reviewValues, savedAt, ...(recordId ? { recordId } : {}) });
  writePersistentSessionState("edupilotAcademyWorkflow", JSON.stringify(events.slice(-100)));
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
  writePersistentSessionState("edupilotAcademyActions", JSON.stringify(actions));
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
  writePersistentSessionState("edupilotLiveLearning", JSON.stringify(state));
}

async function refreshLiveClasses() {
  const role = currentApiUser()?.role;
  if (!["student", "parent", "teacher", "tutor", "admin", "system"].includes(role)) {
    liveClassesCache = [];
    liveAttendanceCache = [];
    liveRecordingsCache = [];
    return;
  }
  const result = await edupilotApi.request("/api/live/classes");
  liveClassesCache = result.classes;
  if (activeLiveClassId && !liveClassesCache.some((item) => item.id === activeLiveClassId)) {
    activeLiveClassId = "";
    liveAttendanceCache = [];
    liveRecordingsCache = [];
    sessionStorage.removeItem("edupilotActiveLiveClassId");
  }
}

async function refreshLiveAttendance() {
  if (!activeLiveClassId) {
    liveAttendanceCache = [];
    return;
  }
  const result = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}/attendance`);
  liveAttendanceCache = result.attendance;
}

async function refreshLiveRecordings() {
  if (!activeLiveClassId) {
    liveRecordingsCache = [];
    return;
  }
  const result = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings`);
  liveRecordingsCache = result.recordings;
}

function setActiveLiveClass(classId) {
  if (activeLiveClassId !== classId) {
    liveResourcesLoadedForClass = "";
    liveAttendanceCache = [];
    liveRecordingsCache = [];
  }
  activeLiveClassId = classId;
  sessionStorage.setItem("edupilotActiveLiveClassId", classId);
}

async function saveLiveClassResource(kind, scope, content) {
  if (!activeLiveClassId) return;
  const status = document.querySelector(`[data-live-save-status="${kind}"]`);
  if (status) status.textContent = "Saving…";
  await edupilotApi.request(
    `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/resources/${encodeURIComponent(kind)}`,
    { method: "PUT", body: JSON.stringify({ scope, content }) },
  );
  if (kind === "document" && scope === "shared"
      && realtimeSocket?.readyState === WebSocket.OPEN && joinedLiveClassId === activeLiveClassId) {
    realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: activeLiveClassId, kind, payload: content }));
  }
  if (status) status.textContent = scope === "private" ? "Saved privately." : "Saved and shared with this class.";
}

function scheduleLiveResourceSave(kind, scope, content) {
  liveClassResources[kind] = content;
  window.clearTimeout(liveResourceSaveTimers.get(kind));
  liveResourceSaveTimers.set(kind, window.setTimeout(() => {
    void saveLiveClassResource(kind, scope, content).catch((error) => {
      console.error(`Unable to save classroom ${kind}.`, error);
      const status = document.querySelector(`[data-live-save-status="${kind}"]`);
      if (status) status.textContent = `Save failed: ${error.message}`;
    });
  }, 450));
}

async function loadLiveClassResources(classId) {
  const requests = [
    ["notes", "private"],
    ["document", "shared"],
    ["paint", "private"],
    ["whiteboard", "shared"],
  ];
  const results = await Promise.all(requests.map(async ([kind, scope]) => {
    const result = await edupilotApi.request(
      `/api/live/classes/${encodeURIComponent(classId)}/resources/${kind}?scope=${scope}`,
    );
    return [kind, result.content];
  }));
  if (activeLiveClassId !== classId) return;
  for (const [kind, content] of results) {
    liveClassResources[kind] = content;
    const editor = document.querySelector(`[data-live-resource="${kind}"]`);
    if (editor) editor.value = kind === "notes" || kind === "document" ? String(content.text || "") : "";
    if (kind === "paint" || kind === "whiteboard") drawSavedLiveStrokes(kind);
  }
  liveResourcesLoadedForClass = classId;
  updateLiveDocumentPreview();
}

async function loadParentLiveResources(classId) {
  const [documentResource, whiteboardResource] = await Promise.all([
    edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}/resources/document?scope=shared`),
    edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}/resources/whiteboard?scope=shared`),
  ]);
  if (activeLiveClassId !== classId) return;
  liveClassResources.document = documentResource.content;
  liveClassResources.whiteboard = whiteboardResource.content;
  liveResourcesLoadedForClass = classId;
}

function liveCanvasContext(kind) {
  return document.querySelector(`[data-live-canvas="${kind}"]`)?.getContext("2d") ?? null;
}

function drawLiveStroke(context, stroke) {
  if (!context || !stroke || !Array.isArray(stroke.points) || stroke.points.length < 1) return;
  context.strokeStyle = typeof stroke.color === "string" && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : "#1f5f9f";
  context.lineWidth = Math.max(1, Math.min(20, Number(stroke.width) || 3));
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(Number(stroke.points[0][0]), Number(stroke.points[0][1]));
  for (const point of stroke.points.slice(1)) context.lineTo(Number(point[0]), Number(point[1]));
  context.stroke();
}

function drawSavedLiveStrokes(kind) {
  const canvas = document.querySelector(`[data-live-canvas="${kind}"]`);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const strokes = liveClassResources[kind]?.strokes;
  if (Array.isArray(strokes)) strokes.slice(-1000).forEach((stroke) => drawLiveStroke(context, stroke));
}

function updateLiveDocumentPreview() {
  const preview = document.querySelector("#live-document-preview");
  if (!preview) return;
  const text = document.querySelector('[data-live-resource="document"]')?.value || "";
  preview.innerHTML = escapeHtml(text)
    .replace(/^## (.+)$/gm, "<h3>$1</h3>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/_(.+?)_/g, "<em>$1</em>")
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/(?:<li>.*<\/li>\n?)+/g, (list) => `<ul>${list}</ul>`)
    .replace(/\n/g, "<br>");
}

function applyLiveClassOperation(message) {
  if (message.classId !== activeLiveClassId) return;
  if (message.kind === "document" && typeof message.payload?.text === "string") {
    liveClassResources.document = message.payload;
    const editor = document.querySelector('[data-live-resource="document"]');
    if (editor && document.activeElement !== editor) editor.value = message.payload.text;
    updateLiveDocumentPreview();
    return;
  }
  if (["paint", "whiteboard"].includes(message.kind)) {
    const strokes = liveClassResources[message.kind]?.strokes;
    if (!Array.isArray(strokes)) return;
    if (message.payload?.action === "clear") {
      liveClassResources[message.kind] = { strokes: [] };
      drawSavedLiveStrokes(message.kind);
    } else if (message.payload?.stroke && strokes.length < 1000) {
      strokes.push(message.payload.stroke);
      drawLiveStroke(liveCanvasContext(message.kind), message.payload.stroke);
    }
  }
}

function ensureLivePeerVideo(peer) {
  const grid = document.querySelector("#live-video-grid");
  if (!grid || document.querySelector(`[data-live-peer-video="${Number(peer.id)}"]`)) return;
  const wrapper = document.createElement("div");
  wrapper.className = "live-peer-tile";
  wrapper.dataset.livePeerTile = String(peer.id);
  const video = document.createElement("video");
  video.autoplay = true;
  video.playsInline = true;
  video.dataset.livePeerVideo = String(peer.id);
  const label = document.createElement("span");
  label.textContent = peer.name;
  wrapper.append(video, label);
  grid.append(wrapper);
  liveClassParticipants.set(Number(peer.id), peer.name);
  renderLiveParticipantList();
}

function renderLiveParticipantList() {
  const roster = document.querySelector("#live-participants");
  if (!roster) return;
  const names = [currentApiUser()?.name, ...liveClassParticipants.values()].filter(Boolean);
  roster.textContent = `In this room: ${names.join(", ")}`;
}

function removeLivePeer(peerId) {
  livePeerConnections.get(Number(peerId))?.close();
  livePeerConnections.delete(Number(peerId));
  pendingLiveIceCandidates.delete(Number(peerId));
  liveRemoteMediaStreams.delete(Number(peerId));
  document.querySelector(`[data-live-peer-tile="${Number(peerId)}"]`)?.remove();
  liveClassParticipants.delete(Number(peerId));
  renderLiveParticipantList();
}

function sendLiveSignal(peerId, signalType, payload) {
  if (!joinedLiveClassId || realtimeSocket?.readyState !== WebSocket.OPEN) return;
  realtimeSocket.send(JSON.stringify({
    type: "live-class-signal",
    classId: joinedLiveClassId,
    targetUserId: Number(peerId),
    signalType,
    payload,
  }));
}

function getLivePeerConnection(peer) {
  const existing = livePeerConnections.get(Number(peer.id));
  if (existing) return existing;
  const connection = new RTCPeerConnection({ iceServers: liveIceServers });
  livePeerConnections.set(Number(peer.id), connection);
  if (localMediaStream) localMediaStream.getTracks().forEach((track) => connection.addTrack(track, localMediaStream));
  connection.addEventListener("icecandidate", (event) => {
    if (event.candidate) sendLiveSignal(peer.id, "ice", event.candidate.toJSON());
  });
  connection.addEventListener("track", (event) => {
    if (event.streams[0]) liveRemoteMediaStreams.set(Number(peer.id), event.streams[0]);
    if (event.streams[0] && liveClassRecording) liveClassRecording.addAudioStream(event.streams[0]);
    ensureLivePeerVideo(peer);
    const video = document.querySelector(`[data-live-peer-video="${Number(peer.id)}"]`);
    if (video && event.streams[0]) video.srcObject = event.streams[0];
  });
  connection.addEventListener("connectionstatechange", () => {
    if (connection.connectionState === "failed") {
      showDemoToast(`${peer.name}'s media connection failed. Check the network and try rejoining.`);
    }
  });
  return connection;
}

async function createLiveOffer(peer) {
  const connection = getLivePeerConnection(peer);
  const offer = await connection.createOffer();
  await connection.setLocalDescription(offer);
  sendLiveSignal(peer.id, "offer", connection.localDescription.toJSON());
}

async function handleLiveSignal(message) {
  const peer = { id: Number(message.fromUserId), name: liveClassParticipants.get(Number(message.fromUserId)) || "Class participant" };
  const connection = getLivePeerConnection(peer);
  if (message.signalType === "offer") {
    await connection.setRemoteDescription(message.payload);
    const pending = pendingLiveIceCandidates.get(peer.id) || [];
    for (const candidate of pending) await connection.addIceCandidate(candidate);
    pendingLiveIceCandidates.delete(peer.id);
    const answer = await connection.createAnswer();
    await connection.setLocalDescription(answer);
    sendLiveSignal(peer.id, "answer", connection.localDescription.toJSON());
  } else if (message.signalType === "answer") {
    await connection.setRemoteDescription(message.payload);
    const pending = pendingLiveIceCandidates.get(peer.id) || [];
    for (const candidate of pending) await connection.addIceCandidate(candidate);
    pendingLiveIceCandidates.delete(peer.id);
  } else if (message.signalType === "ice") {
    if (connection.remoteDescription) {
      await connection.addIceCandidate(message.payload);
    } else {
      const pending = pendingLiveIceCandidates.get(peer.id) || [];
      pending.push(message.payload);
      pendingLiveIceCandidates.set(peer.id, pending);
    }
  }
}

function updateLiveRecordingStatus(message) {
  const status = document.querySelector("#live-recording-status");
  if (status) status.textContent = message;
  const isRecording = Boolean(liveClassRecording);
  const isPending = message.startsWith("Waiting for every joined") || message.startsWith("All participants consented");
  const startButton = document.querySelector('[data-action="request-live-recording"]');
  const stopButton = document.querySelector('[data-action="stop-live-recording"]');
  if (startButton) startButton.hidden = isRecording || isPending;
  if (stopButton) stopButton.hidden = !isRecording;
}

function chooseLiveRecordingMimeType() {
  const candidates = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
  return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) || "";
}

function createLiveRecordingStream(audioContext) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  if (!context || !canvas.captureStream) throw new Error("This browser cannot capture the classroom video layout.");
  const canvasStream = canvas.captureStream(20);
  let lastFrameAt = 0;
  const audioOutput = audioContext.createMediaStreamDestination();
  const connectedStreams = new WeakSet();
  const addAudioStream = (stream) => {
    if (!stream || connectedStreams.has(stream) || !stream.getAudioTracks().length) return;
    connectedStreams.add(stream);
    audioContext.createMediaStreamSource(stream).connect(audioOutput);
  };
  [localMediaStream, ...liveRemoteMediaStreams.values()].forEach(addAudioStream);
  const recordingStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioOutput.stream.getAudioTracks(),
  ]);
  const drawFrame = () => {
    if (!liveClassRecording || liveClassRecording.canvas !== canvas) return;
    const now = performance.now();
    if (now - lastFrameAt < 50) {
      liveClassRecording.frameHandle = requestAnimationFrame(drawFrame);
      return;
    }
    lastFrameAt = now;
    const videos = [...document.querySelectorAll("#live-video-grid video")];
    const columns = Math.max(1, Math.ceil(Math.sqrt(videos.length)));
    const rows = Math.max(1, Math.ceil(videos.length / columns));
    const tileWidth = canvas.width / columns;
    const tileHeight = canvas.height / rows;
    context.fillStyle = "#101820";
    context.fillRect(0, 0, canvas.width, canvas.height);
    videos.forEach((video, index) => {
      const x = (index % columns) * tileWidth;
      const y = Math.floor(index / columns) * tileHeight;
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const sourceWidth = video.videoWidth;
        const sourceHeight = video.videoHeight;
        if (sourceWidth && sourceHeight) {
          const scale = Math.min(tileWidth / sourceWidth, tileHeight / sourceHeight);
          const width = sourceWidth * scale;
          const height = sourceHeight * scale;
          context.drawImage(video, x + (tileWidth - width) / 2, y + (tileHeight - height) / 2, width, height);
        }
      }
      const tile = video.closest(".live-peer-tile");
      const label = tile?.querySelector("span")?.textContent || (video.id === "live-local-video" ? "Teacher" : "Participant");
      context.fillStyle = "rgba(0,0,0,0.65)";
      context.fillRect(x, y + tileHeight - 36, tileWidth, 36);
      context.fillStyle = "#ffffff";
      context.font = "20px sans-serif";
      context.fillText(label.slice(0, 80), x + 12, y + tileHeight - 12);
    });
    liveClassRecording.frameHandle = requestAnimationFrame(drawFrame);
  };
  return { stream: recordingStream, canvasStream, canvas, drawFrame, addAudioStream };
}

async function beginLiveClassRecording(recordingId) {
  if (liveClassRecording?.id === recordingId) return;
  if (!joinedLiveClassId || currentApiUser()?.role === "parent") {
    throw new Error("Join the live class as a teacher before recording.");
  }
  const mimeType = chooseLiveRecordingMimeType();
  if (!mimeType) throw new Error("This browser does not support WebM or MP4 recording.");
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) throw new Error("This browser cannot mix classroom audio for recording.");
  const audioContext = pendingLiveRecordingAudioContext || new AudioContextConstructor();
  pendingLiveRecordingAudioContext = null;
  let media;
  let recording;
  try {
    await audioContext.resume();
    media = createLiveRecordingStream(audioContext);
    const recorder = new MediaRecorder(media.stream, {
      mimeType,
      videoBitsPerSecond: 1000000,
      audioBitsPerSecond: 96000,
    });
    recording = {
      id: recordingId,
      classId: joinedLiveClassId,
      mimeType,
      recorder,
      audioContext,
      ...media,
      uploadQueue: Promise.resolve(),
      uploadError: null,
      ending: false,
    };
    liveClassRecording = recording;
    recording.drawFrame();
    recorder.addEventListener("dataavailable", (event) => {
      if (!event.data.size) return;
      recording.uploadQueue = recording.uploadQueue.then(async () => {
        if (recording.uploadError) throw recording.uploadError;
        await edupilotApi.request(
          `/api/live/classes/${encodeURIComponent(recording.classId)}/recordings/${encodeURIComponent(recording.id)}/chunks`,
          { method: "POST", headers: { "Content-Type": event.data.type || recording.mimeType }, body: event.data },
        );
      }).catch((error) => {
        recording.uploadError = error;
        console.error("Unable to upload a lecture recording chunk.", error);
        updateLiveRecordingStatus(`Upload failed: ${error.message}`);
        if (recorder.state !== "inactive") recorder.stop();
      });
    });
    recorder.addEventListener("error", (event) => {
      recording.uploadError = event.error || new Error("The browser recording failed.");
      updateLiveRecordingStatus(`Recording error: ${recording.uploadError.message}`);
      if (recorder.state !== "inactive") recorder.stop();
    });
    recorder.start(5000);
    updateLiveRecordingStatus("RECORDING · participants can see the indicator");
  } catch (error) {
    if (recording && liveClassRecording === recording) liveClassRecording = null;
    if (recording) cancelAnimationFrame(recording.frameHandle);
    if (media) {
      for (const track of media.stream.getTracks()) track.stop();
      for (const track of media.canvasStream.getTracks()) track.stop();
    }
    await audioContext.close().catch((closeError) => console.error("Unable to close recording audio context.", closeError));
    throw error;
  }
}

async function requestLiveClassRecording(classId) {
  if (!joinedLiveClassId || joinedLiveClassId !== classId) throw new Error("Join this live class before requesting a recording.");
  if (liveClassRecording) throw new Error("A recording is already active.");
  if (!window.MediaRecorder || !chooseLiveRecordingMimeType()) {
    throw new Error("This browser does not support WebM or MP4 recording.");
  }
  if (pendingLiveRecordingAudioContext) await pendingLiveRecordingAudioContext.close();
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) throw new Error("This browser cannot mix classroom audio for recording.");
  pendingLiveRecordingAudioContext = new AudioContextConstructor();
  try {
    await pendingLiveRecordingAudioContext.resume();
    const result = await edupilotApi.request(
      `/api/live/classes/${encodeURIComponent(classId)}/recordings`,
      { method: "POST", body: JSON.stringify({}) },
    );
    updateLiveRecordingStatus(result.recording.status === "recording"
      ? "Recording is starting..."
      : "Waiting for every joined participant to consent...");
  } catch (error) {
    await pendingLiveRecordingAudioContext.close().catch((closeError) => console.error("Unable to close recording audio context.", closeError));
    pendingLiveRecordingAudioContext = null;
    throw error;
  }
}

async function stopLiveClassRecording() {
  const recording = liveClassRecording;
  if (!recording || recording.ending) return;
  recording.ending = true;
  try {
    if (recording.recorder.state !== "inactive") {
      await new Promise((resolve) => {
        recording.recorder.addEventListener("stop", resolve, { once: true });
        recording.recorder.stop();
      });
    }
    await recording.uploadQueue;
    const result = await edupilotApi.request(
      `/api/live/classes/${encodeURIComponent(recording.classId)}/recordings/${encodeURIComponent(recording.id)}/finish`,
      {
        method: "POST",
        body: JSON.stringify({ interrupted: Boolean(recording.uploadError) }),
      },
    );
    updateLiveRecordingStatus(result.recording.status === "ready" ? "Recording saved" : "Partial recording saved");
    await refreshLiveRecordings().catch((error) => console.error("Unable to refresh lecture recordings.", error));
  } catch (error) {
    console.error("Unable to finalize the lecture recording.", error);
    updateLiveRecordingStatus(`Recording could not be finalized: ${error.message}`);
    showDemoToast(`Recording could not be finalized: ${error.message}`);
  } finally {
    cancelAnimationFrame(recording.frameHandle);
    for (const track of recording.stream.getTracks()) track.stop();
    for (const track of recording.canvasStream.getTracks()) track.stop();
    await recording.audioContext.close().catch((error) => console.error("Unable to close recording audio context.", error));
    if (liveClassRecording === recording) {
      liveClassRecording = null;
      updateLiveRecordingStatus(document.querySelector("#live-recording-status")?.textContent || "Recording stopped.");
    }
  }
}

async function handleLiveRealtimeMessage(message) {
  if (message.type === "live-class-error") {
    if (!message.classId || message.classId === joinedLiveClassId) showDemoToast(message.message || "Live class connection failed.");
    if (message.classId === joinedLiveClassId && joinedLiveClassId && !liveJoinConfirmed) await leaveLiveClassRoom();
    return;
  }
  if (message.type === "live-class-operation") {
    applyLiveClassOperation(message);
    return;
  }
  if (message.type === "live-class-recording-consent-request") {
    if (message.classId !== joinedLiveClassId) return;
    if (Number(message.requestedBy) === Number(currentApiUserId())) {
      updateLiveRecordingStatus("Waiting for every joined participant to consent...");
      return;
    }
    const consent = window.confirm("The teacher requests permission to record this class. If you consent, the recording will be stored privately and made available to invited class members and their linked parents. Do you consent?");
    realtimeSocket?.send(JSON.stringify({
      type: "live-class-recording-consent",
      classId: message.classId,
      recordingId: message.recordingId,
      consent,
    }));
    updateLiveRecordingStatus(consent ? "Consent sent; waiting for others..." : "You declined; no recording will be made.");
    return;
  }
  if (message.type === "live-class-recording-approved") {
    if (message.classId !== joinedLiveClassId) return;
    updateLiveRecordingStatus("All participants consented; recording is starting...");
    const liveClass = liveClassesCache.find((item) => item.id === message.classId);
    if (["teacher", "tutor"].includes(currentApiUser()?.role) && liveClass?.is_teacher) {
      try {
        await beginLiveClassRecording(message.recordingId);
      } catch (error) {
        console.error("Unable to start lecture recording.", error);
        showDemoToast(`Recording could not start: ${error.message}`);
        updateLiveRecordingStatus(`Recording could not start: ${error.message}`);
        await edupilotApi.request(
          `/api/live/classes/${encodeURIComponent(message.classId)}/recordings/${encodeURIComponent(message.recordingId)}/finish`,
          { method: "POST", body: JSON.stringify({ interrupted: true }) },
        ).catch((finishError) => console.error("Unable to close the failed recording.", finishError));
      }
    }
    return;
  }
  if (message.type === "live-class-recording-denied") {
    if (message.classId === joinedLiveClassId) {
      updateLiveRecordingStatus(message.message || "Recording cancelled because consent was not unanimous.");
      pendingLiveRecordingAudioContext?.close().catch((error) => console.error("Unable to close recording audio context.", error));
      pendingLiveRecordingAudioContext = null;
    }
    return;
  }
  if (message.type === "live-class-recording-finished") {
    if (message.classId === joinedLiveClassId) {
      updateLiveRecordingStatus(message.status === "interrupted" ? "Recording interrupted; partial file saved." : "Recording saved.");
      void refreshLiveRecordings().catch((error) => console.error("Unable to refresh lecture recordings.", error));
    }
    return;
  }
  if (message.classId !== joinedLiveClassId) return;
  if (message.type === "live-class-joined") {
    liveJoinConfirmed = true;
    document.querySelector("#live-room-status")?.replaceChildren(document.createTextNode("CONNECTED"));
    for (const peer of message.peers || []) {
      ensureLivePeerVideo(peer);
      if (Number(currentApiUserId()) < Number(peer.id)) await createLiveOffer(peer);
    }
  } else if (message.type === "live-class-peer-joined") {
    ensureLivePeerVideo(message.peer);
    if (Number(currentApiUserId()) < Number(message.peer.id)) await createLiveOffer(message.peer);
  } else if (message.type === "live-class-peer-left") {
    removeLivePeer(message.userId);
  } else if (message.type === "live-class-signal") {
    ensureLivePeerVideo({ id: message.fromUserId, name: liveClassParticipants.get(Number(message.fromUserId)) || "Class participant" });
    await handleLiveSignal(message);
  } else if (message.type === "live-class-status" && message.status === "ended") {
    showDemoToast("The teacher ended this live class.");
    await leaveLiveClassRoom();
    await refreshLiveClasses();
  }
}

function waitForLiveSocket(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (realtimeSocket?.readyState === WebSocket.OPEN && realtimeSocketAuthenticated) return resolve(realtimeSocket);
      if (Date.now() - started >= timeoutMs) return reject(new Error("Realtime connection is unavailable. Reload the page and try again."));
      window.setTimeout(check, 100);
    };
    connectRealtime();
    check();
  });
}

async function joinLiveClassRoom(classId) {
  if (currentApiUser()?.role === "parent") {
    throw new Error("Parents can view linked learner attendance and shared class materials, but cannot join live rooms.");
  }
  if (joinedLiveClassId === classId) return;
  if (joinedLiveClassId) await leaveLiveClassRoom();
  if (window.location.hash.slice(1) !== "classroom") window.location.hash = "classroom";
  const viewDeadline = Date.now() + 3000;
  while (Date.now() < viewDeadline) {
    const classroom = document.querySelector("#live-classroom");
    if (classroom?.dataset.classId === classId) break;
    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
  if (document.querySelector("#live-classroom")?.dataset.classId !== classId) {
    throw new Error("The classroom view did not load. Return to the class list and try again.");
  }
  if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support live audio/video.");
  }
  const room = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}`);
  if (room.class.status !== "live") throw new Error("The teacher has not started this class yet.");
  setActiveLiveClass(classId);
  await loadLiveClassResources(classId);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  } catch (error) {
    console.error("Camera/microphone permission was not granted.", error);
    if (!window.confirm("Camera or microphone access failed. Join this class without sending audio or video?")) return;
    stream = new MediaStream();
  }
  try {
    const ice = await edupilotApi.request("/api/live/ice-config");
    liveIceServers = Array.isArray(ice.iceServers) ? ice.iceServers : [];
    const socket = await waitForLiveSocket();
    localMediaStream = stream;
    joinedLiveClassId = classId;
    liveJoinConfirmed = false;
    const localVideo = document.querySelector("#live-local-video");
    if (localVideo) localVideo.srcObject = stream;
    socket.send(JSON.stringify({ type: "live-class-join", classId }));
    window.clearInterval(liveHeartbeatTimer);
    liveHeartbeatTimer = window.setInterval(() => {
      if (joinedLiveClassId && realtimeSocket?.readyState === WebSocket.OPEN) {
        realtimeSocket.send(JSON.stringify({ type: "live-class-heartbeat", classId: joinedLiveClassId }));
      }
    }, 15000);
    document.querySelectorAll(".live-media-controls button").forEach((button) => {
      if (button.dataset.action !== "end-live-class") button.disabled = false;
    });
    const joinButton = document.querySelector('[data-action="join-live-class"]');
    if (joinButton) joinButton.hidden = true;
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
}

async function leaveLiveClassRoom() {
  const classId = joinedLiveClassId;
  if (!classId) return;
  if (liveClassRecording) await stopLiveClassRecording();
  if (pendingLiveRecordingAudioContext) {
    await pendingLiveRecordingAudioContext.close().catch((error) => console.error("Unable to close recording audio context.", error));
    pendingLiveRecordingAudioContext = null;
  }
  window.clearInterval(liveHeartbeatTimer);
  if (realtimeSocket?.readyState === WebSocket.OPEN) {
    realtimeSocket.send(JSON.stringify({ type: "live-class-leave", classId }));
  }
  joinedLiveClassId = "";
  liveJoinConfirmed = false;
  for (const connection of livePeerConnections.values()) connection.close();
  livePeerConnections.clear();
  pendingLiveIceCandidates.clear();
  liveRemoteMediaStreams.clear();
  liveClassParticipants.clear();
  for (const track of screenMediaStream?.getTracks() ?? []) track.stop();
  for (const track of localMediaStream?.getTracks() ?? []) track.stop();
  screenMediaStream = null;
  localMediaStream = null;
  document.querySelectorAll("#live-video-grid video").forEach((video) => { video.srcObject = null; });
  document.querySelectorAll(".live-media-controls button").forEach((button) => { button.disabled = true; });
  const roomStatus = document.querySelector("#live-room-status");
  if (roomStatus) roomStatus.textContent = "LEFT CLASS";
  const joinButton = document.querySelector('[data-action="join-live-class"]');
  if (joinButton) joinButton.hidden = false;
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  await refreshLiveAttendance().catch((error) => console.error("Unable to refresh live attendance.", error));
}

function clearLiveCanvas(kind) {
  if (currentApiUser()?.role === "parent") {
    showDemoToast("Parent access is read-only.");
    return;
  }
  if (kind === "whiteboard" && !joinedLiveClassId) {
    showDemoToast("Join this live class before clearing its shared whiteboard.");
    return;
  }
  if (kind === "whiteboard" && !window.confirm("Clear the shared whiteboard for everyone in this class?")) return;
  liveClassResources[kind] = { strokes: [] };
  drawSavedLiveStrokes(kind);
  if (kind === "whiteboard" && joinedLiveClassId && realtimeSocket?.readyState === WebSocket.OPEN) {
    realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: joinedLiveClassId, kind, payload: { action: "clear" } }));
    return;
  }
  void saveLiveClassResource(kind, "private", liveClassResources[kind])
    .catch((error) => showDemoToast(`Unable to clear the ${kind}: ${error.message}`));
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
  writePersistentSessionState("edupilotParentDemo", JSON.stringify(state));
}

function applyAcademyPreferences() {
  const preferences = currentApiUser()?.profile ?? {};
  document.body.classList.toggle("demo-text-large", preferences.textSize === "Large");
  document.body.classList.toggle("demo-text-xlarge", preferences.textSize === "Extra large");
  document.body.classList.toggle("demo-reduced-motion", Boolean(preferences.reduceMotion));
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
  rewards: {
    xp: 0,
    coins: 0,
    completedChallenges: [],
    earnedActions: [],
    redeemedRewards: [],
    certificates: [],
  },
  gamificationRules: {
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
    parentApprovalRequired: true,
    certificatePreviews: true,
  },
  challengeProgress: {},
  leaderboardView: { category: "global", subject: "Mathematics" },
  leaderboardOptIn: false,
  learningPreferences: { focusSubject: "Mathematics", pace: "Balanced", interest: "Projects", weeklyMinutes: 120 },
  recommendationReviews: {},
  learningEvidence: [
    { id: "sample-algebra", topic: "Algebra", subject: "Mathematics", score: 45, previousScore: 42, attempts: 2, incorrect: 3, timeMinutes: 24, interest: "Problem solving", prerequisites: "Arithmetic operations" },
    { id: "sample-geometry", topic: "Geometry", subject: "Mathematics", score: 90, previousScore: 84, attempts: 1, incorrect: 0, timeMinutes: 12, interest: "Visual projects", prerequisites: "Shapes and measurement" },
    { id: "sample-fractions", topic: "Fractions", subject: "Mathematics", score: 55, previousScore: 50, attempts: 3, incorrect: 4, timeMinutes: 28, interest: "Cooking and measurement", prerequisites: "Equal parts and multiplication" },
    { id: "sample-word-problems", topic: "Word problems", subject: "Mathematics", score: 40, previousScore: 35, attempts: 2, incorrect: 3, timeMinutes: 30, interest: "Real-life examples", prerequisites: "Fractions and basic operations" },
  ],
  experiencePreferences: { language: "English", learningMode: "Online" },
  flashcards: [],
  offlinePacks: [],
  discussionPosts: [],
  virtualLabRuns: [],
  aiAssistantPreviews: [],
};

const advancedFeatureDefaults = {
  recommendationRuns: [],
  errorClassifications: {},
  adaptationPreferences: { contentDensity: "Balanced", questionDifficulty: "Practice", adaptationRule: "Adult approval before change" },
  competitions: [],
  assessmentRuns: [],
  tutorSessions: [],
  projects: [],
  familyMeetings: [],
  familyApprovals: [],
  retentionReviews: [],
  digitalTwinRuns: [],
  familyControls: { dailyScreenMinutes: 120, adultApprovalRequired: true, safetyReminder: true },
  currencies: { gems: 2, skillPoints: 0, reputation: 0, masteryPoints: 0 },
  rankingWeights: {
    academic: 20,
    improvement: 20,
    consistency: 15,
    mastery: 15,
    creativity: 10,
    problemSolving: 10,
    collaboration: 5,
    challengeCompletion: 5,
  },
  activeAssessmentId: "",
};

function readAdvancedFeatureState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem("edupilotAdvancedFeatures") ?? "{}");
    return {
      ...advancedFeatureDefaults,
      ...saved,
      recommendationRuns: Array.isArray(saved.recommendationRuns) ? saved.recommendationRuns : [],
      errorClassifications: saved.errorClassifications && typeof saved.errorClassifications === "object" ? saved.errorClassifications : {},
      adaptationPreferences: { ...advancedFeatureDefaults.adaptationPreferences, ...(saved.adaptationPreferences ?? {}) },
      competitions: Array.isArray(saved.competitions) ? saved.competitions : [],
      assessmentRuns: Array.isArray(saved.assessmentRuns) ? saved.assessmentRuns : [],
      tutorSessions: Array.isArray(saved.tutorSessions) ? saved.tutorSessions : [],
      projects: Array.isArray(saved.projects) ? saved.projects : [],
      familyMeetings: Array.isArray(saved.familyMeetings) ? saved.familyMeetings : [],
      familyApprovals: Array.isArray(saved.familyApprovals) ? saved.familyApprovals : [],
      retentionReviews: Array.isArray(saved.retentionReviews) ? saved.retentionReviews : [],
      digitalTwinRuns: Array.isArray(saved.digitalTwinRuns) ? saved.digitalTwinRuns : [],
      familyControls: { ...advancedFeatureDefaults.familyControls, ...(saved.familyControls ?? {}) },
      currencies: { ...advancedFeatureDefaults.currencies, ...(saved.currencies ?? {}) },
      rankingWeights: { ...advancedFeatureDefaults.rankingWeights, ...(saved.rankingWeights ?? {}) },
    };
  } catch (error) {
    console.error("Unable to read advanced feature demo state.", error);
    return JSON.parse(JSON.stringify(advancedFeatureDefaults));
  }
}

function writeAdvancedFeatureState(state) {
  writePersistentSessionState("edupilotAdvancedFeatures", JSON.stringify(state));
}

function readLearningDemoState() {
  try {
    const defaults = JSON.parse(JSON.stringify(learningDemoDefaults));
    const saved = JSON.parse(sessionStorage.getItem("edupilotLearningDemo") ?? "{}");
    const serverRewards = studentRewardSnapshot
      && String(studentRewardSnapshot.userId) === String(currentApiUserId())
      ? studentRewardSnapshot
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
      learningEvidence: Array.isArray(saved.learningEvidence) ? saved.learningEvidence : defaults.learningEvidence,
      experiencePreferences: { ...defaults.experiencePreferences, ...(saved.experiencePreferences ?? {}) },
      flashcards: Array.isArray(saved.flashcards) ? saved.flashcards : defaults.flashcards,
      offlinePacks: Array.isArray(saved.offlinePacks) ? saved.offlinePacks : defaults.offlinePacks,
      discussionPosts: Array.isArray(saved.discussionPosts) ? saved.discussionPosts : defaults.discussionPosts,
      virtualLabRuns: Array.isArray(saved.virtualLabRuns) ? saved.virtualLabRuns : defaults.virtualLabRuns,
      aiAssistantPreviews: Array.isArray(saved.aiAssistantPreviews) ? saved.aiAssistantPreviews : defaults.aiAssistantPreviews,
    };
  } catch (error) {
    console.error("Unable to read student learning demo state.", error);
    return JSON.parse(JSON.stringify(learningDemoDefaults));
  }
}

function writeLearningDemoState(state) {
  return writePersistentSessionState("edupilotLearningDemo", JSON.stringify(state));
}

function isServerStudentRewardsEnabled() {
  return currentApiUser()?.role === "student";
}

function applyStudentRewardSnapshot(snapshot) {
  if (!snapshot || String(snapshot.userId) !== String(currentApiUserId())) return false;
  studentRewardSnapshot = snapshot;
  return true;
}

async function refreshStudentRewardState() {
  if (!isServerStudentRewardsEnabled()) return null;
  const userId = currentApiUserId();
  const result = await edupilotApi.request("/api/student-rewards", {
    headers: { "X-EduPilot-Account-ID": String(userId) },
  });
  if (currentApiUserId() !== userId) return null;
  applyStudentRewardSnapshot(result);
  return result;
}

function awardDemoReward(state, actionId, xp, coins = 0, ruleKey = "") {
  state.rewards ??= JSON.parse(JSON.stringify(learningDemoDefaults.rewards));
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

function getStudentLevel(xp) {
  if (xp >= 10000) return { name: "Master", min: 10000, next: null };
  if (xp >= 5000) return { name: "Expert", min: 5000, next: 10000 };
  if (xp >= 2500) return { name: "Scholar", min: 2500, next: 5000 };
  if (xp >= 1000) return { name: "Achiever", min: 1000, next: 2500 };
  if (xp >= 500) return { name: "Explorer", min: 500, next: 1000 };
  return { name: "Beginner", min: 0, next: 500 };
}

function getStudentChallenges() {
  const snapshot = studentRewardSnapshot;
  const progress = snapshot?.challengeProgress ?? {};
  const claimed = new Set(snapshot?.completedChallenges ?? []);
  const rewardFor = (ruleKey) => {
    const rule = snapshot?.policy?.rules?.[ruleKey] ?? { xp: 0, coins: 0 };
    return { xp: Number(rule.xp), coins: Number(rule.coins), ruleKey };
  };
  const definitions = [
    { id: "lesson-step", cadence: "DAILY", title: "Complete a course lesson", detail: "Finish a published lesson in an enrolled course.", target: 1, unit: "lesson", deadline: "Today", route: "courses", ruleKey: "dailyChallenge" },
    { id: "practice-set", cadence: "DAILY", title: "Complete a practice assessment", detail: "Submit a published practice assessment.", target: 1, unit: "assessment", deadline: "Today", route: "courses", ruleKey: "dailyChallenge" },
    { id: "study-week", cadence: "WEEKLY", title: "Complete three course lessons", detail: "Finish three published lessons across your enrolled courses.", target: 3, unit: "lessons", deadline: "This week", route: "courses", ruleKey: "weeklyChallenge" },
    { id: "math-accuracy", cadence: "WEEKLY", title: "Reach 80% practice accuracy", detail: "Score at least 80% on a published practice assessment.", target: 80, unit: "%", deadline: "This week", route: "courses", ruleKey: "skillChallenge" },
    { id: "learning-streak", cadence: "MONTHLY", title: "Learn on seven consecutive days", detail: "Complete a published course lesson on seven consecutive days.", target: 7, unit: "days", deadline: "This month", route: "courses", ruleKey: "learningStreak7" },
  ];
  return definitions.map((challenge) => ({
    ...challenge,
    progress: Math.max(0, Number(progress[challenge.id]?.count) || 0),
    completed: claimed.has(challenge.id),
    ...rewardFor(challenge.ruleKey),
  }));
}

function getDemoRecommendation(state) {
  const evidence = [...(state.learningEvidence ?? [])]
    .filter((item) => Number.isFinite(Number(item.score)))
    .sort((a, b) => Number(a.score) - Number(b.score));
  const focusedEvidence = evidence.find((item) => item.subject === state.learningPreferences?.focusSubject) ?? evidence[0];
  if (focusedEvidence && Number(focusedEvidence.score) < 70) {
    const pace = state.learningPreferences?.pace;
    const support = pace === "Step by step"
      ? "Break the worked example into one small step at a time."
      : pace === "Challenge me"
        ? "Review one worked example, then try a stretch question independently."
        : Number(focusedEvidence.attempts) >= 2 || Number(focusedEvidence.incorrect) >= 2
          ? "Try a worked example before another short practice set."
          : "Try a short practice set, then review the worked example.";
    const interest = focusedEvidence.interest || state.learningPreferences?.interest;
    return {
      title: `Review ${focusedEvidence.topic}`,
      reason: `The fictional sample score is ${focusedEvidence.score}%. ${support}${focusedEvidence.prerequisites ? ` Revisit ${focusedEvidence.prerequisites} if needed.` : ""}`,
      topic: `${focusedEvidence.subject} · ${focusedEvidence.topic} review${interest ? ` · ${interest} example` : ""}`,
      minutes: Number(focusedEvidence.timeMinutes) > 25 ? 10 : 15,
      route: "lesson",
    };
  }
  const improvedEvidence = evidence
    .filter((item) => Number.isFinite(Number(item.previousScore)))
    .sort((a, b) => (Number(b.score) - Number(b.previousScore)) - (Number(a.score) - Number(a.previousScore)))[0];
  if (improvedEvidence && Number(improvedEvidence.score) - Number(improvedEvidence.previousScore) >= 10) {
    return {
      title: `Build on progress in ${improvedEvidence.topic}`,
      reason: `The sample score moved from ${improvedEvidence.previousScore}% to ${improvedEvidence.score}%. Try one slightly more challenging activity.`,
      topic: `${improvedEvidence.subject} · next step after ${improvedEvidence.topic}`,
      minutes: 20,
      route: "practice",
    };
  }
  if (!state.lessonCompleted && !evidence.length) {
    return {
      title: "Continue the linear equations lesson",
      reason: "Finish the current sample lesson before moving to the next topic.",
      topic: "Mathematics · linear equations lesson",
      minutes: 20,
      route: "lesson",
    };
  }
  const missedAnswers = state.practiceAnswers.filter((answer) => !answer.correct).length;
  if (missedAnswers > 0) {
    return {
      title: "Review inverse operations",
      reason: `${missedAnswers} of your recent sample responses need another look. Compare a worked example, then retry.`,
      topic: "Mathematics · inverse operations review",
      minutes: 15,
      route: "lesson",
    };
  }
  if (state.planItems.every((item) => item.status === "Complete")) {
    return {
      title: "Plan a short revision activity",
      reason: "A brief review can help keep this week's learning plan moving.",
      topic: "Mathematics · weekly revision",
      minutes: 15,
      route: "study-plan",
    };
  }
  return {
    title: `Continue with ${state.learningPreferences?.focusSubject || "your focus subject"}`,
    reason: `A short ${state.learningPreferences?.pace?.toLowerCase() || "balanced"} practice activity follows your current sample plan.`,
    topic: `${state.learningPreferences?.focusSubject || "Mathematics"} · guided practice`,
    minutes: 15,
    route: "practice",
  };
}

function getStudentBadges() {
  const metrics = studentRewardSnapshot?.metrics ?? {};
  const claimed = new Set(studentRewardSnapshot?.lifetimeClaimedChallenges ?? []);
  const streak = Number(studentRewardSnapshot?.challengeProgress?.["learning-streak"]?.count ?? 0);
  return [
    { title: "First course lesson", detail: "Complete a published lesson in an enrolled course.", earned: Number(metrics.lessonCompletions) > 0 },
    { title: "Practice submitted", detail: "Submit a published practice assessment.", earned: Number(metrics.practiceCompletions) > 0 },
    { title: "Challenge collector", detail: "Claim three challenge rewards earned from recorded activity.", earned: claimed.size >= 3 },
    { title: "Learning streak", detail: "Complete lessons on seven consecutive days this month.", earned: streak >= 7 || claimed.has("learning-streak") },
  ];
}

function getStudentLeaderboard(state) {
  const weekly = state.leaderboardView?.category === "community";
  const category = weekly
    ? { label: "Opted-in learners · last 7 days", metric: "weeklyXp", unit: "XP this week" }
    : { label: "Opted-in learners · all time", metric: "xp", unit: "XP" };
  const learners = (studentRewardSnapshot?.leaderboard ?? []).map((learner) => ({
    name: learner.displayName,
    current: learner.current,
    xp: learner.xp,
    weeklyXp: learner.weeklyXp,
  }));
  return {
    category,
    learners,
    currentIncluded: learners.some((learner) => learner.current),
  };
}

function renderStudentRewardsPanel(state, compact = false) {
  const xp = Number(studentRewardSnapshot?.xp ?? 0);
  const coins = Number(studentRewardSnapshot?.coins ?? 0);
  const level = getStudentLevel(xp);
  const progress = level.next ? Math.min(100, Math.round(((xp - level.min) / (level.next - level.min)) * 100)) : 100;
  const allBadges = getStudentBadges();
  const badges = compact ? allBadges.slice(0, 4) : allBadges;
  return `<section class="panel student-rewards-panel">${cardHeader(compact ? "XP & achievements" : "Your XP and achievements", `<a class="text-link" href="#rewards">Rewards ${icon("arrow")}</a>`)}<div class="student-reward-summary"><div><strong>${xp.toLocaleString()} <small>XP</small></strong><span>${level.name} level</span></div><div class="coin-balance"><span class="coin-mark">${icon("sparkles")}</span><strong>${coins}</strong><small>coins</small></div></div><div class="student-xp-track"><div><span>Progress to next level</span><strong>${level.next ? `${xp} / ${level.next} XP` : "Maximum level"}</strong></div><div class="progress-track"><i style="width:${progress}%"></i></div></div><div class="student-badge-list">${badges.map((badge) => `<span class="student-badge ${badge.earned ? "badge-earned" : "badge-locked"}" title="${escapeHtml(badge.detail)}"><span>${icon(badge.earned ? "check" : "sparkles")}</span>${escapeHtml(badge.title)}</span>`).join("")}</div><p class="demo-disclaimer">Points reflect recorded learning activity; they are not grades or verified mastery.</p></section>`;
}

function renderStudentChallengeCards(limit = Number.POSITIVE_INFINITY) {
  return getStudentChallenges().slice(0, limit).map((challenge) => {
    const completed = challenge.completed;
    const ready = challenge.progress >= challenge.target;
    const progress = Math.round((challenge.progress / challenge.target) * 100);
    const action = completed
      ? `<span class="status-chip status-complete">Reward claimed</span>`
      : ready
        ? `<button class="secondary-button" type="button" data-action="claim-student-challenge" data-challenge-id="${challenge.id}">Claim ${challenge.xp} XP</button>`
        : `<a class="secondary-button" href="#${challenge.route}">Open course activity ${icon("arrow")}</a>`;
    return `<article class="student-challenge-card ${completed ? "challenge-complete" : ""}"><div class="challenge-card-heading"><span class="tag ${challenge.cadence === "DAILY" ? "tag-blue" : "tag-muted"}">${challenge.cadence}</span><span class="challenge-reward">${icon("sparkles")} ${challenge.xp} XP</span></div><h3>${escapeHtml(challenge.title)}</h3><p>${escapeHtml(challenge.detail)}</p><div class="challenge-progress-label"><span>${challenge.progress} / ${challenge.target} ${escapeHtml(challenge.unit)}</span><strong>${progress}%</strong></div><div class="progress-track"><i style="width:${progress}%"></i></div><div class="challenge-card-meta"><span>Resets ${escapeHtml(challenge.deadline.toLowerCase())}</span></div><div class="challenge-card-footer">${action}<small>+${challenge.coins} coins</small></div></article>`;
  }).join("");
}

function renderDemoRecommendation(state, compact = false) {
  return `<section class="panel student-recommendation">${cardHeader(compact ? "AI learning suggestions" : "AI learning recommendations", '<span class="subtle-label">GENERATE ON REQUEST</span>')}<p>Get a personalized suggestion from the configured AI provider. Recommendations use your stated goal and only use teacher-reviewed evidence when available.</p><div class="spec-record-actions"><a class="button button-primary" href="#recommendation-center">Generate an AI recommendation ${icon("arrow")}</a></div><p class="demo-disclaimer">Suggestions are not grades, diagnoses, verified mastery, or official curriculum decisions.</p></section>`;
}

function renderStudentGamificationPage(route, state) {
  if (!isServerStudentRewardsEnabled()) {
    return `<section class="panel"><h2>Student account required</h2><p>Sign in as a student to view persisted XP, purchases, and leaderboard records.</p><a class="button button-primary" href="#student-login">Student sign in</a></section>`;
  }
  if (!studentRewardSnapshot) {
    return '<section class="panel"><p role="status">Loading your saved rewards…</p></section>';
  }
  if (route === "challenges") {
    return `<div class="sample-banner">${icon("shield")}<span>Progress updates from published lesson completions and assessment submissions. Rewards are not grades or verified mastery.</span></div>${renderStudentRewardsPanel(state, true)}<section class="panel student-challenges-panel">${cardHeader("Learning challenges", '<span class="subtle-label">LIVE COURSE ACTIVITY</span>')}<div class="student-challenge-grid">${renderStudentChallengeCards()}</div></section>`;
  }
  if (route === "rewards") {
    const xp = Number(studentRewardSnapshot.xp ?? 0);
    const coins = Number(studentRewardSnapshot.coins ?? 0);
    const level = getStudentLevel(xp);
    const items = studentRewardSnapshot.catalog ?? [];
    const levelPath = [
      [0, "Beginner", "0–499 XP"],
      [500, "Explorer", "500–999 XP"],
      [1000, "Achiever", "1,000–2,499 XP"],
      [2500, "Scholar", "2,500–4,999 XP"],
      [5000, "Expert", "5,000–9,999 XP"],
      [10000, "Master", "10,000+ XP"],
    ];
    const certificates = studentRewardSnapshot.certificates ?? [];
    const certificateRows = certificates.length
      ? certificates.map((certificate) => `<article class="student-certificate"><span class="tag tag-blue">NON-CREDIT COMPLETION RECORD</span><h3>${escapeHtml(certificate.title)}</h3><p>Recorded ${new Date(certificate.date).toLocaleDateString()} · based on course activity; not a grade, qualification, or accredited certificate.</p></article>`).join("")
      : '<p class="empty-state">Claim a challenge completed through course activity to create a completion record.</p>';
    const ledger = studentRewardSnapshot.ledger ?? [];
    const ledgerRows = ledger.length
      ? ledger.map((entry) => {
        const amounts = [
          entry.xpDelta !== 0 ? `${entry.xpDelta > 0 ? "+" : ""}${entry.xpDelta} XP` : "",
          entry.coinDelta !== 0 ? `${entry.coinDelta > 0 ? "+" : ""}${entry.coinDelta} coins` : "",
        ].filter(Boolean).join(" · ") || "Progress recorded";
        const status = entry.xpDelta < 0 || entry.coinDelta < 0 ? "status-locked" : "status-complete";
        return `<div class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(entry.details.label || "Reward activity")}</strong><small>${new Date(entry.createdAt).toLocaleString()}</small></span><span class="status-chip ${status}">${escapeHtml(amounts)}</span></div>`;
      }).join("")
      : '<p class="empty-state">Course activity will appear here after rewards are earned.</p>';
    return `<div class="sample-banner">${icon("shield")}<span>XP and coins are account balances earned through recorded course activity. Coins can only unlock the in-app profile rewards shown here; they have no cash value.</span></div>${renderStudentRewardsPanel(state)}<section class="panel student-badges-panel">${cardHeader("Achievements", '<span class="subtle-label">RECORDED COURSE ACTIVITY</span>')}<div class="student-badge-grid">${getStudentBadges().map((badge) => `<article class="student-badge-card ${badge.earned ? "badge-earned" : "badge-locked"}"><span>${icon(badge.earned ? "check" : "sparkles")}</span><div><strong>${escapeHtml(badge.title)}</strong><small>${escapeHtml(badge.detail)}</small></div><span class="status-chip ${badge.earned ? "status-complete" : "status-locked"}">${badge.earned ? "Earned" : "Locked"}</span></article>`).join("")}</div></section><section class="panel student-certificate-panel">${cardHeader("Challenge completion records", '<span class="subtle-label">NON-CREDIT</span>')}<div class="student-certificate-list">${certificateRows}</div></section><section class="panel student-store-panel">${cardHeader("In-app rewards", '<span class="subtle-label">PROFILE UNLOCKS</span>')}<div class="student-store-grid">${items.map((item) => {
      const redeemed = studentRewardSnapshot.redeemedRewards.includes(item.id);
      const active = studentRewardSnapshot.activeCosmetic === item.id;
      const canRedeem = coins >= item.cost && !redeemed;
      return `<article class="student-store-item"><span class="store-item-icon">${icon(item.id === "study-theme" ? "grid" : "sparkles")}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p><div><strong>${item.cost}</strong><small>coins</small></div><button class="secondary-button" type="button" data-action="student-reward-action" data-reward-id="${escapeHtml(item.id)}" ${!redeemed && !canRedeem ? "disabled" : ""}>${active ? "Active" : redeemed ? "Activate" : `Unlock for ${item.cost} coins`}</button></article>`;
    }).join("")}</div></section><section class="panel">${cardHeader("Recent reward activity", '<span class="subtle-label">LIVE ACCOUNT LEDGER</span>')}<div class="spec-record-list">${ledgerRows}</div></section><section class="panel student-level-panel">${cardHeader("XP levels", '<span class="subtle-label">ACCOUNT TOTAL</span>')}<div class="student-level-list">${levelPath.map(([, name, range]) => `<div class="${level.name === name ? "current-level" : ""}"><span>${icon(level.name === name ? "check" : "chart")}</span><strong>${name}</strong><small>${range}</small>${level.name === name ? '<span class="status-chip status-progress">Current</span>' : ""}</div>`).join("")}</div></section>`;
  }
  if (route === "leaderboard") {
    const board = getStudentLeaderboard(state);
    const categories = [["global", "All-time XP"], ["community", "XP earned in the last 7 days"]];
    return `<div class="sample-banner">${icon("shield")}<span>Rankings contain only tenant learners whose parent or guardian opted in. Names are shortened, and rankings refresh when course rewards change.</span></div><section class="panel leaderboard-panel">${cardHeader("Learning community", '<span class="subtle-label">OPT-IN LEARNERS ONLY</span>')}<p class="leaderboard-intro">This board ranks recorded reward points only; it is not an academic comparison.</p><form class="leaderboard-filters"><label class="mock-field"><span>Ranking view</span><select data-leaderboard-filter="category">${categories.map(([value, label]) => `<option value="${value}" ${state.leaderboardView.category === value ? "selected" : ""}>${label}</option>`).join("")}</select></label></form><p class="leaderboard-category-label">${escapeHtml(board.category.label)} · sorted by ${escapeHtml(board.category.unit)}</p>${!board.currentIncluded ? '<p class="inline-notice">Your profile is private. Ask your parent or guardian to enable leaderboard sharing in Parent monitoring.</p>' : ""}<div class="leaderboard-list">${board.learners.map((learner, index) => `<div class="leaderboard-row ${learner.current ? "leaderboard-current" : ""}"><span class="leaderboard-rank">${String(index + 1).padStart(2, "0")}</span><span class="avatar ${learner.current ? "avatar-student" : "leaderboard-avatar"}">${escapeHtml(learner.name.split(" ").map((part) => part[0]).join(""))}</span><span class="leaderboard-learner"><strong>${escapeHtml(learner.name)}</strong><small>${learner.current ? "You · guardian consent saved" : "Guardian consent saved"}</small></span><strong class="leaderboard-xp">${Number(learner[board.category.metric]).toLocaleString()} ${escapeHtml(board.category.unit)}</strong></div>`).join("") || '<p class="empty-state">No learners have opted in to this tenant leaderboard yet.</p>'}</div><p class="demo-disclaimer">You can withdraw consent at any time from Parent monitoring. No course scores, grades, or assessment results appear here.</p></section>`;
  }
  return "";
}

function renderStudentDashboardFeatures(state) {
  const leaderboard = (studentRewardSnapshot?.leaderboard ?? []).slice(0, 3);
  return `<div class="student-feature-grid">${renderStudentRewardsPanel(state, true)}<section class="panel"><h2>Learning progress</h2><p>View course completions and teacher-reviewed assessment records from your account.</p><a class="secondary-button" href="#progress">Open recorded progress ${icon("arrow")}</a></section></div><section class="panel student-challenges-panel">${cardHeader("Current challenges", '<a class="text-link" href="#challenges">View all ' + icon("arrow") + "</a>")}<div class="student-challenge-grid">${renderStudentChallengeCards(2)}</div></section><section class="panel student-leaderboard-preview">${cardHeader("Opt-in leaderboard", '<a class="text-link" href="#leaderboard">Open leaderboard ' + icon("arrow") + "</a>")}<div class="leaderboard-list">${leaderboard.map((learner, index) => `<div class="leaderboard-row ${learner.current ? "leaderboard-current" : ""}"><span class="leaderboard-rank">${String(index + 1).padStart(2, "0")}</span><span class="leaderboard-learner"><strong>${escapeHtml(learner.displayName)}</strong><small>${learner.current ? "You" : "Guardian consent saved"}</small></span><strong class="leaderboard-xp">${Number(learner.xp).toLocaleString()} XP</strong></div>`).join("") || '<p class="empty-state">No learners have opted in yet.</p>'}</div></section>`;
}

function renderGamificationPolicyPage() {
  const state = readLearningDemoState();
  const rules = adminGamificationPolicy?.rules ?? state.gamificationRules;
  const parentApprovalRequired = adminGamificationPolicy?.parentApprovalRequired ?? rules.parentApprovalRequired;
  const certificatePreviews = adminGamificationPolicy?.certificatePreviews ?? rules.certificatePreviews;
  const earningRules = [
    ["lesson", "Complete a lesson"],
    ["practiceSet", "Finish a practice set"],
    ["studyActivity", "Complete a study activity"],
    ["dailyChallenge", "Claim a daily challenge"],
    ["weeklyChallenge", "Claim a weekly challenge"],
    ["skillChallenge", "Claim a skill challenge"],
    ["assignmentComplete", "Complete an assignment"],
    ["quizPassed", "Pass a sample quiz"],
    ["scoreAbove90", "Reach a sample score above 90%"],
    ["learningStreak7", "Reach a 7-day learning streak"],
  ];
  return `<div class="sample-banner">${icon("shield")}<span>Configure the tenant's sample reward values. Rules only affect future demo rewards and never grant cash or academic credit.</span></div><section class="panel">${cardHeader("XP and demo coin rules", `<span class="subtle-label">${currentApiUser()?.role === "admin" ? "TENANT POLICY" : "LOCAL PREVIEW"}</span>`)}<form class="mock-form" data-form="gamification-policy"><div class="gamification-rule-list">${earningRules.map(([key, label]) => {
    const rule = rules[key] ?? { xp: 0, coins: 0 };
    return `<div class="gamification-rule-row"><strong>${escapeHtml(label)}</strong><label class="mock-field"><span>XP</span><input type="number" min="0" max="1000" step="1" name="${key}Xp" value="${Number(rule.xp)}" required></label><label class="mock-field"><span>Demo coins</span><input type="number" min="0" max="500" step="1" name="${key}Coins" value="${Number(rule.coins)}" required></label></div>`;
  }).join("")}</div><div class="mock-fields"><label class="mock-check"><input name="parentApprovalRequired" type="checkbox" ${parentApprovalRequired ? "checked" : ""}><span>Require parent/guardian opt-in before showing this learner in ranking previews</span></label><label class="mock-check"><input name="certificatePreviews" type="checkbox" ${certificatePreviews ? "checked" : ""}><span>Create non-official certificate previews when challenges are claimed</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save reward policy</button></div></form></section><section class="panel">${cardHeader("Policy connections")}<div class="spec-record-actions"><a class="secondary-button" href="#challenges">Review challenge rewards ${icon("arrow")}</a><a class="secondary-button" href="#leaderboard">Review ranking privacy ${icon("arrow")}</a><a class="secondary-button" href="#parent-monitoring">Parent opt-in settings ${icon("arrow")}</a></div><p class="demo-disclaimer">Changes apply to future server-recorded demo reward events; past ledger entries remain unchanged.</p></section>`;
}

function renderAdaptiveLearningPage() {
  const state = readLearningDemoState();
  const evidence = [...state.learningEvidence]
    .filter((item) => item && typeof item.topic === "string")
    .sort((a, b) => Number(a.score) - Number(b.score));
  const average = evidence.length
    ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0), 0) / evidence.length)
    : 0;
  const improvement = evidence.length
    ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0) - Number(item.previousScore ?? item.score ?? 0), 0) / evidence.length)
    : 0;
  const recommendation = getDemoRecommendation(state);
  const recommendationStatus = state.recommendationReviews?.[recommendation.topic] ?? "Awaiting adult review";
  const recommendationEvidence = evidence.find((item) => recommendation.topic.includes(item.topic));
  const strongestTopic = [...evidence].sort((a, b) => Number(b.score) - Number(a.score))[0];
  const lowestTopic = evidence[0];
  const supportingData = recommendationEvidence
    ? `${recommendationEvidence.score}% latest sample score · ${recommendationEvidence.attempts} attempts · ${recommendationEvidence.incorrect} errors`
    : `${evidence.length} fictional evidence records · ${average}% sample average`;
  const difficulty = recommendationEvidence && Number(recommendationEvidence.score) < 50 ? "Foundational"
    : recommendationEvidence && Number(recommendationEvidence.score) >= 85 ? "Stretch" : "Guided";
  const priority = recommendationEvidence && Number(recommendationEvidence.score) < 50 ? "High · review"
    : recommendationEvidence && Number(recommendationEvidence.score) < 70 ? "Medium · review" : "Learner-paced";
  const evidenceRows = evidence.map((item) => {
    const score = Math.max(0, Math.min(100, Number(item.score) || 0));
    const delta = Number(item.score) - Number(item.previousScore ?? item.score);
    return `<article class="adaptive-evidence-row"><div class="adaptive-evidence-heading"><strong>${escapeHtml(item.topic)}</strong><span>${escapeHtml(item.subject)} · ${score}% sample</span></div><div class="progress-track"><i style="width:${score}%"></i></div><p>Previous ${Number(item.previousScore ?? score)}% · ${Number(item.attempts) || 0} attempts · ${Number(item.incorrect) || 0} errors · ${Number(item.timeMinutes) || 0} min${delta ? ` · ${delta > 0 ? "+" : ""}${delta} points` : ""}</p><small>Prerequisite: ${escapeHtml(item.prerequisites || "Not recorded")} · Interest: ${escapeHtml(item.interest || "Not recorded")}</small><button class="text-link" type="button" data-action="remove-learning-evidence" data-evidence-id="${escapeHtml(item.id)}">Remove sample evidence</button></article>`;
  }).join("");
  const approvalStatusCopy = recommendationStatus === "Approved · demo"
    ? "An adult demo review approved this suggestion and added it to the account study plan."
    : recommendationStatus === "Changes requested · demo"
      ? "An adult demo review requested changes; the suggestion was not added to the plan."
      : "The suggested plan is not applied automatically.";
  return `<div class="sample-banner">${icon("shield")}<span>Learning evidence and recommendations are fictional, learner-entered demo data. They are not verified mastery, diagnosis, AI output, or official grades. Review cues support adults; they do not label a learner or predict an outcome.</span></div><div class="spec-stats"><article class="spec-stat-card"><strong>${evidence.length}</strong><small>Sample skill records</small></article><article class="spec-stat-card"><strong>${average}%</strong><small>Average sample score</small></article><article class="spec-stat-card"><strong>${improvement > 0 ? "+" : ""}${improvement}</strong><small>Average change · points</small></article><article class="spec-stat-card"><strong>${evidence.filter((item) => Number(item.score) < 70).length}</strong><small>Topics to review · sample</small></article></div><section class="panel">${cardHeader("Student intelligence snapshot", '<span class="subtle-label">SESSION EVIDENCE · NOT A DIAGNOSIS</span>')}<div class="adaptive-subject-list"><div class="adaptive-subject-row"><span><strong>Emerging strength</strong><small>${strongestTopic ? `${escapeHtml(strongestTopic.subject)} · ${escapeHtml(strongestTopic.topic)}` : "Add evidence to see sample patterns"}</small></span><strong>${strongestTopic ? `${Number(strongestTopic.score)}%` : "—"}</strong></div><div class="adaptive-subject-row"><span><strong>Possible review area</strong><small>${lowestTopic ? `${escapeHtml(lowestTopic.subject)} · ${escapeHtml(lowestTopic.topic)} · discuss with an adult` : "No sample review cue"}</small></span><strong>${lowestTopic ? `${Number(lowestTopic.score)}%` : "—"}</strong></div><div class="adaptive-subject-row"><span><strong>Practice-time profile</strong><small>Average recorded time per topic · sample only</small></span><strong>${evidence.length ? `${Math.round(evidence.reduce((sum, item) => sum + Number(item.timeMinutes || 0), 0) / evidence.length)} min` : "—"}</strong></div><div class="adaptive-subject-row"><span><strong>Improvement trajectory</strong><small>Mean change from entered previous scores · not a forecast</small></span><strong>${improvement > 0 ? "+" : ""}${improvement} pts</strong></div></div></section><section class="panel">${cardHeader("Explainable learning recommendation", '<span class="subtle-label">RULE-BASED · NOT AI</span>')}<div class="recommendation-content"><span class="recommendation-icon">${icon("sparkles")}</span><div><strong>${escapeHtml(recommendation.title)}</strong><p>${escapeHtml(recommendation.reason)}</p></div></div><div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("chart")}</span><span class="spec-record-copy"><strong>Supporting sample data</strong><small>${escapeHtml(supportingData)}</small></span></div><div class="spec-record"><span class="spec-record-mark">${icon("book")}</span><span class="spec-record-copy"><strong>Expected outcome and resource</strong><small>Practise the identified topic using a worked example, then a short guided practice set.</small></span></div><div class="spec-record"><span class="spec-record-mark">${icon("clock")}</span><span class="spec-record-copy"><strong>Plan details</strong><small>${recommendation.minutes} minutes · ${difficulty} difficulty · ${priority} priority · preferred pace: ${escapeHtml(state.learningPreferences.pace)}</small></span></div><div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>Success measure</strong><small>Compare a later practice response with the current sample evidence; adult review is needed before changing a real learning path.</small></span></div></div><p class="inline-notice" role="status">Adult review status: ${escapeHtml(recommendationStatus)}. ${approvalStatusCopy}</p><div class="spec-record-actions"><a class="button button-primary" href="#${recommendation.route}">Open suggested activity ${icon("arrow")}</a><button class="secondary-button" type="button" data-action="approve-demo-recommendation" data-topic="${escapeHtml(recommendation.topic)}" data-minutes="${recommendation.minutes}" ${recommendationStatus === "Approved · demo" ? "disabled" : ""}>${recommendationStatus === "Approved · demo" ? "Approved · added to plan" : "Adult review · approve and add"}</button><button class="secondary-button" type="button" data-action="defer-demo-recommendation" data-topic="${escapeHtml(recommendation.topic)}">Request changes</button><button class="secondary-button" type="button" data-action="generate-smart-plan">Build suggested week</button></div><p class="demo-disclaimer">Every recommendation includes rationale, evidence, outcome, difficulty, time, priority, resources, and a success measure. These are sample UI fields, not validated recommendations.</p></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Learner preferences")}<form class="mock-form" data-form="adaptive-preferences"><div class="mock-fields"><label class="mock-field"><span>Focus subject</span><select name="focusSubject">${["Mathematics", "General Science", "English", "Computer Science"].map((item) => `<option ${state.learningPreferences.focusSubject === item ? "selected" : ""}>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Preferred pace</span><select name="pace">${["Step by step", "Balanced", "Challenge me"].map((item) => `<option ${state.learningPreferences.pace === item ? "selected" : ""}>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Learning interest</span><input name="interest" maxlength="60" value="${escapeHtml(state.learningPreferences.interest)}" required></label><label class="mock-field"><span>Weekly goal (minutes)</span><input name="weeklyMinutes" type="number" min="30" max="1200" value="${Number(state.learningPreferences.weeklyMinutes)}" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save learner preferences</button></div></form></section><section class="panel">${cardHeader("Record sample skill evidence")}<form class="mock-form" data-form="learning-evidence"><div class="mock-fields"><label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Topic</span><input name="topic" maxlength="80" placeholder="Fictional topic" required></label><label class="mock-field"><span>Latest score (%)</span><input name="score" type="number" min="0" max="100" step="1" required></label><label class="mock-field"><span>Previous score (%)</span><input name="previousScore" type="number" min="0" max="100" step="1" value="0" required></label><label class="mock-field"><span>Attempts</span><input name="attempts" type="number" min="1" max="20" value="1" required></label><label class="mock-field"><span>Incorrect answers</span><input name="incorrect" type="number" min="0" max="20" value="0" required></label><label class="mock-field"><span>Practice time (minutes)</span><input name="timeMinutes" type="number" min="1" max="240" value="15" required></label><label class="mock-field"><span>Prerequisite topics</span><input name="prerequisites" maxlength="100" placeholder="Optional"></label><label class="mock-field"><span>Interest to use in examples</span><input name="interest" maxlength="60" placeholder="${escapeHtml(state.learningPreferences.interest)}"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save fictional evidence</button></div></form></section></div><section class="panel">${cardHeader("Sample skill map and learning evidence", '<span class="subtle-label">PREREQUISITES · NOT VERIFIED</span>')}<div class="adaptive-evidence-list">${evidenceRows || '<p class="empty-state">No sample learning records yet.</p>'}</div></section>`;
}

function renderAnalyticsDemoPage() {
  const state = readLearningDemoState();
  const evidence = state.learningEvidence ?? [];
  const avg = evidence.length ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0), 0) / evidence.length) : 0;
  const review = evidence.filter((item) => Number(item.score) < 70);
  const improved = evidence.filter((item) => Number(item.score) > Number(item.previousScore ?? item.score));
  const subjectStats = ["Mathematics", "General Science", "English", "Computer Science"].map((subject) => {
    const records = evidence.filter((item) => item.subject === subject);
    const score = records.length ? Math.round(records.reduce((sum, item) => sum + Number(item.score || 0), 0) / records.length) : null;
    return { subject, score, count: records.length };
  });
  return `<div class="sample-banner">${icon("shield")}<span>All analytics are calculated from fictional session evidence. No prediction, official grade, risk score, or verified academic comparison is created.</span></div><div class="spec-stats"><article class="spec-stat-card"><strong>${avg}%</strong><small>Average sample score</small></article><article class="spec-stat-card"><strong>${improved.length}</strong><small>Improving sample topics</small></article><article class="spec-stat-card"><strong>${review.length}</strong><small>Topics below 70% · review cue</small></article><article class="spec-stat-card"><strong>${state.planItems.filter((item) => item.status === "Complete").length}/${state.planItems.length}</strong><small>Study activities complete</small></article></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Subject comparison", '<span class="subtle-label">LOCAL SAMPLE ONLY</span>')}<div class="adaptive-subject-list">${subjectStats.map((item) => `<div class="adaptive-subject-row"><span><strong>${item.subject}</strong><small>${item.count} sample record${item.count === 1 ? "" : "s"}</small></span><strong>${item.score === null ? "No evidence" : `${item.score}%`}</strong>${item.score === null ? "" : `<div class="progress-track"><i style="width:${Math.max(0, Math.min(100, item.score))}%"></i></div>`}</div>`).join("")}</div></section><section class="panel">${cardHeader("Review and planning cues")}<div class="spec-record-list">${review.length ? review.map((item) => renderHomeOperationsRecord(`${item.subject} · ${item.topic}`, `Sample score ${item.score}% · ${item.attempts} attempts · ${item.incorrect} errors`, "Review suggestion")).join("") : '<p class="empty-state">No topic is below the illustrative review threshold.</p>'}</div><button class="button button-primary" type="button" data-action="generate-smart-plan">Build a suggested study week</button><p class="demo-disclaimer">The plan uses only sample records and the learner's time target. Review and adjust it with a parent or teacher.</p></section></div><section class="panel">${cardHeader("Evidence provenance")}<p class="report-copy">Each value comes from a fictional account record entered or supplied for this prototype. Scores, attempts, time, prerequisites, and interests are not independently validated.</p><a class="secondary-button" href="#adaptive-profile">Review learning profile and evidence ${icon("arrow")}</a></section>`;
}

async function renderOperationsAnalyticsPage(route = "analytics-overview") {
  const app = document.querySelector("#app");
  const title = route === "learning-intelligence"
    ? "Recorded learning progress"
    : route === "analytics-studio" ? "PostgreSQL analytics detail" : "Learning and operations analytics";
  const subtitle = "DATABASE AGGREGATES · ACCOUNT OR TENANT SCOPE · NO PREDICTIONS";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading recorded analytics…</p></section>', title, subtitle);
  try {
    const data = await edupilotApi.request("/api/analytics/summary");
    const isTenant = data.scope === "tenant-aggregate";
    const cards = isTenant
      ? [
        [data.learnerAndStaffAccounts, "Accounts in tenant"],
        [data.evidenceCount, "Teacher-reviewed evidence rows"],
        [data.practiceAverage, "Average reviewed practice score"],
        [data.practiceMinutes, "Recorded practice minutes"],
        [data.examCount, "Recorded assessment attempts"],
        [data.schoolworkSubmissions, "Schoolwork submissions"],
        [data.uploadedFiles, "Stored file records"],
        [data.malwareScannedFiles, "Files with clean scan"],
        [data.enrolledLearners, "Learners with active enrollments"],
        [data.activeLearningCourses, "Courses with active enrollments"],
        [data.completedCourseLessons, "Completed course lessons"],
        [data.courseAssessmentAttempts, "Course assessment attempts"],
        [data.teacherReviewedCourseAttempts, "Teacher-reviewed course attempts"],
        [data.contentIntakeItems, "Uploaded content resources"],
        [data.contentAwaitingReview, "Resources awaiting review"],
      ]
      : [
        [data.evidenceCount, "Teacher-reviewed evidence rows"],
        [`${data.practiceAverage}%`, "Average reviewed practice score"],
        [data.practiceMinutes, "Recorded practice minutes"],
        [data.examCount, "Assessment attempts"],
        [`${data.examAverage}%`, "Average attempt score"],
        [data.enrolledLearningCourses, "Enrolled learning courses"],
        [data.completedCourseLessons, "Completed course lessons"],
        [data.courseAssessmentAttempts, "Course assessment attempts"],
        [data.teacherReviewedCourseAttempts, "Teacher-reviewed course attempts"],
      ];
    const content = `<div class="sample-banner">${icon("chart")}<span>${escapeHtml(data.notice)} Scope: ${isTenant ? "signed-in tenant aggregate" : "your account only"}.</span></div><div class="spec-stats">${cards.map(([value, label]) => `<article class="spec-stat-card"><strong>${escapeHtml(String(value))}</strong><small>${escapeHtml(label)}</small></article>`).join("")}</div><section class="panel"><h2>Data and interpretation</h2><p>Values are calculated from PostgreSQL records and are scoped to this account or tenant. Empty data returns zero. This page does not infer student risk, mastery, performance forecasts, attendance, or financial outcomes.</p><div class="spec-record-actions"><a class="secondary-button" href="#analytics-studio">Open recorded analytics detail</a><a class="secondary-button" href="#audit-integrations">Open audit and backup tools</a></div></section>`;
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Analytics service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`, title, subtitle);
  }
}

function renderPlatformArchitecturePage() {
  const domains = [
    ["Browser application and API", "Node.js 22 · Express · static browser UI · authenticated account and tenant APIs", "Compose service"],
    ["EduPilot database", "PostgreSQL 16 · account, learning, billing, operation, and audit records", "Compose service"],
    ["Standalone Home School service", "Separate Node service and homeschool_service PostgreSQL database", "Compose service"],
    ["Upload malware scanning", "ClamAV clamd INSTREAM protocol; uploads fail closed if scanning is unavailable", "Compose service"],
    ["Encrypted database backups", "pg_dump custom archives · AES-256-GCM · 30-day local retention · CLI restore", "Operator workflow"],
  ];
  const stack = [
    ["Runtime", "Node.js 22 and Express 5"],
    ["Database", "PostgreSQL 16 with separate EduPilot and Home School databases"],
    ["File safety", "ClamAV 1.4 container; no upload is accepted without a clean response"],
    ["Backup format", "PostgreSQL custom dump encrypted using AES-256-GCM"],
    ["Local orchestration", "Docker Compose with persistent database, key, upload, recording, and backup storage"],
  ];
  return `<div class="sample-banner">${icon("shield")}<span>This is the local Docker Compose deployment actually supplied by the repository. It is not a public or production deployment; configure production TLS, secrets, access controls, monitoring, and recovery separately.</span></div><section class="panel">${cardHeader("Running local topology", '<span class="subtle-label">DOCKER COMPOSE · LOCAL ONLY</span>')}<div class="spec-record-list">${domains.map(([title, detail, status]) => renderHomeOperationsRecord(title, detail, status)).join("")}</div><p class="report-copy">Start the stack with <code>docker compose up --build</code>. PostgreSQL creates two separate databases; the Home School service remains a separate app. The ClamAV service is internal to the Compose network. Local encrypted backups are written to <code>private-backups/</code>.</p></section><section class="panel">${cardHeader("Implemented local stack")}<div class="spec-record-list">${stack.map(([title, detail]) => renderHomeOperationsRecord(title, detail, "Included in Compose")).join("")}</div></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Operational controls and limits")}<div class="spec-record-list">${renderHomeOperationsRecord("Upload scanning", "All Multer upload endpoints use ClamAV; a clean scan is required before storage or use.", "Fail closed")}${renderHomeOperationsRecord("Database backups", "Both configured PostgreSQL databases are encrypted, retained for 30 days, and verified before CLI restore.", "Local operator only")}${renderHomeOperationsRecord("Authorization", "Application APIs enforce roles and account/tenant filters; PostgreSQL row-level security and independent tenant-isolation certification are not configured.", "Application enforced")}</div></section><section class="panel">${cardHeader("Not included in this local deployment")}<div class="spec-record-list">${renderHomeOperationsRecord("Public hosting and TLS", "No public domain, certificate issuance, edge proxy, or secret manager is provisioned.", "Not deployed")}${renderHomeOperationsRecord("Redis, vector search, and worker queues", "The earlier proposed services are not part of this Compose stack.", "Not deployed")}${renderHomeOperationsRecord("Monitoring and alerting", "No external telemetry, incident response, or managed-service SLA is configured.", "Not deployed")}</div></section></div>`;
}

function renderDevelopmentRoadmapPage() {
  const phases = [
    ["1", "Multi-role education management", "Local foundation delivered", "Role apps, family linking, API access checks, tenant records, audit foundation"],
    ["2", "Curriculum and academic intelligence", "Partial · local", "Original course data, family plans, curriculum directory; no certified standards mapping"],
    ["3", "Adaptive assessment system", "Partial · local", "Course assessments and shared schoolwork; no secure proctoring or official grades"],
    ["4", "Gamification and competition engine", "Account records · limited", "Reward ledger exists; no cash value, public ranking, or validated competition"],
    ["5", "AI tutor and recommendation engine", "Provider adapter · configured separately", "Live AI requires private provider credentials and age/safety review"],
    ["6", "Knowledge graph and mastery engine", "Not started", "Concept dependencies, mastery uncertainty, and longitudinal evidence"],
    ["7", "Predictive analytics and student profiling", "Not started", "Validated analytics with human review and uncertainty"],
    ["8", "Family ecosystem and tutor marketplace", "Partial · local", "Family planner and legacy records; no tutor marketplace or payment settlement"],
    ["9", "Virtual laboratories and project learning", "Arithmetic preview only", "No scientific simulation, robotics execution, or physical measurement"],
    ["10", "Digital twin and autonomous planner", "Not started", "No autonomous scheduling or validated scenario forecast"],
    ["11", "Interoperability and learning passport", "Draft only", "No certified exchange schema or partner integration"],
    ["12", "Multi-tenant SaaS administration", "Local app boundary only", "No commercial onboarding, managed hosting, or independent tenant certification"],
  ];
  return `<div class="sample-banner">${icon("shield")}<span>Delivery status reflects what is implemented in this local repository. It is not a funded or scheduled commercial roadmap. Predictions and automated decisions require validation and adult oversight.</span></div><section class="panel">${cardHeader("Product phases and actual status", '<span class="subtle-label">12 PHASES · LOCAL LIMITATIONS SHOWN</span>')}<div class="spec-record-list">${phases.map(([phase, title, status, detail]) => renderHomeOperationsRecord(`Phase ${phase} · ${title}`, detail, status)).join("")}</div></section><section class="panel">${cardHeader("Foundation services")}<div class="adaptive-profile-grid"><div>${renderHomeOperationsRecord("Learning Intelligence Engine", "No validated mastery or prerequisite inference is deployed.", "Planned")}</div><div>${renderHomeOperationsRecord("Adaptive Decision Engine", "Recommendations require adult review; autonomous learner decisions are not deployed.", "Limited local preview")}</div><div>${renderHomeOperationsRecord("Achievement and Motivation Engine", "Account-backed rewards exist, but have no cash value and do not certify achievement.", "Limited local feature")}</div></div></section>`;
}

function renderAIAssistantLabPage() {
  const state = readLearningDemoState();
  const history = state.aiAssistantPreviews.map((item) => `<article class="assistant-preview-record"><div><span class="tag tag-blue">SCRIPTED SAMPLE</span><strong>${escapeHtml(item.helpStyle)} · ${escapeHtml(item.subject)}</strong><small>Question: ${escapeHtml(item.question)}</small><p>${escapeHtml(item.response)}</p><small>Source selected: ${escapeHtml(item.source)} · ${escapeHtml(item.createdAt)}</small></div></article>`).join("");
  return `<div class="sample-banner">${icon("shield")}<span>No AI model is connected. These local templates adapt to the selected help style and topic only; no prompt or attachment is sent or analyzed.</span></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Learning assistant preview")}<form class="mock-form" data-form="ai-assistant-preview"><div class="mock-fields"><label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Help style</span><select name="helpStyle">${["Explain a concept", "Give a hint", "Create practice questions", "Explain an incorrect answer"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Fictional topic or question</span><textarea name="question" rows="3" maxlength="300" placeholder="Use a fictional learning prompt" required></textarea></label><label class="mock-field"><span>Sample source</span><select name="source"><option>Grade 9 mathematics · sample lesson</option><option>Approved library excerpt · demo</option><option>No source selected</option></select></label><label class="mock-check"><input name="safetyReminder" type="checkbox" checked><span>Remind learner to ask a trusted adult about personal or urgent concerns</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Show scripted response</button></div></form><p class="demo-disclaimer">Generated practice prompts are draft templates, not verified questions or AI-generated content.</p></section><section class="panel">${cardHeader("Human support route")}<p class="report-copy">A real learning assistant needs an age-appropriate handoff to a parent, teacher, or safeguarding contact. This prototype does not monitor conversations.</p><div class="spec-record-actions"><a class="secondary-button" href="#support">Open academic support ${icon("arrow")}</a><a class="secondary-button" href="#notifications">Notification preview ${icon("arrow")}</a></div></section></div><section class="panel">${cardHeader("Session preview history")}<div class="assistant-preview-list">${history || '<p class="empty-state">No scripted assistant previews yet.</p>'}</div><p class="demo-disclaimer">Preview history is saved to your account and contains no generated model output.</p></section>`;
}

function renderLearningExperienceEditForm(item) {
  const ownerId = Number(item.ownerId);
  const isDiscussionPost = item.kind === "discussion-post";
  if (!ownerId || ownerId !== Number(currentApiUserId())
      || (isDiscussionPost && !["draft", "revision_requested"].includes(item.reviewStatus))) return "";
  const field = (label, name, value, options = {}) => {
    const type = options.type || "text";
    const maxLength = options.maxLength || 300;
    const required = options.required === false ? "" : "required";
    if (options.choices) {
      return `<label class="mock-field"><span>${escapeHtml(label)}</span><select name="${name}" ${required}>${options.choices.map((choice) => `<option ${String(value) === choice ? "selected" : ""}>${escapeHtml(choice)}</option>`).join("")}</select></label>`;
    }
    if (type === "textarea") {
      return `<label class="mock-field"><span>${escapeHtml(label)}</span><textarea name="${name}" rows="2" maxlength="${maxLength}" ${required}>${escapeHtml(String(value ?? ""))}</textarea></label>`;
    }
    return `<label class="mock-field"><span>${escapeHtml(label)}</span><input name="${name}" type="${type}" maxlength="${maxLength}" value="${escapeHtml(String(value ?? ""))}" ${required}></label>`;
  };
  let fields = "";
  if (item.kind === "preferences") {
    fields = field("Preferred interface language", "language", item.language, { choices: ["English", "Urdu", "Arabic", "Other"] })
      + field("Learning mode", "learningMode", item.learningMode, { choices: ["Online", "Download for offline · preview", "Text-first", "Project-based"] });
  } else if (item.kind === "offline-pack") {
    fields = field("Sample pack", "title", item.title, { choices: ["Mathematics · linear equations", "Reading · short stories", "Science · observation journal"] });
  } else if (item.kind === "flashcard") {
    fields = field("Prompt", "front", item.front, { maxLength: 100 })
      + field("Answer", "back", item.back, { type: "textarea", maxLength: 300 });
  } else if (item.kind === "discussion-post") {
    fields = field("Topic", "topic", item.topic, { choices: ["Study tips", "Project reflection", "Question for a teacher"] })
      + field("Post", "message", item.message, { type: "textarea", maxLength: 300 });
  } else if (item.kind === "virtual-lab") {
    fields = field("Trial A · centimeters", "trialA", item.trialA, { type: "number", maxLength: 5 })
      + field("Trial B · centimeters", "trialB", item.trialB, { type: "number", maxLength: 5 })
      + field("Observation note · optional", "observation", item.observation, { required: false, maxLength: 150 });
  }
  if (!fields) return "";
  const editButtons = isDiscussionPost
    ? '<button class="secondary-button" type="submit" name="intent" value="draft">Save draft</button><button class="button button-primary" type="submit" name="intent" value="submit">Submit / resubmit for review</button>'
    : '<button class="secondary-button" type="submit">Save changes</button>';
  return `<details class="family-record-edit"><summary>Edit your record</summary><form class="mock-form" data-form="learning-experience-update" data-kind="${escapeHtml(item.kind)}" data-record-id="${escapeHtml(item.id)}"><div class="mock-fields">${fields}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p>${editButtons}<button class="secondary-button" type="button" data-action="delete-learning-experience" data-record-id="${escapeHtml(item.id)}">Delete record</button></div></form></details>`;
}

function renderLearningExperiencePage(records = []) {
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
  state.offlinePacks = experienceRecords.filter((item) => item.kind === "offline-pack");
  state.discussionPosts = experienceRecords.filter((item) => item.kind === "discussion-post");
  state.virtualLabRuns = experienceRecords.filter((item) => item.kind === "virtual-lab");
  const flashcards = state.flashcards.map((item) => `<article class="learning-flashcard"><span class="tag tag-blue">ACCOUNT FLASHCARD</span><strong>${escapeHtml(item.front)}</strong><button class="secondary-button" type="button" data-action="flip-flashcard" data-front="${escapeHtml(item.front)}" data-back="${escapeHtml(item.back)}" data-flipped="false">Show answer</button>${renderLearningExperienceEditForm(item)}</article>`).join("");
  const packs = state.offlinePacks.map((item) => renderHomeOperationsRecord(
    item.title,
    `${item.size} sample resources · ${item.createdAt} · generated download contains text-only demo activities`,
    item.status,
    `<button class="secondary-button" type="button" data-action="download-offline-pack" data-pack-title="${escapeHtml(item.title)}">Download sample pack</button>${renderLearningExperienceEditForm(item)}`,
  )).join("");
  const posts = state.discussionPosts.map((item) => {
    const reviewHistory = item.reviews.map((review) => renderHomeOperationsRecord(
      `${review.reviewerName} · ${String(review.decision).replaceAll("_", " ")}`,
      `${review.note || "No review note."} · ${new Date(review.createdAt).toLocaleString()}`,
      "Review history",
    )).join("");
    const isModerator = ["teacher", "tutor", "admin", "system"].includes(currentApiUser()?.role);
    const actions = [
      item.flagged && isModerator && !["finalized", "removed"].includes(item.reviewStatus)
        ? `<form class="mock-form" data-form="discussion-review" data-record-id="${escapeHtml(item.id)}"><div class="mock-fields"><label class="mock-field"><span>Review note</span><textarea name="note" rows="2" maxlength="2000" ${item.reviewStatus === "revision_requested" ? "required" : ""}>${escapeHtml(item.reviews[item.reviews.length - 1]?.note || "")}</textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit" name="decision" value="request_changes">Request changes</button><button class="button button-primary" type="submit" name="decision" value="finalize">Finalize review</button><button class="secondary-button" type="submit" name="decision" value="remove">Remove post</button></div></form>`
        : "",
      item.reviewStatus ? `<span class="status-chip ${item.reviewStatus === "finalized" ? "status-complete" : item.reviewStatus === "removed" ? "status-locked" : "status-progress"}">${escapeHtml(item.reviewStatus.replaceAll("_", " "))}</span>` : "",
      renderLearningExperienceEditForm(item),
      item.ownerId !== Number(currentApiUserId()) && !item.flagged && !["finalized", "removed"].includes(item.reviewStatus)
        ? `<button class="secondary-button" type="button" data-action="flag-discussion" data-record-id="${escapeHtml(item.id)}">Report for review</button>`
        : "",
    ].join("");
    return `${renderHomeOperationsRecord(
    `${item.topic} · ${item.actorName || "Tenant learner"}`,
    `${item.message} · ${new Date(item.createdAt).toLocaleDateString()}`,
    item.flagged ? "Reported for moderator review" : item.reviewStatus === "draft" ? "Private draft" : "Tenant discussion post",
    actions,
  )}${reviewHistory ? `<section class="family-thread">${reviewHistory}</section>` : ""}`;
  }).join("");
  const labs = state.virtualLabRuns.map((item) => renderHomeOperationsRecord(
    item.title,
    `${item.summary} · ${item.createdAt}`,
    "Simulated · not measured",
    renderLearningExperienceEditForm(item),
  )).join("");
  const selectedLanguage = state.experiencePreferences.language;
  const selectedMode = state.experiencePreferences.learningMode;
  return `<div class="sample-banner">${icon("shield")}<span>Preferences, flashcards, packs, and lab calculations are saved to PostgreSQL under your account. Discussion posts are shared with tenant members. Text-only packs are original examples; posts do not send external notifications, language preferences do not translate content, and lab calculations are not scientific measurements.</span></div>
    <div class="adaptive-profile-grid">
      <section class="panel">${cardHeader("Learning preferences")}<p class="report-copy">Save a language and learning-mode preference to your account. This does not translate or change lesson content.</p><form class="mock-form" data-form="experience-preferences" data-record-id="${escapeHtml(preferenceRecord?.id || "")}"><div class="mock-fields">
        <label class="mock-field"><span>Preferred interface language</span><select name="language">${["English", "Urdu", "Arabic", "Other"].map((item) => `<option ${selectedLanguage === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label class="mock-field"><span>Learning mode</span><select name="learningMode">${["Online", "Download for offline · preview", "Text-first", "Project-based"].map((item) => `<option ${selectedMode === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save preferences</button></div></form></section>
      <section class="panel">${cardHeader("Offline learning packs")}<p class="report-copy">Prepare a text-only JSON file with fictional practice activities. It is not a licensed curriculum pack.</p><form class="mock-form" data-form="offline-pack"><div class="mock-fields">
        <label class="mock-field"><span>Sample pack</span><select name="pack">${["Mathematics · linear equations", "Reading · short stories", "Science · observation journal"].map((item) => `<option>${item}</option>`).join("")}</select></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Prepare sample pack</button></div></form><div class="spec-record-list">${packs || '<p class="empty-state">No sample packs prepared yet.</p>'}</div></section>
    </div>
    <div class="adaptive-profile-grid">
      <section class="panel">${cardHeader("Build a flashcard")}<form class="mock-form" data-form="flashcard"><div class="mock-fields">
        <label class="mock-field"><span>Prompt</span><input name="front" maxlength="100" placeholder="A short question or concept" required></label>
        <label class="mock-field"><span>Answer</span><textarea name="back" rows="2" maxlength="300" placeholder="A concise answer" required></textarea></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Add flashcard</button></div></form><div class="learning-flashcard-grid">${flashcards || '<p class="empty-state">No flashcards yet. Add one to start a local sample deck.</p>'}</div></section>
      <section class="panel">${cardHeader("Class discussion")}<p class="report-copy">Drafts are private to you. Publishing shares the post with signed-in members of this tenant; reporting sends it to the staff review queue, not an external moderator.</p><form class="mock-form" data-form="discussion-post"><div class="mock-fields">
        <label class="mock-field"><span>Topic</span><select name="topic">${["Study tips", "Project reflection", "Question for a teacher"].map((item) => `<option>${item}</option>`).join("")}</select></label>
        <label class="mock-field"><span>Post</span><textarea name="message" rows="3" maxlength="300" placeholder="Write a class discussion post (up to 300 characters)" required></textarea></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit" name="intent" value="draft">Save private draft</button><button class="button button-primary" type="submit" name="intent" value="submit">Publish to tenant discussion</button></div></form><div class="spec-record-list">${posts || '<p class="empty-state">No discussion posts yet.</p>'}</div></section>
    </div>
    <div class="adaptive-profile-grid">
      <section class="panel">${cardHeader("Virtual lab · paper-airplane comparison")}<p class="report-copy">Enter two distances from a safe, informal paper-airplane activity. This demo calculates only their mean and difference; it does not measure or validate an experiment.</p><form class="mock-form" data-form="virtual-lab"><div class="mock-fields">
        <label class="mock-field"><span>Trial A · centimeters</span><input name="trialA" type="number" min="0" max="10000" step="1" value="120" required></label>
        <label class="mock-field"><span>Trial B · centimeters</span><input name="trialB" type="number" min="0" max="10000" step="1" value="135" required></label>
        <label class="mock-field"><span>Observation note · optional</span><input name="observation" maxlength="150" placeholder="Fictional observation"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Calculate sample comparison</button></div></form><div class="spec-record-list">${labs || '<p class="empty-state">No sample lab comparisons yet.</p>'}</div></section>
      <section class="panel">${cardHeader("Related learning experiences")}<p class="report-copy">Continue with a saved project, view sample class options, or open learning-support previews.</p><div class="spec-record-actions"><a class="secondary-button" href="#home-projects">Project studio ${icon("arrow")}</a><a class="secondary-button" href="#live-classes">Live learning ${icon("arrow")}</a><a class="secondary-button" href="#support">Learning support ${icon("arrow")}</a><a class="secondary-button" href="#source-viewer">Library source preview ${icon("arrow")}</a></div></section>
    </div>`;
}

async function renderLearningExperienceService() {
  const app = document.querySelector("#app");
  const route = "learning-experience-hub";
  const title = specScreenByRoute[route]?.title ?? "Learning experiences";
  const subtitle = "ACCOUNT-PERSISTED ACTIVITIES · TENANT-SHARED DISCUSSIONS";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading learning experience records…</p></section>', title, subtitle);
  try {
    const data = await edupilotApi.request("/api/operations/records?route=learning-experience-hub");
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(renderLearningExperiencePage(data.records || []), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Learning experience service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`, title, subtitle);
  }
}

async function saveLearningExperienceRecord(kind, summary, data, recordId = "", intent = "submit") {
  const record = await edupilotApi.request(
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

function offlinePackDocument(title) {
  const activities = {
    "Mathematics · linear equations": [
      { title: "Balance both sides", prompt: "Solve x + 4 = 11. Show the same operation on each side.", answer: "x = 7; subtract 4 from both sides." },
      { title: "Check a solution", prompt: "Check x = 4 in 2x + 4 = 12.", answer: "Substitution gives 2 × 4 + 4 = 12." },
    ],
    "Reading · short stories": [
      { title: "Notice a detail", prompt: "Read a short story you already have. Record one detail that reveals the setting.", reflection: "Which words helped you picture the place?" },
      { title: "Retell the sequence", prompt: "Write three short events in the order they happen.", reflection: "What changed for the main character?" },
    ],
    "Science · observation journal": [
      { title: "Observe safely", prompt: "Choose an object or plant already available. Record three visible features without touching unknown substances.", reflection: "Which features did you observe directly?" },
      { title: "Compare", prompt: "Compare two observations made at different times.", reflection: "What changed, and what stayed the same?" },
    ],
  };
  return {
    title,
    format: "EduPilot text-only demo learning pack",
    notice: "Fictional example content for offline preview; not a licensed curriculum or verified assessment.",
    generatedAt: new Date().toISOString(),
    activities: activities[title] ?? [],
  };
}

const advancedRecommendationTypes = [
  "Curriculum", "Resource", "Difficulty", "Revision", "Career exploration",
  "Project", "Assessment", "Schedule", "Enrichment", "Intervention",
];

function renderLearningIntelligenceWorkspace() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const evidence = learning.learningEvidence.filter((item) => item && typeof item.topic === "string");
  const low = evidence.filter((item) => Number(item.score) < 70);
  const average = evidence.length ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0), 0) / evidence.length) : 0;
  const nodes = evidence.map((item) => {
    const mastery = Math.max(0, Math.min(100, Number(item.score) || 0));
    const relation = item.prerequisites || "No prerequisite recorded";
    return renderHomeOperationsRecord(
      `${item.subject} · ${item.topic}`,
      `${relation} → ${item.topic} · ${mastery}% sample · ${item.errorCategory || "Error type not classified"}`,
      mastery >= 80 ? "Strong sample" : mastery >= 60 ? "Developing sample" : "Adult review cue",
      `<button class="secondary-button" type="button" data-action="schedule-retention-review" data-topic="${escapeHtml(item.topic)}">Schedule spaced review</button>`,
    );
  }).join("");
  const retention = advanced.retentionReviews.map((item) => renderHomeOperationsRecord(
    item.topic,
    `Due ${item.dueDate} · interval ${item.intervalDays} day${item.intervalDays === 1 ? "" : "s"}`,
    item.status,
    item.status === "Due · demo"
      ? `<button class="secondary-button" type="button" data-action="complete-retention-review" data-review-id="${escapeHtml(item.id)}">Complete review</button>`
      : "",
  )).join("");
  const pace = evidence.length ? Math.round(evidence.reduce((sum, item) => sum + Number(item.timeMinutes || 0), 0) / evidence.length) : 0;
  return `<div class="sample-banner">${icon("shield")}<span>Learning Intelligence Engine · derived only from entered sample data. Review cues are not diagnoses or validated predictions; educators and guardians make real learning decisions.</span></div><div class="spec-stats"><article class="spec-stat-card"><strong>${evidence.length}</strong><small>Evidence nodes</small></article><article class="spec-stat-card"><strong>${average}%</strong><small>Average sample score</small></article><article class="spec-stat-card"><strong>${low.length}</strong><small>Foundational review cues</small></article><article class="spec-stat-card"><strong>${pace} min</strong><small>Average practice time</small></article></div><section class="panel">${cardHeader("Knowledge graph · prerequisites and concept links", '<span class="subtle-label">GRAPH BUILT FROM DEMO ENTRIES</span>')}<div class="spec-record-list">${nodes || '<p class="empty-state">Add skill evidence on the Learning profile to create graph nodes.</p>'}</div><p class="demo-disclaimer">Prerequisite labels are learner-entered text, not an independently validated subject ontology. Low scores highlight topics for human review; they do not prove a learning difficulty.</p></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Student intelligence profile")}<div class="spec-record-list">${renderHomeOperationsRecord("Academic strengths", evidence.filter((item) => Number(item.score) >= 80).map((item) => item.topic).join(", ") || "No high sample score recorded", "Sample")}${renderHomeOperationsRecord("Learning gaps", low.map((item) => `${item.topic} (${item.prerequisites || "prerequisite unknown"})`).join("; ") || "No review cue from entered scores", "Adult review only")}${renderHomeOperationsRecord("Assessment behavior", `${evidence.reduce((sum, item) => sum + Number(item.attempts || 0), 0)} entered attempts · ${evidence.reduce((sum, item) => sum + Number(item.incorrect || 0), 0)} entered errors`, "Sample records")}${renderHomeOperationsRecord("Learning pace and format", `${pace} average minutes · preferred ${learning.learningPreferences.pace} · ${learning.experiencePreferences.learningMode}`, "Learner selected")}${renderHomeOperationsRecord("Improvement history", `${evidence.reduce((sum, item) => sum + Number(item.score || 0) - Number(item.previousScore ?? item.score ?? 0), 0) >= 0 ? "+" : ""}${evidence.length ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0) - Number(item.previousScore ?? item.score ?? 0), 0) / evidence.length) : 0} average points · no forecast generated`, "Historical sample")}</div><p class="demo-disclaimer">Goal achievement probability, engagement decline, and academic risk are deliberately not inferred from these fictional samples.</p></section><section class="panel">${cardHeader("Adaptive lesson settings")}<form class="mock-form" data-form="advanced-adaptation"><div class="mock-fields"><label class="mock-field"><span>Content density</span><select name="contentDensity">${["Short chunks", "Balanced", "Detailed"].map((item) => `<option ${advanced.adaptationPreferences.contentDensity === item ? "selected" : ""}>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Question difficulty</span><select name="questionDifficulty">${["Foundational", "Practice", "Challenge"].map((item) => `<option ${advanced.adaptationPreferences.questionDifficulty === item ? "selected" : ""}>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Adaptation rule</span><select name="adaptationRule">${["Adult approval before change", "Suggest only", "Keep current sequence"].map((item) => `<option ${advanced.adaptationPreferences.adaptationRule === item ? "selected" : ""}>${item}</option>`).join("")}</select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save learning preferences</button></div></form><p class="report-copy">This control records a proposed preference only. No lesson or exam difficulty changes automatically.</p></section></div><section class="panel">${cardHeader("Retention engine · spaced-review queue", '<span class="subtle-label">DEMO INTERVALS · 1 / 3 / 7 / 14 DAYS</span>')}<p class="report-copy">Schedule a reminder from a sample concept. Completing a reminder advances its interval; this is a working UI simulation, not a validated memory model.</p><div class="spec-record-list">${retention || '<p class="empty-state">No revision reminders scheduled.</p>'}</div></section><div class="spec-record-actions"><a class="secondary-button" href="#adaptive-profile">Record or edit sample evidence ${icon("arrow")}</a><a class="secondary-button" href="#recommendation-center">Open recommendation agents ${icon("arrow")}</a><a class="secondary-button" href="#learning-systems">Open digital learning systems ${icon("arrow")}</a></div>`;
}

function renderErrorClassificationPanel() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const evidence = learning.learningEvidence.filter((item) => item && typeof item.id === "string");
  return `<section class="panel">${cardHeader("Error pattern review")}<p class="report-copy">Classify fictional responses as conceptual, procedural, or careless for a human-reviewed sample profile. Classifications are not inferred by the system.</p><form class="mock-form" data-form="advanced-error-classification"><div class="mock-fields"><label class="mock-field"><span>Evidence record</span><select name="evidenceId" required>${evidence.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.subject)} · ${escapeHtml(item.topic)}</option>`).join("")}</select></label><label class="mock-field"><span>Error category</span><select name="category"><option>Conceptual</option><option>Procedural</option><option>Calculation / careless</option><option>Not enough evidence</option></select></label><label class="mock-field"><span>Adult review note</span><input name="note" maxlength="160" placeholder="Optional context" /></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit" ${evidence.length ? "" : "disabled"}>Save classification</button></div></form><div class="spec-record-list">${evidence.map((item) => renderHomeOperationsRecord(`${item.subject} · ${item.topic}`, advanced.errorClassifications[item.id]?.note || "No note", advanced.errorClassifications[item.id]?.category || "Unclassified")).join("")}</div></section>`;
}

function renderRecommendationDecisionCenter() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const weakest = [...learning.learningEvidence].sort((a, b) => Number(a.score) - Number(b.score))[0];
  const rows = advanced.recommendationRuns.map((item) => `<article class="panel recommendation-workflow-card"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(item.engine)} ENGINE</span><h3>${escapeHtml(item.title)}</h3></div><span class="status-chip ${demoStatusClass(item.status)}">${escapeHtml(item.status)}</span></div><p>${escapeHtml(item.reason)}</p><div class="spec-record-list">${renderHomeOperationsRecord("Evidence", item.evidence, "Sample")}${renderHomeOperationsRecord("Outcome", item.outcome, `${item.difficulty} · ${item.minutes} min · ${item.priority}`)}${renderHomeOperationsRecord("Resources / success measure", `${item.resource} · success: ${item.successMetric}`, "Proposed")}</div><form class="mock-form" data-form="advanced-recommendation-edit" data-recommendation-id="${escapeHtml(item.id)}"><div class="mock-fields"><label class="mock-field"><span>Modify time (minutes)</span><input name="minutes" type="number" min="5" max="180" value="${Number(item.minutes)}" required></label><label class="mock-field"><span>Modify priority</span><select name="priority">${["Low", "Medium", "High"].map((priority) => `<option ${priority === item.priority ? "selected" : ""}>${priority}</option>`).join("")}</select></label><label class="mock-field"><span>Modify success measure</span><input name="successMetric" maxlength="120" value="${escapeHtml(item.successMetric)}" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Save changes</button><button class="button button-primary" type="button" data-action="approve-advanced-recommendation" data-recommendation-id="${escapeHtml(item.id)}">Approve to plan</button><button class="secondary-button" type="button" data-action="dismiss-advanced-recommendation" data-recommendation-id="${escapeHtml(item.id)}">Dismiss</button></div></form></article>`).join("");
  return `<div class="sample-banner">${icon("shield")}<span>Ten specialized recommendation types are demonstrated with transparent rules. These do not make autonomous academic decisions; a parent or educator must review suggestions before they change a plan.</span></div><section class="panel">${cardHeader("Generate a specialized recommendation", '<span class="subtle-label">RULE-BASED · ACCOUNT-SAVED DEMO</span>')}<form class="mock-form" data-form="advanced-recommendation"><div class="mock-fields"><label class="mock-field"><span>Recommendation engine</span><select name="engine">${advancedRecommendationTypes.map((name) => `<option>${name}</option>`).join("")}</select></label><label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science", "Life skills"].map((name) => `<option>${name}</option>`).join("")}</select></label><label class="mock-field"><span>Learner goal or topic</span><input name="topic" maxlength="100" value="${escapeHtml(weakest?.topic ?? "")}" required></label><label class="mock-field"><span>Difficulty</span><select name="difficulty">${["Foundational", "Guided", "Practice", "Stretch"].map((name) => `<option>${name}</option>`).join("")}</select></label><label class="mock-field"><span>Estimated minutes</span><input name="minutes" type="number" min="5" max="180" value="20" required></label><label class="mock-field"><span>Priority</span><select name="priority">${["Low", "Medium", "High"].map((name) => `<option>${name}</option>`).join("")}</select></label><label class="mock-field"><span>Expected outcome</span><input name="outcome" maxlength="160" placeholder="Observable learning outcome" required></label><label class="mock-field"><span>Suggested resource</span><input name="resource" maxlength="120" placeholder="Worked example, reading or activity" required></label><label class="mock-field"><span>Success measure</span><input name="successMetric" maxlength="120" placeholder="How a learner can show progress" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Generate recommendation</button></div></form></section><section class="panel">${cardHeader(`Recommendation review queue · ${advanced.recommendationRuns.length}`)}<div class="adaptive-profile-grid">${rows || '<p class="empty-state">Generate a recommendation to begin the review workflow.</p>'}</div></section>`;
}

function renderCompetitionCenter() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const currencies = [
    ["XP", learning.rewards.xp, "Experience"],
    ["Coins", learning.rewards.coins, "Demo marketplace"],
    ["Gems", advanced.currencies.gems, "Achievement currency"],
    ["Skill points", advanced.currencies.skillPoints, "Adult-reviewed skills"],
    ["Reputation", advanced.currencies.reputation, "Contribution"],
    ["Mastery points", advanced.currencies.masteryPoints, "Verified mastery only"],
  ];
  const achievements = [
    ["Hidden", "Discover a secret learning milestone."], ["Progressive", "Earn the next level in a skill series."],
    ["Seasonal", "Join a time-limited learning league."], ["Rare", "Complete an exceptional challenge."],
    ["Subject mastery", "Demonstrate a reviewed subject competency."], ["Team", "Complete a shared group goal."],
    ["Community", "Contribute an educator-approved resource."], ["Consistency", "Build a steady long-term habit."],
    ["Innovation", "Create an original project."], ["Personal improvement", "Show progress against your own baseline."],
  ];
  const competitions = advanced.competitions.map((item) => renderHomeOperationsRecord(
    `${item.title} · ${item.category}`,
    `${item.group} · ${item.accessibility} · ${item.safety} · ${item.status}`,
    item.status,
  )).join("");
  const store = [
    ["educational-game", "Educational game access", 30],
    ["avatar", "Avatar customization", 25],
    ["theme", "Profile theme", 40],
    ["collectible", "Digital collectible", 20],
    ["extra-activity", "Extra learning activity", 35],
    ["family-reward", "Parent-approved real-world reward", 60],
    ["certificate", "Special certificate preview", 50],
  ];
  return `<div class="sample-banner">${icon("shield")}<span>Demo achievement economy. Sample currencies have no cash value; real-world rewards, rankings, and competitions require guardian controls, privacy review, accessibility checks, and anti-cheating policy.</span></div><section class="panel">${cardHeader("Six reward currencies", '<span class="subtle-label">LOCAL DEMO BALANCES</span>')}<div class="spec-stats">${currencies.map(([name, value, note]) => `<article class="spec-stat-card"><strong>${Number(value).toLocaleString()}</strong><small>${escapeHtml(name)} · ${escapeHtml(note)}</small></article>`).join("")}</div><p class="demo-disclaimer">Skill points and reputation are only awarded by this demo's review/contribution actions; mastery points stay locked because sample data is not verified.</p></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Configurable ranking dimensions")}<p class="report-copy">Adjust sample weights; ranking fairness is not assumed to have a universal formula.</p><form class="mock-form" data-form="advanced-ranking"><div class="mock-fields">${Object.entries(advanced.rankingWeights).map(([key, weight]) => `<label class="mock-field"><span>${escapeHtml({academic:"Academic excellence",improvement:"Learning improvement",consistency:"Consistency",mastery:"Mastery",creativity:"Creativity",problemSolving:"Problem solving",collaboration:"Collaboration",challengeCompletion:"Challenge completion"}[key])} (%)</span><input type="number" name="${key}" min="0" max="100" value="${Number(weight)}" required></label>`).join("")}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save ranking weights</button></div></form><p class="demo-disclaimer">Weights are configurable demo settings; they do not publish or change the leaderboard.</p></section><section class="panel">${cardHeader("Competition entry")}<form class="mock-form" data-form="advanced-competition"><div class="mock-fields"><label class="mock-field"><span>Competition</span><select name="title">${["Weekly academic tournament", "Inter-school learning event", "Subject championship", "Mathematics Olympiad mode", "Science challenge", "Reading competition", "Coding competition", "Team-versus-team challenge", "Seasonal learning league"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Category</span><select name="category">${["Mathematics", "Science", "Reading", "Coding", "Creative project", "Team challenge"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Age / grade group</span><select name="group">${["Age 8–10 · sample", "Age 11–14 · sample", "Age 15–17 · sample", "Same-grade group · sample"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Accessibility support</span><select name="accessibility">${["Extra time", "Screen-reader friendly", "Low-stimulation mode", "Standard accommodations"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Parent participation</span><select name="safety">${["Guardian approval required", "Private practice only", "Guardian approved · demo"].map((item) => `<option>${item}</option>`).join("")}</select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save competition entry</button></div></form></section></div><section class="panel">${cardHeader("Competition activity and safeguards")}<div class="spec-record-list">${competitions || '<p class="empty-state">No competition entries. Entries are private account-saved previews.</p>'}</div>${renderHomeOperationsRecord("Fair play safeguards", "Age grouping, accessibility settings, guardian participation, and review status are attached to each entry.", "Preview")}${renderHomeOperationsRecord("Anti-cheating", "No proctoring or cheating detection is performed; production controls require privacy and accessibility review.", "Not connected")}</section><section class="panel">${cardHeader("Reward marketplace")}<div class="student-store-grid">${store.map(([id,title,cost]) => `<article class="student-store-item"><h3>${escapeHtml(title)}</h3><p>${id === "family-reward" ? "Requires adult approval in this demo." : "Fictional, non-transferable reward preview."}</p><div><strong>${cost}</strong><small>demo coins</small></div><button class="secondary-button" type="button" data-action="advanced-redeem-reward" data-reward-id="${id}" data-reward-cost="${cost}" data-reward-title="${escapeHtml(title)}">Request / redeem</button></article>`).join("")}</div><p class="demo-disclaimer">Real-world rewards create a pending parent request only and never charge or contact anyone.</p></section><section class="panel">${cardHeader("Achievement taxonomy · all ten types")}<div class="spec-record-list">${achievements.map(([title, detail], index) => renderHomeOperationsRecord(title, detail, `Type ${index + 1} · preview`)).join("")}</div></section>`;
}

function renderLocalTimedExamPanel() {
  return `<section class="panel">${cardHeader("Timed local exam attempt", '<span class="subtle-label">SERVER-RECORDED · NOT CERTIFIED</span>')}<p class="report-copy">Start a 30-minute local sample exam. The server enforces the deadline and stores submitted scores in PostgreSQL.</p><button class="secondary-button" type="button" data-action="start-local-exam">${icon("clipboard")} Start local exam</button><div id="local-exam-output" class="spec-record-list" aria-live="polite"></div></section>`;
}

function renderAssessmentIntelligence(data = {}) {
  const attempts = data.attempts || [];
  const rows = attempts.map((attempt) => {
    const diagnostic = attempt.assessment.kind === "diagnostic";
    const score = diagnostic
      ? "Diagnostic · not graded"
      : attempt.finalScore === null ? `${attempt.provisionalScore}% · provisional` : `${attempt.finalScore}% · teacher reviewed`;
    const status = attempt.status.replaceAll("_", " ");
    const learner = attempt.learner?.name ? ` · ${attempt.learner.name}` : "";
    const reviewer = attempt.reviewer ? ` · reviewed by ${attempt.reviewer}` : "";
    return `<article class="spec-record"><span class="spec-record-mark">${icon("clipboard")}</span><span class="spec-record-copy"><strong>${escapeHtml(attempt.assessment.title)}</strong><small>${escapeHtml(attempt.course.title)} · ${escapeHtml(attempt.course.subject)} · ${escapeHtml(attempt.assessment.kind)}${escapeHtml(learner)}</small><small>${escapeHtml(score)} · submitted ${escapeHtml(new Date(attempt.submittedAt).toLocaleString())}${escapeHtml(reviewer)}</small>${attempt.feedback ? `<small>Feedback: ${escapeHtml(attempt.feedback)}</small>` : ""}</span><span class="status-chip ${demoStatusClass(status)}">${escapeHtml(status)}</span></article>`;
  }).join("");
  const role = currentApiUser()?.role;
  const educatorLink = ["teacher", "tutor", "admin"].includes(role)
    ? '<a class="secondary-button" href="#marking-queue">Open assigned review queue</a>'
    : "";
  return `<div class="sample-banner">${icon("shield")}<span>${escapeHtml(data.notice || "Assessment summaries come from recorded course-assessment attempts. Automatically scored results remain provisional until reviewed by assigned course staff.")}</span></div>
    <div class="spec-stats"><article class="spec-stat-card"><strong>${Number(data.counts?.total || 0)}</strong><small>Recorded attempts</small></article><article class="spec-stat-card"><strong>${Number(data.counts?.pending || 0)}</strong><small>Awaiting review</small></article><article class="spec-stat-card"><strong>${Number(data.counts?.needsRevision || 0)}</strong><small>Needs revision</small></article><article class="spec-stat-card"><strong>${Number(data.counts?.reviewed || 0)}</strong><small>Teacher reviewed</small></article></div>
    <section class="panel">${cardHeader("Recorded assessment activity", '<span class="subtle-label">LIVE COURSE DATA</span>')}<div class="spec-record-list">${rows || '<p class="empty-state">No recorded course-assessment attempts are available for this account.</p>'}</div><div class="spec-record-actions">${educatorLink}</div></section>`;
}

async function renderAssessmentIntelligenceService() {
  const app = document.querySelector("#app");
  const route = "assessment-intelligence";
  const title = specScreenByRoute[route]?.title ?? "Assessment intelligence";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading recorded assessment data…</p></section>', title, "RECORDED COURSE ASSESSMENTS");
  try {
    const data = await edupilotApi.request("/api/learning/assessment-intelligence");
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(renderAssessmentIntelligence(data), title, "RECORDED COURSE ASSESSMENTS · PROVISIONAL SCORES IDENTIFIED");
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Assessment data unavailable</h2><p role="alert">${escapeHtml(error.message)}</p></section>`, title, "RECORDED COURSE ASSESSMENTS");
  }
}

function renderTutorAgentHub() {
  const advanced = readAdvancedFeatureState();
  const agents = [
    ["Personal tutor", "Explains a lesson at learner-selected level"], ["Mathematics tutor", "Step-by-step examples and hints"],
    ["Science tutor", "Concepts, observation and experiment safety"], ["Language tutor", "Grammar, reading and writing"],
    ["Coding mentor", "Practice prompts and debugging guidance"], ["Homework assistant", "Guided steps, not answer substitution"],
    ["Exam coach", "Preparation checklist and revision plan"], ["Research assistant", "Age-appropriate research scaffolds"],
    ["Reading assistant", "Comprehension and vocabulary"], ["Creativity coach", "Project brainstorming and reflection"],
    ["Parent assistant", "Sample progress summary and support ideas"], ["Teacher assistant", "Lesson, assignment and rubric drafts"],
  ];
  const sessions = advanced.tutorSessions.map((item) => renderHomeOperationsRecord(
    `${item.agent} · ${item.subject}`,
    `Prompt: ${item.prompt} · Response: ${item.response} · ${item.createdAt}`,
    "Scripted response · demo",
  )).join("");
  return `<div class="sample-banner">${icon("shield")}<span>Specialist assistant workflows use local response templates only. Attachments are filename metadata; audio, speech, images, handwriting, model reasoning, and translation are never analyzed or sent.</span></div><section class="panel">${cardHeader("Specialized education agents · 12 roles")}<div class="adaptive-profile-grid">${agents.map(([name,detail]) => `<article class="student-challenge-card"><span class="tag tag-blue">SCRIPTED ROLE</span><h3>${escapeHtml(name)}</h3><p>${escapeHtml(detail)}</p></article>`).join("")}</div></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Start an assistant session")}<form class="mock-form" data-form="advanced-tutor"><div class="mock-fields"><label class="mock-field"><span>Assistant</span><select name="agent">${agents.map(([name]) => `<option>${escapeHtml(name)}</option>`).join("")}</select></label><label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "Science", "English", "Coding", "Creative project", "Parent support"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Explanation style</span><select name="style">${["Step by step", "Hint first", "Worked example", "Short summary", "Ask a follow-up"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Fictional learning prompt</span><textarea name="prompt" rows="3" maxlength="500" required></textarea></label><label class="mock-field"><span>Attachment metadata only</span><input name="attachment" type="file" accept="image/*,audio/*,.png,.jpg,.jpeg,.wav,.mp3"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Show scripted assistant response</button></div></form></section><section class="panel">${cardHeader("Multimodal and safety controls")}<div class="spec-record-list">${["Voice conversation · not connected","Speech-to-text / text-to-speech · not connected","Image question solving · not connected","Handwriting recognition · not connected","Interactive whiteboard · not connected","Multilingual explanation · preference only","Follow-up context · session preview"].map((item) => renderHomeOperationsRecord(item, "Capability preview; no media is processed.", "Not connected")).join("")}</div><label class="mock-check"><input type="checkbox" checked disabled><span>Age-appropriate content reminder (visual safeguard only)</span></label><label class="mock-check"><input type="checkbox" checked disabled><span>Parent controls and human handoff reminder</span></label><a class="secondary-button" href="#support">Open human support route ${icon("arrow")}</a></section></div><section class="panel">${cardHeader("Session history")}<div class="spec-record-list">${sessions || '<p class="empty-state">No assistant preview sessions recorded.</p>'}</div></section>`;
}

function renderDemoFamilyLearningInsights() {
  const home = readHomeOperationsState();
  const advanced = readAdvancedFeatureState();
  const learning = readLearningDemoState();
  const active = home.profiles.find((item) => item.id === home.activeProfileId) ?? home.profiles[0];
  const overdueGoals = home.goals.filter((item) => item.profileId === active?.id && item.status?.startsWith("Active")
    && item.reviewDate && item.reviewDate < new Date().toISOString().slice(0, 10));
  const activeAssignments = home.assignments.filter((item) => item.profileId === active?.id && !/complete|graded/i.test(item.status ?? ""));
  const weeklyHours = Number(home.academicPlans?.[active?.id]?.weeklyHours ?? 0);
  const blocks = home.calendar.filter((item) => item.profileId === active?.id);
  const dailyLoad = blocks.length / 5;
  const loadStatus = !blocks.length ? "No schedule data"
    : dailyLoad > 4 ? "Review workload · sample"
      : weeklyHours > 0 && weeklyHours <= 20 ? "Within entered family target" : "Discuss with family";
  const supportEvidence = learning.learningEvidence.filter((item) => Number(item.score) < 70);
  const meetings = advanced.familyMeetings.map((item) => renderHomeOperationsRecord(
    `${item.date} · ${item.topic}`,
    `${item.attendees} · ${item.note}`,
    "Meeting planned · not sent",
  )).join("");
  const approvals = advanced.familyApprovals.map((item) => renderHomeOperationsRecord(
    item.activity,
    `${item.learner} · ${item.reason}`,
    item.status,
    item.status === "Awaiting approval" ? `<button class="secondary-button" type="button" data-action="review-family-approval" data-approval-id="${escapeHtml(item.id)}">Approve activity</button>` : "",
  )).join("");
  return `<div class="sample-banner">${icon("shield")}<span>Family insights use local fictional records to surface planning prompts—not diagnoses, predictions, or judgments about a child. Review the context with the learner.</span></div><div class="spec-stats"><article class="spec-stat-card"><strong>${home.profiles.length}</strong><small>Linked demo learners</small></article><article class="spec-stat-card"><strong>${overdueGoals.length}</strong><small>Goals past review date</small></article><article class="spec-stat-card"><strong>${activeAssignments.length}</strong><small>Open assignments</small></article><article class="spec-stat-card"><strong>${escapeHtml(loadStatus)}</strong><small>Weekly schedule check</small></article></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader(`Family learning insights · ${escapeHtml(active?.name ?? "No learner")}`)}<div class="spec-record-list">${renderHomeOperationsRecord("Additional support conversation", supportEvidence.length ? `${supportEvidence.map((item) => `${item.topic} (${item.score}% sample)`).join(", ")} · ask what support feels helpful` : "No low sample score cue; check in directly with the learner.", "Human review only")}${renderHomeOperationsRecord("Overdue family goals", overdueGoals.map((item) => item.title).join(", ") || "No goals currently past their review date.", overdueGoals.length ? "Review together" : "On track · sample")}${renderHomeOperationsRecord("Activities and improvement", learning.learningEvidence.filter((item) => Number(item.score) > Number(item.previousScore ?? item.score)).map((item) => `${item.topic} +${Number(item.score) - Number(item.previousScore)} points`).join(", ") || "No positive comparison entered.", "Self-entered evidence")}${renderHomeOperationsRecord("Schedule realism", `${blocks.length} calendar items · average ${dailyLoad.toFixed(1)} daily blocks · target ${weeklyHours || "not set"} weekly hours`, loadStatus)}${renderHomeOperationsRecord("Subjects needing attention", supportEvidence.map((item) => `${item.subject} · ${item.topic}`).join(", ") || "No sample cue identified.", "Review with learner")}</div></section><section class="panel">${cardHeader("Parent-approved screen time and safety")}<form class="mock-form" data-form="advanced-family-controls"><div class="mock-fields"><label class="mock-field"><span>Daily screen-time budget (minutes)</span><input name="dailyScreenMinutes" type="number" min="0" max="720" value="${Number(advanced.familyControls.dailyScreenMinutes)}" required></label><label class="mock-check"><input name="adultApprovalRequired" type="checkbox" ${advanced.familyControls.adultApprovalRequired ? "checked" : ""}><span>Require parent approval for new apps and online activities</span></label><label class="mock-check"><input name="safetyReminder" type="checkbox" ${advanced.familyControls.safetyReminder ? "checked" : ""}><span>Show child safety and trusted-adult reminders</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save family controls</button></div></form><p class="demo-disclaimer">Controls are account preferences; they do not enforce device usage, filter content, or monitor a child.</p></section></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Plan a parent-teacher meeting")}<form class="mock-form" data-form="advanced-family-meeting"><div class="mock-fields"><label class="mock-field"><span>Meeting date</span><input name="date" type="date" required></label><label class="mock-field"><span>Topic</span><select name="topic">${["Learning plan review", "Tutor check-in", "Portfolio feedback", "Schedule and wellbeing", "Assessment support"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Attendees</span><input name="attendees" maxlength="100" placeholder="Parent and teacher · sample" required></label><label class="mock-field"><span>Notes</span><input name="note" maxlength="160" placeholder="Optional preparation note"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save meeting plan</button></div></form><div class="spec-record-list">${meetings || '<p class="empty-state">No meeting plans created.</p>'}</div></section><section class="panel">${cardHeader("Learning activity approvals")}<form class="mock-form" data-form="advanced-family-approval"><div class="mock-fields"><label class="mock-field"><span>Activity / app / purchase</span><input name="activity" maxlength="100" required></label><label class="mock-field"><span>Learner</span><select name="learner">${home.profiles.map((profile) => `<option>${escapeHtml(profile.name)}</option>`).join("")}</select></label><label class="mock-field"><span>Reason and safety note</span><input name="reason" maxlength="160" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Request parent approval</button></div></form><div class="spec-record-list">${approvals || '<p class="empty-state">No activity approval requests.</p>'}</div></section></div><section class="panel">${cardHeader("Family connections")}<div class="spec-record-actions"><a class="secondary-button" href="#family-records">Manage child profiles ${icon("arrow")}</a><a class="secondary-button" href="#family-planner">Family calendar and goals ${icon("arrow")}</a><a class="secondary-button" href="#family-rewards">Reward approvals ${icon("arrow")}</a><a class="secondary-button" href="#parent-monitoring">Parent monitoring ${icon("arrow")}</a></div></section>`;
}

function renderFamilyLearningInsights(data = {}) {
  const learners = data.learners || [];
  const totals = learners.reduce((sum, learner) => ({
    overdueGoals: sum.overdueGoals + learner.overdueGoals,
    activeGoals: sum.activeGoals + learner.activeGoals,
    academicPlans: sum.academicPlans + learner.academicPlans,
    pendingAssessments: sum.pendingAssessments + learner.pendingAssessments,
    assignedSchoolwork: sum.assignedSchoolwork + learner.assignedSchoolwork,
  }), { overdueGoals: 0, activeGoals: 0, academicPlans: 0, pendingAssessments: 0, assignedSchoolwork: 0 });
  const learnerCards = learners.map((learner) => `<article class="panel">
    <div class="section-heading"><div><span class="tag tag-blue">LINKED LEARNER</span><h3>${escapeHtml(learner.learnerName)}</h3></div></div>
    <div class="spec-stats">
      <article class="spec-stat-card"><strong>${learner.activeGoals}</strong><small>Active family goals</small></article>
      <article class="spec-stat-card"><strong>${learner.overdueGoals}</strong><small>Goals past review date</small></article>
      <article class="spec-stat-card"><strong>${learner.assignedSchoolwork}</strong><small>Published assignments / exams</small></article>
      <article class="spec-stat-card"><strong>${learner.pendingAssessments}</strong><small>Assessment attempts awaiting review</small></article>
    </div>
    <div class="spec-record-list">
      ${renderHomeOperationsRecord("Academic plans", `${learner.academicPlans} submitted or reviewed plan record(s)`, "Saved family records")}
      ${renderHomeOperationsRecord("Learning resources", `${learner.learningResources} submitted or reviewed resource record(s)`, "Saved family records")}
      ${renderHomeOperationsRecord("Assessment attempts", `${learner.reviewedAssessments} teacher-reviewed · ${learner.pendingAssessments} awaiting review`, "Course records")}
      ${renderHomeOperationsRecord("Family submissions", `${learner.sharedRecords} submitted or reviewed record(s)`, "Saved family records")}
    </div>
  </article>`).join("");
  return `<div class="sample-banner">${icon("shield")}<span>${escapeHtml(data.notice || "Family insights summarize recorded goals, submissions, assigned schoolwork, and assessment attempts. They do not diagnose, predict outcomes, or issue official grades.")}</span></div>
    <div class="spec-stats">
      <article class="spec-stat-card"><strong>${learners.length}</strong><small>Linked learners</small></article>
      <article class="spec-stat-card"><strong>${totals.activeGoals}</strong><small>Active goals</small></article>
      <article class="spec-stat-card"><strong>${totals.overdueGoals}</strong><small>Goals due for review</small></article>
      <article class="spec-stat-card"><strong>${totals.pendingAssessments}</strong><small>Assessment attempts awaiting review</small></article>
    </div>
    <section class="panel">${cardHeader("Family learning activity", '<span class="subtle-label">LIVE SAVED RECORDS</span>')}<div class="adaptive-profile-grid">${learnerCards || '<p class="empty-state">No approved learners are linked to this parent account.</p>'}</div>
    <div class="spec-record-actions"><a class="secondary-button" href="#family-planner">Open family goals and planner</a><a class="secondary-button" href="#family-records">Review family submissions</a><a class="secondary-button" href="#exams-reports">Open assigned schoolwork</a></div>
    <p class="demo-disclaimer">Assessment scores remain provisional until an assigned educator completes review. These counts are descriptive only and do not determine learner ability or progress.</p></section>`;
}

async function renderFamilyInsightsService() {
  const app = document.querySelector("#app");
  const route = "family-insights";
  const title = specScreenByRoute[route]?.title ?? "Family learning insights";
  if (currentApiUser()?.role !== "parent") {
    app.innerHTML = renderShell('<section class="panel"><h2>Parent access required</h2><p>Family insights are available only to a signed-in parent with linked learners.</p></section>', title, "PRIVATE FAMILY DATA");
    return;
  }
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading linked family records…</p></section>', title, "PRIVATE FAMILY DATA · LIVE SCHOOLWORK AND ASSESSMENTS");
  try {
    const data = await edupilotApi.request("/api/family/insights");
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(renderFamilyLearningInsights(data), title, "PRIVATE FAMILY DATA · LIVE SCHOOLWORK AND ASSESSMENTS");
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Family insights unavailable</h2><p role="alert">${escapeHtml(error.message)}</p></section>`, title, "PRIVATE FAMILY DATA");
  }
}

function renderExperientialStudio() {
  const advanced = readAdvancedFeatureState();
  const categories = ["STEM lab", "Robotics and electronics", "Coding lab", "Science experiment", "Creative studio", "Research project", "Entrepreneurship and finance", "Critical thinking", "Life skills"];
  const projects = advanced.projects.map((item) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(item.category)}</span><h3>${escapeHtml(item.title)}</h3></div><span class="status-chip ${demoStatusClass(item.status)}">${escapeHtml(item.status)}</span></div><p>${escapeHtml(item.goal)}</p><div class="spec-record-list">${renderHomeOperationsRecord("Skill evidence", item.skills, "Not verified")}${renderHomeOperationsRecord("Rubric", `${item.rubric} · mentor ${item.mentor}`, item.feedback ? `${item.reviewer}: ${item.feedback}` : "Waiting for review")}${renderHomeOperationsRecord("Evidence attachment", item.attachment || "No file metadata", "Local metadata only")}</div><form class="mock-form" data-form="advanced-project-feedback" data-project-id="${escapeHtml(item.id)}"><div class="mock-fields"><label class="mock-field"><span>Mentor feedback</span><textarea name="feedback" rows="2" maxlength="400" required>${escapeHtml(item.feedback || "")}</textarea></label><label class="mock-field"><span>Reviewer</span><input name="reviewer" maxlength="80" value="${escapeHtml(item.reviewer || "")}" placeholder="Parent or teacher" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save mentor feedback</button><button class="button button-primary" type="button" data-action="recognize-project" data-project-id="${escapeHtml(item.id)}" ${item.status === "Skill recognized · demo" ? "disabled" : ""}>${item.status === "Skill recognized · demo" ? "Skill recognized" : "Adult review · recognize skill"}</button></div></form></article>`).join("");
  return `<div class="sample-banner">${icon("shield")}<span>Project studio sample. Follow age-appropriate safety guidance; no physical experiment, code execution, robotics hardware, mentor contact, or file upload occurs here.</span></div><section class="panel">${cardHeader("Create an experiential learning project")}<form class="mock-form" data-form="advanced-project"><div class="mock-fields"><label class="mock-field"><span>Project type</span><select name="category">${categories.map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Project title</span><input name="title" maxlength="100" required></label><label class="mock-field"><span>Learning goal</span><textarea name="goal" rows="2" maxlength="240" required></textarea></label><label class="mock-field"><span>Skills to demonstrate</span><input name="skills" maxlength="160" placeholder="e.g. planning, measurement, iteration" required></label><label class="mock-field"><span>Project rubric</span><select name="rubric">${["Planning · making · reflection", "Research · sources · presentation", "Reasoning · solution · explanation", "Creativity · iteration · communication", "Safety · observation · evidence"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Mentor / reviewer label</span><input name="mentor" maxlength="80" placeholder="Parent or teacher · sample" required></label><label class="mock-field"><span>Evidence upload · filename only</span><input name="attachment" type="file" accept="image/*,.pdf,.txt"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save project draft</button></div></form></section><section class="panel">${cardHeader(`Project portfolio · ${advanced.projects.length}`)}<div class="adaptive-profile-grid">${projects || '<p class="empty-state">Create a draft to start the sample project portfolio.</p>'}</div><p class="demo-disclaimer">Only an adult-review action awards demo skill points. It does not certify a competency; files remain on-device and are not attached to the record.</p></section><section class="panel">${cardHeader("Portfolio connections")}<div class="spec-record-actions"><a class="secondary-button" href="#home-projects">Home School activities ${icon("arrow")}</a><a class="secondary-button" href="#development-library">Development portfolio ${icon("arrow")}</a><a class="secondary-button" href="#learning-systems">Learning passport preview ${icon("arrow")}</a></div></section>`;
}

function renderAdvancedAnalyticsStudio() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const home = readHomeOperationsState();
  const subjects = [...new Set([...learning.learningEvidence.map((item) => item.subject), "Mathematics", "Science", "English", "Computer Science"])].slice(0, 8);
  const subjectStats = subjects.map((subject) => {
    const records = learning.learningEvidence.filter((item) => item.subject === subject);
    const score = records.length ? Math.round(records.reduce((sum, item) => sum + Number(item.score || 0), 0) / records.length) : 0;
    return { subject, score, count: records.length };
  });
  const maxScore = Math.max(100, ...subjectStats.map((item) => item.score));
  const recommendations = advanced.recommendationRuns;
  const accepted = recommendations.filter((item) => item.status === "Approved · demo").length;
  const completedPlans = learning.planItems.filter((item) => item.status === "Complete").length;
  const heatmap = subjectStats.map((item) => `<div class="adaptive-subject-row"><span><strong>${escapeHtml(item.subject)}</strong><small>${item.count} evidence item${item.count === 1 ? "" : "s"}</small></span><strong>${item.count ? `${item.score}%` : "—"}</strong><div class="progress-track"><i style="width:${Math.min(100, item.score)}%;background:${item.score >= 80 ? "#2a9d8f" : item.score >= 60 ? "#e9c46a" : "#e76f51"}"></i></div></div>`).join("");
  const trend = learning.learningEvidence.map((item) => `<div class="spec-record"><span class="spec-record-mark">${icon("chart")}</span><span class="spec-record-copy"><strong>${escapeHtml(item.subject)} · ${escapeHtml(item.topic)}</strong><small>${Number(item.previousScore ?? item.score)}% → ${Number(item.score)}% · ${Number(item.score) - Number(item.previousScore ?? item.score) >= 0 ? "+" : ""}${Number(item.score) - Number(item.previousScore ?? item.score)} points · sample only</small></span></div>`).join("");
  const currencies = advanced.currencies;
  return `<div class="sample-banner">${icon("shield")}<span>Analytics are calculated from fictional session evidence. Charts describe the entered demo data; no validated prediction, risk score, or official learner comparison is produced.</span></div><div class="spec-stats"><article class="spec-stat-card"><strong>${learning.learningEvidence.length}</strong><small>Academic evidence rows</small></article><article class="spec-stat-card"><strong>${completedPlans}/${learning.planItems.length}</strong><small>Plan activity completion</small></article><article class="spec-stat-card"><strong>${accepted}/${recommendations.length}</strong><small>Recommendation demo approvals</small></article><article class="spec-stat-card"><strong>${home.profiles.length}</strong><small>Family demo profiles</small></article></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Subject mastery heatmap · sample scores")}<div class="adaptive-subject-list">${heatmap}</div><p class="demo-disclaimer">Color bands are illustrative thresholds, not mastery certification.</p></section><section class="panel">${cardHeader("Skill radar · sample competencies")}<div class="spec-record-list">${subjectStats.map((item) => renderHomeOperationsRecord(item.subject, item.count ? `${item.score}% average sample score` : "No evidence", item.count ? "Entered evidence" : "Empty")).join("")}</div><p class="demo-disclaimer">The list shows the data that would feed a radar chart; this UI does not infer a latent competency.</p></section></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Progress timeline and learning velocity")}<div class="spec-record-list">${trend || '<p class="empty-state">Add learning evidence to see a progress timeline.</p>'}</div></section><section class="panel">${cardHeader("Behavior, engagement and assessment analytics")}<div class="spec-record-list">${renderHomeOperationsRecord("Study consistency", `${completedPlans} completed plan activities · ${learning.practiceAnswers.length} practice responses`, "Session count")}${renderHomeOperationsRecord("Assessment accuracy", `${learning.practiceAnswers.filter((item) => item.correct).length} correct of ${learning.practiceAnswers.length} demo responses`, "Not a grade")}${renderHomeOperationsRecord("Reward analytics", `${learning.rewards.xp} XP · ${learning.rewards.coins} coins · ${currencies.gems} gems · ${currencies.reputation} reputation`, "Local balance")}${renderHomeOperationsRecord("Curriculum coverage", `${home.profiles.length} profiles · ${home.calendar.length} scheduled blocks · ${home.assignments.length} assignments`, "Family sample")}${renderHomeOperationsRecord("Prediction confidence", "Not calculated; insufficient validated longitudinal data.", "Unavailable")}</div></section></div><section class="panel">${cardHeader("Comparison, distribution and export")}<p class="report-copy">Comparisons use fictional records only. Use filters to inspect one subject or sample cohort; there is no cross-tenant student data.</p><form class="mock-form" data-form="advanced-analytics"><div class="mock-fields"><label class="mock-field"><span>Dashboard</span><select name="dashboard">${["Academic intelligence", "Learning behavior", "Subject intelligence", "Assessment intelligence", "Engagement", "Rewards", "Curriculum", "Recommendation outcomes", "Family analytics"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Reporting window</span><select name="window">${["This week · demo", "This month · demo", "This term · demo", "All session data"].map((item) => `<option>${item}</option>`).join("")}</select></label><label class="mock-field"><span>Group by</span><select name="group">${["Subject", "Grade · sample", "Learner · family only", "Assessment type"].map((item) => `<option>${item}</option>`).join("")}</select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save report view</button><button class="button button-primary" type="button" data-action="export-advanced-analytics">Export sample CSV</button></div></form></section><section class="panel">${cardHeader("PostgreSQL learning analytics", '<span class="subtle-label">LOCAL AGGREGATE</span>')}<p class="report-copy">Load aggregate evidence and server-recorded exam values.</p><button class="secondary-button" type="button" data-action="load-postgres-analytics">${icon("chart")} Load local analytics</button><div id="postgres-analytics-output" class="spec-stats"></div></section>`;
}

function renderLearningSystemsHub() {
  const learning = readLearningDemoState();
  const advanced = readAdvancedFeatureState();
  const evidence = learning.learningEvidence;
  const average = evidence.length ? Math.round(evidence.reduce((sum, item) => sum + Number(item.score || 0), 0) / evidence.length) : 0;
  const twinRuns = advanced.digitalTwinRuns.map((item) => renderHomeOperationsRecord(
    `${item.weeks}-week schedule scenario`,
    `${item.minutes} minutes/week · arithmetic-only illustration: ${item.baseline}% baseline shown alongside ${item.scenario}% scenario value`,
    "Projection scenario · not forecast",
  )).join("");
  const passportItems = [
    ...evidence.map((item) => `${item.subject} · ${item.topic} · ${item.score}% sample · NOT VERIFIED`),
    ...advanced.projects.map((item) => `${item.title} · project draft · NOT VERIFIED`),
    ...learning.rewards.certificates.map((item) => `${item.title} · demo certificate · NOT OFFICIAL`),
  ];
  return `<div class="sample-banner">${icon("shield")}<span>Learning systems lab: concepts are shown as safe, transparent simulations. Nothing here is an automated prediction, credential, or verified lifelong record.</span></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Living knowledge graph")}<div class="spec-record-list">${evidence.map((item) => renderHomeOperationsRecord(item.topic, `${item.prerequisites || "Prerequisite unknown"} → ${item.topic} · ${item.score}% sample`, Number(item.score) >= 80 ? "Strong sample" : Number(item.score) >= 60 ? "Partial sample" : "Review with adult")).join("") || '<p class="empty-state">Add evidence to construct sample concept relationships.</p>'}</div><a class="secondary-button" href="#learning-intelligence">Open learning intelligence ${icon("arrow")}</a></section><section class="panel">${cardHeader("Knowledge retention · spaced repetition")}<p class="report-copy">Schedule and complete 1/3/7/14-day review cues from entered evidence; the queue does not predict forgetting.</p><div class="spec-record-list">${advanced.retentionReviews.map((item) => renderHomeOperationsRecord(item.topic, `Next review ${item.dueDate} · ${item.intervalDays}-day interval`, item.status)).join("") || '<p class="empty-state">No review reminders scheduled.</p>'}</div><a class="secondary-button" href="#learning-intelligence">Manage review queue ${icon("arrow")}</a></section></div><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Digital twin · schedule scenario sandbox", '<span class="subtle-label">ARITHMETIC PROJECTION · NOT FORECAST</span>')}<p class="report-copy">Compare a user-entered weekly schedule with the entered sample baseline. The illustrative scenario value is a user-input assumption, not a model output.</p><form class="mock-form" data-form="advanced-digital-twin"><div class="mock-fields"><label class="mock-field"><span>Weekly study minutes</span><input name="minutes" type="number" min="0" max="2000" value="120" required></label><label class="mock-field"><span>Scenario duration (weeks)</span><input name="weeks" type="number" min="1" max="52" value="4" required></label><label class="mock-field"><span>Starting sample score</span><input name="baseline" type="number" min="0" max="100" value="${average}" required></label><label class="mock-field"><span>Assumed scenario score · user-entered</span><input name="scenario" type="number" min="0" max="100" value="${Math.min(100, average + 5)}" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save scenario comparison</button></div></form><div class="spec-record-list">${twinRuns || ""}</div></section><section class="panel">${cardHeader("Lifetime learning passport · export preview")}<p class="report-copy">Portable sample export includes only fictional demo evidence and project/certificate labels. It does not issue verified credentials.</p><div class="spec-record-list">${passportItems.map((item) => renderHomeOperationsRecord(item, "No credential verification or external standard mapping", "Demo record")).join("") || '<p class="empty-state">Complete demo activities to populate a passport preview.</p>'}</div><button class="button button-primary" type="button" data-action="export-learning-passport">Download sample passport JSON</button></section></div><section class="panel">${cardHeader("PostgreSQL learning passport", '<span class="subtle-label">DRAFT · NON-CERTIFIED</span>')}<p class="report-copy">Export the server-persisted local evidence passport draft.</p><button class="secondary-button" type="button" data-action="download-learning-passport">${icon("download")} Download PostgreSQL passport JSON</button></section><section class="panel">${cardHeader("System connections")}<div class="spec-record-actions"><a class="secondary-button" href="#platform-architecture">Architecture blueprint ${icon("arrow")}</a><a class="secondary-button" href="#development-roadmap">12-phase roadmap ${icon("arrow")}</a><a class="secondary-button" href="#analytics-studio">Analytics dashboards ${icon("arrow")}</a></div></section>`;
}

function renderStudentPlannerOverview(state) {
  const completed = state.planItems.filter((item) => item.status === "Complete").length;
  const minutes = state.planItems.reduce((sum, item) => sum + (Number(item.minutes) || 0), 0);
  return `<section class="panel student-planner-overview">${cardHeader("Your flexible study plan", '<span class="subtle-label">ACCOUNT-SAVED ACTIVITY</span>')}<div class="report-stat-row"><div><strong>${state.planItems.length}</strong><span>Activities planned</span></div><div><strong>${completed}</strong><span>Activities completed</span></div><div><strong>${minutes}</strong><span>Planned minutes</span></div></div><div class="planner-recommendation"><span class="recommendation-icon">${icon("sparkles")}</span><span><strong>Need a suggested next step?</strong><small>Ask the AI recommendation service using a goal you choose.</small></span><a class="secondary-button" href="#recommendation-center">Generate a suggestion</a></div><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="generate-smart-plan">Build a sample week from your plan</button></div><p class="demo-disclaimer">Recommendations are generated only when you request them and are not applied automatically.</p></section>`;
}

function renderParentLearningSummary(learning, live) {
  const completedPlans = learning.planItems.filter((item) => item.status === "Complete").length;
  const plannedPlans = learning.planItems.length;
  const completedActivities = Number(learning.lessonCompleted) + completedPlans;
  return `<section class="panel parent-weekly-insights">${cardHeader("Weekly learning snapshot", '<span class="subtle-label">SESSION ACTIVITY · DEMO</span>')}<div class="report-stat-row"><div><strong>${completedActivities}</strong><span>Lesson and plan activities complete</span></div><div><strong>${learning.practiceAnswers.length}</strong><span>Practice responses · not graded</span></div><div><strong>${escapeHtml(live.equationsAttendance)}</strong><span>Sample class attendance</span></div></div><div class="parent-suggestion"><span class="recommendation-icon">${icon("sparkles")}</span><div><strong>AI learning recommendations</strong><p>Generate a suggestion from a learner-stated goal and available teacher-reviewed evidence.</p></div><a class="secondary-button" href="#recommendation-center">Open AI recommendations ${icon("arrow")}</a></div><p class="demo-disclaimer">${plannedPlans} study-plan activities currently recorded. These session actions are not verified academic evidence.</p></section>`;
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
  return `<div class="question-layout practice-layout"><form class="panel question-panel" data-form="practice"><div class="question-top"><span class="tag tag-blue">QUESTION ${index + 1} · SAMPLE</span><span>${index + 1} <span class="question-total">of ${practiceQuestions.length}</span></span></div><div class="question-progress"><i style="width:${((index + 1) / practiceQuestions.length) * 100}%"></i></div><h2>${escapeHtml(question.prompt)}</h2><p class="question-hint">Choose one step. Responses are saved to your account and are not graded.</p><div class="answer-options">${question.options.map((option, optionIndex) => `<label><input type="radio" name="practice-answer" value="${optionIndex}" ${previous?.choice === optionIndex ? "checked" : ""}><span class="option-letter">${String.fromCharCode(65 + optionIndex)}</span><span>${escapeHtml(option)}</span></label>`).join("")}</div><div class="hint-box" data-practice-hint hidden>${icon("sparkles")} <span>${escapeHtml(question.hint)}</span></div><div class="question-actions"><a class="secondary-button" href="#lesson">Review the lesson</a><div><button class="secondary-button" type="button" data-action="practice-hint">Show hint</button> <button class="button button-primary" type="submit">${index === practiceQuestions.length - 1 ? "Finish sample practice" : "Check and continue"} ${icon("arrow")}</button></div></div><p class="inline-feedback" role="status" aria-live="polite">${previous ? (previous.correct ? "That matches the sample practice key." : "Review the hint, then continue when ready.") : ""}</p><p class="demo-disclaimer">Sample exercise only. Responses do not update mastery or produce a grade.</p></form><aside class="panel practice-side"><span class="side-kicker">WHAT YOU'RE PRACTISING</span><h3>Keep an equation balanced</h3><p>Use the same operation on both sides. Your aim is to get the variable by itself.</p><div class="practice-equation">2x + 4 = 12<br><span>↓ subtract 4 from both sides</span><br>2x = 8<br><span>↓ divide both sides by 2</span><br><strong>x = 4</strong></div><a class="text-link" href="#tutor">${icon("sparkles")} Ask the tutor for help</a></aside></div>`;
}

function renderTutorMessages() {
  const messages = readLearningDemoState().tutorMessages;
  if (!messages.length) return "";
  return messages.map((message) => `<div class="chat-row student-message"><span class="chat-avatar">AS</span><div><small>YOU · DEMO</small><div class="chat-bubble">${escapeHtml(message.prompt)}</div></div></div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>SAMPLE TUTOR RESPONSE · NOT AI</small><div class="chat-bubble">${escapeHtml(message.response)}</div></div></div>`).join("");
}

function renderEditableStudyPlan() {
  const items = readLearningDemoState().planItems;
  return `<section class="panel student-plan-editor">${cardHeader("Your saved study plan")}<p class="demo-disclaimer">Add or complete sample plan activities. These changes are saved to your account.</p>${items.length ? `<div class="spec-record-list">${items.map((item,index)=>`<div class="spec-record"><span class="spec-record-mark">${icon(item.status === "Complete" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(item.day)} · ${escapeHtml(item.topic)}</strong><small>${escapeHtml(item.minutes)} minutes · ${escapeHtml(item.status)}</small></span>${item.status !== "Complete" ? `<button class="secondary-button" type="button" data-action="complete-plan-item" data-plan-index="${index}">Complete</button>` : ""}<button class="icon-button" type="button" aria-label="Remove plan activity" data-action="remove-plan-item" data-plan-index="${index}">${icon("close")}</button></div>`).join("")}</div>` : '<p class="empty-state">No custom activities yet. Add one to personalize your sample week.</p>'}<form class="mock-form" data-form="study-plan"><div class="mock-fields"><label class="mock-field"><span>Day</span><select name="day" required><option>Monday</option><option>Tuesday</option><option>Wednesday</option><option>Thursday</option><option>Friday</option><option>Saturday</option><option>Sunday</option></select></label><label class="mock-field"><span>Activity</span><select name="topic" required><option>Mathematics · practice</option><option>Science · review</option><option>English · reading</option><option>Weekly reflection</option></select></label><label class="mock-field"><span>Minutes</span><input type="number" name="minutes" min="5" max="180" value="20" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Add to my plan ${icon("arrow")}</button></div></form></section>`;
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
  writePersistentSessionState("edupilotAssessmentDemo", JSON.stringify(state));
}

function renderAssessmentAttempt() {
  const state = readAssessmentDemoState();
  if (state.completed) {
    return `<section class="panel timed-test"><span class="tag tag-blue">SAMPLE ATTEMPT COMPLETE</span><h2>Your answers are saved.</h2><p class="question-hint">This sample result is illustrative only and does not update mastery or official grades.</p><div class="test-footer"><a class="button button-primary" href="#results">View sample result ${icon("arrow")}</a><button class="secondary-button" type="button" data-action="assessment-restart">Start again</button></div></section>`;
  }
  const index = Math.min(state.currentIndex, assessmentQuestions.length - 1);
  const question = assessmentQuestions[index];
  const answer = state.answers[index];
  return `<form class="panel timed-test" data-form="assessment-attempt"><div class="test-top"><span class="tag tag-blue">LOW-STAKES SAMPLE ASSESSMENT</span><span class="test-timer">${icon("clock")} No timer in this demo</span></div><div class="question-progress"><i style="width:${((index + 1) / assessmentQuestions.length) * 100}%"></i></div><div class="test-count">QUESTION ${index + 1} <span>OF ${assessmentQuestions.length}</span></div><h2>${escapeHtml(question.prompt)}</h2><p class="question-hint">Choose one answer. Your response is saved to your account.</p><div class="answer-options">${question.options.map((option, optionIndex) => `<label><input type="radio" name="test-answer" value="${optionIndex}" ${answer?.choice === optionIndex ? "checked" : ""}><span class="option-letter">${String.fromCharCode(65 + optionIndex)}</span><span>${escapeHtml(option)}</span></label>`).join("")}</div><div class="test-footer"><a class="secondary-button" href="#assessments">Save and exit</a><div>${index > 0 ? '<button class="secondary-button" type="button" data-action="assessment-previous">Previous</button>' : ""} <button class="button button-primary" type="submit">${index === assessmentQuestions.length - 1 ? "Finish sample attempt" : "Save and continue"} ${icon("arrow")}</button></div></div><p class="inline-feedback" role="status" aria-live="polite">${answer ? "Answer saved to your account. You can change it before finishing." : ""}</p><p class="demo-disclaimer">This is a sample assessment. The result is illustrative and does not update mastery or official grades.</p></form>`;
}

function saveAssessmentAnswer(choice) {
  const state = readAssessmentDemoState();
  const index = Math.min(state.currentIndex, assessmentQuestions.length - 1);
  state.answers[index] = { choice };
  writeAssessmentDemoState(state);
}

function renderLiveLearningPage(route) {
  if (!["live-classes", "class-details", "classroom", "recordings"].includes(route)) return null;
  const account = currentApiUser();
  if (!account) return { content: '<section class="panel"><h2>Sign in to use live classes</h2><p>Class schedules and attendance belong to your account.</p><a class="button button-primary" href="#login">Sign in</a></section>', subtitle: "REAL-TIME CLASSROOM" };
  const role = account.role;
  const selectedClass = liveClassesCache.find((item) => item.id === activeLiveClassId);
  const teacher = ["teacher", "tutor"].includes(role);
  const classRows = liveClassesCache.length
    ? liveClassesCache.map((item) => {
      const start = new Date(item.scheduled_at);
      return `<article class="live-class-card"><div><span class="status-chip ${item.status === "live" ? "status-complete" : "status-progress"}">${escapeHtml(item.status.toUpperCase())}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.subject)} · ${escapeHtml(item.teacher_name || "Your class teacher")}</p><small>${escapeHtml(Number.isNaN(start.getTime()) ? item.scheduled_at : start.toLocaleString())} · ${Number(item.duration_minutes)} minutes</small></div><button class="secondary-button" type="button" data-action="select-live-class" data-class-id="${escapeHtml(item.id)}">Open class ${icon("arrow")}</button></article>`;
    }).join("")
    : '<p class="empty-state">No live classes have been scheduled for this account yet.</p>';
  const createClassForm = teacher ? `<section class="panel">${cardHeader("Schedule a live class")}<form class="mock-form" data-form="live-class-create"><div class="mock-fields"><label class="mock-field"><span>Class title</span><input name="title" maxlength="120" required></label><label class="mock-field"><span>Subject</span><input name="subject" maxlength="80" required></label><label class="mock-field"><span>Start date and time</span><input name="scheduledAt" type="datetime-local" required></label><label class="mock-field"><span>Duration (minutes)</span><input name="durationMinutes" type="number" min="15" max="180" value="45" required></label><label class="mock-field"><span>Student emails (up to 5, comma-separated)</span><textarea name="studentEmails" rows="2" placeholder="Invite approved learner accounts"></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Schedule class</button></div></form></section>` : "";
  const calendar = `<div class="sample-banner">${icon("video")}<span>${role === "parent" ? "View linked learners' class schedules, attendance, shared materials, and available recordings. Parents cannot join live rooms or view private learner resources." : "Teachers may request an optional recording; it starts only after every joined participant consents."}</span></div>${createClassForm}<section class="panel">${cardHeader(role === "parent" ? "Linked learner classes" : "Your live classes")}<div class="live-class-list">${classRows}</div></section>`;
  const details = !selectedClass
    ? `<section class="panel">${cardHeader("Choose a class")}<div class="live-class-list">${classRows}</div></section>`
    : `<section class="panel live-workflow-panel">${cardHeader(escapeHtml(selectedClass.title), `<span class="subtle-label">${escapeHtml(selectedClass.status.toUpperCase())}</span>`)}<p class="live-workflow-description">${escapeHtml(selectedClass.subject)} · ${escapeHtml(selectedClass.teacher_name || "Your class teacher")} · ${new Date(selectedClass.scheduled_at).toLocaleString()}</p><div class="spec-record-actions">${teacher && selectedClass.is_teacher && selectedClass.status === "scheduled" ? `<button class="button button-primary" type="button" data-action="start-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Start class</button>` : ""}${selectedClass.status === "live" && role !== "parent" ? `<button class="button button-primary" type="button" data-action="join-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Join live classroom</button>` : selectedClass.status === "scheduled" ? '<span class="status-chip status-progress">Waiting for the teacher to start</span>' : selectedClass.status === "ended" ? '<span class="status-chip status-locked">This class has ended</span>' : ""}<a class="secondary-button" href="#recordings">View attendance &amp; recordings</a>${role === "parent" ? '<a class="secondary-button" href="#classroom">View shared materials</a>' : ""}</div></section>`;
  let classroom = role === "parent"
    ? !selectedClass
      ? `<section class="panel"><h2>Select a class first</h2><a class="button button-primary" href="#live-classes">Open linked learner classes</a></section>`
      : `<section class="panel classroom-live-panel" id="parent-class-materials" data-class-id="${escapeHtml(selectedClass.id)}">${cardHeader(`${escapeHtml(selectedClass.title)} · shared materials`, '<span class="subtle-label">READ ONLY</span>')}<p class="live-workflow-description">These materials are shared with the class. Your parent account cannot join the meeting or view learner-private notes and sketches.</p><section class="live-tool-panel"><h3>Shared class document</h3><textarea data-live-resource="document" rows="10" readonly aria-label="Read-only shared class document">${escapeHtml(String(liveClassResources.document?.text || ""))}</textarea><div id="live-document-preview" class="live-document-preview" aria-label="Formatted shared document preview"></div></section><section class="live-tool-panel"><h3>Shared digital whiteboard</h3><canvas class="live-drawing-canvas" data-live-canvas="whiteboard" width="1000" height="500" aria-label="Read-only shared classroom whiteboard"></canvas></section><div class="spec-record-actions"><a class="secondary-button" href="#class-details">Class details</a><a class="text-link" href="#recordings">Learner attendance</a></div></section>`
    : !selectedClass
    ? `<section class="panel"><h2>Select a class first</h2><a class="button button-primary" href="#live-classes">Open your classes</a></section>`
    : `<section class="panel classroom-live-panel" id="live-classroom" data-class-id="${escapeHtml(selectedClass.id)}">${cardHeader(escapeHtml(selectedClass.title), `<span id="live-room-status" class="subtle-label">${joinedLiveClassId === selectedClass.id ? "CONNECTED" : escapeHtml(selectedClass.status.toUpperCase())}</span>`)}<div class="live-video-grid" id="live-video-grid"><video id="live-local-video" autoplay playsinline muted></video><div class="live-local-label">You</div></div><div class="classroom-controls live-media-controls"><button class="secondary-button" type="button" data-action="join-live-class" data-class-id="${escapeHtml(selectedClass.id)}" ${joinedLiveClassId === selectedClass.id ? "hidden" : ""}>Join and enable camera/mic</button><button class="secondary-button" type="button" data-action="toggle-live-camera" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Turn camera off</button><button class="secondary-button" type="button" data-action="toggle-live-microphone" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Mute microphone</button><button class="secondary-button" type="button" data-action="share-live-screen" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Share screen</button>${teacher && selectedClass.is_teacher && selectedClass.status === "live" ? `<button class="secondary-button" type="button" data-action="end-live-class" data-class-id="${escapeHtml(selectedClass.id)}">End class</button>` : ""}<button class="button button-primary" type="button" data-action="leave-live-class" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Leave class</button></div><div id="live-participants" class="live-participants" aria-live="polite"></div><nav class="live-tool-tabs" aria-label="Classroom tools"><button type="button" data-live-tool="notes">Notepad</button><button type="button" data-live-tool="document">Wordpad</button><button type="button" data-live-tool="paint">Paint</button><button type="button" data-live-tool="whiteboard">Digital whiteboard</button></nav><section class="live-tool-panel" data-live-panel="notes"><h3>Private class notes</h3><textarea data-live-resource="notes" data-live-scope="private" rows="8" maxlength="30000" placeholder="Only you can see these notes."></textarea><p class="inline-notice" data-live-save-status="notes">Autosaves privately to your account.</p></section><section class="live-tool-panel" data-live-panel="document" hidden><h3>Shared class document</h3><div class="live-document-toolbar"><button type="button" data-live-format="bold"><strong>B</strong></button><button type="button" data-live-format="italic"><em>I</em></button><button type="button" data-live-format="heading">Heading</button><button type="button" data-live-format="bullet">Bullet</button></div><textarea data-live-resource="document" data-live-scope="shared" rows="10" maxlength="30000" placeholder="Write a shared handout or class notes. Use the toolbar to format."></textarea><div id="live-document-preview" class="live-document-preview" aria-label="Formatted document preview"></div><p class="inline-notice" data-live-save-status="document">Shared with everyone in this class.</p></section><section class="live-tool-panel" data-live-panel="paint" hidden><h3>Paint · private sketch</h3><div class="live-canvas-controls"><label>Color <input type="color" data-live-color="paint" value="#1f5f9f"></label><button type="button" data-action="clear-live-canvas" data-canvas="paint">Clear</button></div><canvas class="live-drawing-canvas" data-live-canvas="paint" width="1000" height="500" aria-label="Private paint canvas"></canvas><p class="inline-notice" data-live-save-status="paint">Your sketch is private and autosaved.</p></section><section class="live-tool-panel" data-live-panel="whiteboard" hidden><h3>Shared digital whiteboard</h3><div class="live-canvas-controls"><label>Color <input type="color" data-live-color="whiteboard" value="#1f5f9f"></label><button type="button" data-action="clear-live-canvas" data-canvas="whiteboard">Clear shared board</button></div><canvas class="live-drawing-canvas" data-live-canvas="whiteboard" width="1000" height="500" aria-label="Shared classroom whiteboard"></canvas><p class="inline-notice" data-live-save-status="whiteboard">Drawings are shared live and saved with this class.</p></section><div class="spec-record-actions"><a class="secondary-button" href="#class-details">Class details</a><a class="text-link" href="#recordings">Attendance</a></div></section>`;
  if (route === "classroom" && selectedClass && role !== "parent") {
    const requestButton = teacher && selectedClass.is_teacher
      ? `<button class="secondary-button" type="button" data-action="request-live-recording" data-class-id="${escapeHtml(selectedClass.id)}">Request lecture recording</button><button class="secondary-button" type="button" data-action="stop-live-recording" hidden>Stop and save recording</button>`
      : "";
    const recordingControls = `<div class="live-recording-controls">${requestButton}<p id="live-recording-status" class="inline-notice" aria-live="polite">No recording in progress.</p></div>`;
    classroom = classroom.replace('<div id="live-participants"', `${recordingControls}<div id="live-participants"`);
  }
  const recordingRows = liveRecordingsCache.length
    ? liveRecordingsCache.map((recording) => {
      const fileUrl = `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings/${encodeURIComponent(recording.id)}/file`;
      const partial = recording.status === "interrupted";
      const canDelete = teacher && selectedClass?.is_teacher;
      return `<article class="live-recording-card"><div class="live-recording-heading"><strong>${partial ? "Partial recording" : "Recorded lecture"}</strong><span class="status-chip ${partial ? "status-progress" : "status-complete"}">${partial ? "Interrupted" : "Ready"}</span></div><small>${escapeHtml(new Date(recording.started_at || recording.created_at).toLocaleString())} · ${Math.round(Number(recording.size_bytes) / 1048576)} MB</small><video controls preload="metadata" src="${fileUrl}" aria-label="Recorded lecture playback"></video><div class="spec-record-actions"><a class="secondary-button" href="${fileUrl}" download>Download</a>${canDelete ? `<button class="secondary-button" type="button" data-action="delete-live-recording" data-recording-id="${escapeHtml(recording.id)}">Delete recording</button>` : ""}</div></article>`;
    }).join("")
    : '<p class="empty-state">No recorded lectures are available for this class.</p>';
  const recordings = `<section class="panel">${cardHeader("Lecture recordings")}<p class="live-workflow-description">Recordings are stored privately on this app server. Only this class's teacher, invited students, and parents linked to an invited learner can view them.</p><div class="live-recording-list">${recordingRows}</div></section>`;
  const attendance = `<section class="panel">${cardHeader("Class attendance")}${route === "recordings" ? recordings : ""}<div class="spec-record-list">${liveAttendanceCache.length ? liveAttendanceCache.map((record) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(record.name)}</strong><small>Joined ${escapeHtml(new Date(record.joined_at).toLocaleString())} · ${Number(record.seconds_attended)} seconds recorded</small></span><span class="status-chip ${record.left_at ? "status-complete" : "status-progress"}">${record.left_at ? "Left" : "In class"}</span></article>`).join("") : '<p class="empty-state">Attendance will appear after participants join a live room.</p>'}</div><div class="spec-record-actions"><a class="secondary-button" href="#live-classes">Back to classes</a></div></section>`;
  const content = route === "live-classes" ? calendar
    : route === "class-details" ? details
      : route === "classroom" ? classroom : attendance;
  return { content, subtitle: route === "live-classes" ? "SCHEDULED SESSIONS · INVITED LEARNERS" : "REAL-TIME CLASSROOM · NO RECORDING" };
}

function renderParentPortalPage(route) {
  if (!["parent-dashboard", "parent-report", "family-setup", "plan-subscription", "checkout", "invoices"].includes(route)) return null;
  const state = readParentPortalState();
  const billing = parentBillingState;
  const account = currentApiUser();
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
  const practiceNote = attention
    ? `${attention} practice response${attention === 1 ? "" : "s"} may benefit from review.`
    : learning.practiceAnswers.length
      ? `${learning.practiceAnswers.length} sample practice responses recorded; none flagged for review by the sample answer key.`
      : "No practice responses saved yet.";
  const progress = `<section class="panel">${cardHeader("Learning snapshot", '<span class="subtle-label">SESSION DEMO DATA</span>')}<div class="report-stat-row"><div><strong>${learning.lessonCompleted ? "1" : "0"}</strong><span>Lessons completed</span></div><div><strong>${learning.practiceAnswers.length}</strong><span>Practice responses</span></div><div><strong>${assessment.completed ? `${assessment.answers.filter(Boolean).length}/8` : "Not taken"}</strong><span>Assessment attempt</span></div></div><p class="report-copy">${practiceNote} These are activity counts, not verified mastery or official grades.</p>${tutorReview ? `<p class="report-copy">Tutor review: ${escapeHtml(tutorReview.status)}. This provisional mock decision is not a verified grade or mastery update.</p>` : ""}${courseRequests.length ? `<div class="family-enrollment-requests"><strong>Course enrollment requests · demo</strong>${courseRequests.map(([courseId, status]) => `<p>${escapeHtml({ math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId] ?? courseId)} · ${escapeHtml(status)}</p>`).join("")}</div>` : ""}</section>`;
  const homeFamilyOverview = `<section class="panel unified-home-family">${cardHeader("Home School family learning", '<span class="subtle-label">SAME PARENT PORTAL</span>')}<p>Use the same family portal to manage home-learning setup, consent, a guardian-approved plan, weekly activities, portfolio and exam-pathway guidance.</p><div class="home-family-status"><span class="status-chip status-progress">${escapeHtml(home.enrollmentStatus)}</span><span class="status-chip ${home.ilpStatus === "Approved" ? "status-complete" : "status-locked"}">Plan · ${escapeHtml(home.ilpStatus)}</span><span class="status-chip status-locked">${home.blocks.filter((block) => block.status === "Complete").length} / ${home.blocks.length} sample activities done</span></div><div class="spec-record-actions"><a class="secondary-button" href="#home-parent-dashboard">Home learning overview ${icon("arrow")}</a><a class="secondary-button" href="#home-reports">Family reports ${icon("arrow")}</a><a class="secondary-button" href="#home-exams">Exam pathways ${icon("arrow")}</a></div></section>`;
  const activePlans = billing.subscriptions.filter((subscription) => subscription.status === "active");
  const activePlanNames = activePlans.map((subscription) => subscription.plan).join(", ");
  const dashboard = `<div class="sample-banner">${icon("shield")}<span>Learner progress and class activity shown here are illustrative; payment status is account-backed from sandbox verification or Finance-verified legacy invoices.</span></div><section class="panel family-header"><span class="avatar avatar-student">AS</span><span><small>LINKED LEARNER · GRADE 9 · SINDH BOARD</small><h2>${learnerName}</h2><p>${linkedNotice}</p></span><span class="status-chip ${state.learnerLinked ? "status-complete" : "status-locked"}">${state.learnerLinked ? "Linked demo learner" : "Not linked"}</span></section>${state.learnerLinked ? `<div class="spec-stats"><article class="spec-stat-card"><span class="spec-stat-icon stat-blue">${icon("chart")}</span><strong>${learning.lessonCompleted ? "1" : "0"}</strong><small>Lessons completed</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-teal">${icon("video")}</span><strong>${escapeHtml(live.equationsAttendance)}</strong><small>Equations clinic attendance</small></article><article class="spec-stat-card"><span class="spec-stat-icon stat-gold">${icon("credit")}</span><strong>${escapeHtml(activePlanNames || (billing.loading ? "Loading" : "No active plan"))}</strong><small>Active plan entitlements</small></article></div><div class="dashboard-grid">${progress}<section class="panel">${cardHeader("Family actions")}<div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>Next class · Equations clinic</strong><small>Fri, Oct 16 · 4:30 PM PKT · sample schedule</small></span><span class="status-chip ${live.equationsAttendance === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(live.equationsAttendance)}</span><a class="icon-button record-link" href="#live-classes" aria-label="Open class calendar">${icon("arrow")}</a></div><div class="spec-record"><span class="spec-record-mark">${icon("credit")}</span><span class="spec-record-copy"><strong>${escapeHtml(activePlanNames || "No active plan")}</strong><small>Online payments activate after a signed success response; prior manual invoices still require Finance verification.</small></span><a class="icon-button record-link" href="#plan-subscription" aria-label="Review plans">${icon("arrow")}</a></div></div><div class="spec-record-actions"><a class="secondary-button" href="#parent-report">Open family report ${icon("arrow")}</a><a class="secondary-button" href="#invoices">View invoices ${icon("arrow")}</a></div></section></div>` : `<section class="panel"><h2>Link a learner to view family information</h2><p>Use the child access screen to link the sample learner. No real identity or relationship is verified.</p><a class="button button-primary" href="#family-setup">Manage demo learner link ${icon("arrow")}</a></section>`}`;
  const report = `<div class="sample-banner">${icon("shield")}<span>This report is assembled from session demo activity and fictional schedule data. It is not verified academic evidence.</span></div>${state.learnerLinked ? `<section class="panel family-header"><span class="avatar avatar-student">AS</span><span><small>LEARNER · GRADE 9 · SINDH BOARD</small><h2>${learnerName}</h2><p>Family learning report · session snapshot</p></span><span class="status-chip status-progress">Demo report</span></section><div class="dashboard-grid">${progress}<section class="panel">${cardHeader("Classes and attendance")}<div class="spec-record-list"><div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>Algebra foundations</strong><small>Tue, Oct 13 · sample attendance</small></span><span class="status-chip status-complete">Attended · sample</span></div><div class="spec-record"><span class="spec-record-mark">${icon(live.equationsAttendance === "Attended · sample" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>Equations clinic</strong><small>Fri, Oct 16 · 4:30 PM PKT · sample</small></span><span class="status-chip ${live.equationsAttendance === "Attended · sample" ? "status-complete" : "status-progress"}">${escapeHtml(live.equationsAttendance)}</span></div></div><a class="secondary-button report-message" href="#live-classes">Open class calendar ${icon("arrow")}</a></section></div><section class="panel">${cardHeader("Study plan activity")}<div class="spec-record-list">${learning.planItems.length ? learning.planItems.map((item) => `<div class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(item.day)} · ${escapeHtml(item.topic)}</strong><small>${escapeHtml(item.minutes)} minutes · added in student demo</small></span><span class="status-chip ${item.status === "Complete" ? "status-complete" : "status-progress"}">${escapeHtml(item.status)}</span></div>`).join("") : '<p class="empty-state">No custom study-plan activities added to this account.</p>'}</div><a class="secondary-button" href="#study-plan">Review learner study plan ${icon("arrow")}</a></section>` : '<section class="panel"><p>No learner is linked. Add a demo learner link to view a family report.</p><a class="button button-primary" href="#family-setup">Manage learner link</a></section>'}`;
  const familySetup = `<div class="sample-banner">${icon("shield")}<span>This simulated link is only for the prototype. It does not verify a guardian identity, relationship, consent, or real child account.</span></div><section class="panel family-link-panel">${cardHeader("Child access and learner link", '<span class="subtle-label">LOCAL DEMO · NO INVITATION SENT</span>')}<div class="spec-record"><span class="spec-record-mark">${icon("users")}</span><span class="spec-record-copy"><strong>${learnerName}</strong><small>Grade 9 · Sindh Board · fictional learner profile</small></span><span class="status-chip ${state.learnerLinked ? "status-complete" : "status-locked"}">${state.learnerLinked ? "Linked" : "Not linked"}</span></div><form class="mock-form parent-demo-form" data-form="parent-demo" data-parent-flow="link-learner"><div class="mock-fields"><label class="mock-field"><span>Learner profile</span><select name="learner" required><option value="Ayaan Siddiqui">Ayaan Siddiqui · Grade 9 (demo)</option></select></label><label class="mock-field"><span>Relationship</span><select name="relationship" required><option value="">Choose relationship</option><option>Parent / guardian (demo)</option></select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${state.learnerLinked ? "Confirm demo link" : "Link demo learner"} ${icon("arrow")}</button></div></form>${state.learnerLinked ? '<div class="spec-record-actions"><button class="secondary-button" type="button" data-parent-action="unlink-learner">Remove demo link</button></div>' : ""}</section>`;
  const planOfferCards = billing.offers.map((offer) => `
    <article class="public-feature-card public-plan-card">
      <span class="tag tag-blue">MONTHLY · ${escapeHtml(offer.currency)}</span>
      <h2>${escapeHtml(offer.name)}</h2>
      <p>${escapeHtml(offer.description)}</p>
      <p class="public-plan-price">${escapeHtml(formatPublicPlanPrice(offer.amountPaisa, offer.currency))}<span> / month</span></p>
      <button class="button button-primary" type="button" data-action="purchase-public-plan" data-offer-id="${escapeHtml(offer.id)}" ${billing.onlineCheckoutEnabled ? "" : "disabled"}>${billing.onlineCheckoutEnabled ? "Pay with JazzCash sandbox" : "Sandbox checkout not configured"} ${icon("arrow")}</button>
      <p class="mock-feedback" role="status" aria-live="polite"></p>
    </article>`).join("");
  const planOfferContent = planOfferCards || `<p class="empty-state">${billing.loading ? "Loading available plans…" : "Plan offers could not be loaded."}</p>`;
  const billingError = billing.error ? `<p class="inline-feedback" role="status">${escapeHtml(billing.error)} <button class="secondary-button" type="button" data-action="reload-parent-billing">Try again</button></p>` : "";
  const subscriptionRows = billing.subscriptions.map((subscription) => `
    <article class="spec-record">
      <span class="spec-record-mark">${icon("credit")}</span>
      <span class="spec-record-copy"><strong>${escapeHtml(subscription.plan)}</strong><small>${escapeHtml(new Date(subscription.startsAt).toLocaleDateString())} - ${escapeHtml(new Date(subscription.endsAt).toLocaleDateString())}</small></span>
      <span class="status-chip ${subscription.status === "active" ? "status-complete" : "status-locked"}">${escapeHtml(subscription.status)}</span>
    </article>`).join("");
  const plans = `<div class="sample-banner">${icon("shield")}<span>Local JazzCash sandbox payments are verified on the server before a one-month plan subscription activates. Each plan unlocks only its named feature area; there is no automatic renewal.</span></div>${billingError}<section class="panel">${cardHeader("Monthly plans", '<span class="subtle-label">JAZZCASH SANDBOX CHECKOUT</span>')}<div class="public-plan-grid">${planOfferContent}</div><p class="report-copy">${escapeHtml(billing.paymentInstructions || "JazzCash sandbox settings must be configured locally before checkout.")}</p></section><section class="panel">${cardHeader("Your active and past plans")}<div class="spec-record-list">${subscriptionRows || '<p class="empty-state">No plan has been activated on this account.</p>'}</div></section><div class="spec-record-actions"><a class="secondary-button" href="#invoices">View invoices ${icon("arrow")}</a></div>`;
  const checkout = `<div class="sample-banner">${icon("shield")}<span>JazzCash sandbox checkout is used for local testing. Access activates only after the server verifies the signed payment response.</span></div>${billingError}<section class="panel">${cardHeader("Choose a plan")}<div class="public-plan-grid">${planOfferContent}</div><p class="report-copy">${escapeHtml(billing.paymentInstructions || "JazzCash sandbox settings must be configured locally before checkout.")}</p></section><div class="result-actions"><a class="secondary-button" href="#plan-subscription">Back to plans ${icon("arrow")}</a><a class="text-link" href="#invoices">View invoice history ${icon("arrow")}</a></div>`;
  const invoiceRows = billing.invoices.map((invoice) => {
    const pendingPlanInvoice = invoice.status === "pending_manual" && invoice.plan_code;
    return `<article class="spec-record">
      <span class="spec-record-mark">${icon("file")}</span>
      <span class="spec-record-copy">
        <strong>${escapeHtml(invoice.invoice_ref)} · ${escapeHtml(invoice.plan)}</strong>
        <small>${escapeHtml(formatPublicPlanPrice(invoice.amount_paisa, invoice.currency))} · created ${escapeHtml(new Date(invoice.created_at).toLocaleDateString())}${invoice.payment_reference ? ` · transaction ref ${escapeHtml(invoice.payment_reference)}` : ""}</small>
      </span>
      <span class="status-chip ${["paid_manual", "paid_online"].includes(invoice.status) ? "status-complete" : ["pending_manual", "pending_online"].includes(invoice.status) ? "status-progress" : "status-locked"}">${escapeHtml(invoice.status.replaceAll("_", " "))}</span>
      ${pendingPlanInvoice ? `<form class="invoice-reference-form" data-form="invoice-payment-reference" data-invoice-id="${escapeHtml(invoice.id)}"><label class="mock-field"><span>JazzCash transaction reference</span><input name="paymentReference" minlength="4" maxlength="120" value="${escapeHtml(invoice.payment_reference || "")}" required></label><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Send reference to Finance</button></div></form>` : ""}
    </article>`;
  }).join("");
  const invoices = `<div class="sample-banner">${icon("shield")}<span>Online payments remain pending until JazzCash's signed response is verified by the server. Manual invoices from before this update still require Finance review.</span></div>${billingError}<section class="panel">${cardHeader("Invoice history", '<span class="subtle-label">ACCOUNT-BACKED PAYMENTS</span>')}<div class="spec-record-list">${invoiceRows || '<p class="empty-state">No plan invoices yet.</p>'}</div><p class="report-copy">${escapeHtml(billing.paymentInstructions || "JazzCash sandbox settings must be configured locally before checkout.")}</p></section><div class="spec-record-actions"><a class="button button-primary" href="#plan-subscription">Review plans ${icon("arrow")}</a></div>`;
  const weeklyLearningSummary = renderParentLearningSummary(learning, live);
  const pages = {
    "parent-dashboard": { title: "Parent & family overview", subtitle: "YOUR UNIFIED FAMILY LEARNING SPACE", content: `${dashboard}${weeklyLearningSummary}${scheduledTutorPanel}${homeFamilyOverview}` },
    "parent-report": { title: "Child report", subtitle: "FAMILY LEARNING REPORT · DEMO DATA", content: `${report}${weeklyLearningSummary}${scheduledTutorPanel}` },
    "family-setup": { title: "Child access", subtitle: "MANAGE A DEMO LEARNER LINK", content: familySetup },
    "plan-subscription": { title: "Plans", subtitle: "MONTHLY PLANS · MANUAL JAZZCASH PAYMENT", content: plans },
    checkout: { title: "Choose a plan", subtitle: "INVOICE REQUEST · NO ONLINE PAYMENT", content: checkout },
    invoices: { title: "Invoices", subtitle: "MANUAL PAYMENT REVIEW", content: invoices },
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
  const role = sessionStorage.getItem("edupilotRole");
  const account = currentApiUser();
  const isTeacher = role === "teacher";
  const alternateEducatorRole = ["teacher", "tutor"].includes(role) && account?.secondary_role
    ? role === "teacher" ? "tutor" : "teacher"
    : null;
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
    : navArea.startsWith("Tutor") ? `${isTeacher ? "Teacher" : "Tutor"} workspace`
      : navArea.startsWith("Content") ? "Content review"
        : navArea.startsWith("Finance") ? "Finance operations"
          : navArea.startsWith("System") ? "System operations"
            : navArea.startsWith("Academy") ? role === "admin" ? "Admin workspace" : "Academy operations"
              : "Learning space";
  const actorName = account?.name || "Your account";
  const actorInitials = actorName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "U";
  const actor = [
    actorName,
    `${role ? role.charAt(0).toUpperCase() + role.slice(1) : "Account"} workspace`,
    actorInitials,
  ];
  const roleNavigation = {
    "Home School learner": [
      ["My day", "grid", "home-today"], ["Today's lesson", "book", "home-lesson"],
      ["Projects & activities", "sparkles", "home-projects"], ["My portfolio", "file", "home-child-portfolio"],
      ["Ask for help", "help", "home-child-help"],
    ],
    "Parent portal": [
      ["Parent & family overview", "grid", "parent-dashboard"], ["Child report", "chart", "parent-report"],
      ["Live classes & materials", "video", "live-classes"], ["Class attendance", "clipboard", "recordings"],
      ["Child access", "users", "family-setup"], ["Plans", "credit", "plan-subscription"],
      ["Checkout", "credit", "checkout"], ["Invoices", "file", "invoices"],
      ["Notifications", "bell", "notifications"], ["Support", "help", "support"],
      ["Home learning overview", "house", "home-parent-dashboard"], ["Home learner setup", "users", "home-onboarding"],
      ["Home consent & permissions", "shield", "home-consents"], ["Home baseline checks", "clipboard", "home-baseline"],
      ["Home learning plan", "calendar", "home-ilp"], ["Home weekly calendar", "calendar", "home-calendar"],
      ["Home portfolio", "file", "home-portfolio"], ["Home family reports", "chart", "home-reports"],
      ["Home mentor support", "help", "home-mentor"], ["Exam pathways", "book", "home-exams"],
      ["Family planning", "calendar", "family-planner"],
    ],
    "Tutor portal": [
      [`${isTeacher ? "Teacher" : "Tutor"} dashboard`, "grid", "tutor-dashboard"], ["My learners", "users", "tutor-roster"],
      ["Classes", "video", "tutor-scheduling"], ["Marking queue", "clipboard", "marking-queue"],
      ["Rubric review", "check", "rubric-workspace"], ["Teaching studio", "book", "educator-studio"],
      ["Assessment design", "clipboard", "assessment-studio"], ["Notifications", "bell", "notifications"],
      ["Support", "help", "support"],
    ],
    "Content operations": [
      ["Admin overview", "grid", "academy-overview"],
      ["Curriculum", "book", "curriculum-catalog"], ["Course authoring", "book", "academic-studio"],
      ["Ingestion", "upload", "content-ingestion"],
      ["Approvals", "check", "content-approval"], ["Question bank", "clipboard", "question-bank"],
      ["Question editor", "file", "question-editor"], ["Blueprints", "clipboard", "assessment-blueprint"],
      ["Assessment design", "clipboard", "assessment-studio"],
      ["Finance operations", "credit", "finance-reconciliation"], ["System access", "lock", "access-admin"],
      ["Notifications", "bell", "notifications"],
    ],
    "Academy operations": [
      ["Admin overview", "grid", "academy-overview"], ["Enrollments", "users", "enrollment-admin"],
      ["Account requests", "users", "educator-applications"],
      ["Course authoring", "book", "academic-studio"], ["Assessment design", "clipboard", "assessment-studio"],
      ["Tutor coverage", "calendar", "tutor-assignments"], ["Gamification", "sparkles", "gamification-admin"],
      ["Learning analytics", "chart", "analytics-overview"], ["Access control", "lock", "access-admin"],
      ["Safety review", "warning", "safety-review"], ["AI monitoring", "chart", "ai-monitoring"],
      ["Audit & integrations", "settings", "audit-integrations"], ["Content review", "check", "content-approval"],
      ["Finance operations", "credit", "finance-reconciliation"],
    ],
    "Finance operations": [
      ["Admin overview", "grid", "academy-overview"],
      ["Reconciliation", "credit", "finance-reconciliation"], ["Refunds", "refresh", "refund-admin"],
      ["Invoices", "file", "invoices"], ["Plans", "credit", "plan-subscription"],
      ["Content review", "check", "content-approval"], ["System access", "lock", "access-admin"],
    ],
    "System operations": [
      ["Admin overview", "grid", "academy-overview"], ["Access control", "lock", "access-admin"],
      ["Account requests", "users", "educator-applications"],
      ["Safety review", "warning", "safety-review"], ["AI monitoring", "chart", "ai-monitoring"],
      ["Platform controls", "settings", "platform-controls"], ["Interoperability", "grid", "interoperability-hub"],
      ["Learning analytics", "chart", "analytics-overview"],
      ["Audit & integrations", "settings", "audit-integrations"], ["Content review", "check", "content-approval"],
      ["Finance operations", "credit", "finance-reconciliation"],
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
  const activeScreenTitle = activeRoute === "tutor-dashboard" && isTeacher ? "Teacher dashboard" : activeScreen?.title;
  const activeTitle = activeScreen ? `${activeScreen.id} · ${activeScreenTitle}` : title;
  const activeCosmetic = isServerStudentRewardsEnabled()
    && String(studentRewardSnapshot?.userId) === String(currentApiUserId())
    ? studentRewardSnapshot.activeCosmetic
    : "";
  const cosmeticClass = activeCosmetic === "study-theme" ? "student-cosmetic-study-theme" : "";
  const avatarCosmeticClass = activeCosmetic === "avatar-frame" ? "student-cosmetic-avatar-frame" : "";
  return `
    <div class="app-shell ${cosmeticClass}">
      <div class="sidebar-backdrop" data-action="close-menu"></div>
      <aside class="sidebar" id="sidebar" aria-label="Main navigation">
        <a class="brand" href="#dashboard" aria-label="EduPilot Academy home">
          <img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" />
        </a>
        <div class="workspace-label">${workspace.toUpperCase()}</div>
        <a class="learner-switcher" href="#${screenNavigation[0]?.[2] ?? "dashboard"}" aria-label="Open workspace home">
          <span class="avatar avatar-student ${avatarCosmeticClass}">${actor[2]}</span>
          <span class="learner-info"><strong>${actor[0]}</strong><small>${actor[1]}</small></span>
          ${icon("chevron", "switch-chevron")}
        </a>
        <nav class="side-nav">
          <span class="nav-caption">${isTeacher && navArea === "Tutor portal" ? "TEACHER PORTAL" : navArea.toUpperCase()}</span>
          ${screenNavigation.map(([label, itemIcon, route]) => `
            <a class="nav-link ${activeRoute === route ? "active" : ""}" href="#${route}" ${activeRoute === route ? 'aria-current="page"' : ""}>
              ${icon(itemIcon)}<span>${label}</span>${route === "support" ? '<span class="nav-dot"></span>' : ""}
            </a>`).join("")}
          ${extraNavigation}
        </nav>
        <div class="sidebar-bottom">
          ${sidebarPlanCard}
          ${alternateEducatorRole ? `<button class="workspace-switch-button" type="button" role="switch" aria-checked="${role === "tutor"}" data-action="switch-educator-role" data-role="${alternateEducatorRole}"><span class="workspace-switch-track"><i></i></span><span>Switch to ${alternateEducatorRole === "teacher" ? "Teacher" : "Tutor"} profile</span></button>` : ""}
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
              <span class="avatar avatar-student ${avatarCosmeticClass}">${actor[2]}</span><span class="profile-name">${actor[0]}</span>${icon("chevron", "profile-chevron")}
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

function renderEducatorVerificationStep(form, applicationId, application) {
  const status = application.status;
  form.dataset.applicationId = applicationId;
  if (application.role) form.dataset.educatorRole = application.role;
  if (status !== "pending_verification") {
    const message = status === "profile_incomplete"
      ? "Your email is verified. Sign in to complete your educator profile and upload the required documents."
      : status === "pending_phone_verification"
        ? "Your educator profile is being completed. Sign in to verify your phone number."
        : status === "pending_review"
          ? "Your application is awaiting administrator review. Sign in to see its status."
          : status === "approved"
            ? "Your educator account has been approved. You can now sign in."
            : status === "rejected"
              ? `This educator application was not approved.${application.reviewNote ? ` ${application.reviewNote}` : ""}`
              : `Application status: ${status.replace(/_/g, " ")}.`;
    form.dataset.form = "educator-verify-complete";
    form.innerHTML = `<section class="educator-verification-status"><h2>Educator application status</h2><p>${escapeHtml(message)}</p><a class="button button-primary" href="#educator-login">Continue to sign in</a></section>`;
    return;
  }
  form.dataset.form = "educator-verify";
  form.innerHTML = `<h2>Verify your email</h2>
    <p class="auth-subtitle">Enter the 6-digit code sent to ${escapeHtml(application.email)}.</p>
    ${application.existing ? `<p class="field-hint">${escapeHtml(application.message)}</p>` : ""}
    <p class="field-hint">During local development, the code appears in the terminal running the EduPilot server. Production requires configured email delivery.</p>
    <label>Email OTP<input name="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <p class="form-feedback" role="status" aria-live="polite"></p>
    <button class="button button-primary button-full" type="submit">Verify email</button>
    <div class="educator-otp-resend"><button class="secondary-button" type="button" data-action="resend-educator-code" data-channel="email">Resend email code</button></div>`;
}

function renderFamilyAccountEmailVerificationStep(form, application) {
  form.dataset.applicationId = application.applicationId;
  form.dataset.accountRole = application.role;
  form.dataset.form = "family-account-email-verify";
  form.innerHTML = `<h2>Verify ${application.role === "student" ? "the learner's" : "your"} email</h2>
    <p class="auth-subtitle">Enter the 6-digit code sent to ${escapeHtml(application.email)}.</p>
    ${application.existing ? `<p class="field-hint">${escapeHtml(application.message)}</p>` : ""}
    <p class="field-hint">During local development, the code appears in the terminal running the EduPilot server.</p>
    <label>Email verification code<input name="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <p class="form-feedback" role="status" aria-live="polite"></p>
    <button class="button button-primary button-full" type="submit">Verify email</button>
    <div class="educator-otp-resend"><button class="secondary-button" type="button" data-action="resend-family-code" data-channel="email">Resend email code</button></div>`;
}

function renderAdminApplicationVerificationStep(form, application) {
  form.dataset.applicationId = application.applicationId;
  if (application.status !== "pending_verification") {
    form.dataset.form = "admin-verify-complete";
    form.innerHTML = `<section class="educator-verification-status"><h2>Admin application ${escapeHtml(application.status.replace(/_/g, " "))}</h2>
      <p>${escapeHtml(application.message || "Your admin request is awaiting Super Admin review. Admin access stays disabled until it is approved.")}</p>
      <a class="button button-primary" href="#splash">Return to EduPilot</a></section>`;
    return;
  }
  form.dataset.form = "admin-verify";
  form.innerHTML = `<h2>Verify your email</h2>
    <p class="auth-subtitle">Enter the 6-digit code sent to ${escapeHtml(application.email)}.</p>
    ${application.existing ? `<p class="field-hint">${escapeHtml(application.message)}</p>` : ""}
    <p class="field-hint">Your application will be reviewed by the Super Admin. Email verification and uploaded documents do not activate admin privileges.</p>
    <label>Email verification code<input name="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <p class="form-feedback" role="status" aria-live="polite"></p>
    <button class="button button-primary button-full" type="submit">Verify email</button>
    <div class="educator-otp-resend"><button class="secondary-button" type="button" data-action="resend-admin-code">Resend email code</button></div>`;
}

function renderFamilyAccountEmailVerifiedStep(form, result) {
  const isStudent = result.role === "student";
  const loginRoute = isStudent ? "student-login" : "parent-login";
  form.dataset.form = "family-account-email-verified";
  form.innerHTML = `<section class="educator-verification-status"><h2>Email verified</h2>
    <p>${isStudent
      ? "The learner can now sign in to complete their profile and phone verification. Their account remains locked until an administrator approves it."
      : "Sign in to complete your parent profile and phone verification. Parent portal features remain locked until an administrator approves the account."}</p>
    <a class="button button-primary" href="#${loginRoute}">Continue to sign in</a></section>`;
}

function renderAuth(route) {
  const loginForm = (role, title, subtitle, accountLabel, accountType, accountPlaceholder, forgotRoute, signupLink = "") => `
    <section class="auth-layout">
      <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">${role === "parent" ? icon("users") : role === "admin" ? icon("shield") : ["teacher", "tutor", "educator"].includes(role) ? icon("help") : icon("book")}</span><h2>${role === "parent" ? "A clearer view of your child's learning." : role === "admin" ? "The right tools for a well-run academy." : ["teacher", "tutor", "educator"].includes(role) ? "Help every learner take their next step." : "Your next learning step starts here."}</h2><p>${role === "parent" ? "Stay connected to progress, classes, plans and family access." : role === "admin" ? "Manage academy operations across one connected admin workspace." : ["teacher", "tutor", "educator"].includes(role) ? "Support assigned learners, prepare classes and review learning." : "Continue your courses, practise skills and get support when you need it."}</p></div><div class="auth-panel-footer">Local account sign-in for ${role} · PostgreSQL demo</div></div>
      <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#login">← Choose a portal</a><p class="eyebrow">${role.toUpperCase()} PORTAL</p><h1>${title}</h1><p class="auth-subtitle">${subtitle}</p>
        <form class="auth-form" data-form="login" data-role="${role}"><label>${accountLabel}<input type="${accountType}" name="account" placeholder="${accountPlaceholder}" autocomplete="${role === "student" ? "username" : "email"}" required></label><label>Password<span class="password-label"><a href="#${forgotRoute}">Forgot password?</a></span><input type="password" name="password" placeholder="Enter your password" autocomplete="current-password" required minlength="8"></label><label>MFA code <span class="subtle-label">ONLY IF ENABLED</span><input type="text" name="mfaCode" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code"></label><label class="remember-row"><input type="checkbox" name="remember" checked><span>Keep me signed in for this browser session</span></label><p class="form-feedback auth-feedback" role="status" aria-live="polite"></p><button class="button button-primary button-full" type="submit">Sign in to ${role} portal ${icon("arrow")}</button></form>
        ${signupLink}<p class="auth-legal">Sign in with the account registered for this portal. Passwords are securely hashed on the local server.</p>
      </div></div>
    </section>`;
  const recoveryForm = (role, label, loginRole = role) => `
    <section class="auth-layout">
      <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">${icon("lock")}</span><h2>Getting back on track starts with one step.</h2><p>We'll help you find your way back to your ${role} portal.</p></div><div class="auth-panel-footer">Local account recovery · PostgreSQL token</div></div>
      <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#${loginRole}-login">← Back to ${role} sign in</a><p class="eyebrow">${label} ACCOUNT RECOVERY</p><h1>Reset your password</h1><p class="auth-subtitle">Enter the email address linked to your ${role} account.</p>
        <form class="auth-form" data-form="forgot" data-role="${role}"><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label><div class="reset-token-field" hidden><label>Reset token<input type="text" name="token" autocomplete="one-time-code" placeholder="Enter the token from your email or local reset response"></label><label>New password<input type="password" name="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label></div><button class="button button-primary button-full" type="submit">Send reset instructions ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
        <p class="auth-legal">Reset links expire after 30 minutes. Email delivery requires the local server's SMTP configuration; local-only development may display a one-time reset token.</p>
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
            <p>Explore original learning resources and published courses. Curriculum references are sourced, and course alignment is shown only when reviewed.</p>
            <div class="splash-actions"><a class="button button-white" href="#login">Sign in ${icon("arrow")}</a><a class="button button-splash-outline" href="#signup">Create family account</a></div>
            <div class="splash-trust" data-public-home-catalog aria-live="polite"><span>Loading public courses…</span></div>
          </div>
          <div class="splash-footer"><span>© 2026 EduPilot Academy</span><nav class="splash-public-nav" aria-label="Public pages"><a href="#public-about">About</a><a href="#public-programs">Programs</a><a href="#public-curriculum">Curriculum</a><a href="#public-pricing">Plans</a><a href="#public-contact">Contact</a></nav></div>
        </div>
        <div class="splash-art" aria-hidden="true">
          <div class="art-glow"></div>
          <div class="floating-note note-top"><span class="note-icon teal">${icon("check")}</span><span><strong>Published learning resources</strong><small>Browse courses listed by EduPilot</small></span></div>
          <div class="learning-card">
            <div class="learning-card-top"><span class="live-badge"><i></i> YOUR LEARNING SPACE</span><span class="card-more">${icon("more")}</span></div>
            <div class="learning-avatar">${icon("book")}</div>
            <p class="card-welcome">PUBLIC COURSE CATALOG</p>
            <h2 data-public-home-course>Loading available courses…</h2>
            <div class="card-course"><span class="course-icon math-icon">↗</span><span><small data-public-home-meta>Only explicitly listed, published courses appear here.</small><strong>Explore learning resources</strong></span><span class="course-arrow">${icon("arrow")}</span></div>
            <div class="card-progress"><span>CURRICULUM REFERENCES</span><strong>See sources and pathway notes</strong><div class="progress-track"><i></i></div></div>
          </div>
          <div class="floating-note note-bottom"><span class="note-icon purple">${icon("sparkles")}</span><span><strong>Check curriculum sources</strong><small>Course alignment is not implied</small></span></div>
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
            <a class="portal-choice-card" href="#educator-login">${icon("help")}<span><strong>Teacher &amp; Tutor portal</strong><small>One educator workspace for teaching, tutoring, classes, marking and feedback</small></span>${icon("arrow")}</a>
            <a class="portal-choice-card portal-choice-admin" href="#admin-login">${icon("shield")}<span><strong>Admin portal</strong><small>Users, courses, curriculum, content, subscriptions and reports</small></span>${icon("arrow")}</a>
          </div>
          <p class="auth-switch">New to EduPilot? <a href="#signup">Create a parent or educator account</a></p><a class="button button-primary" href="#admin-signup">Join as admin</a><p class="auth-switch"><a href="#public-programs">Explore programs and curriculum</a></p><p class="auth-legal">Your account is authenticated by the local EduPilot server.</p>
        </div></div>
      </section>`,
    "home-login": loginForm("parent", "Parent sign in", "Manage Academy learning and your Home School family from one portal.", "Parent email address", "email", "you@example.com", "parent-forgot"),
    "student-login": loginForm("student", "Student sign in", "Continue to your personal learning space.", "Student email address", "email", "student@example.com", "student-forgot", '<p class="auth-switch">Need learner access? Ask your parent or guardian to set it up.</p>'),
    "parent-login": loginForm("parent", "Parent sign in", "Manage Academy learning and your Home School family from one portal.", "Parent email address", "email", "you@example.com", "parent-forgot", '<p class="auth-switch">One parent portal for Academy and Home School family features. <a href="#signup">Create a parent account</a></p>'),
    "educator-login": loginForm("educator", "Educator sign in", "Sign in once to your Teacher or Tutor workspace. Available tools depend on your approved account access.", "Educator email address", "email", "you@example.com", "educator-forgot"),
    "admin-login": loginForm("admin", "Admin sign in", "Open the academy admin overview and its connected operations workspaces.", "Admin email address", "email", "admin@example.com", "admin-forgot", '<a class="button button-primary" href="#admin-signup">Join as admin</a>'),
    "student-forgot": recoveryForm("student", "STUDENT"),
    "parent-forgot": recoveryForm("parent", "PARENT"),
    "educator-forgot": recoveryForm("educator", "EDUCATOR", "educator"),
    "admin-forgot": recoveryForm("admin", "ADMIN"),
    signup: `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">✦</span><h2>A brighter path<br>to learning starts here.</h2><p>Create a family or educator account to access the learning workspace.</p></div><div class="auth-panel-footer">Parents manage learner accounts; educators complete verification.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><p class="eyebrow">GET STARTED</p><h1>Create your account</h1><p class="auth-subtitle">Choose a parent or educator account. Educator accounts require verification and staff approval.</p>
          <form class="auth-form" data-form="signup"><label>Account role<select name="role" data-signup-role required><option value="">Choose your role</option><option value="parent">Parent or guardian</option><option value="teacher">Teacher</option><option value="tutor">Tutor</option></select></label><label class="dual-educator-signup" hidden><input type="checkbox" name="dualEducator"><span>Enable both Teacher and Tutor workspaces</span><small>You can switch profiles after signing in. This grants access to both educator workspaces.</small></label>
            <div class="form-row"><label>Your name<input type="text" name="name" placeholder="Your full name" autocomplete="name" required></label><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label></div><label>Create password<input type="password" name="password" placeholder="At least 8 characters" autocomplete="new-password" required minlength="8"></label><label class="remember-row"><input type="checkbox" name="termsAccepted" value="true" required><span>I agree to the Terms and Privacy Policy. If I am a parent or guardian, I manage learner access.</span></label><button class="button button-primary button-full" type="submit">Create account ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
          <p class="auth-switch">Setting up a learner? <a href="#family-setup">Continue to family linking</a></p><p class="auth-switch">Already have an account? <a href="#login">Sign in</a></p><p class="auth-legal">Accounts are saved in PostgreSQL on this server. Passwords are stored as secure hashes.</p>
        </div></div>
      </section>`,
    "admin-signup": `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">${icon("shield")}</span><h2>Request trusted<br>academy access.</h2><p>Every admin request is reviewed by the Super Admin before tenant access is granted.</p></div><div class="auth-panel-footer">Admin applications require email verification and document review.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#admin-login">← Back to admin sign in</a><p class="eyebrow">ADMIN ACCESS REQUEST</p><h1>Join as admin</h1><p class="auth-subtitle">Submit your details and supporting documents. A Super Admin must review your request and assign your organization before admin access is enabled.</p>
          <form class="auth-form" data-form="admin-signup" enctype="multipart/form-data">
            <div class="form-row"><label>Your full name<input type="text" name="name" maxlength="100" autocomplete="name" required></label><label>Email address<input type="email" name="email" maxlength="254" autocomplete="email" required></label></div>
            <label>Create password<input type="password" name="password" minlength="12" maxlength="72" autocomplete="new-password" placeholder="At least 12 characters; 72 UTF-8 bytes max" required></label>
            <label>Organization name<input type="text" name="organizationName" minlength="2" maxlength="160" autocomplete="organization" required></label>
            <label>Profile photo (JPG or PNG)<input type="file" name="profilePhoto" accept=".jpg,.jpeg,.png,image/jpeg,image/png" required></label>
            <label>Government ID (PDF, JPG or PNG)<input type="file" name="identityDocument" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required></label>
            <label>Organization authorization proof (PDF, JPG or PNG)<input type="file" name="authorizationDocument" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required></label>
            <p class="field-hint">Each file is malware-scanned and limited to 10 MB. Documents are available only to the Super Admin for manual review; their authenticity is not independently verified.</p>
            <label class="remember-row"><input type="checkbox" name="termsAccepted" value="true" required><span>I agree to the Terms and Privacy Policy and consent to review of the submitted documents for this admin application.</span></label>
            <button class="button button-primary button-full" type="submit">Submit admin application ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p>
          </form>
          <p class="auth-switch">Already have an account? <a href="#admin-login">Sign in</a></p>
        </div></div>
      </section>`,
    forgot: `
      <section class="auth-layout">
        <div class="auth-brand-panel"><a class="brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><div class="auth-quote"><span class="quote-mark">↗</span><h2>Getting back on track<br>starts with one step.</h2><p>We'll help you find your way back to your learning space.</p></div><div class="auth-panel-footer">Your learning journey is waiting.</div></div>
        <div class="auth-form-panel"><div class="auth-form-wrap"><a class="brand auth-mobile-brand" href="#splash" aria-label="EduPilot home"><img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" /></a><a class="back-link" href="#login">← Back to sign in</a><p class="eyebrow">ACCOUNT RECOVERY</p><h1>Forgot your password?</h1><p class="auth-subtitle">Enter the email address linked to your account. We'll show a confirmation here.</p>
          <form class="auth-form" data-form="forgot"><label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label><div class="reset-token-field" hidden><label>Reset token<input type="text" name="token" autocomplete="one-time-code" placeholder="Enter the token from your email or local reset response"></label><label>New password<input type="password" name="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label></div><button class="button button-primary button-full" type="submit">Send reset instructions ${icon("arrow")}</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
          <p class="auth-legal">Reset tokens expire after 30 minutes. Email delivery requires the local server's SMTP configuration; local-only development may display a one-time reset token.</p>
        </div></div>
      </section>`,
  };
  return authScreens[route] ?? authScreens.splash;
}

function readPublicSiteState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem("edupilotPublicSite") ?? "{}");
    return {
      content: saved.content && typeof saved.content === "object" ? saved.content : {},
      inquiries: Array.isArray(saved.inquiries) ? saved.inquiries : [],
    };
  } catch (error) {
    console.error("Unable to read public-site demo state.", error);
    return { content: {}, inquiries: [] };
  }
}

function writePublicSiteState(state) {
  sessionStorage.setItem("edupilotPublicSite", JSON.stringify(state));
}

const editablePublicPageRoutes = ["public-about", "public-pricing", "public-contact"];
let publicPageContentCache = {};
let publicPageContentLoadedAt = 0;
let publicPageContentLoadPromise = null;
let publicPageContentError = "";
let publicPlanOffersCache = [];
let publicPaymentInstructions = "";
let publicOnlineCheckoutEnabled = false;
let parentBillingState = {
  offers: [],
  paymentInstructions: "",
  onlineCheckoutEnabled: false,
  invoices: [],
  subscriptions: [],
  loadedAt: 0,
  loading: false,
  error: "",
};
let familyPlannerState = {
  routines: [],
  goals: [],
  expenses: [],
  activities: [],
  learners: [],
  leaderboardLearners: [],
  leaderboardLoadedAt: 0,
  accountId: null,
  loadedAt: 0,
  loading: false,
  error: null,
};
let publicSiteAdminState = {
  pages: {},
  inquiries: [],
  loadedAt: 0,
  loading: false,
  error: "",
  editorRoute: "public-about",
};

const publicPageData = {
  "public-about": {
    eyebrow: "ABOUT EDUPILOT",
    title: "A learning journey built around each learner.",
    intro: "EduPilot brings structured learning, family support, and educator guidance together in one prototype experience.",
    cards: [
      ["Learner-first", "Clear next steps, practice, and reflection in a welcoming learning space."],
      ["Family-connected", "A unified view of Academy and Home School learning for parents and guardians."],
      ["People-supported", "Teacher and tutor workspaces designed to keep human review and support visible."],
    ],
  },
  "public-programs": {
    eyebrow: "PROGRAMS",
    title: "Published courses and learning resources.",
    intro: "This list is loaded from EduPilot's public course catalog. Courses appear only after an administrator explicitly lists them; a listing does not certify curriculum alignment.",
    cards: [],
  },
  "public-curriculum": {
    eyebrow: "CURRICULUM",
    title: "Boards and curriculum pathways used in Karachi.",
    intro: "A sourced directory of local examination boards and curriculum pathways. Board affiliation and school offerings vary; this is not a complete school-by-school registry.",
    cards: [],
  },
  "public-pricing": {
    eyebrow: "PLANS",
    title: "Choose the kind of learning support you need.",
    intro: "Choose a monthly plan. Eligible parents can pay through the local JazzCash sandbox; production payments are not enabled.",
    cards: [
      ["Local sandbox checkout", "Checkout is available only when local JazzCash sandbox credentials are configured.", "Sandbox only"],
      ["Plan activation", "A verified successful response activates one month and unlocks only that plan's named feature area.", "No auto-renewal"],
    ],
  },
  "public-contact": {
    eyebrow: "CONTACT",
    title: "Tell us what you would like to explore.",
    intro: "Send EduPilot a message about programs, curriculum, family learning, or educator workspaces. Inquiries are saved for administrator review.",
    cards: [],
  },
};

const publicPageLinks = [
  ["Home", "splash"],
  ["About", "public-about"],
  ["Programs", "public-programs"],
  ["Curriculum", "public-curriculum"],
  ["Plans", "public-pricing"],
  ["Contact", "public-contact"],
];

function renderPublicPage(route, catalog = null, catalogError = "") {
  const page = publicPageData[route];
  if (!page) return null;
  const liveCatalogPage = ["public-programs", "public-curriculum"].includes(route);
  const content = liveCatalogPage ? {} : (publicPageContentCache[route] ?? {});
  const pageTitle = content.title || page.title;
  const pageIntro = content.intro || page.intro;
  const pageCards = Array.isArray(content.cards)
    ? content.cards.filter((card) => Array.isArray(card) && card.length >= 2)
    : page.cards;
  const cards = pageCards.map(([title, detail, note = "Explore the demo"]) => `
    <article class="public-feature-card">
      <span class="tag tag-blue">${escapeHtml(note)}</span>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(detail)}</p>
    </article>`).join("");
  const catalogSection = route === "public-programs"
    ? renderPublicPrograms(catalog, catalogError)
    : route === "public-curriculum"
      ? renderPublicCurricula(catalog, catalogError)
      : "";
  const contactForm = route === "public-contact" ? `
    <section class="public-contact-panel">
      <h2>Send an inquiry</h2>
      <form class="mock-form" data-form="public-contact">
        <div class="mock-fields">
          <label class="mock-field"><span>Your name</span><input name="name" maxlength="80" autocomplete="name" required></label>
          <label class="mock-field"><span>Email address</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>
          <label class="mock-field"><span>Topic</span><select name="topic" required><option value="">Choose a topic</option><option>Programs</option><option>Curriculum</option><option>Family learning</option><option>Educator workspace</option></select></label>
          <label class="mock-field"><span>Message</span><textarea name="message" rows="4" maxlength="500" required></textarea></label>
        </div>
        <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Send inquiry ${icon("arrow")}</button></div>
      </form>
      <p class="report-copy">Your message is saved in the administrator inbox. If SMTP and a recipient are configured, it is also emailed to EduPilot's contact inbox.</p>
    </section>` : "";
  const planOffersSection = route === "public-pricing"
    ? `<section class="public-plan-grid" aria-label="Available plans">${publicPlanOffersCache.length
      ? publicPlanOffersCache.map((offer) => `
        <article class="public-feature-card public-plan-card">
          <span class="tag tag-blue">MONTHLY · ${escapeHtml(offer.currency)}</span>
          <h2>${escapeHtml(offer.name)}</h2>
          <p>${escapeHtml(offer.description)}</p>
          <p class="public-plan-price">${escapeHtml(formatPublicPlanPrice(offer.amountPaisa, offer.currency))}<span> / month</span></p>
          <p class="report-copy">${publicOnlineCheckoutEnabled ? "Pay securely through the local JazzCash sandbox. Access activates only after the signed payment response is verified." : "Local JazzCash sandbox credentials are not configured yet."}</p>
          <button class="button button-primary" type="button" data-action="purchase-public-plan" data-offer-id="${escapeHtml(offer.id)}" ${currentApiUser()?.role === "parent" && !publicOnlineCheckoutEnabled ? "disabled" : ""}>${currentApiUser()?.role === "parent" ? "Pay with JazzCash sandbox" : "Sign in as parent to purchase"} ${icon("arrow")}</button>
          <p class="mock-feedback" role="status" aria-live="polite"></p>
        </article>`).join("")
      : `<article class="public-feature-card"><h2>${publicPageContentError ? "Plans are temporarily unavailable" : "Loading plans…"}</h2><p>${publicPageContentError ? escapeHtml(publicPageContentError) : "Plan prices will appear when the plan service responds."}</p></article>`}</section>
      <p class="report-copy public-payment-instructions">${escapeHtml(publicPaymentInstructions || "JazzCash sandbox payment settings are not configured.")}</p>`
    : "";
  return `<div class="public-site">
    <header class="public-header">
      <a class="public-brand" href="#splash" aria-label="EduPilot home"><img src="assets/edupilot-logo.jpeg" alt=""><strong>EduPilot</strong></a>
      <nav aria-label="Public navigation">${publicPageLinks.map(([label, target]) => `<a class="${target === route ? "active" : ""}" href="#${target}">${label}</a>`).join("")}</nav>
      <a class="button button-primary public-sign-in" href="#login">Sign in ${icon("arrow")}</a>
    </header>
    <main class="public-main">
      <section class="public-hero">
        <p class="eyebrow">${page.eyebrow}</p>
        <h1>${escapeHtml(pageTitle)}</h1>
        <p>${escapeHtml(pageIntro)}</p>
        <div class="public-hero-actions"><a class="button button-primary" href="#signup">Get started ${icon("arrow")}</a><a class="secondary-button" href="#public-programs">View programs</a></div>
      </section>
      ${cards ? `<section class="public-feature-grid" aria-label="${page.eyebrow} details">${cards}</section>` : ""}
      ${catalogSection}
      ${planOffersSection}
      ${contactForm}
      <div class="public-demo-note">${icon("shield")} <span>${liveCatalogPage ? "Live catalog data · curriculum references are sourced · EduPilot course alignment is not implied." : route === "public-contact" ? "Contact inquiries are saved to the administrator inbox and forwarded by email when SMTP is configured." : route === "public-pricing" ? "JazzCash sandbox checkout is local-only; signed successful payments activate one month of the selected plan, without automatic renewal." : "Public information managed by EduPilot."}${publicPageContentError && !liveCatalogPage ? ` Page content could not be refreshed: ${escapeHtml(publicPageContentError)} <button class="secondary-button" type="button" data-action="reload-public-page-content">Try again</button>` : ""}</span></div>
    </main>
    <footer class="public-footer"><span>© 2026 EduPilot Academy · Public website</span><nav aria-label="Footer navigation">${publicPageLinks.slice(1).map(([label, target]) => `<a href="#${target}">${label}</a>`).join("")}</nav></footer>
  </div>`;
}

function formatPublicPlanPrice(amountPaisa, currency = "PKR") {
  const amount = Number(amountPaisa);
  if (!Number.isFinite(amount) || amount < 0) return `${currency} —`;
  return `${currency} ${(amount / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
}

async function loadPublicPageContent(route, force = false) {
  const cacheFresh = publicPageContentLoadedAt && Date.now() - publicPageContentLoadedAt < 30000;
  if (!force && cacheFresh) return;
  if (publicPageContentLoadPromise) return publicPageContentLoadPromise;
  publicPageContentLoadPromise = edupilotApi.request("/api/public/site-content")
    .then(({ pages, planOffers, paymentInstructions, onlineCheckoutEnabled }) => {
      publicPageContentCache = pages && typeof pages === "object" ? pages : {};
      publicPlanOffersCache = Array.isArray(planOffers) ? planOffers : [];
      publicPaymentInstructions = typeof paymentInstructions === "string" ? paymentInstructions : "";
      publicOnlineCheckoutEnabled = onlineCheckoutEnabled === true;
      publicPageContentError = "";
    })
    .catch((error) => {
      publicPageContentError = error.message;
      console.error("Unable to load public page content.", error);
    })
    .finally(() => {
      publicPageContentLoadedAt = Date.now();
      publicPageContentLoadPromise = null;
      if (editablePublicPageRoutes.includes(window.location.hash.slice(1))) render();
    });
  return publicPageContentLoadPromise;
}

async function loadPublicSiteAdmin(force = false) {
  const cacheFresh = publicSiteAdminState.loadedAt && Date.now() - publicSiteAdminState.loadedAt < 15000;
  if (!force && (cacheFresh || publicSiteAdminState.loading)) return;
  publicSiteAdminState.loading = true;
  publicSiteAdminState.error = "";
  const expectedUserId = currentApiUserId();
  try {
    const data = await edupilotApi.request("/api/admin/public-site");
    if (currentApiUserId() !== expectedUserId || currentApiUser()?.role !== "system") return;
    publicSiteAdminState.pages = data.pages && typeof data.pages === "object" ? data.pages : {};
    publicSiteAdminState.inquiries = Array.isArray(data.inquiries) ? data.inquiries : [];
    publicSiteAdminState.loadedAt = Date.now();
  } catch (error) {
    publicSiteAdminState.error = error.message;
    console.error("Unable to load the public website admin workspace.", error);
  } finally {
    publicSiteAdminState.loading = false;
    if (!publicSiteAdminState.loadedAt) publicSiteAdminState.loadedAt = Date.now();
    if (window.location.hash.slice(1) === "school-admin-settings") render();
  }
}

function renderPublicPrograms(catalog, catalogError) {
  if (catalogError) {
    return `<section class="public-feature-grid"><article class="public-feature-card"><h2>Public catalog unavailable</h2><p>${escapeHtml(catalogError)}</p><button class="secondary-button" type="button" data-action="reload-public-catalog">Try again</button></article></section>`;
  }
  if (!catalog) {
    return `<section class="public-feature-grid" aria-live="polite"><article class="public-feature-card"><p role="status">Loading published courses…</p></article></section>`;
  }
  const courses = Array.isArray(catalog.courses) ? catalog.courses : [];
  return `<section class="public-feature-grid" aria-label="Published EduPilot courses">
    ${courses.length ? courses.map((course) => `
      <article class="public-feature-card">
        <span class="tag tag-blue">Published course</span>
        <h2>${escapeHtml(course.title)}</h2>
        <p>${escapeHtml(course.description || "No course description has been provided.")}</p>
        <p><strong>${escapeHtml(course.subject)} · ${escapeHtml(course.grade)}</strong></p>
        <p>${escapeHtml(course.curriculum)} · Alignment: ${escapeHtml(String(course.alignment_status).replaceAll("_", " "))}</p>
        <a class="secondary-button" href="#signup">Create an account to explore</a>
      </article>`).join("") : '<article class="public-feature-card"><h2>No public courses listed yet</h2><p>Published courses will appear here after an administrator chooses to list them publicly.</p></article>'}
  </section>`;
}

function renderPublicCurricula(catalog, catalogError) {
  if (catalogError) {
    return `<section class="public-curriculum-list"><article class="public-feature-card"><h2>Curriculum directory unavailable</h2><p>${escapeHtml(catalogError)}</p><button class="secondary-button" type="button" data-action="reload-public-catalog">Try again</button></article></section>`;
  }
  if (!catalog) {
    return `<section class="public-curriculum-list" aria-live="polite"><article class="public-feature-card"><p role="status">Loading verified references…</p></article></section>`;
  }
  const curricula = Array.isArray(catalog.curricula) ? catalog.curricula : [];
  return `<section class="public-curriculum-list" aria-label="Curriculum and examination board references">
    ${curricula.length ? curricula.map((item) => `
      <article class="public-feature-card">
        <span class="tag tag-blue">${escapeHtml(item.category)}</span>
        <h2>${escapeHtml(item.name)}</h2>
        <p><strong>${escapeHtml(item.organization)}</strong></p>
        <p>${escapeHtml(item.coverage)}</p>
        <p>${escapeHtml(item.description)}</p>
        <p class="public-source"><a href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.source_label)} ↗</a></p>
        ${item.local_evidence_url ? `<p class="public-source"><a href="${escapeHtml(item.local_evidence_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.local_evidence_label)} ↗</a></p>` : ""}
        <small>Reference checked ${escapeHtml(String(item.verified_on).slice(0, 10))}</small>
      </article>`).join("") : '<article class="public-feature-card"><h2>No curriculum references are available</h2><p>Please try again later.</p></article>'}
    <article class="public-feature-card"><span class="tag tag-blue">Important</span><h2>Confirm with the school and board</h2><p>There is no single public registry that establishes every current Karachi school affiliation. Ask each school which board and pathway it uses for the learner's grade, and verify current affiliation directly with that authority.</p></article>
  </section>`;
}

async function loadParentBillingData(route, force = false) {
  const cacheFresh = parentBillingState.loadedAt && Date.now() - parentBillingState.loadedAt < 30000;
  if (!force && cacheFresh) return;
  if (parentBillingState.loading) return;
  parentBillingState.loading = true;
  parentBillingState.error = "";
  try {
    const [siteContent, invoices, subscriptions] = await Promise.all([
      edupilotApi.request("/api/public/site-content"),
      edupilotApi.request("/api/invoices"),
      edupilotApi.request("/api/plan-subscriptions"),
    ]);
    parentBillingState.offers = Array.isArray(siteContent.planOffers) ? siteContent.planOffers : [];
    parentBillingState.paymentInstructions = typeof siteContent.paymentInstructions === "string" ? siteContent.paymentInstructions : "";
    parentBillingState.onlineCheckoutEnabled = siteContent.onlineCheckoutEnabled === true;
    parentBillingState.invoices = Array.isArray(invoices.invoices) ? invoices.invoices : [];
    parentBillingState.subscriptions = Array.isArray(subscriptions.subscriptions) ? subscriptions.subscriptions : [];
    parentBillingState.loadedAt = Date.now();
  } catch (error) {
    parentBillingState.error = error.message;
    parentBillingState.loadedAt = Date.now();
    console.error("Unable to load parent billing data.", error);
  } finally {
    parentBillingState.loading = false;
    if (window.location.hash.slice(1) === route) render();
  }
}

function renderFamilyPlannerPage(route) {
  const title = route === "parent-monitoring"
    ? "Parent monitoring and privacy"
    : route === "home-calendar" ? "Home learning calendar" : "Family planner";
  const subtitle = route === "parent-monitoring"
    ? "LIVE LEARNER PRIVACY · EXPLICIT LEADERBOARD CONSENT"
    : "FAMILY ROUTINES · GOALS · EXPENSES · ACTIVITIES";
  if (familyPlannerState.loading && familyPlannerState.accountId === currentApiUserId()) {
    return { title, subtitle, content: '<section class="panel"><p role="status">Loading your family planner…</p></section>' };
  }
  if (familyPlannerState.error) {
    const error = familyPlannerState.error;
    const content = error.code === "plan_required"
      ? `<section class="panel home-gate">${icon("lock")}<h2>Family Home School plan required</h2><p>An active Family Home School plan is required to access planner records.</p><a class="button button-primary" href="#plan-subscription">Review plans ${icon("arrow")}</a></section>`
      : `<section class="panel"><h2>Planner unavailable</h2><p>${escapeHtml(error.message)}</p><button class="secondary-button" type="button" data-planner-action="reload">Try again</button></section>`;
    return { title, subtitle, content };
  }

  const data = familyPlannerState;
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthExpenses = data.expenses
    .filter((expense) => String(expense.expenseDate).slice(0, 7) === monthPrefix)
    .reduce((total, expense) => total + Number(expense.amountPaisa || 0), 0);
  const upcoming = data.activities.filter((activity) =>
    activity.status === "planned" && Date.parse(activity.startsAt) >= Date.now()).length;
  const learnerOptions = `<option value="">Entire family</option>${data.learners.map((learner) =>
    `<option value="${escapeHtml(String(learner.id))}">${escapeHtml(learner.name)}</option>`).join("")}`;
  const categoryOptions = (categories) => categories.map((category) =>
    `<option>${escapeHtml(category)}</option>`).join("");
  const recordActions = (type, id, action, label, extra = "") =>
    `<button class="secondary-button" type="button" data-planner-action="${action}" data-planner-type="${type}" data-planner-id="${escapeHtml(id)}" ${extra}>${label}</button>`;
  const record = (titleText, detail, status, controls = "") =>
    `<article class="spec-record"><span class="spec-record-mark">${icon("calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(titleText)}</strong><small>${escapeHtml(detail)}</small></span><span class="status-chip ${["completed", "active"].includes(status) ? "status-complete" : status === "planned" ? "status-progress" : "status-locked"}">${escapeHtml(status)}</span><span class="family-planner-record-actions">${controls}</span></article>`;
  const empty = (message) => `<p class="empty-state">${message}</p>`;
  const routines = data.routines.map((item) => {
    const days = item.weekdays.map((day) => weekdayNames[day]).join(", ");
    const controls = `${recordActions("routine", item.id, "toggle-routine", item.isActive ? "Pause" : "Resume", `data-active="${String(!item.isActive)}"`)}${recordActions("routine", item.id, "delete", "Delete")}`;
    return record(item.title, `${days} · ${String(item.timeOfDay).slice(0, 5)} · ${item.durationMinutes} min · ${item.learnerName || "Entire family"}${item.supportNote ? ` · ${item.supportNote}` : ""}`, item.isActive ? "active" : "paused", controls);
  }).join("");
  const goals = data.goals.map((item) => {
    const controls = `${recordActions("goal", item.id, "set-goal-status", item.status === "completed" ? "Reopen" : "Complete", `data-status="${item.status === "completed" ? "active" : "completed"}"`)}${recordActions("goal", item.id, "delete", "Delete")}`;
    return record(item.title, `${item.category} · ${item.target} · review ${item.reviewDate || "not scheduled"} · ${item.learnerName || "Entire family"}${item.supportNote ? ` · ${item.supportNote}` : ""}`, item.status, controls);
  }).join("");
  const activities = data.activities.map((item) => {
    const controls = `${item.status !== "completed" ? recordActions("activity", item.id, "set-activity-status", "Complete", 'data-status="completed"') : ""}${item.status !== "cancelled" ? recordActions("activity", item.id, "set-activity-status", "Cancel", 'data-status="cancelled"') : ""}${recordActions("activity", item.id, "delete", "Delete")}`;
    return record(item.title, `${new Date(item.startsAt).toLocaleString()} · ${item.category} · ${item.durationMinutes} min · ${item.learnerName || "Entire family"}${item.note ? ` · ${item.note}` : ""}`, item.status, controls);
  }).join("");
  const expenses = data.expenses.map((item) => {
    const amount = (Number(item.amountPaisa) / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const controls = recordActions("expense", item.id, "delete", "Delete");
    return record(item.title, `PKR ${amount} · ${item.category} · ${String(item.expenseDate).slice(0, 10)} · ${item.learnerName || "Entire family"}${item.note ? ` · ${item.note}` : ""}`, "recorded", controls);
  }).join("");
  const days = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["0", "Sun"]];

  const leaderboardConsentPanel = route === "parent-monitoring"
    ? `<section class="panel">${cardHeader("Leaderboard privacy")}
        <p>Only learners you actively link can be managed here. Turning sharing on allows their abbreviated name and live XP totals to appear to opted-in learners in this tenant. It can be turned off at any time.</p>
        <div class="spec-record-list">${data.leaderboardLearners.length
    ? data.leaderboardLearners.map((learner) => `<form class="spec-record leaderboard-consent-row" data-form="leaderboard-consent" data-learner-id="${escapeHtml(String(learner.learner_id))}"><span class="spec-record-copy"><strong>${escapeHtml(learner.learner_name)}</strong><small>${learner.opted_in ? "Sharing enabled" : "Private · not ranked"}</small></span><label class="mock-check"><input name="optIn" type="checkbox" ${learner.opted_in ? "checked" : ""}><span>Share abbreviated name and XP</span></label><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">${learner.opted_in ? "Save privacy setting" : "Enable sharing"}</button></div></form>`).join("")
    : '<p class="empty-state">No actively linked learner accounts are available to manage.</p>'}</div>
      </section>`
    : "";
  const content = `<div class="sample-banner">${icon("shield")}<span>Planner entries are saved in PostgreSQL under your family account. They are separate from Home School admin-managed attendance and do not sync with external calendars. Existing fictional sample entries were not imported.</span></div>
    ${leaderboardConsentPanel}
    <div class="spec-stats"><article class="spec-stat-card"><strong>${data.routines.filter((item) => item.isActive).length}</strong><small>Active weekly routines</small></article><article class="spec-stat-card"><strong>${data.goals.filter((item) => item.status === "active").length}</strong><small>Active family goals</small></article><article class="spec-stat-card"><strong>${upcoming}</strong><small>Upcoming activities</small></article><article class="spec-stat-card"><strong>PKR ${(monthExpenses / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}</strong><small>Expenses this month</small></article></div>
    <div class="spec-record-actions"><a class="secondary-button" href="/homeschool" target="_blank" rel="noopener noreferrer">Open Home School admin calendar and attendance ${icon("arrow")}</a></div>
    <div class="family-planner-grid">
      <section class="panel">${cardHeader("Create a weekly routine")}<form class="mock-form" data-form="family-planner" data-planner-kind="routine"><div class="mock-fields">
        <label class="mock-field"><span>Routine name</span><input name="title" maxlength="120" required></label>
        <label class="mock-field"><span>Category</span><select name="category">${categoryOptions(["Learning", "Reading", "Movement", "Break", "Family time", "Other"])}</select></label>
        <fieldset class="mock-field family-planner-days"><legend>Repeat on</legend>${days.map(([value, label]) => `<label><input type="checkbox" name="weekdays" value="${value}"><span>${label}</span></label>`).join("")}</fieldset>
        <label class="mock-field"><span>Start time</span><input type="time" name="time" required></label>
        <label class="mock-field"><span>Duration (minutes)</span><input type="number" name="durationMinutes" min="5" max="480" value="30" required></label>
        <label class="mock-field"><span>For learner</span><select name="learnerId">${learnerOptions}</select></label>
        <label class="mock-field"><span>Support note</span><input name="supportNote" maxlength="500"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save routine</button></div></form><div class="spec-record-list">${routines || empty("No weekly routines yet.")}</div></section>
      <section class="panel">${cardHeader("Add a family goal")}<form class="mock-form" data-form="family-planner" data-planner-kind="goal"><div class="mock-fields">
        <label class="mock-field"><span>Goal</span><input name="title" maxlength="120" required></label>
        <label class="mock-field"><span>Category</span><select name="category">${categoryOptions(["Study hours", "Lesson completion", "Homework", "Reading", "Offline activity", "Wellbeing"])}</select></label>
        <label class="mock-field"><span>Target</span><input name="target" maxlength="240" placeholder="A measurable family target" required></label>
        <label class="mock-field"><span>Review date</span><input name="reviewDate" type="date"></label>
        <label class="mock-field"><span>For learner</span><select name="learnerId">${learnerOptions}</select></label>
        <label class="mock-field"><span>Support note</span><input name="supportNote" maxlength="500"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save goal</button></div></form><div class="spec-record-list">${goals || empty("No family goals yet.")}</div></section>
      <section class="panel">${cardHeader("Plan or log an activity")}<form class="mock-form" data-form="family-planner" data-planner-kind="activity"><div class="mock-fields">
        <label class="mock-field"><span>Activity</span><input name="title" maxlength="120" required></label>
        <label class="mock-field"><span>Category</span><select name="category">${categoryOptions(["Learning", "Reading", "Movement", "Creative", "Family", "Other"])}</select></label>
        <label class="mock-field"><span>Date and time</span><input name="startsAt" type="datetime-local" required></label>
        <label class="mock-field"><span>Duration (minutes)</span><input name="durationMinutes" type="number" min="5" max="480" value="30" required></label>
        <label class="mock-field"><span>For learner</span><select name="learnerId">${learnerOptions}</select></label>
        <label class="mock-field"><span>Notes</span><input name="note" maxlength="500"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save activity</button></div></form><div class="spec-record-list">${activities || empty("No activities scheduled or logged yet.")}</div></section>
      <section class="panel">${cardHeader("Record a learning expense")}<form class="mock-form" data-form="family-planner" data-planner-kind="expense"><div class="mock-fields">
        <label class="mock-field"><span>Description</span><input name="title" maxlength="120" required></label>
        <label class="mock-field"><span>Category</span><select name="category">${categoryOptions(["Books and materials", "Tutor", "Trips and transport", "Activities", "Other"])}</select></label>
        <label class="mock-field"><span>Amount (PKR)</span><input name="amountPkr" type="number" min="0" max="9999999.99" step="0.01" required></label>
        <label class="mock-field"><span>Date</span><input name="expenseDate" type="date" required></label>
        <label class="mock-field"><span>For learner</span><select name="learnerId">${learnerOptions}</select></label>
        <label class="mock-field"><span>Notes</span><input name="note" maxlength="500"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save expense</button></div></form><div class="spec-record-list">${expenses || empty("No expenses recorded yet.")}</div></section>
    </div>`;
  return { title, subtitle, content };
}

async function loadFamilyPlannerPage(route, force = false) {
  if (!["family-planner", "home-calendar", "parent-monitoring"].includes(route)
    || currentApiUser()?.role !== "parent") return;
  const accountId = currentApiUserId();
  const cacheFresh = familyPlannerState.accountId === accountId
    && familyPlannerState.error?.code !== "plan_required"
    && familyPlannerState.loadedAt && Date.now() - familyPlannerState.loadedAt < 10000
    && (route !== "parent-monitoring"
      || (familyPlannerState.leaderboardLoadedAt && Date.now() - familyPlannerState.leaderboardLoadedAt < 10000));
  if (!force && cacheFresh) {
    const page = renderFamilyPlannerPage(route);
    document.querySelector("#app").innerHTML = renderShell(page.content, page.title, page.subtitle);
    return;
  }
  if (familyPlannerState.loading && familyPlannerState.accountId === accountId) {
    const loadingPage = renderFamilyPlannerPage(route);
    document.querySelector("#app").innerHTML = renderShell(loadingPage.content, loadingPage.title, loadingPage.subtitle);
    return;
  }
  familyPlannerState.accountId = accountId;
  familyPlannerState.loading = true;
  familyPlannerState.error = null;
  const loadingPage = renderFamilyPlannerPage(route);
  document.querySelector("#app").innerHTML = renderShell(loadingPage.content, loadingPage.title, loadingPage.subtitle);
  try {
    const [result, leaderboardConsent] = await Promise.all([
      edupilotApi.request("/api/family/planner"),
      route === "parent-monitoring"
        ? edupilotApi.request("/api/family/leaderboard-consent")
        : Promise.resolve({ learners: [] }),
    ]);
    if (currentApiUserId() !== accountId) return;
    familyPlannerState.routines = Array.isArray(result.routines) ? result.routines : [];
    familyPlannerState.goals = Array.isArray(result.goals) ? result.goals : [];
    familyPlannerState.expenses = Array.isArray(result.expenses) ? result.expenses : [];
    familyPlannerState.activities = Array.isArray(result.activities) ? result.activities : [];
    familyPlannerState.learners = Array.isArray(result.learners) ? result.learners : [];
    familyPlannerState.leaderboardLearners = Array.isArray(leaderboardConsent.learners) ? leaderboardConsent.learners : [];
    familyPlannerState.leaderboardLoadedAt = route === "parent-monitoring" ? Date.now() : 0;
    familyPlannerState.loadedAt = Date.now();
  } catch (error) {
    if (familyPlannerState.accountId === accountId) {
      familyPlannerState.error = error;
      familyPlannerState.loadedAt = Date.now();
    }
  } finally {
    if (familyPlannerState.accountId === accountId) familyPlannerState.loading = false;
    const activeRoute = window.location.hash.slice(1);
    if (["family-planner", "home-calendar", "parent-monitoring"].includes(activeRoute)
      && currentApiUserId() === accountId) {
      const page = renderFamilyPlannerPage(activeRoute);
      document.querySelector("#app").innerHTML = renderShell(page.content, page.title, page.subtitle);
    }
  }
}

async function handleFamilyPlannerForm(form) {
  const route = window.location.hash.slice(1);
  const accountId = currentApiUserId();
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const kind = form.dataset.plannerKind;
  const learnerId = String(values.get("learnerId") || "");
  const body = {
    title: String(values.get("title") || "").trim(),
    category: String(values.get("category") || ""),
    learnerId: learnerId || null,
  };
  let endpoint = "";

  if (kind === "routine") {
    endpoint = "/api/family/planner/routines";
    body.weekdays = values.getAll("weekdays").map(String);
    body.time = String(values.get("time") || "");
    body.durationMinutes = Number(values.get("durationMinutes"));
    body.supportNote = String(values.get("supportNote") || "").trim();
  } else if (kind === "goal") {
    endpoint = "/api/family/planner/goals";
    body.target = String(values.get("target") || "").trim();
    body.reviewDate = String(values.get("reviewDate") || "");
    body.supportNote = String(values.get("supportNote") || "").trim();
  } else if (kind === "activity") {
    endpoint = "/api/family/planner/activities";
    const startsAt = new Date(String(values.get("startsAt") || ""));
    if (Number.isNaN(startsAt.getTime())) {
      if (feedback) feedback.textContent = "Choose a valid activity date and time.";
      return;
    }
    body.startsAt = startsAt.toISOString();
    body.durationMinutes = Number(values.get("durationMinutes"));
    body.note = String(values.get("note") || "").trim();
  } else if (kind === "expense") {
    endpoint = "/api/family/planner/expenses";
    body.amountPkr = String(values.get("amountPkr") || "");
    body.expenseDate = String(values.get("expenseDate") || "");
    body.note = String(values.get("note") || "").trim();
  } else {
    return;
  }

  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving to your family account…";
  try {
    await edupilotApi.request(endpoint, { method: "POST", body: JSON.stringify(body) });
    familyPlannerState.loadedAt = 0;
    showDemoToast("Planner record saved.");
    if (currentApiUserId() === accountId
      && ["family-planner", "home-calendar", "parent-monitoring"].includes(window.location.hash.slice(1))) {
      await loadFamilyPlannerPage(window.location.hash.slice(1), true);
    }
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
    if (error.code === "plan_required") {
      familyPlannerState.error = error;
      familyPlannerState.loadedAt = 0;
      const route = window.location.hash.slice(1);
      const page = renderFamilyPlannerPage(route);
      document.querySelector("#app").innerHTML = renderShell(page.content, page.title, page.subtitle);
    }
  }
}

async function handleFamilyPlannerAction(button) {
  const accountId = currentApiUserId();
  const action = button.dataset.plannerAction;
  const type = button.dataset.plannerType;
  const id = button.dataset.plannerId;
  if (action === "reload") {
    familyPlannerState.loadedAt = 0;
    familyPlannerState.error = null;
    await loadFamilyPlannerPage(window.location.hash.slice(1), true);
    return;
  }
  const routes = {
    routine: "/api/family/planner/routines",
    goal: "/api/family/planner/goals",
    expense: "/api/family/planner/expenses",
    activity: "/api/family/planner/activities",
  };
  const base = routes[type];
  if (!base || !id) return;
  let method = "DELETE";
  let body;
  if (action === "toggle-routine" && type === "routine") {
    method = "PATCH";
    body = { isActive: button.dataset.active === "true" };
  } else if (action === "set-goal-status" && type === "goal") {
    method = "PATCH";
    body = { status: button.dataset.status };
  } else if (action === "set-activity-status" && type === "activity") {
    method = "PATCH";
    body = { status: button.dataset.status };
  } else if (action !== "delete") {
    return;
  }
  if (method === "DELETE" && !window.confirm("Delete this family planner record? This cannot be undone.")) return;
  button.disabled = true;
  try {
    await edupilotApi.request(`${base}/${encodeURIComponent(id)}`, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    familyPlannerState.loadedAt = 0;
    showDemoToast(method === "DELETE" ? "Planner record deleted." : "Planner record updated.");
    if (currentApiUserId() === accountId
      && ["family-planner", "home-calendar", "parent-monitoring"].includes(window.location.hash.slice(1))) {
      await loadFamilyPlannerPage(window.location.hash.slice(1), true);
    }
  } catch (error) {
    if (error.code === "plan_required") {
      familyPlannerState.error = error;
      familyPlannerState.loadedAt = 0;
      const route = window.location.hash.slice(1);
      const page = renderFamilyPlannerPage(route);
      document.querySelector("#app").innerHTML = renderShell(page.content, page.title, page.subtitle);
      return;
    }
    showDemoToast(error.message);
    button.disabled = false;
  }
}

async function loadPublicCatalogPage(route) {
  try {
    const catalog = await edupilotApi.request("/api/public/catalog");
    if (window.location.hash.slice(1) === route) {
      document.querySelector("#app").innerHTML = renderPublicPage(route, catalog);
    }
  } catch (error) {
    if (window.location.hash.slice(1) === route) {
      document.querySelector("#app").innerHTML = renderPublicPage(route, null, error.message);
    }
  }
}

async function loadPublicHomeCatalog() {
  try {
    const catalog = await edupilotApi.request("/api/public/catalog");
    if ((window.location.hash.slice(1) || "splash") !== "splash") return;
    const courseCount = document.querySelector("[data-public-home-catalog]");
    const courseTitle = document.querySelector("[data-public-home-course]");
    const courseMeta = document.querySelector("[data-public-home-meta]");
    if (!courseCount || !courseTitle || !courseMeta) return;
    const courses = Array.isArray(catalog.courses) ? catalog.courses : [];
    if (courses.length) {
      const firstCourse = courses[0];
      courseCount.innerHTML = `<span>${courses.length} published course${courses.length === 1 ? "" : "s"}</span><span class="trust-separator">·</span><span><a href="#public-programs">Browse programs</a></span>`;
      courseTitle.textContent = firstCourse.title;
      courseMeta.textContent = `${firstCourse.subject} · ${firstCourse.grade}`;
    } else {
      courseCount.innerHTML = '<span>No public courses listed yet</span><span class="trust-separator">·</span><span><a href="#public-programs">View programs</a></span>';
      courseTitle.textContent = "No public course listed yet";
      courseMeta.textContent = "Courses appear after an administrator lists them.";
    }
  } catch (error) {
    const courseCount = document.querySelector("[data-public-home-catalog]");
    const courseTitle = document.querySelector("[data-public-home-course]");
    const courseMeta = document.querySelector("[data-public-home-meta]");
    if ((window.location.hash.slice(1) || "splash") === "splash" && courseCount) {
      courseCount.innerHTML = `<span>Public catalog unavailable: ${escapeHtml(error.message)}</span><span><a href="#public-programs">Open programs</a></span>`;
      if (courseTitle) courseTitle.textContent = "Catalog unavailable";
      if (courseMeta) courseMeta.textContent = "Try loading the programs page again.";
    }
  }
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
        <div class="stat-grid"><article class="stat-card"><strong class="stat-value">${state.enrollmentStatus}</strong><span class="stat-label">Family setup</span><div class="stat-foot">Status saved to your account</div></article><article class="stat-card"><strong class="stat-value">${unfinished}</strong><span class="stat-label">Activities remaining</span><div class="stat-foot">Illustrative daily schedule</div></article><article class="stat-card"><strong class="stat-value">${approvedEntries}</strong><span class="stat-label">Verified portfolio entries</span><div class="stat-foot">${pendingEntries} awaiting parent review</div></article><article class="stat-card"><strong class="stat-value">${escapeHtml(state.ilpStatus)}</strong><span class="stat-label">Learning plan</span><div class="stat-foot">Guardian/mentor approval required</div></article></div>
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
      subtitle: "FAMILY ROUTINE DEMO · ADMIN CALENDAR SEPARATE",
      content: `<div class="sample-banner">${icon("calendar")}<span>These family learning blocks are an illustrative routine planner, not the Home School admin calendar or an attendance record. Official events and attendance are maintained in the separate service.</span></div>
        <section class="panel">${cardHeader("Home School calendar and attendance")}<p>Open the standalone service to manage the shared learner roster, schedule, and admin-recorded attendance.</p><div class="spec-record-actions"><a class="button button-primary" href="/homeschool" target="_blank" rel="noopener noreferrer">Open Home School admin ${icon("arrow")}</a></div></section>
        <section class="panel">${cardHeader("Today's sample learning blocks")}<div class="home-calendar-actions"><button class="secondary-button" type="button" data-home-action="reschedule-all">Reschedule unfinished blocks</button><button class="secondary-button" type="button" data-home-action="pause-day">Pause remaining day</button></div>${renderHomeBlocks(state.blocks)}</section>`,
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
      content: `<div class="sample-banner">${icon("chart")}<span>This summary uses only demo activity completion and parent-verified portfolio entries. No test marks or mastery scores are invented.</span></div><div class="stat-grid"><article class="stat-card"><strong class="stat-value">${state.blocks.filter((block)=>block.status==="Complete").length}</strong><span class="stat-label">Activities marked complete</span></article><article class="stat-card"><strong class="stat-value">${approvedEntries}</strong><span class="stat-label">Parent-verified portfolio items</span></article><article class="stat-card"><strong class="stat-value">${pendingEntries}</strong><span class="stat-label">Awaiting family review</span></article><article class="stat-card"><strong class="stat-value">Not measured</strong><span class="stat-label">Academic mastery</span></article></div><section class="panel">${cardHeader("Learning activity")}<div class="spec-record-list">${state.blocks.map((block) => `<div class="spec-record"><span class="spec-record-mark">${icon(block.status === "Complete" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(block.time)} · ${escapeHtml(block.title)}</strong><small>${escapeHtml(block.subject)}</small></span><span class="status-chip ${block.status === "Complete" ? "status-complete" : "status-progress"}">${escapeHtml(block.status)}</span></div>`).join("") || '<p class="empty-state">No scheduled activity is available.</p>'}${state.portfolio.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("file")}</span><span class="spec-record-copy"><strong>${escapeHtml(entry.title)}</strong><small>Portfolio activity · ${escapeHtml(entry.createdAt)}</small></span><span class="status-chip ${entry.status === "Parent verified" ? "status-complete" : "status-progress"}">${escapeHtml(entry.status)}</span></div>`).join("")}</div></section><section class="panel">${cardHeader("Evidence summary")}<p>Activity completion is not proof of mastery. Academic objectives require validated assessment evidence and appropriate teacher review.</p><div class="spec-record-actions"><a class="secondary-button" href="#home-portfolio">Review portfolio evidence ${icon("arrow")}</a><button class="button button-primary" type="button" data-action="download-home-report">Download demo activity report ${icon("arrow")}</button></div>${state.reportExports.length ? `<div class="home-export-history"><strong>Saved to this account</strong>${state.reportExports.map((item) => `<p>${escapeHtml(item.format)} · ${escapeHtml(item.createdAt)} · ${escapeHtml(item.status)}</p>`).join("")}</div>` : ""}</section>`,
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
      content: `<div class="tutor-layout"><section class="panel tutor-panel"><div class="tutor-top"><div class="tutor-identity"><span class="tutor-avatar">${icon("sparkles")}</span><span><strong>Your AI tutor</strong><small><i></i> Ready to help you learn</small></span></div><button class="icon-button" type="button" aria-label="More tutor options">${icon("more")}</button></div><div class="tutor-context"><span>${icon("book")} MATHEMATICS</span><span>Chapter 3 · Linear equations</span><button type="button" data-action="open-source">Source context ${icon("chevron")}</button></div><div class="tutor-chat"><div class="chat-date">TODAY · SAMPLE CONVERSATION</div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>AI TUTOR · SAMPLE RESPONSE</small><div class="chat-bubble">Hi Ayaan! I'm here to help you understand, not just give answers. What part of solving equations would you like to explore together?</div></div></div><div class="chat-row student-message"><span class="chat-avatar">AS</span><div><small>YOU · SAMPLE</small><div class="chat-bubble">Why do we subtract the same number from both sides?</div></div></div><div class="chat-row tutor-message"><span class="chat-avatar">${icon("sparkles")}</span><div><small>AI TUTOR · SAMPLE RESPONSE</small><div class="chat-bubble">Think of an equation like a balanced scale. If you take 5 units off the left side, the scale tips. Taking 5 off the right side too keeps it balanced.<div class="math-worked">3x + <mark>5</mark> = 2x + 12<br>3x + 5 <mark>− 5</mark> = 2x + 12 <mark>− 5</mark><br>Now: 3x = 2x + 7</div>What could we subtract from both sides next to get the <em>x</em> terms together?</div><div class="source-chip">${icon("book")} Sample lesson · Chapter 3 ${icon("check")}</div><div class="message-actions"><button type="button">${icon("check")} Helpful</button><button type="button" data-action="report-answer">${icon("help")} Report a concern</button></div></div></div>${renderTutorMessages()}</div><form class="chat-composer" data-form="chat"><textarea name="message" placeholder="Ask about a step, idea, or example..." rows="1" aria-label="Message your AI tutor" required></textarea><button class="send-button" type="submit" aria-label="Send message">${icon("arrow")}</button></form>      <p class="tutor-disclaimer">This local tutor uses PostgreSQL-backed rule-based responses. It is not a generative AI model; verify explanations with a teacher.</p></section>
        <aside class="tutor-rail"><section class="panel tutor-rail-card">${cardHeader("Learn together")}<p>Your tutor can offer a hint, explain an idea, or help you revisit a prerequisite.</p><div class="prompt-list"><button type="button" data-prompt="Give me a small hint">${icon("sparkles")}<span>Give me a hint</span>${icon("arrow")}</button><button type="button" data-prompt="Show me another worked example">${icon("book")}<span>Show another example</span>${icon("arrow")}</button><button type="button" data-prompt="Help me practise this idea">${icon("clipboard")}<span>Help me practise</span>${icon("arrow")}</button></div></section><section class="panel tutor-rail-card source-card">${cardHeader("Learning context")}<div class="context-detail"><small>ACTIVE OBJECTIVE</small><strong>Solving one-variable equations</strong><small>BOARD &amp; GRADE</small><strong>Sindh Board · Grade 9</strong><small>CONTENT STATUS</small><span class="status-chip status-progress">Sample · approval pending</span></div></section><a class="support-link" href="#support">${icon("help")} Ask your teacher for help</a></aside></div>`,
    },
    practice: {
      subtitle: "MATHEMATICS · LINEAR EQUATIONS",
      content: `<div class="practice-header panel"><span class="practice-badge">${icon("sparkles")} GUIDED PRACTICE</span><h2>Let's try one together.</h2><p>Take it one step at a time. You can ask for a hint whenever you need it.</p><div class="practice-meta"><span>${icon("clock")} About 5 minutes</span><span>${icon("clipboard")} ${practiceQuestions.length} sample questions</span><span class="tag tag-muted">NOT GRADED</span></div></div>${renderPracticeSession()}`,
    },
    "study-plan": {
      subtitle: "A FLEXIBLE PLAN FOR YOUR WEEK",
      content: `${renderStudentPlannerOverview(readLearningDemoState())}<div class="plan-overview"><section class="panel plan-intro"><div><span class="plan-icon-large">${icon("calendar")}</span><span class="tag tag-blue">SAMPLE PLAN</span><h2>Your week, one step at a time.</h2><p>A suggested rhythm based on the current sample learning evidence. Your teacher or guardian can help adjust it.</p></div><div class="plan-hours"><strong>3.5 <small>hrs</small></strong><span>suggested this week</span></div></section><section class="panel plan-week">${cardHeader("October 12–18", '<span class="subtle-label">SAMPLE SCHEDULE</span>')}<div class="plan-day"><span class="day-date">MON<small>12</small></span><span class="day-mark mark-done">${icon("check")}</span><span class="day-task"><strong>Math · Linear equations</strong><small>Lesson · 20 min</small></span><span class="status-chip status-complete">Done</span></div><div class="plan-day"><span class="day-date">TUE<small>13</small></span><span class="day-mark mark-done">${icon("check")}</span><span class="day-task"><strong>Science · Cells and tissues</strong><small>Review notes · 25 min</small></span><span class="status-chip status-complete">Done</span></div><div class="plan-day plan-today"><span class="day-date">THU<small>15</small></span><span class="day-mark">${icon("play")}</span><span class="day-task"><strong>Math · Balance method practice</strong><small>Guided practice · 15 min</small></span><a class="text-link" href="#practice">Start ${icon("arrow")}</a></div><div class="plan-day"><span class="day-date">FRI<small>16</small></span><span class="day-mark">${icon("book")}</span><span class="day-task"><strong>English · Reading response</strong><small>Lesson · 25 min</small></span><span class="status-chip status-locked">Planned</span></div><div class="plan-day"><span class="day-date">SAT<small>17</small></span><span class="day-mark">${icon("clock")}</span><span class="day-task"><strong>Weekly review</strong><small>Short revision · 20 min</small></span><span class="status-chip status-locked">Planned</span></div></section></div>${renderEditableStudyPlan()}<p class="plan-footnote">${icon("help")} This suggested schedule is sample UI data. A plan should reflect learner, guardian and teacher input—not just automated recommendations.</p>`,
    },
    challenges: {
      subtitle: "SMALL GOALS · SAMPLE REWARDS",
      content: renderStudentGamificationPage("challenges", readLearningDemoState()),
    },
    rewards: {
      subtitle: "DEMO XP, BADGES & REWARDS",
      content: renderStudentGamificationPage("rewards", readLearningDemoState()),
    },
    leaderboard: {
      subtitle: "PRIVATE FICTIONAL LEARNING BOARD",
      content: renderStudentGamificationPage("leaderboard", readLearningDemoState()),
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
      content: `<div class="support-intro panel"><span class="support-hero-icon">${icon("help")}</span><span><h2>It’s okay to ask for help.</h2><p>Your assigned teacher can review a learning question or suggest a next step. If someone is in immediate danger, contact a trusted adult or local emergency services.</p></span></div><div class="support-options"><a class="panel support-option" href="#tutor"><span class="support-option-icon">${icon("sparkles")}</span><strong>Ask the AI tutor</strong><small>Explore a topic with lesson-grounded guidance.</small><span class="text-link">Open tutor ${icon("arrow")}</span></a><button class="panel support-option" type="button" data-action="contact-teacher"><span class="support-option-icon support-green">${icon("users")}</span><strong>Contact your teacher</strong><small>Request help from your assigned academic tutor.</small><span class="text-link">Request a check-in ${icon("arrow")}</span></button><a class="panel support-option" href="#parent-report"><span class="support-option-icon support-amber">${icon("book")}</span><strong>Family learning report</strong><small>Review sample learning evidence with a linked guardian.</small><span class="text-link">View report ${icon("arrow")}</span></a></div><section class="panel support-request-panel" id="support-request">${cardHeader("Request an academic check-in")}<form class="mock-form" data-form="support-request"><div class="mock-fields"><label class="mock-field"><span>What do you need help with?</span><select name="topic" required><option value="">Choose a topic</option><option>Understanding a lesson</option><option>Study plan or workload</option><option>Assessment review</option><option>Other academic support</option></select></label><label class="mock-field"><span>Message for your assigned tutor</span><textarea name="message" rows="3" maxlength="500" placeholder="Share only the information needed for a check-in." required></textarea></label><label class="mock-check"><input type="checkbox" name="confirm" required><span>I understand this is a local demo request and will not be sent.</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite">${readAcademyDemoActions().support ? "A previous sample request is saved to this account." : ""}</p><button class="button button-primary" type="submit">Save demo request ${icon("arrow")}</button></div></form></section><p class="demo-disclaimer">This prototype does not send messages or support requests.</p>`,
    },
  };
  return screens[route] ?? null;
}

const specPageData = {
  "family-setup": {
    description: "Create a student login, link it to the signed-in guardian account, and record guardian authorization.",
    notice: "Guardian authorization is recorded locally but identity and legal guardianship are not independently verified.",
    links: [["Learner profile settings", "account-profile"], ["Course catalog", "courses"]],
  },
  "account-profile": {
    description: "Update the signed-in account name, accessibility preferences, notification preference, MFA, and educator workspace access.",
    notice: "Profile and accessibility preferences are saved to the local PostgreSQL account.",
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
    description: "Inspect author-provided source and provenance metadata for the selected published lesson.",
    notice: "Source, license and curriculum details are author-entered and are not independently verified.",
    stats: [["Selected lesson", "Published course content"], ["Source details", "Author-entered metadata"], ["Access", "Enrolled learner or assigned staff"]],
    section: "Source passage and provenance",
    items: [["Source", "Publisher, source URL, edition and page when recorded by the lesson author.", "Author-entered"], ["Passage", "The selected lesson content currently available to the learner.", "Course content"], ["Scope", "Course audience and alignment status from the course record.", "Unverified unless separately reviewed"], ["License", "Rights or license reference recorded by the lesson author.", "Not independently verified"]],
    action: "Open selected lesson source evidence",
    links: [["Open the lesson", "lesson"], ["Return to AI tutor", "tutor"]],
  },
  "exam-readiness": {
    description: "Review recorded objectives and the learner's latest attempt before opening an enrolled course assessment.",
    notice: "Readiness reflects published assessment data and configured service rules; it does not add exam scheduling or timing.",
    stats: [["Published", "Enrolled-course assessments"], ["Recorded", "Learning objectives"], ["Latest", "Attempt status"]],
    section: "Readiness checklist",
    items: [["Content scope", "Objectives recorded on each published assessment question.", "From assessment record"], ["Access", "Only published assessments for courses where the learner is enrolled.", "Account-checked"], ["Attempt rules", "The service currently has no scheduled window, timer, or attempt limit.", "Disclosed before start"], ["Results", "Automatic assessment results remain provisional until educator review.", "Review policy"]],
    action: "Review assessment readiness",
    links: [["Open assessment list", "assessments"], ["Review lesson source evidence", "source-viewer"]],
  },
  "result-review": {
    description: "Ask a teacher or tutor assigned to the course to recheck an educator-reviewed result.",
    notice: "Only the learner or an actively linked parent of an approved learner can submit; provisional and diagnostic results are not eligible.",
    stats: [["Teacher-reviewed", "Eligible result"], ["Assigned", "Course reviewer"], ["In-app", "Request delivery"]],
    section: "Result evidence and review request",
    fields: [["Assigned educator", "select", "Course-assigned teacher or tutor"], ["Reason", "select", "Score or answer|Question unclear|Feedback explanation|Other"], ["Details for the educator", "textarea", "Describe the result or question to recheck"]],
    items: [["Score basis", "The current teacher-reviewed overall score from the learning attempt.", "Recorded result"], ["Reviewer", "A teacher or tutor assigned to the course.", "In-app queue"]],
    action: "Send recheck request",
    links: [["See assessment list", "assessments"], ["Read learning evidence", "progress"]],
  },
  "class-details": {
    description: "Review an invited live class and explicitly join the teacher-started session.",
    notice: "Camera and microphone access is requested only when you choose to join the live room.",
    stats: [["Scheduled", "Class time"], ["Teacher-led", "Room access"], ["Six people", "Small-group limit"]],
    section: "Class details",
    items: [["Mathematics · Equations clinic", "Ms. Sara Khan · Assigned Grade 9 learner group", "Upcoming"], ["Camera and microphone", "Optional; request permissions only after the learner or guardian chooses to join.", "Not checked"], ["Connection", "Run a check on the approved class provider before joining.", "Not checked"], ["Accessibility", "Captions and a text help option should remain available.", "Available"]],
    action: "Join live classroom",
    links: [["Join live classroom", "classroom"], ["Return to class calendar", "live-classes"]],
  },
  classroom: {
    description: "Join the teacher-led live room with WebRTC media, shared documents, a paint canvas and collaborative whiteboard.",
    notice: "Recording is optional and requires consent from every participant already in the room.",
    stats: [["WebRTC", "Live media"], ["Room-scoped", "Collaboration"], ["Six people", "Room capacity"]],
    section: "Live classroom",
    items: [["Session", "Teacher-created class with invited learner roster", "Live"], ["Your controls", "Camera, microphone, screen share and leave room", "Permission-based"], ["Class resources", "Private notes and sketches; shared document and whiteboard.", "Account-saved"]],
    action: "Leave live classroom",
    links: [["Class details and device check", "class-details"], ["Attendance and recordings", "recordings"]],
  },
  recordings: {
    description: "View server-recorded attendance for classes to which this account has access.",
    notice: "Only recordings approved by every joined participant are stored. Playback is limited to the teacher, invited students, and linked parents.",
    stats: [["Live room", "Join-based attendance"], ["Private server storage", "Recording location"], ["Teacher / learner / linked parent", "Scoped access"]],
    section: "Attendance and approved recordings",
    items: [["Class attendance", "Join and leave times are saved by the live-class server.", "Account record"], ["Teacher view", "Teachers see the invited roster for their own classes.", "Role-scoped"], ["Learner view", "Learners can view only their own attendance.", "Private"]],
    action: "View attendance",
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
    description: "Review server-priced monthly offers and account-backed subscriptions after JazzCash sandbox verification.",
    notice: "Local sandbox checkout activates a one-month plan only after a signed successful payment response; production payments and auto-renewal are disabled.",
    stats: [["Monthly", "Billing interval"], ["PKR", "Offer currency"], ["JazzCash sandbox", "Local payment method"]],
    section: "Plans and subscriptions",
    items: [["Academy Core", "Courses and guided practice only.", "PKR 1,500 / month"], ["Live Learning", "Live classes only.", "PKR 5,000 / month"], ["Family Home School", "Family planner only; separate Home School admin access is not included.", "PKR 3,000 / month"], ["Plan activation", "Verified payment records one month and unlocks only the named feature area.", "No auto-renewal"]],
    action: "Review monthly plans",
    links: [["Choose a plan", "checkout"], ["View invoices", "invoices"]],
  },
  checkout: {
    description: "Create a server-priced monthly plan invoice and pay with the local JazzCash sandbox.",
    notice: "Online payment is sandbox-only and activates a one-month plan after a signed successful response; production payment is disabled.",
    stats: [["Monthly offers", "PKR"], ["Sandbox checkout", "JazzCash"], ["Signed response", "Required"]],
    section: "Request a plan invoice",
    fields: [],
    items: [["Invoice", "Created using the server-controlled offer and amount.", "Pending"], ["Activation", "One month of the selected plan's named entitlement.", "Verified"]],
    action: "Choose a plan",
    links: [["Return to plans", "plan-subscription"], ["View payment history", "invoices"]],
  },
  invoices: {
    description: "Review account-backed plan invoices, submitted JazzCash transfer references, and Finance verification status.",
    notice: "Invoices are manual-payment requests. A submitted reference is not proof of payment; Finance must verify it.",
    stats: [["Monthly plans", "PKR"], ["JazzCash", "Manual transfer"], ["Finance", "Verification"]],
    section: "Invoice history",
    items: [["Invoice", "Server-priced plan amount with a unique reference.", "Pending"], ["Transfer reference", "Customer-submitted JazzCash reference awaits independent Finance review.", "Unverified"], ["Plan status", "One-month active record after Finance marks the invoice paid.", "Manual"]],
    action: "Review invoices",
    links: [["Review plans", "plan-subscription"], ["Request a plan invoice", "checkout"]],
  },
  notifications: {
    description: "Read notifications delivered to this account and mark them as read.",
    notice: "In-app alerts use the live connection. Email requires SMTP; SMS requires an SMS API and a verified phone. Outbound delivery is selected explicitly.",
    links: [["Open live-class calendar", "live-classes"], ["Review learning progress", "progress"]],
  },
  "tutor-dashboard": {
    description: "Give teachers and tutors a workbench for assigned learners, marking, upcoming classes and escalated academic questions.",
    notice: "The roster and workload are fictional. Teaching staff should only receive access to learners and classes assigned to them.",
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
    description: "Give administrators a central view of enrollment, academic sessions, courses, curriculum, subscriptions, content approvals, reports and settings.",
    notice: "Operational metrics are fictional, tenant-scoped demonstration values.",
    stats: [["186", "Demo learner seats"], ["12", "Assigned tutors"], ["4", "Curriculum drafts"]],
    section: "Academy operations overview",
    fields: [["Academic session", "select", "2025–26 · Active|2026–27 · Draft"], ["Grade band", "select", "Grade 9|Grade 10"]],
    items: [
      ["Users, roles and enrollments", "Review demo users, assigned roles, learner access and course enrollment.", "Review", "enrollment-admin"],
      ["Academic sessions, grades and courses", "Review sample academic cohorts, assessment coverage and course access.", "Review", "assessment-blueprint"],
      ["Curriculum and content approvals", "4 sample resources waiting for academic review.", "Pending", "content-approval"],
      ["Subscriptions and billing", "Review sample plans, invoices and payment reconciliation.", "Review", "finance-reconciliation"],
      ["Reports, settings and audit", "Open sample reports, account preferences and operational audit records.", "Review", "audit-integrations"],
      ["Teaching coverage", "2 sample class slots need teacher or tutor assignment.", "Action needed", "tutor-assignments"],
      ["Service alerts", "No live service or operational telemetry connected.", "Demo only", "ai-monitoring"],
    ],
    action: "Save sample session and grade settings",
    links: [["Enrollment administration", "enrollment-admin"], ["Role administration", "access-admin"], ["Curriculum catalog", "curriculum-catalog"], ["Content approvals", "content-approval"], ["Subscription administration", "finance-reconciliation"], ["Reports and audit", "audit-integrations"], ["Settings", "account-profile"]],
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
    description: "Review manual JazzCash plan invoices and submitted transfer references alongside clearly labelled reconciliation previews.",
    notice: "No online payment gateway is connected. Plan invoices use manual JazzCash transfers; Finance must independently verify a submitted reference before activation. Sample reconciliation rows remain fictional.",
    stats: [["Manual", "JazzCash plan invoices"], ["3", "Sample reconciliation rows"], ["Finance review", "Required"]],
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
  "academic-studio": {
    description: "Preview a curriculum-aligned course authoring workflow for subject experts and academy administrators.",
    notice: "Drafts and rights checks are mock data only. No file is uploaded, course published, or syllabus approved.",
    stats: [["4", "Demo subjects"], ["12", "Sample units"], ["Review", "Publication gate"]],
    section: "Course and lesson draft",
    fields: [["Course title", "text", "e.g. Algebra foundations"], ["Curriculum", "select", "Sindh Board|Cambridge|British|American|Custom"], ["Grade", "select", "Grade 8|Grade 9|Grade 10"], ["Subject", "select", "Mathematics|General Science|English|Computer Science"], ["Lesson format", "select", "Text lesson|Video concept|Audio explanation|Interactive activity|Project"], ["Learning objective", "textarea", "Describe the observable learning outcome"], ["Source and rights note", "textarea", "Record sample edition, citation, or license reference"], ["Rights reviewed", "checkbox", "I have added a source and rights note for this demo draft."]],
    items: [["Linear equations · Lesson 2", "Sample lesson draft · needs subject review and licensed-source confirmation.", "Draft"], ["Cells and tissues · Unit 1", "Illustrative unit map · curriculum alignment not verified.", "Sample"]],
    action: "Save course draft",
    links: [["Curriculum catalog", "curriculum-catalog"], ["Content intake", "content-ingestion"], ["Assessment design", "assessment-studio"]],
  },
  "assessment-studio": {
    description: "Configure a sample assessment blueprint with varied formats, question-pool rules, accessibility, and a review gate.",
    notice: "This screen does not generate questions, secure an exam, prevent plagiarism, or publish official tests or grades.",
    stats: [["6", "Sample questions"], ["4", "Assessment formats"], ["Draft", "Publish state"]],
    section: "Assessment blueprint draft",
    fields: [["Assessment title", "text", "Grade 9 · Algebra checkpoint"], ["Assessment purpose", "select", "Diagnostic|Formative|Summative|Project review"], ["Response format", "select", "Multiple choice|Written response|Oral response|Practical task|Project"], ["Subject and grade", "select", "Mathematics · Grade 9|Science · Grade 9|English · Grade 9"], ["Difficulty range", "select", "Foundational|Mixed|Extending"], ["Question pool", "select", "Sample pool A · 12 items|Sample pool B · 8 items"], ["Time limit in minutes", "number", "30"], ["Randomize question order", "checkbox", "Randomize the sample question order"], ["Accessibility supports", "select", "Readable text|Extra time|Untimed practice|Captions and transcript"], ["Review status", "select", "Draft|Needs subject review|Ready for approval"]],
    items: [["Diagnostic · Algebra", "Sample blueprint · fixed questions · not an official assessment.", "Draft"], ["Project rubric · Science", "Illustrative criteria only · human review required.", "Sample"]],
    action: "Save assessment blueprint",
    links: [["Question bank", "question-bank"], ["Blueprint publishing", "assessment-blueprint"], ["Educator studio", "educator-studio"]],
  },
  "adaptive-profile": {
    description: "Preview a learner-controlled profile and illustrative next-step plan using sample skill and preference data.",
    notice: "Recommendations are scripted examples, not AI or measured predictions. No profile here changes a real learner record.",
    stats: [["3", "Sample skill areas"], ["2", "Practice signals"], ["Rule-based", "Suggestion method"]],
    section: "Learning preferences and goals",
    fields: [["Focus subject", "select", "Mathematics|General Science|English|Computer Science"], ["Preferred pace", "select", "Step by step|Balanced|Challenge me"], ["Learning format", "select", "Read and practise|Watch and discuss|Build a project|Listen and reflect"], ["Weekly goal in minutes", "number", "120"], ["Support preference", "select", "Hints first|Worked example|Ask teacher|Try independently"], ["Use this preference in demo suggestions", "checkbox", "Apply these choices to the sample preview"]],
    items: [["Linear equations", "Sample evidence: 2 practice responses · not teacher-verified.", "Developing"], ["Evaluate expressions", "Sample evidence: 3 reviewed practice items · fictional.", "Secure · sample"], ["Suggested next step", "Try a worked example, then a short practice set.", "Rule-based"], ["Skill map", "Prerequisites and mastery scores are illustrative placeholders.", "Not measured"]],
    action: "Save learning preferences",
    links: [["Edit study plan", "study-plan"], ["Review progress", "progress"], ["Ask the tutor", "tutor"]],
  },
  "ai-assistant-lab": {
    description: "Preview a safeguarded learning-assistant conversation layout with a selected subject, source, and human-help option.",
    notice: "No AI model is connected. Use fictional prompts only; saving stores the preview in your account and does not send it.",
    stats: [["Offline", "AI provider"], ["Sample", "Source grounding"], ["Available", "Human help route"]],
    section: "Ask a sample learning question",
    fields: [["Subject", "select", "Mathematics|General Science|English|Computer Science"], ["Help style", "select", "Explain a concept|Give a hint|Create practice questions|Explain an incorrect answer"], ["Question", "textarea", "Use a fictional learning question"], ["Sample source", "select", "Grade 9 mathematics · sample lesson|Approved library excerpt · demo"], ["Safety choice", "checkbox", "Show a reminder to ask a trusted adult for personal or urgent concerns"]],
    items: [["Illustrative response", "Try applying the same operation to both sides, then compare with the worked lesson. Fixed sample text · not AI-generated.", "Preview"], ["Source citation", "Grade 9 mathematics · Linear equations · sample reference.", "Not verified"], ["Human support", "A real product must provide an appropriate teacher or guardian handoff.", "Demo route"]],
    action: "Preview response layout",
    links: [["Open current tutor screen", "tutor"], ["View sample source", "source-viewer"], ["Request human support", "support"]],
  },
  "learning-experience-hub": {
    description: "Explore mock entry points for the digital library, community, offline learning, language choices, projects, and virtual labs.",
    notice: "Sample activity packs can be downloaded as text-only JSON; preferences, posts, and review flags are saved to your account. No translation or external service is connected.",
    stats: [["6", "Experience previews"], ["2", "Sample languages"], ["Offline", "No services connected"]],
    section: "Choose a learning experience",
    fields: [["Preferred interface language", "select", "English|Urdu|Arabic|Other"], ["Learning mode", "select", "Online|Download for offline · preview|Text-first|Project-based"], ["Save this preference", "checkbox", "Remember this choice in the demo session"]],
    items: [["Digital library", "Browse sample lesson notes, worksheets, and source references.", "Preview", "source-viewer"], ["Class discussion", "Save a local demo post and flag it for moderator review.", "Interactive demo", "support"], ["Offline learning pack", "Prepare and download text-only sample activities; no licensed curriculum is included.", "Downloadable demo"], ["Project-based learning", "Plan an offline activity and add reflections to the family portfolio.", "Preview", "home-projects"], ["Virtual lab", "Run a simulated science activity with safety notes and a reflection step.", "Simulated", "home-projects"], ["Live learning", "See the sample timetable; there is no video provider connected.", "Preview", "live-classes"]],
    action: "Save experience preferences",
    links: [["Open Home School projects", "home-projects"], ["View live classes", "live-classes"], ["Read source details", "source-viewer"]],
  },
  "family-planner": {
    description: "Preview a family dashboard for multi-child weekly planning, screen-free time, approvals, budgets, trips, and check-ins.",
    notice: "Schedule optimization, expenses, approvals, and family insights are fictional UI. No calendar, child account, or payment service is connected.",
    stats: [["2", "Sample learner profiles"], ["5", "Weekly learning blocks"], ["Draft", "Family plan"]],
    section: "Family learning and activity plan",
    fields: [["Learner profile", "select", "Ayaan · Grade 9 · demo|Mina · Grade 5 · demo"], ["Planning horizon", "select", "This week|This month|Annual overview"], ["Learning hours target", "number", "8"], ["Screen-free activity", "select", "Outdoor movement|Reading|Home science|Creative project"], ["Parent approval needed for", "select", "New apps and purchases|All online activities|No additional approval"], ["Activity budget note", "text", "Optional fictional budget note"], ["Parent-teacher check-in", "date", ""], ["Include offline activities", "checkbox", "Balance screen time with offline learning"]],
    items: [["Weekly timetable", "Sample blocks can be reordered in the full product; no calendar sync is active.", "Preview", "home-calendar"], ["Family goals", "Learning, rest, movement, and creative activity.", "Draft", "home-ilp"], ["Expenses and trips", "Planning notes only · no payment or booking.", "Not connected"], ["Family insights", "Derived from sample records only; no predictive claims.", "Illustrative", "home-reports"]],
    action: "Save family plan preview",
    links: [["Home learning calendar", "home-calendar"], ["Family report", "home-reports"], ["Child access", "family-setup"]],
  },
  "educator-studio": {
    description: "Give teachers and tutors a single mock workspace to prepare course material, assignments, feedback, and learner check-ins.",
    notice: "Materials, assignments, grading, and messages stay in local demo state; no learners are contacted and no grades are published.",
    stats: [["4", "Assigned demo learners"], ["2", "Draft materials"], ["3", "Items awaiting review"]],
    section: "Prepare a lesson or assignment",
    fields: [["Class or learner group", "select", "Grade 9 · Algebra group|Grade 9 · Science group"], ["Material type", "select", "Lesson note|Worksheet|Reading|Practice quiz|Project brief"], ["Title", "text", "e.g. Solving two-step equations"], ["Learning objective", "textarea", "Describe what learners should be able to do"], ["Assignment due date", "date", ""], ["Feedback note", "textarea", "Write an example of constructive feedback"], ["Share with family", "checkbox", "Include a parent-facing summary in the demo"]],
    items: [["Ayaan Siddiqui", "Grade 9 · sample learner · assigned roster only.", "Assigned", "tutor-roster"], ["Equations clinic", "Friday · 4:30 PM · sample schedule.", "Scheduled", "tutor-scheduling"], ["Written response", "Needs rubric review · no grade published.", "Pending", "marking-queue"]],
    action: "Save teaching material draft",
    links: [["Assigned learners", "tutor-roster"], ["Class schedule", "tutor-scheduling"], ["Assessment design", "assessment-studio"], ["Marking queue", "marking-queue"]],
  },
  "gamification-admin": {
    description: "Preview configurable reward, challenge, certificate, and leaderboard policies for an academy administrator.",
    notice: "These settings do not grant real benefits, affect learner standing, or expose a real leaderboard.",
    stats: [["6", "Sample levels"], ["3", "Reward types"], ["Private", "Default ranking"]],
    section: "Demo reward and competition policy",
    fields: [["Reward trigger", "select", "Complete a lesson|Finish a practice set|Reach a weekly goal|Teacher-reviewed project"], ["Reward type", "select", "XP only|Demo coins|Badge|Certificate preview"], ["Challenge category", "select", "Learning streak|Skill practice|Project completion|Team collaboration"], ["Leaderboard scope", "select", "No public ranking|Private to learner|Guardian-approved group"], ["Parent privacy controls", "checkbox", "Require guardian approval before showing rankings"], ["Certificate rule", "select", "Participation only|Teacher-reviewed achievement|No certificate"], ["Competition review note", "textarea", "Describe fairness, safety, and accessibility considerations"]],
    items: [["Daily practice", "Sample challenge · demo XP only.", "Enabled · sample", "challenges"], ["Study theme", "Preview reward · no monetary value.", "Demo item", "rewards"], ["Leaderboard", "Fictional names · privacy and consent required before real use.", "Illustrative", "leaderboard"]],
    action: "Save reward policy preview",
    links: [["Student challenges", "challenges"], ["Student rewards", "rewards"], ["Leaderboard preview", "leaderboard"]],
  },
  "analytics-overview": {
    description: "Preview role-scoped reports for learning activity, curriculum coverage, engagement, and finance operations.",
    notice: "All charts and metrics are fabricated. No prediction, risk score, official grade, financial transaction, or learner export is generated.",
    stats: [["72%", "Sample objective coverage"], ["4 / 5", "Sample study days"], ["0", "Live data sources"]],
    section: "Configure a demo report",
    fields: [["Report audience", "select", "Academy leadership|Teacher team|Parent summary|Finance operations"], ["Reporting window", "select", "This week|This month|This term"], ["Measure", "select", "Learning activity|Reviewed evidence|Curriculum coverage|Attendance|Reconciliation status"], ["Group by", "select", "Subject|Grade|Class|Learner · demo only"], ["Include provisional values", "checkbox", "Label unverified and pending values explicitly"]],
    items: [["Learning activity", "6.5 hours · sample only · not verified evidence.", "Illustrative"], ["Curriculum coverage", "72% of mapped sample objectives · syllabus alignment not approved.", "Illustrative"], ["Engagement", "4 of 5 study days · fabricated demo metric.", "Illustrative"], ["Prediction status", "No risk or outcome prediction is calculated.", "Not configured"]],
    action: "Save report preview",
    links: [["Student progress", "progress"], ["Parent report", "parent-report"], ["Academy overview", "academy-overview"], ["Finance reconciliation", "finance-reconciliation"]],
  },
  "platform-controls": {
    description: "Preview production-oriented settings for tenant setup, sign-in policy, permissions, privacy, retention, and audit review.",
    notice: "This screen configures nothing. Authentication, authorization, tenant boundaries, data storage, privacy enforcement, and audit services are not connected.",
    stats: [["Demo tenant", "Workspace"], ["Session only", "State"], ["Not enforced", "Access policy"]],
    section: "Platform governance preview",
    fields: [["Tenant display name", "text", "EduPilot sample academy"], ["Sign-in policy", "select", "Demo credentials only|Single sign-on · not connected|Email verification · not connected"], ["Role policy", "select", "Least-privilege preview|Custom matrix preview"], ["Data retention", "select", "Session only|30-day policy preview|Custom policy preview"], ["Privacy controls", "checkbox", "Show learner and guardian data-minimization checklist"], ["Audit requirement", "checkbox", "Require an audit event for privileged demo actions"], ["Admin note", "textarea", "Describe a sample governance decision"]],
    items: [["Authentication", "Local PostgreSQL accounts, bcrypt password hashes and JWT sessions.", "Local demo"], ["Authorization", "Node API role checks protect finance and system endpoints.", "Local demo"], ["Persistence and tenant isolation", "PostgreSQL state, evidence, invoices and audit rows persist locally.", "Local demo"], ["Privacy and audit", "Local audit events and backup export; production privacy controls are separate.", "Preview"]],
    action: "Save platform settings preview",
    links: [["Role and access review", "access-admin"], ["Audit trail", "audit-integrations"], ["Interoperability", "interoperability-hub"]],
  },
  "interoperability-hub": {
    description: "Preview an integration registry and portable learning-record mapping for SIS, LMS, timetable, assessment, and finance systems.",
    notice: "No API, ERP, SIS, LMS, identity, calendar, or payment connection is configured; sample mappings are not standards-certified.",
    stats: [["0", "Live integrations"], ["3", "Mapping previews"], ["Not certified", "Standards status"]],
    section: "Integration and learning-record plan",
    fields: [["External system", "select", "Student information system · sample|Learning management system · sample|Timetable provider · sample|Assessment provider · sample"], ["Record format", "select", "Portable learner record · concept|Course enrollment · concept|Assessment result · concept|Attendance event · concept"], ["Data direction", "select", "Import preview|Export preview|Two-way sync · not configured"], ["Consent basis", "select", "Guardian consent required|Learner consent required|Institutional agreement required"], ["Data minimization note", "textarea", "List only the fields needed for this sample mapping"], ["Enable live sync", "checkbox", "Preview only; selecting this does not connect or enable a service"]],
    items: [["Learner record", "Portable record concept · schema and consent review required.", "Draft"], ["Timetable and attendance", "No schedule or attendance exchange is connected.", "Not connected"], ["Finance and communications", "Payment and messaging events are not synchronized.", "Not connected"], ["Certification", "Standards mapping and partner validation have not been completed.", "Not certified"]],
    action: "Save integration plan preview",
    links: [["Audit and integrations", "audit-integrations"], ["Platform governance", "platform-controls"], ["Class scheduling", "tutor-scheduling"]],
  },
};

function renderScreenIndex() {
  const groups = [...new Set(screenCatalog.map((screen) => screen[1]))];
  const featureStatus = [
    { label: "Student learning", status: "Functional browser demo", tone: "complete", summary: "Courses, study plans, diagnostic and assessment attempts, progress, library packs, flashcards, scripted tutor sessions, and rewards update local demo records." },
    { label: "Assessment", status: "Functional browser demo", tone: "complete", summary: "Assignments, resubmissions, provisional rubric reviews, assessment drafts and versions, attempts, report exports, and review requests have local outcomes; no official grades or secure exams." },
    { label: "Live learning", status: "Local real-time service", tone: "complete", summary: "Teacher-created small-group classes use browser WebRTC media, authenticated room signaling, server-side attendance, private notes and sketches, a shared text document, and collaborative whiteboard." },
    { label: "Parent & family", status: "Functional browser demo", tone: "complete", summary: "Learner records, academic plans, timetables, goals, local communications, expenses, approvals, rewards, reports, and billing previews connect to session data." },
    { label: "Teacher and Tutor portals", status: "Functional browser demo", tone: "complete", summary: "Teaching drafts, allocations, schedules, qualifications, provisional marking, materials, feedback, and tutor notes are saved and linked to local workflows." },
    { label: "Content & academic admin", status: "Functional browser demo", tone: "complete", summary: "Curriculum objectives, course and question drafts, content intake/approval, assessment blueprints, and enrollment decisions flow through local review queues." },
    { label: "Operations & analytics", status: "Functional browser demo", tone: "complete", summary: "Finance decisions, access and safety reviews, local reports, audit exports, validated demo backup/restore, platform settings, and integration plans have browser outcomes." },
    { label: "Architecture & roadmap", status: "Planning UI", tone: "partial", summary: "Target service boundaries, a proposed stack, security gates, three foundation engines, and all 12 development phases are documented; nothing is deployed." },
    { label: "Public site", status: "Functional browser demo", tone: "complete", summary: "Public copy and feature cards can be edited locally; fictional contact inquiries appear in an admin inbox for review." },
  ];
  return `<div class="screen-index-intro panel"><span class="tag tag-blue">EDUPILOT LOCAL APP</span><h2>${screenCatalog.length} app screens · demo navigation</h2><p>Browse the mapped Academy specification screens and additional feature-preview screens. Public website pages are available from the splash screen. Some areas remain demos; live classes, account verification, learning records, and notifications use local server services.</p><div class="screen-index-count"><strong>${screenCatalog.length}</strong><span>app screens mapped</span></div></div>
    <section class="panel feature-status-panel">
      <div class="section-heading"><h2>Feature status overview</h2><span class="subtle-label">FUNCTIONAL BROWSER DEMOS · NO PRODUCTION SERVICES</span></div>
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

function renderMockField([label, type, value, required], savedValues = {}, additionalOptions = []) {
  const name = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const savedValue = savedValues[name];
  const fieldLabel = `<span>${label}</span>`;
  if (type === "checkbox") return `<label class="mock-check"><input name="${name}" type="checkbox" ${savedValue ? "checked" : ""} ${required ? "required" : ""}><span>${value}</span></label>`;
  if (type === "select") {
    const options = [
      ...value.split("|").map((option) => ({ value: option, label: option })),
      ...additionalOptions,
    ].filter((option, index, list) => list.findIndex((entry) => entry.value === option.value) === index);
    const optionalFilter = ["cohort", "question status", "enrollment status"].includes(label.toLowerCase());
    return `<label class="mock-field">${fieldLabel}<select name="${name}" ${optionalFilter ? "" : "required"}><option value="" ${savedValue ? "" : "selected"}>Choose an option</option>${options.map((option) => `<option value="${escapeHtml(option.value)}" ${savedValue === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select></label>`;
  }
  if (type === "textarea") return `<label class="mock-field">${fieldLabel}<textarea name="${name}" placeholder="${value}" rows="3" required>${escapeHtml(savedValue ?? "")}</textarea></label>`;
  if (type === "file") return `<label class="mock-field">${fieldLabel}<input name="${name}" type="file" accept=".pdf,.doc,.docx,.txt"><small class="field-hint">${value}</small></label>`;
  return `<label class="mock-field">${fieldLabel}<input name="${name}" type="${type}" placeholder="${value}" ${savedValue ? `value="${escapeHtml(savedValue)}"` : ""} ${type === "search" || type === "date" || type === "time" ? "" : "required"}></label>`;
}

function readContentDemoRecords() {
  const events = readAcademyWorkflowEvents();
  return events
    .filter((entry) => entry.route === "content-ingestion")
    .map((entry) => {
      const values = entry.values ?? {};
      const title = [values.subject, values["chapter-and-edition"]].filter(Boolean).join(" · ")
        || values["resource-file"]
        || "Untitled demo resource";
      const id = entry.recordId ?? entry.savedAt;
      const latestReview = [...events].reverse().find((review) => review.route === "content-approval" && review.values?.["content-item"] === id);
      return {
        id,
        title,
        detail: [
          values.board,
          values.grade,
          values.subject,
          values["license-reference"] ? `License: ${values["license-reference"]}` : "License reference not provided",
        ].filter(Boolean).join(" · "),
        status: latestReview?.status ?? entry.status ?? "Received locally",
      };
    });
}

async function loadOperationsRecords(route) {
  const output = document.getElementById("persistent-operation-records");
  if (!output) return;
  try {
    const data = await edupilotApi.request(`/api/operations/records?route=${encodeURIComponent(route)}`);
    const rows = (data.records || []).map((record) => {
      const details = JSON.stringify(record.payload ?? {}).slice(0, 500);
      return `<div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>${escapeHtml(record.summary)}</strong><small>${escapeHtml(details)} · ${record.actor_name ? `${escapeHtml(record.actor_name)} · ` : ""}${new Date(record.created_at).toLocaleString()}</small></span><span class="status-chip ${record.visibility === "tenant" ? "status-complete" : "status-progress"}">${record.visibility === "tenant" ? "Tenant staff" : "Private to account"}</span></div>`;
    }).join("");
    if (output.isConnected) output.innerHTML = rows || '<p class="empty-state">No saved operation records yet.</p>';
  } catch (error) {
    if (output.isConnected) output.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

function renderSpecPage(route) {
  const screen = specScreenByRoute[route];
  const data = specPageData[route];
  if (!screen || !data) return null;
  const isTeacherDashboard = route === "tutor-dashboard" && sessionStorage.getItem("edupilotRole") === "teacher";
  const screenTitle = isTeacherDashboard ? "Teacher dashboard" : screen.title;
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
  const contentRecords = readContentDemoRecords();
  const dynamicItems = route === "enrollment-admin"
    ? Object.entries(readLearningDemoState().courseEnrollmentRequests ?? {})
      .filter(([, status]) => status && status !== "Not requested")
      .map(([courseId, status]) => {
        const subject = { math: "Mathematics", science: "General Science", english: "English", computer: "Computer Science" }[courseId];
        return [`COURSE-REQUEST · Ayaan Siddiqui · ${subject}`, "Grade 9 · Sindh Board · learner-submitted demo request", status === "Requested" ? "Pending" : status];
      })
    : route === "question-bank" && readAcademyDemoActions()["question-editor"]?.values["question-prompt"]
      ? (() => {
        const draft = readAcademyDemoActions()["question-editor"];
        return [[draft.values["question-prompt"], `${draft.values["board-grade-and-subject"]} · ${draft.values["learning-objective"]} · ${draft.values["source-reference"]}`, draft.status, "question-editor"]];
      })()
    : route === "academic-studio" && readAcademyDemoActions()["academic-studio"]?.values["course-title"]
      ? (() => {
        const draft = readAcademyDemoActions()["academic-studio"];
        return [[draft.values["course-title"], `${draft.values.curriculum} · ${draft.values.grade} · ${draft.values.subject} · ${draft.values["lesson-format"]} · ${draft.values["source-and-rights-note"]}`, draft.values["rights-reviewed"] ? "Rights reviewed · awaiting expert" : "Draft · review rights", "content-approval"]];
      })()
    : route === "assessment-blueprint" && (readAcademyDemoActions()["assessment-blueprint"] || readAcademyDemoActions()["assessment-studio"])
      ? ["assessment-blueprint", "assessment-studio"]
        .filter((sourceRoute) => readAcademyDemoActions()[sourceRoute])
        .map((sourceRoute) => {
          const draft = readAcademyDemoActions()[sourceRoute];
          const values = draft.values;
          const title = values["blueprint-name"] ?? values["assessment-title"] ?? "Sample assessment draft";
          return [title, `${values.version ?? values["assessment-purpose"] ?? ""} · ${values["reviewing-expert"] ?? values["subject-and-grade"] ?? ""} · ${values["release-note"] ?? values["question-pool"] ?? ""}`, draft.status];
        })
    : route === "notifications"
      ? [
        ...readAcademyWorkflowEvents().map((entry) => ({
          title: specScreenByRoute[entry.route]?.title ?? "Academy workflow",
          detail: `${entry.summary || "A local workflow was updated"} · ${new Date(entry.savedAt).toLocaleString()}`,
          status: entry.status,
        })),
        ...readHomeOperationsState().audit.map((entry) => ({
          title: entry.action,
          detail: `${entry.actor} · ${entry.summary} · ${entry.savedAt}`,
          status: "Local update · demo",
        })),
      ].slice(0, 20).map(({ title, detail, status }) => [title, detail, status])
    : route === "curriculum-catalog" && readAcademyDemoActions()["curriculum-catalog"]?.values["objective-name"]
      ? [[
        `Demo objective · ${readAcademyDemoActions()["curriculum-catalog"].values["objective-name"]}`,
        `${readAcademyDemoActions()["curriculum-catalog"].values["board-grade-subject"]} · ${readAcademyDemoActions()["curriculum-catalog"].values["topic-or-chapter"]}`,
        "Saved · demo",
      ]]
      : route === "content-ingestion" || route === "content-approval"
        ? contentRecords.map((record) => [record.title, record.detail, record.status])
      : route === "tutor-dashboard" || route === "academy-overview" || route === "finance-reconciliation" || route === "access-admin"
        ? workflowSummaryItems
        : [];
  const itemRows = [...(data.items ?? []), ...dynamicItems].map(([title, detail, initialStatus = "Sample", routeLink], index) => {
    const rubricStatus = route === "marking-queue" && index === 0 ? readAcademyDemoActions()["rubric-workspace"]?.status : null;
    const approvalItem = savedAction?.values?.["content-item-title"] ?? savedAction?.values?.["content-item"];
    const selectedRefund = savedAction?.values?.["request-reference"];
    const selectedSafetyCase = savedAction?.values?.["case-reference"];
    const actionMatchesItem = route === "content-approval"
      ? Boolean(approvalItem && title === approvalItem && index < (data.items?.length ?? 0))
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
  const fieldContent = data.fields?.length ? `<section class="panel spec-form-panel">${cardHeader(data.section ?? "Demo workspace action", '<span class="subtle-label">LOCAL UI DEMO · NO DATA SENT</span>')}<form class="mock-form" data-form="mock-screen"><div class="mock-fields">${data.fields.map((field) => renderMockField(field, savedAction?.values, route === "content-approval" && field[0] === "Content item" ? contentRecords.map((record) => ({ value: record.id, label: record.title })) : [])).join("")}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${data.action ?? "Save demo changes"} ${icon("arrow")}</button></div></form></section>` : "";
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
    ? `<section class="panel connected-workflow-panel">${cardHeader("Connected demo workflow", '<span class="subtle-label">ACCOUNT-SAVED DEMO ACTIVITY</span>')}<div class="spec-record-list">${linkedEvents.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>${escapeHtml(specScreenByRoute[entry.route]?.title ?? "Related demo action")}</strong><small>${entry.summary ? `${escapeHtml(entry.summary)} · ` : ""}Saved ${new Date(entry.savedAt).toLocaleString()}</small></span><span class="status-chip ${demoStatusClass(entry.status)}">${escapeHtml(entry.status)}</span><a class="icon-button record-link" href="#${entry.route}" aria-label="Open related workspace">${icon("arrow")}</a></div>`).join("")}</div></section>`
    : "";
  const persistedOperationPanel = data.fields?.length
    ? `<section class="panel connected-workflow-panel">${cardHeader("Saved operations records", '<span class="subtle-label">POSTGRESQL · ACCOUNT OR TENANT STAFF SCOPE</span>')}<div id="persistent-operation-records" class="spec-record-list"><p class="empty-state">Loading records…</p></div></section>`
    : "";
  const related = (data.links ?? []).map(([label, link]) => `<a href="#${link}" class="spec-related-link">${icon(relatedLinkIcon(label), "related-link-icon")}<span>${label}</span>${icon("arrow", "related-link-arrow")}</a>`).join("");
  let localBackendPanel = "";
  if (route === "account-profile") {
    const mfaSetup = sessionStorage.getItem("edupilotMfaSetup");
    localBackendPanel = `<section class="panel">${cardHeader("Local security and account recovery", '<span class="subtle-label">POSTGRESQL · JWT · TOTP</span>')}
      ${mfaSetup ? `<div class="adaptive-profile-grid"><div><p class="report-copy">Scan this QR code in an authenticator app, then enter the 6-digit code to enable MFA.</p><img src="${mfaSetup}" alt="TOTP QR setup" style="width:180px;height:180px"></div><form class="mock-form" data-form="enable-mfa"><div class="mock-fields"><label class="mock-field"><span>Authenticator code</span><input name="mfaCode" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Enable MFA</button></div></form></div>` : `<p class="report-copy">Protect this local account with a TOTP authenticator app.</p><button class="secondary-button" type="button" data-action="setup-mfa">${icon("shield")} Set up MFA</button>`}
      <div class="spec-record-actions"><a class="secondary-button" href="#${sessionStorage.getItem("edupilotRole") === "student" ? "student-forgot" : "forgot"}">Reset password</a></div></section>`;
  } else if (route === "notifications") {
    localBackendPanel = `<section class="panel">${cardHeader("Notification delivery", '<span class="subtle-label">IN-APP · SMTP · SMS API</span>')}<p class="report-copy">Send to your own account. Email and SMS delivery require server configuration; SMS also requires a verified phone number. If an external send fails, the notification remains in your in-app inbox and the failure is recorded.</p><form class="mock-form" data-form="local-notification"><div class="mock-fields"><label class="mock-field"><span>Channel</span><select name="channel"><option value="inapp">In-app</option><option value="email">Email</option><option value="sms">SMS · verified phone only</option></select></label><label class="mock-field"><span>Title</span><input name="title" maxlength="120" required></label><label class="mock-field"><span>Message</span><textarea name="body" rows="3" maxlength="500" required></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Send notification</button></div></form></section>`;
  } else if (route === "audit-integrations") {
    localBackendPanel = `<section class="panel">${cardHeader("PostgreSQL audit and disaster-recovery backups", '<span class="subtle-label">ENCRYPTED PG_DUMP · LOCAL STORAGE</span>')}<p class="report-copy">List and cryptographically/database-validate encrypted PostgreSQL snapshots. Restore is deliberately CLI-only and requires an operator confirmation; JSON application exports are not database backups.</p><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="load-audit-events">${icon("clock")} Load audit events</button><button class="secondary-button" type="button" data-action="load-database-backups">${icon("download")} List encrypted backups</button></div><div id="local-audit-output" class="spec-record-list"></div><div id="database-backup-output" class="spec-record-list"></div></section>`;
  } else if (route === "learning-systems") {
    localBackendPanel = `<section class="panel">${cardHeader("Local learning passport", '<span class="subtle-label">DRAFT JSON EXPORT</span>')}<p class="report-copy">Export local learner evidence as a clearly labeled, non-certified passport draft.</p><button class="secondary-button" type="button" data-action="download-learning-passport">${icon("download")} Download passport JSON</button></section>`;
  } else if (route === "analytics-studio") {
    localBackendPanel = `<section class="panel">${cardHeader("PostgreSQL learning analytics", '<span class="subtle-label">LOCAL AGGREGATE</span>')}<p class="report-copy">Load aggregate evidence and server-recorded exam values.</p><button class="secondary-button" type="button" data-action="load-postgres-analytics">${icon("chart")} Load local analytics</button><div id="postgres-analytics-output" class="spec-stats"></div></section>`;
  } else if (route === "content-ingestion") {
    localBackendPanel = `<section class="panel">${cardHeader("Local file upload", '<span class="subtle-label">POSTGRESQL METADATA · LOCAL STORAGE</span>')}<form class="mock-form" data-form="local-upload"><div class="mock-fields"><label class="mock-field"><span>File (up to 10 MB)</span><input name="file" type="file" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Upload locally</button></div></form></section>`;
  } else if (route === "finance-reconciliation" || route === "refund-admin" || route === "invoices") {
    localBackendPanel = `<section class="panel">${cardHeader("Local payment and refund APIs", '<span class="subtle-label">MANUAL FINANCE WORKFLOW</span>')}<p class="report-copy">Review plan invoices and submitted JazzCash references. Verify the transfer independently before marking an invoice paid; this creates a one-month plan record but does not move money or gate app features.</p><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="load-local-finance">${icon("credit")} Load finance records</button></div><div id="local-finance-output" class="spec-record-list"></div></section>`;
  }
  return `<div class="spec-page-intro"><div><span class="tag tag-blue">${screen.area.toUpperCase()} · ${screen.id}</span><p class="spec-audience">${route === "finance-reconciliation" ? "MIXED DEMO AND LIVE INVOICE DATA" : `DEMO VIEW FOR ${(isTeacherDashboard ? "TEACHER" : screen.audience).toUpperCase()}`}</p><h2>${screenTitle}</h2><p>${data.description}</p></div><a class="secondary-button index-return" href="#${workspaceHomeRoutes[screen.area] ?? workspaceHomeRoutes[lastWorkspaceArea] ?? "dashboard"}">${icon("grid")} Back to workspace</a></div>
    ${data.notice ? `<div class="sample-banner">${icon("shield")}<span>${data.notice}</span></div>` : ""}
    ${savedAction ? `<div class="sample-banner">${icon("check")}<span>Latest demo action: ${escapeHtml(savedAction.status)} · account-saved demo state, not sent to a service.</span></div>` : ""}
    ${statCards ? `<div class="spec-stats">${statCards}</div>` : ""}
    <div class="spec-page-grid"><div class="spec-main-column">${fieldContent}${rowContent}${localBackendPanel}    ${workflowContent}${persistedOperationPanel}</div><aside class="spec-side-column"><section class="panel spec-context">${cardHeader("Prototype context")}<div class="context-detail"><small>SCREEN REFERENCE</small><strong>${screen.id} · ${screenTitle}</strong><small>AUTHORIZED AUDIENCE</small><strong>${isTeacherDashboard ? "Teacher" : screen.audience}</strong><small>DATA STATUS</small><span class="status-chip status-progress">${route === "finance-reconciliation" ? "Demo preview + live local invoices" : "Local demo + session UI"}</span><small>BACKEND STATUS</small><span class="status-chip status-complete">Node + PostgreSQL local</span></div></section><section class="panel spec-related">${cardHeader("Related screens")}<nav>${related}</nav></section></aside></div>`;
}

const familyCollaborationRoutes = {
  "family-records": {
    kind: "profile",
    title: "Family learning profile",
    description: "Share learning-profile details for an already linked learner with their assigned educator. This does not change verified account identity.",
  },
  "academic-year": {
    kind: "academic_plan",
    title: "Academic plan",
    description: "Send the family’s academic-year plan to the learner’s assigned educator for discussion and feedback.",
  },
  "learning-materials": {
    kind: "material",
    title: "Learning materials",
    description: "Submit learning materials, source notes, and scanned attachments for the assigned educator to review.",
  },
  "family-rewards": {
    kind: "reward",
    title: "Family reward request",
    description: "Share a family milestone or reward request with the educator. Requests do not grant money, XP, or store credit.",
  },
  "development-library": {
    kind: "library",
    title: "Family library",
    description: "Share a library resource or activity with the assigned educator, including optional scanned attachments.",
  },
  "tutor-management": {
    kind: "tutor_request",
    title: "Tutor support and management",
    description: "Ask an educator assigned to your learner about tutoring or a schedule. This is a request, not a hire, booking, or payment.",
  },
  "competition-center": {
    kind: "competition_entry",
    title: "Competition entry",
    description: "Submit an accessible learning-competition entry to the learner’s assigned educator for review. Finalization records a decision only; no points or rewards are issued.",
  },
  "experiential-studio": {
    kind: "experiential_project",
    title: "Experiential project",
    description: "Create a project record, share progress with an assigned educator, and receive feedback and a final review. This does not certify skills or execute experiments.",
  },
};

function renderFamilyRecordFields(route, details = {}, includeFiles = true) {
  const fieldValue = (name) => escapeHtml(String(details[name] ?? ""));
  const selected = (name, value) => String(details[name] ?? "") === value ? "selected" : "";
  const commonAttachment = includeFiles ? `<label class="mock-field"><span>Attachments · up to 5 files, 10 MB each</span><input name="files" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.mp3,.wav,.ogg,.mp4,.webm,.doc,.docx,.txt"><small class="field-hint">Files are malware-scanned before secure storage. Only the linked family and authorized educator can download them.</small></label>` : "";
  if (route === "family-records") return `
    <label class="mock-field"><span>Submission title</span><input name="title" maxlength="180" value="${fieldValue("title") || "Learning profile update"}" required></label>
    <label class="mock-field"><span>Age band (optional)</span><select name="ageBand"><option value="">Not provided</option>${["5–7", "8–10", "11–14", "15–17"].map((item) => `<option ${selected("ageBand", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Grade / learning level</span><input name="grade" maxlength="60" value="${fieldValue("grade")}" required></label>
    <label class="mock-field"><span>Curriculum in use</span><input name="curriculum" maxlength="120" value="${fieldValue("curriculum")}" required></label>
    <label class="mock-field"><span>Learning preference</span><select name="learningPreference"><option value="">Not provided</option>${["Step by step", "Read and practise", "Watch and discuss", "Build a project"].map((item) => `<option ${selected("learningPreference", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Context for the educator (optional)</span><textarea name="note" rows="3" maxlength="2000">${fieldValue("note")}</textarea></label>${commonAttachment}`;
  if (route === "academic-year") return `
    <label class="mock-field"><span>Academic year</span><input name="academicYear" maxlength="20" placeholder="2026–27" value="${fieldValue("academicYear")}" required></label>
    <label class="mock-field"><span>Term / semester</span><input name="semester" maxlength="80" placeholder="Full year, semester 1, term 1" value="${fieldValue("semester")}" required></label>
    <label class="mock-field"><span>Curriculum</span><input name="curriculum" maxlength="120" value="${fieldValue("curriculum")}" required></label>
    <label class="mock-field"><span>Grade / level</span><input name="grade" maxlength="60" value="${fieldValue("grade")}" required></label>
    <label class="mock-field"><span>Subjects</span><input name="subjects" maxlength="300" placeholder="Mathematics, English, Science" value="${fieldValue("subjects")}" required></label>
    <label class="mock-field"><span>Weekly learning hours (optional)</span><input name="weeklyHours" type="number" min="1" max="60" value="${fieldValue("weeklyHours")}"></label>
    <label class="mock-field"><span>Promotion target (planning only)</span><input name="promotionTarget" maxlength="80" value="${fieldValue("promotionTarget")}"></label>
    <label class="mock-field"><span>Annual goals</span><textarea name="annualGoal" rows="3" maxlength="2000" required>${fieldValue("annualGoal")}</textarea></label>
    <label class="mock-field"><span>Current chapter / topic (optional)</span><input name="chapter" maxlength="180" value="${fieldValue("chapter")}"></label>
    <label class="mock-field"><span>Objectives or questions for the educator (optional)</span><textarea name="objectives" rows="3" maxlength="2000">${fieldValue("objectives")}</textarea></label>${commonAttachment}`;
  if (route === "learning-materials") return `
    <label class="mock-field"><span>Material title</span><input name="title" maxlength="180" value="${fieldValue("title")}" required></label>
    <label class="mock-field"><span>Format</span><select name="format" required>${["Reading material", "PDF worksheet", "Video lecture", "Audio lesson", "Interactive lesson", "Practice exercise", "Other"].map((item) => `<option ${selected("format", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Subject</span><input name="subject" maxlength="120" value="${fieldValue("subject")}" required></label>
    <label class="mock-field"><span>Grade</span><input name="grade" maxlength="60" value="${fieldValue("grade")}" required></label>
    <label class="mock-field"><span>Chapter / topic</span><input name="chapter" maxlength="180" value="${fieldValue("chapter")}" required></label>
    <label class="mock-field"><span>Source / rights reference (optional)</span><input name="source" maxlength="1000" value="${fieldValue("source")}"></label>
    <label class="mock-field"><span>Note for the educator (optional)</span><textarea name="note" rows="2" maxlength="2000">${fieldValue("note")}</textarea></label>${commonAttachment}`;
  if (route === "family-rewards") return `
    <label class="mock-field"><span>Request title</span><input name="title" maxlength="180" value="${fieldValue("title")}" required></label>
    <label class="mock-field"><span>Milestone or family goal</span><input name="milestone" maxlength="160" value="${fieldValue("milestone")}" required></label>
    <label class="mock-field"><span>Reward idea</span><select name="rewardType" required>${["Family activity", "Choose a book", "Creative project", "Badge idea", "Other"].map((item) => `<option ${selected("rewardType", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Context or question for the educator (optional)</span><textarea name="note" rows="3" maxlength="1000">${fieldValue("note")}</textarea></label>${commonAttachment}`;
  if (route === "development-library") return `
    <label class="mock-field"><span>Resource title</span><input name="title" maxlength="180" value="${fieldValue("title")}" required></label>
    <label class="mock-field"><span>Format</span><select name="format">${["Digital book", "PDF worksheet", "Video", "Audio", "Flashcards", "Educational game", "Science activity", "Reading material"].map((item) => `<option ${selected("format", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Subject / development area</span><input name="subject" maxlength="120" value="${fieldValue("subject")}" required></label>
    <label class="mock-field"><span>Grade range</span><input name="grade" maxlength="60" value="${fieldValue("grade")}" required></label>
    <label class="mock-field"><span>Source / citation (optional)</span><input name="source" maxlength="1000" value="${fieldValue("source")}"></label>
    <label class="mock-field"><span>Note for the educator (optional)</span><textarea name="note" rows="2" maxlength="2000">${fieldValue("note")}</textarea></label>${commonAttachment}`;
  if (route === "competition-center") return `
    <label class="mock-field"><span>Competition or event</span><input name="competition" maxlength="120" value="${fieldValue("competition")}" required></label>
    <label class="mock-field"><span>Category</span><select name="category">${["Mathematics", "Science", "Reading", "Coding", "Creative project", "Team challenge"].map((item) => `<option ${selected("category", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Age / grade group</span><input name="ageGroup" maxlength="80" placeholder="Grade 5 or ages 10–12" value="${fieldValue("ageGroup")}" required></label>
    <label class="mock-field"><span>Accessibility support (optional)</span><input name="accessibility" maxlength="100" value="${fieldValue("accessibility")}"></label>
    <label class="mock-field"><span>Guardian participation / consent note</span><input name="guardianParticipation" maxlength="100" value="${fieldValue("guardianParticipation")}"></label>
    <label class="mock-field"><span>Question or note (optional)</span><textarea name="note" rows="2" maxlength="1000">${fieldValue("note")}</textarea></label>${commonAttachment}`;
  if (route === "experiential-studio") return `
    <label class="mock-field"><span>Project title</span><input name="title" maxlength="180" value="${fieldValue("title")}" required></label>
    <label class="mock-field"><span>Project area</span><select name="category">${["STEM lab", "Robotics and electronics", "Coding", "Science observation", "Creative studio", "Research", "Life skills"].map((item) => `<option ${selected("category", item)}>${item}</option>`).join("")}</select></label>
    <label class="mock-field"><span>Learning goal</span><textarea name="goal" rows="2" maxlength="500" required>${fieldValue("goal")}</textarea></label>
    <label class="mock-field"><span>Skills to demonstrate</span><input name="skills" maxlength="300" value="${fieldValue("skills")}" required></label>
    <label class="mock-field"><span>Review rubric / focus (optional)</span><input name="rubric" maxlength="160" value="${fieldValue("rubric")}"></label>
    <label class="mock-field"><span>Reflection for educator (optional)</span><textarea name="reflection" rows="2" maxlength="2000">${fieldValue("reflection")}</textarea></label>${commonAttachment}`;
  return `
    <label class="mock-field"><span>Request title</span><input name="title" maxlength="180" value="${fieldValue("title") || "Tutor support request"}" required></label>
    <label class="mock-field"><span>Subject</span><input name="subject" maxlength="120" value="${fieldValue("subject")}" required></label>
    <label class="mock-field"><span>Support needed</span><textarea name="supportDetails" rows="3" maxlength="2000" required>${fieldValue("supportDetails")}</textarea></label>
    <label class="mock-field"><span>Preferred days / times (optional)</span><input name="preferredTimes" maxlength="300" value="${fieldValue("preferredTimes")}"></label>
    <label class="mock-field"><span>Preferred teaching mode (optional)</span><select name="preferredMode"><option value="" ${selected("preferredMode", "")}>No preference</option>${["Online", "In person · discuss with educator", "Either"].map((item) => `<option ${selected("preferredMode", item)}>${item}</option>`).join("")}</select></label>${commonAttachment}`;
}

function familyRecordDetailsFromForm(route, formData) {
  const namesByRoute = {
    "family-records": ["ageBand", "grade", "curriculum", "learningPreference", "note"],
    "academic-year": ["academicYear", "semester", "curriculum", "grade", "subjects", "weeklyHours", "promotionTarget", "annualGoal", "chapter", "objectives"],
    "learning-materials": ["format", "subject", "grade", "chapter", "source", "note"],
    "family-rewards": ["milestone", "rewardType", "note"],
    "development-library": ["format", "subject", "grade", "source", "note"],
    "tutor-management": ["subject", "supportDetails", "preferredTimes", "preferredMode"],
    "competition-center": ["competition", "category", "ageGroup", "accessibility", "guardianParticipation", "note"],
    "experiential-studio": ["category", "goal", "skills", "rubric", "reflection"],
  };
  const details = {};
  for (const name of namesByRoute[route] || []) {
    const raw = String(formData.get(name) || "").trim();
    if (!raw) continue;
    details[name] = name === "weeklyHours" ? Number(raw) : raw;
  }
  return details;
}

function familyRecordTitleFromForm(route, formData) {
  const entered = String(formData.get("title") || "").trim();
  if (entered) return entered;
  if (route === "academic-year") {
    return [String(formData.get("academicYear") || "").trim(), String(formData.get("semester") || "").trim()]
      .filter(Boolean).join(" · ") || "Academic plan";
  }
  if (route === "competition-center") return String(formData.get("competition") || "").trim();
  return "";
}

function renderFamilyRecordCard(record, account, route) {
  const labels = {
    ageBand: "Age band", grade: "Grade", curriculum: "Curriculum", learningPreference: "Learning preference",
    note: "Family note", academicYear: "Academic year", semester: "Term", subjects: "Subjects",
    weeklyHours: "Hours per week", promotionTarget: "Promotion target", annualGoal: "Annual goals",
    chapter: "Current topic", objectives: "Objectives", format: "Format", subject: "Subject / area",
    source: "Source", milestone: "Milestone", rewardType: "Reward idea", supportDetails: "Support needed",
    preferredTimes: "Preferred time", preferredMode: "Mode", area: "Development area",
    reflection: "Reflection", minutes: "Minutes", activityDate: "Activity date",
    competition: "Competition", category: "Category", ageGroup: "Age / grade group",
    accessibility: "Accessibility support", guardianParticipation: "Guardian participation",
    goal: "Learning goal", skills: "Skills to demonstrate", rubric: "Review focus",
  };
  const details = Object.entries(record.details || {})
    .map(([key, value]) => `<p class="report-copy"><strong>${escapeHtml(labels[key] || key)}:</strong> ${escapeHtml(String(value))}</p>`)
    .join("");
  const files = (record.files || []).map((file) =>
    `<a class="secondary-button" href="${escapeHtml(file.downloadUrl)}">${icon("download")} ${escapeHtml(file.name)} · ${Math.ceil(Number(file.sizeBytes) / 1024)} KB</a>`,
  ).join("");
  const messages = (record.messages || []).map((item) => `
    <article class="family-thread-message ${Number(item.authorId) === Number(account.id) ? "is-current-user" : ""}">
      <div class="section-heading"><strong>${escapeHtml(item.authorName)}</strong><small>${escapeHtml(item.authorRole)} · ${escapeHtml(new Date(item.createdAt).toLocaleString())}</small></div>
      <p>${escapeHtml(item.message)}</p>
    </article>`).join("");
  const canReply = !["closed", "finalized"].includes(record.status);
  const replyForm = canReply ? `<form class="mock-form family-reply-form" data-form="family-record-message" data-record-id="${escapeHtml(record.id)}">
      <label class="mock-field"><span>Reply to ${Number(account.id) === Number(record.guardian_id) ? "the assigned educator" : "the family"}</span><textarea name="message" rows="2" maxlength="4000" required></textarea></label>
      <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Send reply</button></div>
    </form>` : '<p class="field-hint">This conversation is closed.</p>';
  const isOwner = Number(record.created_by) === Number(account.id);
  const canEdit = isOwner && ["draft", "revision_requested"].includes(record.status);
  const editTitle = ["academic-year", "competition-center"].includes(route)
    ? `<label class="mock-field"><span>Record title</span><input name="title" maxlength="180" value="${escapeHtml(record.title)}" required></label>`
    : "";
  const editForm = canEdit ? `<details class="family-record-edit"><summary>Edit your draft</summary>
    <form class="mock-form" data-form="family-record-update" data-route="${escapeHtml(route)}" data-kind="${escapeHtml(record.kind)}" data-record-id="${escapeHtml(record.id)}">
      <div class="mock-fields">${editTitle}${renderFamilyRecordFields(route, { ...record.details, title: record.title }, false)}</div>
      <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit" name="intent" value="draft">Save draft</button><button class="button button-primary" type="submit" name="intent" value="submit">Submit / resubmit</button><button class="secondary-button" type="button" data-action="delete-family-record" data-record-id="${escapeHtml(record.id)}">Delete draft</button></div>
    </form></details>` : "";
  const educatorRole = ["teacher", "tutor", "admin", "system"].includes(account.role);
  const canReview = educatorRole && !isOwner && ["submitted", "in_review", "responded"].includes(record.status);
  const reviewForm = canReview ? `<form class="mock-form family-review-form" data-form="family-record-review" data-record-id="${escapeHtml(record.id)}">
    <label class="mock-field"><span>Review note</span><textarea name="note" rows="2" maxlength="2000" ${""}></textarea></label>
    <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit" name="decision" value="request_changes">Request changes</button><button class="button button-primary" type="submit" name="decision" value="finalize">Finalize review</button></div>
  </form>` : "";
  const reviews = (record.reviews || []).map((item) => `<article class="family-thread-message"><div class="section-heading"><strong>${escapeHtml(item.reviewerName)}</strong><small>${escapeHtml(item.decision.replaceAll("_", " "))} · ${escapeHtml(new Date(item.createdAt).toLocaleString())}</small></div><p>${escapeHtml(item.note || "No review note.")}</p></article>`).join("");
  return `<article class="panel family-submission-card">
    <div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(record.learner_name)} · ${escapeHtml(record.kind.replaceAll("_", " "))}</span><h2>${escapeHtml(record.title)}</h2></div><span class="status-chip ${record.status === "responded" ? "status-complete" : record.status === "closed" ? "status-locked" : "status-progress"}">${escapeHtml(record.status.replaceAll("_", " "))}</span></div>
    <p class="field-hint">Created by ${escapeHtml(record.creator_name)} · family ${escapeHtml(record.guardian_name)} · ${escapeHtml(new Date(record.created_at).toLocaleString())}${record.assigned_name ? ` · assigned to ${escapeHtml(record.assigned_name)}` : ""}</p>
    ${details}
    ${files ? `<div class="spec-record-actions">${files}</div>` : ""}
    ${editForm}
    ${reviews ? `<section class="family-thread">${reviews}</section>` : ""}
    ${reviewForm}
    <section class="family-thread">${messages || '<p class="empty-state">No replies yet.</p>'}${replyForm}</section>
  </article>`;
}

async function renderFamilyCollaborationPage(route) {
  const config = familyCollaborationRoutes[route];
  if (!config) return;
  const app = document.querySelector("#app");
  const title = config.title;
  const account = currentApiUser();
  const parent = account?.role === "parent";
  const educator = ["teacher", "tutor", "admin", "system"].includes(account?.role);
  const student = account?.role === "student";
  const studentWorkspaceRoute = ["competition-center", "experiential-studio"].includes(route);
  if (!parent && !educator && !(student && studentWorkspaceRoute)) {
    app.innerHTML = renderShell('<section class="panel"><h2>Parent or educator access required</h2><p>Sign in as an approved parent, assigned teacher/tutor, or administrator to use this family workspace.</p><a class="button button-primary" href="#login">Sign in</a></section>', title, "PRIVATE FAMILY LEARNING WORKSPACE");
    return;
  }
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading family submissions…</p></section>', title, "POSTGRESQL · SCANNED FILES · PRIVATE EDUCATOR REPLIES");
  try {
    const [recordsData, candidateData] = await Promise.all([
      edupilotApi.request(`/api/home-school/family-records?kind=${encodeURIComponent(config.kind)}`),
      ["parent", "student", "teacher", "tutor"].includes(account?.role)
        ? edupilotApi.request("/api/home-school/family-workspace/candidates")
        : Promise.resolve({ learners: [], educators: [] }),
    ]);
    const learners = candidateData.learners.filter((item) => item.account_approval_status === "approved");
    const educatorsByLearner = new Map();
    for (const educatorItem of candidateData.educators) {
      const key = String(educatorItem.learner_id);
      if (!educatorsByLearner.has(key)) educatorsByLearner.set(key, []);
      educatorsByLearner.get(key).push(educatorItem);
    }
    const learnerOptions = learners.map((item) =>
      `<option value="${escapeHtml(item.learner_id)}">${escapeHtml(item.learner_name)}</option>`,
    ).join("");
    const firstLearnerId = String(learners[0]?.learner_id || "");
    const educatorOptions = learners.flatMap((learnerItem) =>
      (educatorsByLearner.get(String(learnerItem.learner_id)) || []).map((educatorItem) =>
        `<option data-learner-id="${escapeHtml(learnerItem.learner_id)}" value="${escapeHtml(educatorItem.educator_id)}" ${String(learnerItem.learner_id) !== firstLearnerId ? "hidden" : ""}>${escapeHtml(`${educatorItem.educator_name} · ${educatorItem.role} · ${educatorItem.subjects}`)}</option>`,
      ),
    ).join("");
    const canCreate = parent || ["teacher", "tutor"].includes(account?.role) || (student && studentWorkspaceRoute);
    let parentForm = "";
    if (canCreate) {
      parentForm = learners.length ? `<section class="panel"><h2>${parent ? "Create a family submission" : "Create a learner record"}</h2>
        <p>${escapeHtml(config.description)} Files are uploaded to the app server only after a clean malware scan.</p>
        <form class="mock-form" data-form="family-record-submit" data-route="${escapeHtml(route)}" data-kind="${escapeHtml(config.kind)}">
          <div class="mock-fields">
            <label class="mock-field"><span>${student ? "Your learner account" : "Linked learner"}</span><select name="learnerId" data-family-learner required ${student ? "disabled" : ""}>${learnerOptions}</select>${student ? `<input type="hidden" name="learnerId" value="${escapeHtml(account.id)}">` : ""}</label>
            ${parent || student
              ? `<label class="mock-field"><span>${student ? "Assigned educator" : "Assigned educator (optional)"}</span><select name="assignedTo" data-family-educator ${student ? "required" : ""}><option value="">${student ? "Choose an assigned educator" : "Any educator assigned to this learner"}</option>${educatorOptions}</select><small class="field-hint">Only educators assigned to this learner’s published courses are listed.</small></label>`
              : `<input type="hidden" name="assignedTo" value="${escapeHtml(account.id)}"><p class="field-hint">Your educator account must currently be assigned to this learner’s published course.</p>`}
            ${renderFamilyRecordFields(route)}
          </div>
          <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit" name="intent" value="draft">Save draft</button><button class="button button-primary" type="submit" name="intent" value="submit">Submit for review ${icon("arrow")}</button></div>
        </form></section>` : `<section class="panel"><h2>No approved linked learners</h2><p>Complete parent/student account approval and link an approved learner before submitting records.</p><a class="secondary-button" href="#family-setup">Open family setup ${icon("arrow")}</a></section>`;
    }
    const rows = recordsData.records.map((record) => renderFamilyRecordCard(record, account, route)).join("");
    const educatorNote = educator
      ? `<div class="sample-banner">${icon("shield")}<span>Only submissions assigned to you or to educators assigned to these learners are shown. Parent replies and educator feedback are saved in the thread; uploaded files are malware-scanned and access-controlled.</span></div>`
      : `<div class="sample-banner">${icon("shield")}<span>Submissions are private to your linked family and the assigned educator team. Academic plans are planning records, reward requests do not create monetary value, and profile notes do not change verified account details.</span></div>`;
    const content = `${educatorNote}${parentForm}
      <section class="panel"><div class="section-heading"><h2>${parent ? "Your family submissions" : "Family submissions for your learners"}</h2><span class="status-chip status-progress">${recordsData.records.length} record${recordsData.records.length === 1 ? "" : "s"}</span></div>
        <div class="family-submission-list">${rows || `<p class="empty-state">${parent ? "No submissions yet for this workspace." : "No submissions are assigned to your learner group yet."}</p>`}</div>
      </section>`;
    if (window.location.hash.slice(1) === route) {
      app.innerHTML = renderShell(content, title, "PRIVATE FAMILY LEARNING WORKSPACE · LIVE REPLIES");
    }
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Family workspace unavailable</h2><p role="alert">${escapeHtml(error.message)}</p><button class="secondary-button" type="button" data-action="reload-workspace">Try again</button></section>`, title, "PRIVATE FAMILY LEARNING WORKSPACE");
  }
}

function renderHomeOperationsPage(route) {
  const screen = specScreenByRoute[route];
  if (!screen || !["family-records", "academic-year", "learning-materials", "timetable-attendance", "assignments-hub", "exams-reports", "parent-monitoring", "family-rewards", "development-library", "tutor-management", "ai-learning-center", "school-admin-settings"].includes(route)) return null;
  if (route === "school-admin-settings" && currentApiUser()?.role !== "system") {
    return {
      title: screen.title,
      subtitle: "SYSTEM ADMINISTRATOR ACCESS REQUIRED",
      content: `<section class="panel"><h2>Access restricted</h2><p>Sign in as a system administrator to manage public website content and inquiries.</p></section>`,
    };
  }
  if (route === "timetable-attendance") {
    return {
      title: screen.title,
      subtitle: "HOMESCHOOL SERVICE · SEPARATE DATABASE",
      content: `<div class="sample-banner">${icon("shield")}<span>Calendar events and attendance are no longer stored as EduPilot demo data. New records belong to the standalone Home School service; existing local demo entries are not imported.</span></div>
        <section class="panel">
          <div class="panel-heading"><div><p class="eyebrow">STANDALONE SERVICE</p><h2>Home School calendar and attendance</h2></div><span class="status-chip status-complete">PostgreSQL-backed</span></div>
          <p>Home School administrators manage the learner roster, schedule, and attendance in a separate workspace and database. Attendance is recorded by the admin, not inferred from a device or Google Calendar.</p>
          <div class="spec-record-actions"><a class="button button-primary" href="/homeschool" target="_blank" rel="noopener noreferrer">Open Home School admin ${icon("arrow")}</a></div>
          <p class="demo-disclaimer">A separate Home School administrator account is required. Google Calendar sync is optional and appears after the service operator configures OAuth.</p>
        </section>`,
    };
  }
  const state = readHomeOperationsState();
  const learner = homeOperationsProfile(state);
  if (!learner) return null;
  const profileOptions = state.profiles.map((profile) => `<option value="${escapeHtml(profile.id)}" ${profile.id === learner.id ? "selected" : ""}>${escapeHtml(profile.name)} · ${escapeHtml(profile.grade)}</option>`).join("");
  const profileSwitcher = `<section class="panel homeops-profile-switch"><div><span class="side-kicker">ACTIVE DEMO LEARNER</span><strong>${escapeHtml(learner.name)}</strong><small>${escapeHtml(learner.ageBand)} years · ${escapeHtml(learner.grade)} · ${escapeHtml(learner.curriculum)}</small></div><form data-form="home-ops" data-home-flow="switch-profile"><label class="mock-field"><span>Switch learner</span><select name="profileId" required>${profileOptions}</select></label><button class="secondary-button" type="submit">Open learner</button></form></section>`;
  const formPanel = (heading, flow, fields, submitLabel) => `<section class="panel homeops-form-panel">${cardHeader(heading, '<span class="subtle-label">LOCAL DEMO · SESSION ONLY</span>')}<form class="mock-form" data-form="home-ops" data-home-flow="${flow}"><div class="mock-fields">${fields}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${submitLabel} ${icon("arrow")}</button></div></form></section>`;
  const activeAssignments = state.assignments.filter((item) => item.profileId === learner.id);
  const activeExams = state.exams.filter((item) => item.profileId === learner.id);
  const currentPlan = state.academicPlans[learner.id] ?? null;
  const optionList = (values) => values.map((value) => `<option>${escapeHtml(value)}</option>`).join("");
  let title = screen.title;
  let subtitle = "HOMESCHOOL WORKSPACE · FICTIONAL DATA";
  let content = "";

  if (route === "family-records") {
    const profileRows = state.profiles.map((profile) => renderHomeOperationsRecord(
      `${profile.name} · ${profile.ageBand} years`,
      `${profile.grade} · ${profile.curriculum} · Guardian: ${profile.guardianName} · Emergency contact: ${profile.emergencyName} (${profile.emergencyPhone}) · Document: ${profile.document}`,
      profile.id === learner.id ? "Active learner" : "Linked demo learner",
      profile.id === learner.id ? "" : `<button class="secondary-button" type="button" data-homeops-action="select-profile" data-profile-id="${escapeHtml(profile.id)}">Make active</button>`,
    )).join("");
    const historyRows = [
      ...activeAssignments.map((item) => [item.title, `${item.subject} · ${item.status}${item.grade ? ` · ${item.grade}/${item.maxScore}` : ""}`, item.status]),
      ...activeExams.map((item) => [item.title, `${item.type} · ${item.subject}${item.score !== undefined ? ` · ${item.score}/${item.maxScore}` : ""}`, item.resultStatus ?? "Planned"]),
    ].map(([entryTitle, detail, status]) => renderHomeOperationsRecord(entryTitle, detail, status)).join("");
    content = `<div class="sample-banner">${icon("shield")}<span>Use fictional details only. Profiles, contacts, and permissions are saved to your account; document uploads remain local metadata only; identity, family relationships, and documents are not verified.</span></div>
      <section class="panel">${cardHeader("Children and sibling profiles", `<span class="subtle-label">${state.profiles.length} DEMO LEARNERS</span>`)}<div class="spec-record-list">${profileRows || '<p class="empty-state">No demo learner profiles yet.</p>'}</div></section>
      ${formPanel("Register another learner", "add-profile", `
        <label class="mock-field"><span>Student name</span><input name="name" maxlength="80" placeholder="Fictional learner name" required></label>
        <label class="mock-field"><span>Age band</span><select name="ageBand" required>${optionList(["5–7", "8–10", "11–14", "15–17"])}</select></label>
        <label class="mock-field"><span>Grade / academic level</span><input name="grade" placeholder="e.g. Grade 6" required></label>
        <label class="mock-field"><span>Curriculum</span><select name="curriculum" required>${optionList(["British", "American", "Cambridge", "National", "Customized"])}</select></label>
        <label class="mock-field"><span>Parent / guardian name</span><input name="guardianName" placeholder="Demo guardian" required></label>
        <label class="mock-field"><span>Relationship</span><select name="relationship" required>${optionList(["Parent / guardian · sample", "Caregiver · sample"])}</select></label>
        <label class="mock-field"><span>Emergency contact name</span><input name="emergencyName" placeholder="Fictional contact"></label>
        <label class="mock-field"><span>Emergency contact number</span><input name="emergencyPhone" type="tel" placeholder="Do not enter a real number"></label>
        <label class="mock-field"><span>Learning preference</span><select name="preferences" required>${optionList(["Step by step", "Read and practise", "Watch and discuss", "Build a project"])}</select></label>
        <label class="mock-field"><span>Profile document · metadata only</span><input name="document" type="file" accept=".pdf,.jpg,.png"><small class="field-hint">The selected file is not uploaded; only its filename is noted.</small></label>
        <label class="mock-check"><input name="tutorAccess" type="checkbox" checked><span>Allow assigned tutor access in this demo</span></label>
        <label class="mock-check"><input name="reportsAccess" type="checkbox" checked><span>Include this learner in family reports</span></label>`, "Add demo learner")}
      <section class="panel">${cardHeader(`Academic history · ${learner.name}`, '<span class="subtle-label">SESSION DEMO RECORDS</span>')}<div class="spec-record-list">${historyRows || '<p class="empty-state">Assignments and exam results will appear here after you create demo records.</p>'}</div><div class="spec-record-actions"><a class="secondary-button" href="#academic-year">Academic plan ${icon("arrow")}</a><a class="secondary-button" href="#exams-reports">Shared course schoolwork ${icon("arrow")}</a><a class="secondary-button" href="#home-legacy-assignments">Private Home School assignments ${icon("arrow")}</a><a class="secondary-button" href="#home-legacy-exams">Private Home School mock exams ${icon("arrow")}</a></div></section>`;
  } else if (route === "academic-year") {
    const objectives = currentPlan?.objectives ?? [];
    const completedObjectives = objectives.filter((item) => item.status === "Complete").length;
    const objectiveRows = objectives.map((item, index) => renderHomeOperationsRecord(
      item.title,
      `${item.subject} · target ${item.targetDate || "not set"}`,
      item.status,
      `<button class="secondary-button" type="button" data-homeops-action="toggle-objective" data-objective-index="${index}">${item.status === "Complete" ? "Reopen" : "Mark complete"}</button>`,
    )).join("");
    content = `<div class="sample-banner">${icon("help")}<span>Curriculum choices are planning examples, not approved syllabus mappings. Objective completion is a family demo record, not verified mastery or grade promotion.</span></div>
      ${profileSwitcher}
      <div class="spec-stats"><article class="spec-stat-card"><strong>${currentPlan?.academicYear ?? "Not planned"}</strong><small>Academic year · demo</small></article><article class="spec-stat-card"><strong>${objectives.length ? `${completedObjectives}/${objectives.length}` : "0"}</strong><small>Objectives complete · demo</small></article><article class="spec-stat-card"><strong>${currentPlan?.weeklyHours ?? "—"}</strong><small>Weekly learning hours</small></article><article class="spec-stat-card"><strong>${currentPlan?.promotionTarget ?? "Not set"}</strong><small>Promotion target · planning only</small></article></div>
      ${formPanel("Annual and semester plan", "save-academic-plan", `
        <label class="mock-field"><span>Academic year</span><select name="academicYear" required>${optionList(["2026–27", "2027–28", "Custom year"])}</select></label>
        <label class="mock-field"><span>Term / semester</span><select name="semester" required>${optionList(["Full academic year", "Semester 1", "Semester 2", "Custom term"])}</select></label>
        <label class="mock-field"><span>Curriculum</span><select name="curriculum" required>${optionList(["British", "American", "Cambridge", "National", "Customized"])}</select></label>
        <label class="mock-field"><span>Grade / level</span><input name="grade" value="${escapeHtml(learner.grade)}" required></label>
        <label class="mock-field"><span>Subjects</span><input name="subjects" placeholder="Mathematics, English, Science" required></label>
        <label class="mock-field"><span>Learning hours per week</span><input name="weeklyHours" type="number" min="1" max="60" value="8" required></label>
        <label class="mock-field"><span>Promotion target grade · planning only</span><input name="promotionTarget" placeholder="e.g. Grade 10"></label>
        <label class="mock-field"><span>Year goal and promotion plan</span><textarea name="annualGoal" rows="3" placeholder="Record the family learning goal and review criteria" required></textarea></label>
        <label class="mock-field"><span>Current chapter / topic</span><input name="chapter" placeholder="e.g. Fractions and equivalent values"></label>`, "Save academic plan")}
      ${formPanel("Add a mapped learning objective", "add-objective", `
        <label class="mock-field"><span>Objective</span><input name="title" maxlength="120" placeholder="Observable learning goal" required></label>
        <label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology", "Life skills"])}</select></label>
        <label class="mock-field"><span>Target date</span><input name="targetDate" type="date"></label>
        <label class="mock-field"><span>Planning period</span><select name="period" required>${optionList(["Annual", "Semester", "Monthly", "Weekly", "Daily"])}</select></label>`, "Add objective")}
      <section class="panel">${cardHeader("Curriculum coverage and progression")}<p class="demo-disclaimer">Coverage below reflects only objectives explicitly checked in this demo. It is not an accredited curriculum report.</p><div class="spec-record-list">${objectiveRows || '<p class="empty-state">Create a plan and add objectives to build a sample curriculum map.</p>'}</div><div class="report-stat-row"><div><strong>${objectives.length ? Math.round((completedObjectives / objectives.length) * 100) : 0}%</strong><span>Objective checklist completion</span></div><div><strong>${escapeHtml(currentPlan?.semester ?? "Not set")}</strong><span>Current planning period</span></div></div></section>`;
  } else if (route === "learning-materials") {
    const rows = state.materials.filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(
      item.title,
      `${item.format} · ${item.subject} · ${item.grade} · ${item.file || item.source || "No source reference"}`,
      item.status,
      `<button class="secondary-button" type="button" data-homeops-action="preview-material" data-material-id="${escapeHtml(item.id)}">Preview</button>`,
    )).join("");
    content = `<div class="sample-banner">${icon("shield")}<span>Video, PDF, audio, live, and recorded lesson entries are metadata previews only. No file is uploaded, streamed, downloaded, or recorded.</span></div>${profileSwitcher}
      ${formPanel("Add a lesson or resource", "add-material", `
        <label class="mock-field"><span>Title</span><input name="title" maxlength="120" placeholder="Lesson or resource title" required></label>
        <label class="mock-field"><span>Format</span><select name="format" required>${optionList(["Reading material", "PDF worksheet", "Video lecture", "Audio lesson", "Interactive lesson", "Live online class", "Recorded class", "Practice exercise"])}</select></label>
        <label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology", "Art and creativity", "Physical education"])}</select></label>
        <label class="mock-field"><span>Grade</span><input name="grade" value="${escapeHtml(learner.grade)}" required></label>
        <label class="mock-field"><span>Chapter / topic</span><input name="chapter" placeholder="Chapter, unit, or topic" required></label>
        <label class="mock-field"><span>Source URL or citation</span><input name="source" placeholder="Optional demo reference"></label>
        <label class="mock-field"><span>Choose a file · metadata only</span><input name="file" type="file" accept=".pdf,.mp4,.mp3,.doc,.docx"><small class="field-hint">Files remain on your device; this prototype does not upload them.</small></label>
        <label class="mock-check"><input name="offline" type="checkbox"><span>Mark as a planned offline resource</span></label>`, "Save resource metadata")}
      <section class="panel">${cardHeader("Learner materials", `<span class="subtle-label">${state.materials.filter((item) => item.profileId === learner.id).length} SESSION ITEMS</span>`)}<div class="spec-record-list">${rows || '<p class="empty-state">Add demo lesson or resource metadata to see it here.</p>'}</div><div class="spec-record-actions"><a class="secondary-button" href="#development-library">Open digital library ${icon("arrow")}</a><a class="secondary-button" href="#academic-year">Map curriculum objectives ${icon("arrow")}</a></div></section>`;
  } else if (route === "assignments-hub") {
    const assignmentOptions = activeAssignments.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)} · ${escapeHtml(item.status)}</option>`).join("");
    const assignmentRows = activeAssignments.map((item) => renderHomeOperationsRecord(
      `${item.title} · due ${item.dueDate}`,
      `${item.subject} · ${item.chapter} · ${item.gradingMode} · ${item.submission?.file ?? "No file"}${item.feedback ? ` · Feedback: ${item.feedback}` : ""}${item.score !== undefined ? ` · Score ${item.score}/${item.maxScore}` : ""}`,
      item.status,
      item.status.startsWith("Graded") ? `<button class="secondary-button" type="button" data-homeops-action="resubmit-assignment" data-assignment-id="${escapeHtml(item.id)}">Resubmit</button>` : "",
    )).join("");
    content = `<div class="sample-banner">${icon("shield")}<span>Assignment status, submissions, feedback, and marks are fictional session data. File and image selections are metadata only; no files are uploaded or grades published.</span></div>${profileSwitcher}
      ${formPanel("Create subject or chapter homework", "create-assignment", `
        <label class="mock-field"><span>Assignment title</span><input name="title" maxlength="120" placeholder="Homework or project title" required></label>
        <label class="mock-field"><span>Assignment type</span><select name="type" required>${optionList(["Homework", "Practice quiz", "Reading response", "Project", "Practical activity"])}</select></label>
        <label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology", "Life skills"])}</select></label>
        <label class="mock-field"><span>Chapter / topic</span><input name="chapter" placeholder="Chapter or topic" required></label>
        <label class="mock-field"><span>Deadline</span><input name="dueDate" type="date" required></label>
        <label class="mock-field"><span>Maximum points</span><input name="maxScore" type="number" min="1" max="1000" value="10" required></label>
        <label class="mock-field"><span>Grading mode</span><select name="gradingMode" required>${optionList(["Manual teacher review", "Illustrative automatic check", "Parent feedback only"])}</select></label>
        <label class="mock-field"><span>Late submission policy</span><select name="latePolicy" required>${optionList(["Accept and label late", "Request parent review", "No late work · sample policy"])}</select></label>
        <label class="mock-field"><span>Attachment · metadata only</span><input name="attachment" type="file" accept=".pdf,.jpg,.png,.doc,.docx"><small class="field-hint">File and image uploads are not connected.</small></label>`, "Create assignment")}
      <div class="homeops-two-column">
        <section class="panel">${cardHeader("Submit or complete online")}<p class="demo-disclaimer">A learner can enter a short response or select a local file; neither is uploaded.</p>${activeAssignments.length ? `<form class="mock-form" data-form="home-ops" data-home-flow="submit-assignment"><div class="mock-fields"><label class="mock-field"><span>Assignment</span><select name="assignmentId" required>${assignmentOptions}</select></label><label class="mock-field"><span>Written response</span><textarea name="response" rows="3" maxlength="1000" placeholder="Type a fictional response"></textarea></label><label class="mock-field"><span>Image / document · metadata only</span><input name="submissionFile" type="file" accept=".pdf,.jpg,.png,.doc,.docx"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save learner submission</button></div></form>` : '<p class="empty-state">Create a sample assignment before submitting learner work.</p>'}</section>
        <section class="panel">${cardHeader("Teacher grading and feedback")}<p class="demo-disclaimer">Marks and comments are illustrative; no academic grade is issued.</p>${activeAssignments.length ? `<form class="mock-form" data-form="home-ops" data-home-flow="grade-assignment"><div class="mock-fields"><label class="mock-field"><span>Submitted assignment</span><select name="assignmentId" required>${assignmentOptions}</select></label><label class="mock-field"><span>Sample score</span><input name="score" type="number" min="0" max="1000" required></label><label class="mock-field"><span>Feedback</span><textarea name="feedback" rows="3" maxlength="500" required></textarea></label><label class="mock-field"><span>Next step</span><select name="nextStep" required>${optionList(["Complete", "Revise and resubmit", "Discuss with tutor"])}</select></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save provisional feedback</button></div></form>` : '<p class="empty-state">Assignments appear here after creation.</p>'}</section>
      </div>
      <section class="panel">${cardHeader("Assignment progress", `<span class="subtle-label">${activeAssignments.length} ITEMS · ${activeAssignments.filter((item) => item.status.startsWith("Graded")).length} REVIEWED</span>`)}<div class="spec-record-list">${assignmentRows || '<p class="empty-state">Create a homework item to begin the demo workflow.</p>'}</div></section>`;
  } else if (route === "exams-reports") {
    const examOptions = activeExams.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)} · ${escapeHtml(item.type)}</option>`).join("");
    const examRows = activeExams.map((item) => renderHomeOperationsRecord(
      `${item.title} · ${item.date}`,
      `${item.type} · ${item.subject} · ${item.questionCount} questions · ${item.format} · ${item.score === undefined ? "No result recorded" : `Score ${item.score}/${item.maxScore} · ${item.gradeLabel}`}`,
      item.resultStatus ?? "Scheduled · demo",
    )).join("");
    const gradedAssignments = activeAssignments.filter((item) => item.status.startsWith("Graded"));
    const gradedExams = activeExams.filter((item) => item.score !== undefined);
    const comparisonSubjects = ["Mathematics", "Reading and writing", "Science", "Technology", "Life skills"];
    const comparisonRows = comparisonSubjects.map((subject) => {
      const currentResults = [
        ...gradedAssignments.filter((item) => item.subject === subject),
        ...gradedExams.filter((item) => item.subject === subject),
      ];
      const currentPercent = currentResults.length
        ? Math.round(currentResults.reduce((total, item) => total + (Number(item.score) / Number(item.maxScore)) * 100, 0) / currentResults.length)
        : null;
      const baseline = state.performanceBaselines.find((item) => item.profileId === learner.id && item.subject === subject);
      const change = currentPercent !== null && baseline ? currentPercent - baseline.previousPercent : null;
      return renderHomeOperationsRecord(
        `${subject} · period comparison`,
        `Previous period: ${baseline ? `${baseline.previousPercent}% (${baseline.period})` : "not recorded"} · Current demo average: ${currentPercent === null ? "no graded sample" : `${currentPercent}%`}${change === null ? "" : ` · Change ${change > 0 ? "+" : ""}${change} points`}`,
        "Illustrative · not verified",
      );
    }).join("");
    content = `<div class="sample-banner">${icon("shield")}<span>Exam attempts, auto-marking, manual marking, grades, comparisons, and report cards are sample-only. The timed local attempt below is recorded but is not a secure exam or official result.</span></div>${profileSwitcher}
      ${formPanel("Schedule a chapter, subject, or term examination", "create-exam", `
        <label class="mock-field"><span>Exam title</span><input name="title" maxlength="120" placeholder="Sample exam title" required></label>
        <label class="mock-field"><span>Exam type</span><select name="type" required>${optionList(["Chapter test", "Subject test", "Monthly examination", "Midterm", "Final examination", "Mock test"])}</select></label>
        <label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology"])}</select></label>
        <label class="mock-field"><span>Chapter / scope</span><input name="chapter" placeholder="Chapter or exam scope" required></label>
        <label class="mock-field"><span>Exam date</span><input name="date" type="date" required></label>
        <label class="mock-field"><span>Question format</span><select name="format" required>${optionList(["MCQ", "Short answer", "Long answer", "Fill in the blanks", "True / false", "Matching", "Oral assessment", "Practical assessment"])}</select></label>
        <label class="mock-field"><span>Number of questions</span><input name="questionCount" type="number" min="1" max="100" value="10" required></label>
        <label class="mock-field"><span>Marking</span><select name="gradingMode" required>${optionList(["Illustrative auto result", "Manual marking preview"])}</select></label>`, "Schedule mock examination")}
      ${renderLocalTimedExamPanel()}
      <section class="panel">${cardHeader("Record a sample examination result")}<p class="demo-disclaimer">Any auto result below is a fabricated example, not generated from a real exam attempt.</p>${activeExams.length ? `<form class="mock-form" data-form="home-ops" data-home-flow="record-exam-result"><div class="mock-fields"><label class="mock-field"><span>Examination</span><select name="examId" required>${examOptions}</select></label><label class="mock-field"><span>Sample score</span><input name="score" type="number" min="0" max="1000" required></label><label class="mock-field"><span>Maximum score</span><input name="maxScore" type="number" min="1" max="1000" value="100" required></label><label class="mock-field"><span>Marker note</span><textarea name="markerNote" rows="2" placeholder="Optional sample marking note"></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save provisional result</button></div></form>` : '<p class="empty-state">Schedule a mock examination before recording a result.</p>'}</section>
      <section class="panel">${cardHeader("Learner report card preview", `<span class="subtle-label">${learner.name.toUpperCase()} · NOT OFFICIAL</span>`)}<div class="report-stat-row"><div><strong>${gradedAssignments.length}</strong><span>Graded demo assignments</span></div><div><strong>${gradedExams.length}</strong><span>Recorded mock exams</span></div><div><strong>${currentPlan?.objectives?.filter((item) => item.status === "Complete").length ?? 0}</strong><span>Objectives checked</span></div></div><div class="spec-record-list">${examRows || '<p class="empty-state">No examinations recorded yet.</p>'}</div><div class="spec-record-actions"><button class="secondary-button" type="button" data-homeops-action="download-academic-report">Download demo report card CSV</button></div><p class="demo-disclaimer">The sample report includes only session data and is not an official transcript or report card.</p></section>
      <section class="panel">${cardHeader("Subject performance comparison preview")}<p class="demo-disclaimer">Enter a fictional previous-period percentage to compare with current provisional marks. This is not a verified trend or school report.</p><form class="mock-form" data-form="home-ops" data-home-flow="save-performance-baseline"><div class="mock-fields"><label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(comparisonSubjects)}</select></label><label class="mock-field"><span>Previous-period label</span><input name="period" maxlength="40" placeholder="e.g. Previous term · sample" required></label><label class="mock-field"><span>Previous-period score (%)</span><input name="previousPercent" type="number" min="0" max="100" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save comparison baseline</button></div></form><div class="spec-record-list">${comparisonRows}</div></section>`;
  } else if (route === "parent-monitoring") {
    const profileCards = state.profiles.map((profile) => {
      const goals = state.goals.filter((item) => item.profileId === profile.id);
      const completedObjectives = state.academicPlans[profile.id]?.objectives?.filter((item) => item.status === "Complete").length ?? 0;
      return `<article class="panel parent-monitor-card"><div class="section-heading"><h2>${escapeHtml(profile.name)}</h2><span class="status-chip status-progress">${escapeHtml(profile.grade)} · demo</span></div><div class="report-stat-row"><div><strong>${goals.length}</strong><span>Family goals · demo</span></div><div><strong>${completedObjectives}</strong><span>Objectives checked · demo</span></div></div><p class="report-copy">This family overview contains local planning data only. Shared assignments, exam submissions, and educator-reviewed marks are shown in the schoolwork service.</p><a class="secondary-button" href="#exams-reports">Open shared schoolwork and report cards ${icon("arrow")}</a></article>`;
    }).join("");
    const goalRows = (state.goals ?? []).filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(item.title, `${item.target} · ${item.reviewDate || "Review date not set"}`, item.status)).join("");
    const messageRows = (state.tutorMessages ?? []).filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(`Tutor check-in · ${item.subject}`, item.note, item.status)).join("");
    const expenseRows = (state.expenses ?? []).filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(item.title, `${item.category} · ${item.amount} · ${item.date}`, "Planning note only")).join("");
    content = `<div class="sample-banner">${icon("shield")}<span>Parent monitoring uses local demo records only. Home School schedule and attendance are maintained in the separate admin service.</span></div>
      <div class="spec-record-actions"><a class="secondary-button" href="#timetable-attendance">Open Home School calendar and attendance ${icon("arrow")}</a></div>
      <div class="homeops-monitor-grid">${profileCards}</div>${profileSwitcher}
      ${formPanel("Set a family learning goal", "add-goal", `
        <label class="mock-field"><span>Goal</span><input name="title" maxlength="100" placeholder="e.g. Read four days this week" required></label>
        <label class="mock-field"><span>Goal category</span><select name="target" required>${optionList(["Study hours", "Lesson completion", "Homework", "Reading", "Offline activity", "Wellbeing break"])}</select></label>
        <label class="mock-field"><span>Review date</span><input name="reviewDate" type="date"></label>
        <label class="mock-field"><span>Family support note</span><input name="supportNote" placeholder="Optional reminder"></label>`, "Save family goal")}
      <section class="panel">${cardHeader("Learning goals and tutor communication")}<div class="spec-record-list">${goalRows || '<p class="empty-state">Set a goal for the active learner.</p>'}${messageRows || ""}</div><form class="mock-form" data-form="home-ops" data-home-flow="send-tutor-message"><div class="mock-fields"><label class="mock-field"><span>Message topic</span><select name="subject" required>${optionList(["Learning plan check-in", "Assignment question", "Schedule adjustment", "General progress"])}</select></label><label class="mock-field"><span>Message preview</span><textarea name="note" rows="2" maxlength="400" placeholder="Fictional note only" required></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save tutor message preview</button></div></form></section>
      <div class="homeops-two-column"><section class="panel">${cardHeader("Parent notifications and privacy")}<p class="report-copy">Choose a local preference; no email, SMS, push notification, or public ranking is sent.</p><form class="mock-form" data-form="home-ops" data-home-flow="save-parent-settings"><div class="mock-fields"><label class="mock-field"><span>Notification preference</span><select name="notifications" required>${["In-app preview", "Email · not connected", "SMS · not connected", "Off"].map((item) => `<option ${state.parentSettings.notifications === item ? "selected" : ""}>${escapeHtml(item)}</option>`).join("")}</select></label><label class="mock-check"><input name="assignmentAlerts" type="checkbox" ${state.parentSettings.assignmentAlerts ? "checked" : ""}><span>Assignment reminders</span></label><label class="mock-check"><input name="attendanceAlerts" type="checkbox" ${state.parentSettings.attendanceAlerts ? "checked" : ""}><span>Attendance summaries</span></label><label class="mock-check"><input name="leaderboardOptIn" type="checkbox" ${state.parentSettings.leaderboardOptIn ? "checked" : ""}><span>Opt this demo learner into fictional leaderboard previews</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save preference</button></div></form></section>
      <section class="panel">${cardHeader("Learning expense note")}<form class="mock-form" data-form="home-ops" data-home-flow="add-expense"><div class="mock-fields"><label class="mock-field"><span>Expense description</span><input name="title" maxlength="100" placeholder="e.g. Art materials · demo" required></label><label class="mock-field"><span>Category</span><select name="category" required>${optionList(["Books and materials", "Tutor planning note", "Trip budget", "Other"])}</select></label><label class="mock-field"><span>Amount note</span><input name="amount" placeholder="Optional sample amount"></label><label class="mock-field"><span>Date</span><input name="date" type="date" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save expense note</button></div></form><div class="spec-record-list">${expenseRows || '<p class="empty-state">No demo expense notes.</p>'}</div></section></div>
      <section class="panel">${cardHeader("Family activity report")}<div class="spec-record-actions"><button class="button button-primary" type="button" data-homeops-action="download-family-report">Download family activity CSV</button></div><p class="demo-disclaimer">The fictional activity export excludes calendar and attendance records, which are managed in the separate Home School service.</p></section>`;
  } else if (route === "family-rewards") {
    const rewards = readLearningDemoState().rewards ?? { xp: 0, coins: 0, completedChallenges: [], redeemedRewards: [] };
    const rewardRows = (state.rewardRequests ?? []).filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(
      item.title,
      `${item.milestone} · ${item.rewardType} · ${item.cost} demo coins`,
      item.status,
      item.status === "Awaiting parent approval" ? `<button class="secondary-button" type="button" data-homeops-action="approve-reward" data-reward-id="${escapeHtml(item.id)}">Approve demo reward</button>` : "",
    )).join("");
    content = `<div class="sample-banner">${icon("sparkles")}<span>XP and rewards have no monetary value. Certificates and competitions are participation previews, not qualifications or public rankings.</span></div>${profileSwitcher}
      <div class="spec-stats"><article class="spec-stat-card"><strong>${rewards.xp ?? 0}</strong><small>Student demo XP</small></article><article class="spec-stat-card"><strong>${rewards.coins ?? 0}</strong><small>Demo coins · no cash value</small></article><article class="spec-stat-card"><strong>${rewards.completedChallenges?.length ?? 0}</strong><small>Sample challenges claimed</small></article></div>
      ${formPanel("Request a parent-approved reward", "request-family-reward", `
        <label class="mock-field"><span>Reward / milestone</span><input name="title" maxlength="100" placeholder="e.g. Choose a family activity" required></label>
        <label class="mock-field"><span>Related achievement</span><select name="milestone" required>${optionList(["Daily learning streak", "Weekly challenge", "Subject progress", "Most improved · sample", "Creative project", "Reading milestone"])}</select></label>
        <label class="mock-field"><span>Reward type</span><select name="rewardType" required>${optionList(["Family activity", "Demo store item", "Badge preview", "Certificate preview", "Competition entry"])}</select></label>
        <label class="mock-field"><span>Demo coin cost</span><input name="cost" type="number" min="0" max="1000" value="0" required></label>`, "Submit reward request")}
      <section class="panel">${cardHeader("Reward and competition requests")}<div class="spec-record-list">${rewardRows || '<p class="empty-state">No requests yet. Add a milestone for the active learner.</p>'}</div><div class="spec-record-actions"><a class="secondary-button" href="#challenges">Daily and weekly challenges ${icon("arrow")}</a><a class="secondary-button" href="#rewards">Student reward store ${icon("arrow")}</a><a class="secondary-button" href="#leaderboard">Private leaderboard preview ${icon("arrow")}</a></div></section>`;
  } else if (route === "development-library") {
    const developmentAreas = ["Reading", "Writing", "Communication", "Mathematics", "Science", "Technology and coding", "Creativity and arts", "Physical education", "Social skills", "Life skills", "Financial literacy", "Critical thinking"];
    const resources = state.resources.map((item) => renderHomeOperationsRecord(
      item.title,
      `${item.format} · ${item.subject} · ${item.grade} · ${item.access}`,
      item.bookmarked ? "Bookmarked · demo" : "Library preview",
      `<span class="homeops-inline-actions"><button class="secondary-button" type="button" data-homeops-action="toggle-bookmark" data-resource-id="${escapeHtml(item.id)}">${item.bookmarked ? "Remove bookmark" : "Bookmark"}</button><button class="secondary-button" type="button" data-homeops-action="preview-download" data-resource-id="${escapeHtml(item.id)}">Offline preview</button></span>`,
    )).join("");
    const activityRows = state.development.filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(
      `${item.area} · ${item.title}`,
      `${item.minutes} minutes · ${item.reflection || "No reflection added"} · ${item.date}`,
      "Portfolio activity · demo",
    )).join("");
    content = `<div class="sample-banner">${icon("book")}<span>The digital library contains fictional entries only. Bookmarks are saved to your account; offline preview buttons do not download files or contact a service.</span></div>${profileSwitcher}
      ${formPanel("Add a family library resource", "add-resource", `
        <label class="mock-field"><span>Resource title</span><input name="title" maxlength="120" placeholder="Book, worksheet, audio, or activity" required></label>
        <label class="mock-field"><span>Format</span><select name="format" required>${optionList(["Digital book", "PDF worksheet", "Video", "Audio", "Flashcards", "Educational game", "Science experiment", "Reading material"])}</select></label>
        <label class="mock-field"><span>Subject / development area</span><select name="subject" required>${optionList(developmentAreas)}</select></label>
        <label class="mock-field"><span>Grade range</span><input name="grade" placeholder="e.g. Grades 5–7" required></label>
        <label class="mock-field"><span>Parent upload · metadata only</span><input name="file" type="file" accept=".pdf,.jpg,.png,.mp3,.mp4"><small class="field-hint">The file is not uploaded; only its name is recorded.</small></label>
        <label class="mock-field"><span>Source / note</span><input name="source" placeholder="Optional demo citation or note"></label>`, "Add library item")}
      ${formPanel("Record a child-development activity", "add-development-activity", `
        <label class="mock-field"><span>Development area</span><select name="area" required>${optionList(developmentAreas)}</select></label>
        <label class="mock-field"><span>Activity</span><input name="title" maxlength="100" placeholder="e.g. Read a story aloud" required></label>
        <label class="mock-field"><span>Minutes</span><input name="minutes" type="number" min="1" max="600" value="20" required></label>
        <label class="mock-field"><span>Reflection</span><textarea name="reflection" rows="2" placeholder="What did the learner practise?"></textarea></label>`, "Add portfolio activity")}
      <section class="panel">${cardHeader("Digital library", `<span class="subtle-label">${state.resources.length} SAMPLE ITEMS</span>`)}<div class="spec-record-list">${resources}</div></section>
      <section class="panel">${cardHeader("Whole-child development portfolio", `<span class="subtle-label">${developmentAreas.length} DEVELOPMENT AREAS</span>`)}<div class="report-stat-row">${developmentAreas.map((area) => `<div><strong>${state.development.filter((item) => item.profileId === learner.id && item.area === area).length}</strong><span>${area}</span></div>`).join("")}</div><div class="spec-record-list">${activityRows || '<p class="empty-state">Log an activity to start a fictional child-development portfolio.</p>'}</div></section>`;
  } else if (route === "tutor-management") {
    const tutorOptions = state.tutors.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} · ${escapeHtml(item.subjects)}</option>`).join("");
    const tutorRows = state.tutors.map((item) => renderHomeOperationsRecord(
      `${item.name} · ${item.subjects}`,
      `${item.qualifications} · Availability: ${item.availability} · ${item.performance} · ${item.paymentNote}`,
      "Tutor profile · demo",
    )).join("");
    const tutorPerformanceRows = state.tutors.map((tutor) => {
      const allocations = state.tutorAssignments.filter((item) => item.tutorId === tutor.id);
      const graded = state.assignments.filter((item) => item.tutorId === tutor.id && item.status.startsWith("Graded"));
      const average = graded.length
        ? Math.round(graded.reduce((total, item) => total + (Number(item.score) / Number(item.maxScore)) * 100, 0) / graded.length)
        : null;
      return renderHomeOperationsRecord(
        tutor.name,
        `${allocations.length} learner allocations · ${graded.length} provisional reviews · ${average === null ? "No linked grade data" : `sample average ${average}%`}`,
        "Performance preview · not verified",
      );
    }).join("");
    const allocationRows = state.tutorAssignments.map((item) => {
      const tutor = state.tutors.find((entry) => entry.id === item.tutorId);
      const profile = state.profiles.find((entry) => entry.id === item.profileId);
      return renderHomeOperationsRecord(`${profile?.name ?? "Learner"} · ${item.subject}`, `Assigned to ${tutor?.name ?? "Tutor"} · class schedule ${item.schedule || "not set"} · availability ${tutor?.availability ?? "not set"}`, item.status);
    }).join("");
    const paymentRows = (state.tutorPayments ?? []).map((item) => renderHomeOperationsRecord(item.tutorName, `${item.period} · ${item.note}`, item.status)).join("");
    const tutorCommunicationRows = state.tutorMessages.map((item) => {
      const profile = state.profiles.find((entry) => entry.id === item.profileId);
      return renderHomeOperationsRecord(
        `${profile?.name ?? "Learner"} · ${item.subject}`,
        `${item.note} · ${item.createdAt ? new Date(item.createdAt).toLocaleString() : "No date"}`,
        item.status,
      );
    }).join("");
    content = `<div class="sample-banner">${icon("users")}<span>Tutor qualifications, availability, performance, communication, and payment details are fictional. No tutor is hired, contacted, paid, or assigned through this UI.</span></div>${profileSwitcher}
      ${formPanel("Add a tutor profile", "add-tutor", `
        <label class="mock-field"><span>Tutor name</span><input name="name" maxlength="80" placeholder="Fictional tutor name" required></label>
        <label class="mock-field"><span>Qualifications</span><input name="qualifications" placeholder="Sample qualification" required></label>
        <label class="mock-field"><span>Subjects</span><input name="subjects" placeholder="Mathematics, Science" required></label>
        <label class="mock-field"><span>Availability</span><input name="availability" placeholder="Days and times · sample" required></label>
        <label class="mock-field"><span>Performance review note</span><textarea name="performance" rows="2" placeholder="No verified performance data"></textarea></label>
        <label class="mock-field"><span>Payment note</span><input name="paymentNote" placeholder="Non-binding note only"></label>`, "Save tutor profile")}
      <section class="panel">${cardHeader("Allocate tutor to learner and subject")}<form class="mock-form" data-form="home-ops" data-home-flow="assign-tutor"><div class="mock-fields"><label class="mock-field"><span>Tutor</span><select name="tutorId" required>${tutorOptions}</select></label><label class="mock-field"><span>Learner</span><select name="profileId" required>${profileOptions}</select></label><label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology", "Life skills"])}</select></label><label class="mock-field"><span>Class schedule</span><input name="schedule" placeholder="Availability slot · sample" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save tutor allocation</button></div></form><div class="spec-record-list">${allocationRows || '<p class="empty-state">No tutor allocations.</p>'}</div></section>
      <div class="homeops-two-column"><section class="panel">${cardHeader("Tutor profiles and availability")}<div class="spec-record-list">${tutorRows}</div></section>
      <section class="panel">${cardHeader("Tutor payment note · preview")}<form class="mock-form" data-form="home-ops" data-home-flow="add-tutor-payment"><div class="mock-fields"><label class="mock-field"><span>Tutor</span><select name="tutorId" required>${tutorOptions}</select></label><label class="mock-field"><span>Period</span><input name="period" placeholder="e.g. October · demo" required></label><label class="mock-field"><span>Payment note</span><input name="note" placeholder="No actual payment" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save payment note</button></div></form><div class="spec-record-list">${paymentRows || '<p class="empty-state">No payment notes. No billing is configured.</p>'}</div></section></div>`;
    content += `<section class="panel">${cardHeader("Tutor performance report preview")}<div class="spec-record-list">${tutorPerformanceRows}</div><p class="demo-disclaimer">Only assignments explicitly linked to a tutor are counted. These sample figures are not a performance evaluation.</p></section><section class="panel">${cardHeader("Family communication previews")}<div class="spec-record-list">${tutorCommunicationRows || '<p class="empty-state">No family messages recorded. Parent previews are not sent to tutors.</p>'}</div></section>`;
  } else if (route === "ai-learning-center") {
    const previewRows = (state.aiPreviews ?? []).filter((item) => item.profileId === learner.id).map((item) => renderHomeOperationsRecord(
      `${item.mode} · ${item.topic}`,
      `${item.output} · ${item.createdAt}`,
      "Scripted preview · not AI",
    )).join("");
    content = `<div class="sample-banner">${icon("sparkles")}<span>Every response below is a fixed local template. No AI model, learner profiling, voice/image input, adaptive difficulty, or automated decision-making is connected.</span></div>${profileSwitcher}
      <section class="panel">${cardHeader("Learning assistant preview")}<form class="mock-form" data-form="home-ops" data-home-flow="run-ai-preview"><div class="mock-fields">
        <label class="mock-field"><span>Preview mode</span><select name="mode" required>${optionList(["Quiz question", "Adaptive difficulty suggestion", "Learning gap analysis", "Weekly lesson plan", "Parent progress summary", "Tutor feedback draft", "Voice input preview", "Image input preview"])}</select></label>
        <label class="mock-field"><span>Subject</span><select name="subject" required>${optionList(["Mathematics", "Reading and writing", "Science", "Technology", "Life skills"])}</select></label>
        <label class="mock-field"><span>Topic or learning need</span><textarea name="topic" rows="2" maxlength="300" placeholder="Use fictional example text only" required></textarea></label>
        <label class="mock-field"><span>Difficulty</span><select name="difficulty" required>${optionList(["Starting", "Practising", "Confident", "Not applicable"])}</select></label>
        <label class="mock-field"><span>Voice or image attachment · metadata only</span><input name="inputFile" type="file" accept="image/*,audio/*"><small class="field-hint">No media is uploaded or analyzed.</small></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Show scripted preview</button></div></form></section>
      <section class="panel">${cardHeader("Preview history")}<div class="spec-record-list">${previewRows || '<p class="empty-state">Run a sample preview to see it here.</p>'}</div><p class="demo-disclaimer">Generated text is not instructional advice. A parent or teacher should review any real learning plan.</p></section>`;
  } else if (route === "school-admin-settings") {
    const settings = state.adminSettings ?? {};
    const publicSite = publicSiteAdminState;
    const requestedEditorRoute = publicSite.editorRoute ?? "public-about";
    const editorRoute = ["public-programs", "public-curriculum"].includes(requestedEditorRoute)
      ? "public-about"
      : requestedEditorRoute;
    const editorPage = publicPageData[editorRoute] ?? publicPageData["public-about"];
    const editorContent = publicSite.pages[editorRoute] ?? {};
    const editorCards = Array.isArray(editorContent.cards)
      ? editorContent.cards
      : editorPage.cards;
    const editorCardText = editorCards.map(([cardTitle, detail, note = "Explore the demo"]) => `${cardTitle} | ${detail} | ${note}`).join("\n");
    const inquiryRows = publicSite.inquiries.map((item) => renderHomeOperationsRecord(
      `${item.topic} · ${item.name}`,
      `${item.email} · ${item.message} · email forwarding: ${item.emailDelivery || "not recorded"} · ${new Date(item.createdAt).toLocaleString()}`,
      item.status,
      `<div class="spec-record-actions">${item.status === "new" ? `<button class="secondary-button" type="button" data-action="public-inquiry-reviewed" data-inquiry-id="${escapeHtml(item.id)}">Mark reviewed</button>` : ""}${item.status !== "archived" ? `<button class="secondary-button" type="button" data-action="public-inquiry-archive" data-inquiry-id="${escapeHtml(item.id)}">Archive</button>` : ""}</div>`,
    )).join("");
    const roleRows = (state.roleEntries ?? []).map((item) => renderHomeOperationsRecord(
      `${item.name} · ${item.role}`,
      `${item.scope} · ${item.status}`,
      "Access preview · not authorization",
    )).join("");
    const auditRows = (state.audit ?? []).slice(0, 8).map((item) => renderHomeOperationsRecord(
      item.action,
      `${item.actor} · ${item.savedAt} · ${item.summary}`,
      "Local demo audit",
    )).join("");
    const recoveryRows = (state.recoveryEvents ?? []).slice(-5).reverse().map((item) => renderHomeOperationsRecord(
      item.filename,
      `${item.size} bytes · ${item.date}`,
      item.status,
    )).join("");
    const publicSiteStatus = publicSite.loading
      ? '<p class="report-copy" role="status">Loading published pages and inquiries…</p>'
      : publicSite.error
        ? `<p class="form-feedback" role="alert">Public site data could not be loaded: ${escapeHtml(publicSite.error)}</p><button class="secondary-button" type="button" data-action="reload-public-site-admin">Retry</button>`
        : "";
    const inquiryList = publicSite.loading
      ? '<p class="empty-state">Loading inquiries…</p>'
      : inquiryRows || '<p class="empty-state">No inquiries have been received.</p>';
    content = `<div class="sample-banner">${icon("shield")}<span>Public page content and contact inquiries are managed in PostgreSQL. Other homeschool administration previews on this screen remain separate workflows.</span></div>
      <div class="homeops-two-column"><section class="panel">${cardHeader("Academic session and curriculum settings")}<form class="mock-form" data-form="home-ops" data-home-flow="save-admin-settings"><div class="mock-fields">
        <label class="mock-field"><span>Organization name</span><input name="organization" value="${escapeHtml(settings.organization ?? "Demo homeschool")}" maxlength="100" required></label>
        <label class="mock-field"><span>Academic year</span><input name="academicYear" value="${escapeHtml(settings.academicYear ?? new Date().getFullYear() + "–" + (new Date().getFullYear() + 1))}" maxlength="20" required></label>
        <label class="mock-field"><span>Curriculum framework</span><select name="curriculum" required>${optionList(["Custom homeschool plan", "National curriculum · sample", "International curriculum · sample", "Unmapped / draft"])}</select></label>
        <label class="mock-field"><span>Term structure</span><select name="termStructure" required>${optionList(["Two semesters", "Three terms", "Four quarters", "Flexible year"])}</select></label>
        <label class="mock-field"><span>Content approval</span><select name="approval" required>${optionList(["Parent review required", "Tutor review required", "Draft · no approval"])}</select></label>
        <label class="mock-field"><span>Data retention note</span><select name="retention" required>${optionList(["Session only", "Demo: clear at session end", "No retention policy · preview"])}</select></label>
        <label class="mock-check"><input name="privacyReviewed" type="checkbox" ${settings.privacyReviewed ? "checked" : ""}><span>Privacy notice preview reviewed</span></label>
        <label class="mock-check"><input name="securityReviewed" type="checkbox" ${settings.securityReviewed ? "checked" : ""}><span>Security checklist preview reviewed</span></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save admin preview</button></div></form></section>
      <section class="panel">${cardHeader("Role and access-control preview")}<p class="demo-disclaimer">Role entries are labels for the prototype only; they grant no access permissions.</p><form class="mock-form" data-form="home-ops" data-home-flow="add-role-entry"><div class="mock-fields"><label class="mock-field"><span>Name</span><input name="name" maxlength="80" placeholder="Fictional user" required></label><label class="mock-field"><span>Role</span><select name="role" required>${optionList(["Student", "Parent", "Teacher", "Tutor", "Admin"])}</select></label><label class="mock-field"><span>Scope</span><input name="scope" placeholder="e.g. Child profile · demo" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Add role preview</button></div></form><div class="spec-record-list">${roleRows || '<p class="empty-state">No role previews configured.</p>'}</div></section></div>
      <div class="homeops-two-column"><section class="panel">${cardHeader("Backup and recovery preview")}<p class="report-copy">Export downloads this browser demo's known fictional records. You can restore a versioned backup created by this prototype; imported files are validated before they replace local session data.</p><div class="spec-record-actions"><button class="button button-primary" type="button" data-homeops-action="download-demo-backup">Download demo backup JSON</button></div><form class="mock-form" data-form="home-ops" data-home-flow="record-recovery-request"><div class="mock-fields"><label class="mock-field"><span>EduPilot demo backup JSON</span><input name="recoveryFile" type="file" accept=".json,application/json" required><small class="field-hint">Only a valid versioned EduPilot demo backup is restored. The file stays in this browser.</small></label><label class="mock-check"><input name="confirmReplace" type="checkbox" required><span>I understand this replaces the current local demo records.</span></label><label class="mock-field"><span>Recovery note</span><input name="recoveryNote" maxlength="200" placeholder="Optional demo note"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Validate and restore local demo</button></div></form><div class="spec-record-list">${recoveryRows || '<p class="empty-state">No recovery requests recorded.</p>'}</div></section>
      <section class="panel">${cardHeader("Privacy, security, and audit preview")}<div class="report-stat-row"><div><strong>${settings.privacyReviewed ? "Reviewed" : "Pending"}</strong><span>Privacy notice preview</span></div><div><strong>${settings.securityReviewed ? "Reviewed" : "Pending"}</strong><span>Security checklist preview</span></div><div><strong>Session only</strong><span>Data handling</span></div></div><div class="spec-record-list">${auditRows || '<p class="empty-state">Admin actions will appear in the local preview audit.</p>'}</div><p class="demo-disclaimer">Production-grade access control, consent records, encryption, retention, audit exports, and disaster recovery remain outside this UI prototype.</p></section></div>
      <section class="panel">${cardHeader("Public website content editor", '<span class="subtle-label">PUBLISHED CONTENT</span>')}${publicSiteStatus}<form class="mock-form" data-form="public-content-editor"><div class="mock-fields">
        <label class="mock-field"><span>Page</span><select name="page">${publicPageLinks.filter(([, target]) => editablePublicPageRoutes.includes(target)).map(([label, target]) => `<option value="${target}" ${target === editorRoute ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select></label>
        <label class="mock-field"><span>Headline</span><input name="title" maxlength="120" value="${escapeHtml(editorContent.title ?? editorPage.title)}" required></label>
        <label class="mock-field"><span>Introduction</span><textarea name="intro" rows="3" maxlength="400" required>${escapeHtml(editorContent.intro ?? editorPage.intro)}</textarea></label>
        <label class="mock-field"><span>Feature cards · one per line: title | description | label</span><textarea name="cards" rows="5" maxlength="2400">${escapeHtml(editorCardText)}</textarea></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Publish page copy</button><button class="secondary-button" type="button" data-action="reset-public-content" data-page="${escapeHtml(editorRoute)}">Restore defaults</button></div></form><p class="report-copy">Changes are published immediately and appear on the public page.</p></section>
      <section class="panel">${cardHeader(`Public inquiry inbox · ${publicSite.inquiries.length}`)}<p class="report-copy">New contact submissions are available here for review.</p><div class="spec-record-list">${inquiryList}</div></section>`;
  }
  const isPublicSiteAdmin = route === "school-admin-settings";
  return content ? {
    title,
    subtitle: isPublicSiteAdmin ? "PUBLIC WEBSITE MANAGEMENT · DATABASE-BACKED" : subtitle,
    content: isPublicSiteAdmin
      ? content
      : `<div class="sample-banner">${icon("shield")}<span>Session-only homeschool UI preview · fictional records · no production services connected.</span></div>${content}`,
  } : null;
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

const learningServiceRoutes = new Set([
  "dashboard", "courses", "course-detail", "learner-catalog", "lesson",
  "diagnostic", "diagnostic-question", "practice", "assessments",
  "assessment-attempt", "results", "progress", "parent-report",
  "marking-queue", "academic-studio", "source-viewer", "study-plan",
  "exam-readiness", "result-review",
]);

const learningContextKeys = {
  course: "edupilotLearningCourseId",
  lesson: "edupilotLearningLessonId",
  assessment: "edupilotLearningAssessmentId",
  attempt: "edupilotLearningAttemptId",
  authorCourse: "edupilotLearningAuthorCourseId",
};

function learningParagraphs(text) {
  return String(text || "").split(/\n\s*\n/).map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("");
}

function learningCourseCard(course, enrolledView = false) {
  const percent = course.lesson_count
    ? Math.round((Number(course.completed_lessons) / Number(course.lesson_count)) * 100)
    : 0;
  const status = course.enrollment_status === "active" ? "Enrolled" : "Open · free resource";
  return `<article class="panel learning-course-card">
    <div class="panel-heading"><span class="tag tag-blue">${escapeHtml(course.subject)} · ${escapeHtml(course.grade)}</span><span class="status-chip ${course.enrollment_status === "active" ? "status-complete" : "status-progress"}">${status}</span></div>
    <h2>${escapeHtml(course.title)}</h2><p>${escapeHtml(course.description)}</p>
    <p class="demo-disclaimer">${escapeHtml(course.curriculum)} · ${escapeHtml(course.content_origin)} · Board alignment: ${escapeHtml(course.alignment_status)}. Not official or approved curriculum.</p>
    <div class="course-card-progress"><div><span>${Number(course.completed_lessons)} of ${Number(course.lesson_count)} lessons completed</span><strong>${percent}%</strong></div><div class="progress-track"><i style="width:${percent}%"></i></div></div>
    <div class="spec-record-actions"><button class="button button-primary" type="button" data-action="open-learning-course" data-course-id="${escapeHtml(course.id)}">Open course ${icon("arrow")}</button>
    ${!enrolledView && course.enrollment_status !== "active" ? `<button class="secondary-button" type="button" data-action="enroll-learning-course" data-course-id="${escapeHtml(course.id)}">Enroll · free original resource</button>` : ""}</div>
  </article>`;
}

function renderLearningStudyPlan(data) {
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
    const dateLabel = Number.isNaN(date.getTime()) ? item.planned_for : date.toLocaleDateString();
    const linkedLesson = item.lesson_title ? ` · ${item.course_title} · ${item.lesson_title}`
      : item.course_title ? ` · ${item.course_title}` : "";
    return `<article class="spec-record"><span class="spec-record-mark">${icon(item.status === "completed" ? "check" : "calendar")}</span><span class="spec-record-copy"><strong>${escapeHtml(dateLabel)} · ${escapeHtml(item.title)}</strong><small>${Number(item.planned_minutes)} minutes${escapeHtml(linkedLesson)}</small></span><span class="status-chip ${item.status === "completed" ? "status-complete" : "status-progress"}">${item.status === "completed" ? "Complete" : "Planned"}</span><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="set-learning-plan-status" data-plan-id="${escapeHtml(item.id)}" data-plan-status="${item.status === "completed" ? "planned" : "completed"}">${item.status === "completed" ? "Reopen" : "Mark complete"}</button><button class="secondary-button" type="button" data-action="delete-learning-plan-item" data-plan-id="${escapeHtml(item.id)}">Remove</button></div></article>`;
  }).join("");
  return `<div class="sample-banner">${icon("calendar")}<span>Your plan is saved to your learner account. Completing an activity records your own update; it does not verify mastery or mark a course lesson complete.</span></div>
    <div class="spec-stats"><article class="spec-stat-card"><strong>${items.length}</strong><small>Planned activities</small></article><article class="spec-stat-card"><strong>${completed}</strong><small>Marked complete</small></article><article class="spec-stat-card"><strong>${minutes}</strong><small>Planned minutes</small></article></div>
    <section class="panel">${cardHeader("Add a study activity")}<form class="mock-form" data-form="learning-study-plan"><div class="mock-fields">
      <label class="mock-field"><span>Activity</span><input name="title" maxlength="180" placeholder="What will you work on?" required></label>
      <label class="mock-field"><span>Plan for</span><input name="plannedFor" type="date" value="${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)}" required></label>
      <label class="mock-field"><span>Minutes</span><input name="plannedMinutes" type="number" min="5" max="240" value="20" required></label>
      <label class="mock-field"><span>Link to an enrolled lesson · optional</span><select name="lessonId"><option value="">Independent study</option>${lessonOptions}</select></label>
    </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save to my plan ${icon("arrow")}</button></div></form></section>
    <section class="panel">${cardHeader("Your saved study plan")}<div class="spec-record-list">${rows || '<p class="empty-state">No activities planned yet. Add one above.</p>'}</div></section>
    <div class="spec-record-actions"><a class="secondary-button" href="#exam-readiness">Review available assessments ${icon("arrow")}</a><a class="secondary-button" href="#progress">View learning progress ${icon("arrow")}</a></div>`;
}

function renderLearningReadiness(data) {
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
    return `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(assessment.course.subject)} · ${escapeHtml(assessment.course.grade)}</span><h2>${escapeHtml(assessment.title)}</h2></div><span class="status-chip ${latest?.status === "teacher_reviewed" ? "status-complete" : "status-progress"}">${latest ? escapeHtml(latest.status.replaceAll("_", " ")) : "Not attempted"}</span></div>
      <p>${escapeHtml(assessment.course.title)}${assessment.lessonTitle ? ` · ${escapeHtml(assessment.lessonTitle)}` : ""} · ${Number(assessment.questionCount)} questions</p>
      <div class="spec-record-list"><div class="spec-record"><span class="spec-record-copy"><strong>Recorded scope</strong><small>${objectives.length ? objectives.map(escapeHtml).join(" · ") : "No learning objectives are recorded for these questions."}</small></span></div>
      ${latest ? `<div class="spec-record"><span class="spec-record-copy"><strong>Most recent attempt</strong><small>${Number(assessment.attemptCount)} attempt(s) · ${latest.status === "teacher_reviewed" ? `reviewed score ${Number(latest.finalScore)}%` : `provisional automatic score ${Number(latest.autoScore)}%`} · ${new Date(latest.submittedAt).toLocaleString()}</small></span></div>` : '<div class="spec-record"><span class="spec-record-copy"><strong>Attempts</strong><small>No attempt has been submitted.</small></span></div>'}</div>
      <form class="mock-form" data-form="learning-readiness" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}"><fieldset class="mock-fields"><legend>Before you begin</legend>
        <label class="mock-check"><input type="checkbox" name="scopeReviewed" required><span>I have reviewed the recorded scope above.</span></label>
        <label class="mock-check"><input type="checkbox" name="rulesUnderstood" required><span>I understand that ${escapeHtml(scheduleRule)}, ${escapeHtml(timerRule)}, and ${escapeHtml(attemptRule)}.</span></label>
        <label class="mock-check"><input type="checkbox" name="provisionalUnderstood" required><span>I understand that ${escapeHtml(reviewRule)}.</span></label>
      </fieldset><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Begin this assessment ${icon("arrow")}</button></div></form></article>`;
  }).join("");
  return `<div class="sample-banner">${icon("help")}<span>Only published assessments for courses you are enrolled in are listed. Readiness details come from the assessment record; individual accommodations are not configured here.</span></div>
    <section class="learning-review-list">${items || '<section class="panel"><h2>No published assessments available</h2><p>Enroll in a course with a published assessment to prepare here.</p><a class="button button-primary" href="#courses">Browse courses</a></section>'}</section>`;
}

function renderLearningResultReview(data) {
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
      ? `<p class="field-hint">${attempt.status === "pending_review" ? "This provisional result is already in the educator review queue; no recheck request is needed yet." : "A recheck can be requested after an educator has reviewed the result."}</p>`
      : requestPending
        ? '<p class="field-hint">A recheck request is already with the assigned educator.</p>'
        : reviewers.length
          ? `<form class="mock-form" data-form="learning-result-review" data-attempt-id="${escapeHtml(attempt.id)}"><div class="mock-fields">
              <label class="mock-field"><span>Assigned educator</span><select name="reviewerId" required>${reviewers.map((reviewer) => `<option value="${escapeHtml(reviewer.id)}">${escapeHtml(reviewer.name)}</option>`).join("")}</select></label>
              <label class="mock-field"><span>Reason</span><select name="reason" required><option value="score_or_answer">I think an answer or score may be incorrect</option><option value="question_unclear">A question was unclear</option><option value="feedback_explanation">I would like the feedback explained</option><option value="other">Other</option></select></label>
              <label class="mock-field"><span>Details for the educator</span><textarea name="details" rows="3" maxlength="1000" required placeholder="Describe the question or result you would like rechecked."></textarea></label>
            </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Send recheck request ${icon("arrow")}</button></div></form>`
          : '<p class="field-hint">No educator is assigned to this course yet. Contact the academy administrator to assign a reviewer.</p>';
    return `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(attempt.course.subject)} · ${escapeHtml(attempt.assessment.kind)}</span><h2>${escapeHtml(attempt.assessment.title)}</h2></div><span class="status-chip ${eligible ? "status-complete" : "status-progress"}">${escapeHtml(attempt.status.replaceAll("_", " "))}</span></div>
      <p>${escapeHtml(attempt.course.title)}${attempt.learnerName ? ` · ${escapeHtml(attempt.learnerName)}` : ""} · submitted ${new Date(attempt.submittedAt).toLocaleString()}</p>
      <p>${eligible ? `Teacher-reviewed score: ${Number(attempt.finalScore)}%` : `Provisional automatic score: ${Number(attempt.autoScore)}%`}</p>
      ${latest ? `<section class="panel">${cardHeader("Recheck history")}<p>${escapeHtml(latest.reason.replaceAll("_", " "))} · ${escapeHtml(latest.details)}</p>${requestStatus}</section>` : ""}
      ${form}</article>`;
  }).join("");
  return `<div class="sample-banner">${icon("help")}<span>Requests are sent to educators assigned to the course and appear in their review queue. Only a teacher-reviewed, non-diagnostic result can be rechecked. An educator may confirm the score, update it, or decline with an explanation.</span></div>
    <section class="learning-review-list">${items || '<section class="panel"><h2>No results available for review</h2><p>Submit an assessment and wait for an educator review before requesting a recheck.</p><a class="button button-primary" href="#assessments">Open assessments</a></section>'}</section>`;
}

function learningServiceError(message) {
  return `<section class="panel"><div class="sample-banner">${icon("help")}<span>${escapeHtml(message)}</span></div><a class="secondary-button" href="#courses">Return to course catalog</a></section>`;
}

async function renderLearningService(route) {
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
  const subtitle = "ACCOUNT-PERSISTED LEARNING SERVICE · ORIGINAL CONTENT · NOT OFFICIAL CURRICULUM";
  const initialRoute = window.location.hash.slice(1) || "dashboard";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading learning records…</p></section>', titles[route], subtitle);
  try {
    let content = "";
    if (route === "source-viewer") {
      const courseId = sessionStorage.getItem(learningContextKeys.course);
      const lessonId = sessionStorage.getItem(learningContextKeys.lesson);
      if (!courseId || !lessonId) throw new Error("Open a published course lesson first to view its source evidence.");
      const data = await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}`);
      const lesson = data.lessons.find((item) => item.id === lessonId);
      if (!lesson || !lesson.content) throw new Error("This lesson is unavailable. Enroll in its course or select another lesson.");
      const sourceLink = lesson.source_url
        ? `<a class="secondary-button" href="${escapeHtml(lesson.source_url)}" target="_blank" rel="noopener noreferrer">Open author-provided source ${icon("arrow")}</a>`
        : "";
      const metadata = [
        ["Course", data.course.title],
        ["Lesson", lesson.title],
        ["Content origin", data.course.content_origin],
        ["Curriculum alignment", data.course.alignment_status],
        ["Source", lesson.source_label],
        ["Edition", lesson.source_edition],
        ["Page or section", lesson.source_page],
        ["Rights / license reference", lesson.license_reference],
        ["Provenance note", lesson.provenance_note],
      ].map(([label, value]) => `<div class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(label)}</strong><small>${value ? escapeHtml(value) : "Not recorded by the author"}</small></span></div>`).join("");
      content = `<div class="sample-banner">${icon("help")}<span>Source details are author-entered metadata, not independent proof of a license or official curriculum alignment. Missing details are shown as missing, not inferred.</span></div>
        <section class="panel">${cardHeader("Lesson and source provenance")}<div class="spec-record-list">${metadata}</div>${sourceLink}</section>
        <section class="panel">${cardHeader("Lesson content being referenced")}<div class="lesson-service-content">${learningParagraphs(lesson.content)}</div></section>
        <div class="spec-record-actions"><a class="secondary-button" href="#lesson">Return to lesson</a><a class="secondary-button" href="#course-detail">Course details</a></div>`;
    } else if (route === "study-plan") {
      if (sessionStorage.getItem("edupilotRole") !== "student") {
        content = '<section class="panel"><h2>Student sign-in required</h2><p>Study plan entries belong to an individual learner account.</p><a class="button button-primary" href="#student-login">Student sign in</a></section>';
      } else {
        const data = await edupilotApi.request("/api/learning/study-plan");
        content = renderLearningStudyPlan(data);
      }
    } else if (route === "exam-readiness") {
      if (sessionStorage.getItem("edupilotRole") !== "student") {
        content = '<section class="panel"><h2>Student sign-in required</h2><p>Assessment readiness is available to enrolled learners.</p><a class="button button-primary" href="#student-login">Student sign in</a></section>';
      } else {
        const data = await edupilotApi.request("/api/learning/readiness");
        content = renderLearningReadiness(data);
      }
    } else if (route === "result-review") {
      if (!["student", "parent"].includes(sessionStorage.getItem("edupilotRole"))) {
        content = '<section class="panel"><h2>Student or linked parent sign-in required</h2><p>Assessment recheck requests are available to the learner or an actively linked parent.</p><a class="button button-primary" href="#login">Sign in</a></section>';
      } else {
        const data = await edupilotApi.request("/api/learning/result-review");
        content = renderLearningResultReview(data);
      }
    } else if (route === "courses" || route === "learner-catalog") {
      const data = await edupilotApi.request("/api/learning/courses");
      const courses = route === "learner-catalog"
        ? data.courses.filter((course) => course.enrollment_status === "active")
        : data.courses.filter((course) => course.status === "published");
      content = `<div class="sample-banner">${icon("help")}<span>Course content is original and stored by this service. “Sindh Board · Grade 9” is an intended audience label only; alignment and official approval have not been verified.</span></div>
        <section class="learning-course-grid">${courses.length ? courses.map((course) => learningCourseCard(course, route === "learner-catalog")).join("") : '<section class="panel"><h2>No courses available yet</h2><p>Published learning resources will appear here.</p></section>'}</section>`;
    } else if (route === "dashboard") {
      const [courseData, reportData] = await Promise.all([
        edupilotApi.request("/api/learning/courses"),
        edupilotApi.request("/api/learning/report"),
      ]);
      const courses = courseData.courses.filter((course) => course.enrollment_status === "active");
      const totals = reportData.report.totals;
      content = `<section class="sample-banner">${icon("help")}<span>Only published service content and your account’s recorded activity appear here. Auto-checked results remain provisional until teacher review.</span></section>
        <div class="stat-grid"><article class="stat-card"><strong class="stat-value">${totals.enrolledCourses}</strong><span class="stat-label">Enrolled courses</span></article><article class="stat-card"><strong class="stat-value">${totals.completedLessons}</strong><span class="stat-label">Lessons completed</span></article><article class="stat-card"><strong class="stat-value">${totals.pendingReviews}</strong><span class="stat-label">Results awaiting review</span></article><article class="stat-card"><strong class="stat-value">${totals.teacherReviewedAttempts}</strong><span class="stat-label">Teacher-reviewed results</span></article></div>
        <section class="learning-course-grid">${courses.length ? courses.map((course) => learningCourseCard(course, true)).join("") : '<section class="panel"><h2>Start with a course</h2><p>Enroll in an available original resource to unlock its lessons and checks.</p><a class="button button-primary" href="#courses">Browse courses</a></section>'}</section>
        <div class="spec-record-actions"><a class="secondary-button" href="#diagnostic">Take a starting check</a><a class="secondary-button" href="#progress">Open learning report</a></div>`;
    } else if (route === "course-detail" || route === "lesson" || route === "diagnostic" || route === "diagnostic-question" || route === "practice" || route === "assessments") {
      let courseId = sessionStorage.getItem(learningContextKeys.course);
      if (!courseId) {
        const courses = await edupilotApi.request("/api/learning/courses");
        courseId = courses.courses.find((course) => course.status === "published")?.id;
        if (courseId) sessionStorage.setItem(learningContextKeys.course, courseId);
      }
      if (!courseId) throw new Error("No published learning course is available.");
      const courseData = await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}`);
      const course = courseData.course;
      const currentRole = sessionStorage.getItem("edupilotRole");
      const enrolled = Boolean(course.enrolled);
      if (route === "course-detail") {
        content = `<div class="sample-banner">${icon("help")}<span>${escapeHtml(course.content_origin)}. Curriculum mapping status: ${escapeHtml(course.alignment_status)}; no official approval is claimed.</span></div>
          <section class="panel"><span class="tag tag-blue">${escapeHtml(course.subject)} · ${escapeHtml(course.grade)}</span><h2>${escapeHtml(course.title)}</h2><p>${escapeHtml(course.description)}</p><p><strong>${escapeHtml(course.curriculum)}</strong></p>
          ${!enrolled && currentRole === "student" ? `<button class="button button-primary" type="button" data-action="enroll-learning-course" data-course-id="${escapeHtml(course.id)}">Enroll in this free course</button>` : ""}
          ${!enrolled && currentRole === "student" ? '<p class="demo-disclaimer">Enroll to unlock the original lessons, exercises, and saved progress.</p>' : ""}
          </section><section class="panel">${cardHeader("Lessons")}${courseData.lessons.length ? courseData.lessons.map((lesson) => `<article class="spec-record"><span class="spec-record-copy"><strong>${lesson.sequence_number}. ${escapeHtml(lesson.title)}</strong><small>${escapeHtml(lesson.summary)} · ${lesson.estimated_minutes} min</small></span><span class="status-chip ${lesson.progress_status === "completed" ? "status-complete" : "status-progress"}">${escapeHtml(lesson.progress_status)}</span>${enrolled || course.staff_access ? `<button class="secondary-button" type="button" data-action="open-learning-lesson" data-lesson-id="${escapeHtml(lesson.id)}">Open lesson</button>` : ""}</article>`).join("") : '<p>No published lessons are available.</p>'}</section>
          <section class="panel">${cardHeader("Checks and practice")}${courseData.assessments.filter((assessment) => assessment.status === "published").map((assessment) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(assessment.title)}</strong><small>${escapeHtml(assessment.kind)} · ${assessment.kind === "diagnostic" ? "starting point, not a grade" : "auto-check is provisional until teacher review"}</small></span>${enrolled ? `<button class="secondary-button" type="button" data-action="start-learning-assessment" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}">Start</button>` : ""}</article>`).join("")}</section>`;
      } else if (route === "lesson") {
        const lessonId = sessionStorage.getItem(learningContextKeys.lesson);
        const lesson = courseData.lessons.find((item) => item.id === lessonId);
        if (!lesson || !lesson.content) throw new Error("Enroll in the course before opening its lesson.");
        content = `<section class="panel lesson-service-content"><span class="tag tag-blue">${escapeHtml(course.title)} · Lesson ${lesson.sequence_number}</span><h2>${escapeHtml(lesson.title)}</h2><p>${escapeHtml(lesson.summary)}</p>${learningParagraphs(lesson.content)}
          ${lesson.objectives?.length ? `<h3>Learning objectives</h3><ul>${lesson.objectives.map((objective) => `<li>${escapeHtml(objective)}</li>`).join("")}</ul>` : ""}
          <p class="demo-disclaimer">This is original instructional material. It is not represented as an approved Sindh Board textbook or syllabus.</p>
          <button class="button button-primary" type="button" data-action="complete-learning-lesson" data-course-id="${escapeHtml(course.id)}" data-lesson-id="${escapeHtml(lesson.id)}" ${lesson.progress_status === "completed" ? "disabled" : ""}>${lesson.progress_status === "completed" ? "Lesson completed" : "Mark lesson complete"}</button></section>
          <div class="spec-record-actions"><a class="secondary-button" href="#source-viewer">View source evidence</a><a class="secondary-button" href="#course-detail">Back to course</a><a class="secondary-button" href="#practice">Open practice</a></div>`;
      } else if (route === "diagnostic" || route === "assessments" || route === "practice") {
        const assessments = courseData.assessments.filter((assessment) =>
          assessment.status === "published" &&
          (route === "diagnostic" ? assessment.kind === "diagnostic"
            : route === "practice" ? assessment.kind === "practice"
              : assessment.kind !== "diagnostic"),
        );
        content = `<section class="panel"><h2>${route === "diagnostic" ? "Starting checks" : route === "practice" ? "Guided practice" : "Course assessments"}</h2><p>All attempts are saved to your learner account. Objective scores are provisional until a teacher reviews them. A starting check is not a grade.</p>
          ${assessments.length ? assessments.map((assessment) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(assessment.title)}</strong><small>${escapeHtml(assessment.kind)} · original questions</small></span><button class="button button-primary" type="button" data-action="start-learning-assessment" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}">Start ${assessment.kind === "diagnostic" ? "starting check" : "practice"}</button></article>`).join("") : '<p>No matching assessments are published for this course.</p>'}
          </section>`;
      } else {
        const assessmentId = sessionStorage.getItem(learningContextKeys.assessment);
        const assessmentData = assessmentId
          ? await edupilotApi.request(`/api/learning/assessments/${encodeURIComponent(assessmentId)}`)
          : null;
        if (!assessmentData) throw new Error("Choose an assessment from the course page first.");
        const assessment = assessmentData.assessment;
        const formRoute = assessment.kind === "diagnostic" ? "diagnostic-question" : "assessment-attempt";
        if (route !== formRoute && route !== "diagnostic-question" && route !== "assessment-attempt") {
          window.location.hash = formRoute;
          return;
        }
        content = `<section class="panel"><span class="tag tag-blue">${escapeHtml(course.title)}</span><h2>${escapeHtml(assessment.title)}</h2><p>${assessment.kind === "diagnostic" ? "A starting-point check; it is not graded." : "Answers are auto-checked, then held as provisional until a teacher or tutor reviews the result."}</p>
          <form class="mock-form" data-form="learning-assessment-attempt" data-assessment-id="${escapeHtml(assessment.id)}" data-assessment-kind="${escapeHtml(assessment.kind)}">
          ${assessment.questions.map((question, index) => `<fieldset class="learning-question"><legend>${index + 1}. ${escapeHtml(question.prompt)}</legend>${question.choices.map((choice, choiceIndex) => `<label class="home-consent"><input type="radio" name="answer-${escapeHtml(question.id)}" value="${choiceIndex}" required><span>${String.fromCharCode(65 + choiceIndex)}. ${escapeHtml(choice)}</span></label>`).join("")}</fieldset>`).join("")}
          <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Submit answers ${icon("arrow")}</button></div></form></section>`;
      }
    } else if (route === "progress" || route === "results" || route === "parent-report") {
      const role = sessionStorage.getItem("edupilotRole");
      if (route === "parent-report" && role === "parent") {
        content = `<section class="panel"><h2>Schoolwork report cards</h2><p>Reviewed assignment and exam marks are available for actively linked, approved learners. The detailed course-progress report remains learner-only.</p><a class="button button-primary" href="#exams-reports">Open schoolwork report cards ${icon("arrow")}</a></section>`;
      } else if (route === "results") {
        const attemptId = sessionStorage.getItem(learningContextKeys.attempt);
        if (!attemptId) throw new Error("No submitted learning result is selected.");
        const data = await edupilotApi.request(`/api/learning/attempts/${encodeURIComponent(attemptId)}`);
        const attempt = data.attempt;
        const isDiagnostic = attempt.assessment.kind === "diagnostic";
        const reviewed = attempt.status === "teacher_reviewed";
        content = `<section class="result-banner panel"><div class="result-icon">${icon(reviewed ? "check" : "clock")}</div><div><span class="tag tag-blue">${isDiagnostic ? "STARTING CHECK" : reviewed ? "TEACHER-REVIEWED RESULT" : "PROVISIONAL RESULT"}</span><h2>${escapeHtml(attempt.assessment.title)}</h2><p>${isDiagnostic ? "This is a diagnostic snapshot, not a grade." : reviewed ? "A teacher or tutor has reviewed this assessment result." : "The automatic check is provisional and is not a verified grade."}</p></div></section>
          <section class="panel result-summary"><div class="result-score"><span>${isDiagnostic ? "NOT GRADED" : reviewed ? "REVIEWED SCORE" : "PROVISIONAL SCORE"}</span><strong>${isDiagnostic ? "—" : `${reviewed ? attempt.finalScore : attempt.autoScore}<small> / 100</small>`}</strong><span class="status-chip ${reviewed ? "status-complete" : "status-progress"}">${isDiagnostic ? "Recorded · not graded" : escapeHtml(attempt.status.replaceAll("_", " "))}</span></div><div class="result-details"><strong>${escapeHtml(attempt.course.title)} · ${escapeHtml(attempt.course.subject)}</strong>${attempt.feedback ? `<p>${escapeHtml(attempt.feedback)}</p>` : ""}<small>Submitted ${new Date(attempt.submittedAt).toLocaleString()}</small></div></section>
          <section class="panel">${cardHeader("Answer review")}${attempt.questions.map((question, index) => `<article class="spec-record"><span class="spec-record-copy"><strong>${index + 1}. ${escapeHtml(question.prompt)}</strong><small>Your answer: ${escapeHtml(question.choices[question.selectedIndex] ?? "No answer")} · ${question.selectedIndex === question.correctIndex ? "Correct" : `Suggested answer: ${escapeHtml(question.choices[question.correctIndex])}`}</small><small>${escapeHtml(question.explanation)}</small></span></article>`).join("")}</section>
          <div class="spec-record-actions"><a class="secondary-button" href="#progress">Open learning report</a>${reviewed && !isDiagnostic ? '<a class="secondary-button" href="#result-review">Request a result recheck</a>' : ""}<a class="secondary-button" href="#course-detail">Return to course</a></div>`;
      } else {
        const data = await edupilotApi.request("/api/learning/report");
        const report = data.report;
        content = `<div class="sample-banner">${icon("help")}<span>Report generated from your account’s recorded learning activity. Only teacher-reviewed assessment outcomes are verified evidence; diagnostic checks and lesson completion do not establish mastery.</span></div>
          <div class="stat-grid"><article class="stat-card"><strong class="stat-value">${report.totals.enrolledCourses}</strong><span class="stat-label">Enrolled courses</span></article><article class="stat-card"><strong class="stat-value">${report.totals.completedLessons}</strong><span class="stat-label">Completed lessons</span></article><article class="stat-card"><strong class="stat-value">${report.totals.pendingReviews}</strong><span class="stat-label">Awaiting teacher review</span></article><article class="stat-card"><strong class="stat-value">${report.totals.teacherReviewedAttempts}</strong><span class="stat-label">Reviewed attempts</span></article></div>
          <section class="panel">${cardHeader("Course progress")}${report.courses.length ? report.courses.map((course) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml(course.subject)} · ${escapeHtml(course.curriculum)} · ${course.completed_lessons} of ${course.lesson_count} lessons completed · Alignment ${escapeHtml(course.alignment_status)}</small></span><a class="secondary-button" href="#course-detail" data-action="open-learning-course" data-course-id="${escapeHtml(course.id)}">Open course</a></article>`).join("") : "<p>Not enrolled in a course yet.</p>"}</section>
          <section class="panel">${cardHeader("Teacher-reviewed objective evidence", '<span class="subtle-label">EVIDENCE, NOT A CERTIFIED MASTERY DECISION</span>')}${report.objectiveEvidence.length ? report.objectiveEvidence.map((item) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(item.objective)}</strong><small>${escapeHtml(item.course_title)} · latest reviewed check ${item.latest_score}% · average ${item.average_score}% across ${item.reviewed_attempts} reviewed attempt(s)</small></span><span class="status-chip status-complete">Teacher reviewed</span></article>`).join("") : "<p>No teacher-reviewed objective evidence yet.</p>"}</section>
          <section class="panel">${cardHeader("Assessment attempts")}${report.attempts.length ? report.attempts.map((attempt) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(attempt.assessment_title)}</strong><small>${escapeHtml(attempt.course_title)} · ${escapeHtml(attempt.kind)} · ${attempt.kind === "diagnostic" ? "not graded" : attempt.status === "teacher_reviewed" ? `teacher-reviewed ${attempt.final_score}%` : `provisional ${attempt.auto_score}%`}</small></span><span class="status-chip ${attempt.status === "teacher_reviewed" && attempt.kind !== "diagnostic" ? "status-complete" : "status-progress"}">${attempt.kind === "diagnostic" ? "Recorded · not graded" : escapeHtml(attempt.status.replaceAll("_", " "))}</span><button class="secondary-button" type="button" data-action="open-learning-attempt" data-attempt-id="${escapeHtml(attempt.id)}">View result</button></article>`).join("") : "<p>No attempts submitted.</p>"}</section>
          <section class="panel">${cardHeader("Verified evidence")}${report.evidence.filter((entry) => entry.verification_status === "teacher_reviewed").length ? report.evidence.filter((entry) => entry.verification_status === "teacher_reviewed").map((entry) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(entry.topic)} · ${escapeHtml(entry.subject)}</strong><small>${entry.score}% · reviewed ${new Date(entry.created_at).toLocaleString()}</small></span><span class="status-chip status-complete">Teacher reviewed</span></article>`).join("") : "<p>No teacher-reviewed evidence yet.</p>"}</section>
          ${report.evidence.some((entry) => entry.verification_status !== "teacher_reviewed") ? `<section class="panel">${cardHeader("Self-reported evidence · not verified")}${report.evidence.filter((entry) => entry.verification_status !== "teacher_reviewed").map((entry) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(entry.topic)} · ${escapeHtml(entry.subject)}</strong><small>${entry.score}% · self-reported</small></span><span class="status-chip status-progress">Not verified</span></article>`).join("")}</section>` : ""}`;
      }
    } else if (route === "marking-queue") {
      const [data, recheckData] = await Promise.all([
        edupilotApi.request("/api/learning/reviews"),
        edupilotApi.request("/api/learning/review-requests"),
      ]);
      const recheckRequests = recheckData.requests.map((request) => `<article class="panel"><span class="tag tag-blue">${escapeHtml(request.subject)} · ${escapeHtml(request.courseTitle)}</span><h2>${escapeHtml(request.learner.name)} · ${escapeHtml(request.assessmentTitle)}</h2><p>${escapeHtml(request.requesterName)} requested a recheck · current reviewed score ${Number(request.finalScore)}% · ${new Date(request.createdAt).toLocaleString()}</p><p><strong>Reason:</strong> ${escapeHtml(request.reason.replaceAll("_", " "))}</p><p>${escapeHtml(request.details)}</p>
        <form class="mock-form" data-form="learning-result-review-decision" data-review-request-id="${escapeHtml(request.id)}"><div class="mock-fields">
          <label class="mock-field"><span>Decision</span><select name="decision"><option value="no_change">Rechecked · keep current score</option><option value="score_updated">Rechecked · update score</option><option value="declined">Decline this request</option></select></label>
          <label class="mock-field"><span>Revised score · only if updating</span><input type="number" name="revisedScore" min="0" max="100" step="1"></label>
          <label class="mock-field"><span>Response to learner / parent</span><textarea name="response" rows="3" maxlength="1000" required></textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Resolve recheck request ${icon("arrow")}</button></div></form></article>`).join("");
      content = `<div class="sample-banner">${icon("help")}<span>Only attempts for courses assigned to your teacher/tutor account are shown. Review decisions are recorded with your account and do not represent certified grades.</span></div>
        <section class="panel">${cardHeader("Learner result recheck requests")}<div class="learning-review-list">${recheckRequests || '<p class="empty-state">No result recheck requests are assigned to you.</p>'}</div></section>
        <section class="learning-review-list">${data.reviews.length ? data.reviews.map((review) => `<article class="panel"><span class="tag tag-blue">${escapeHtml(review.course.subject)} · ${escapeHtml(review.course.grade)}</span><h2>${escapeHtml(review.learner.name)} · ${escapeHtml(review.assessment.title)}</h2><p>${escapeHtml(review.course.title)} · Automatic score ${review.autoScore}% · ${new Date(review.submittedAt).toLocaleString()}</p>
          <div>${review.questions.map((question, index) => `<div class="review-question"><strong>${index + 1}. ${escapeHtml(question.prompt)}</strong><small>Selected: ${escapeHtml(question.choices[question.selectedIndex] ?? "No answer")} · Correct: ${escapeHtml(question.choices[question.answerIndex])}</small><small>${escapeHtml(question.explanation)}</small></div>`).join("")}</div>
          <form class="mock-form" data-form="learning-review" data-attempt-id="${escapeHtml(review.attemptId)}"><div class="mock-fields"><label class="mock-field"><span>Decision</span><select name="decision"><option value="approved">Approve reviewed result</option><option value="needs_revision">Return for revision</option></select></label><label class="mock-field"><span>Final score (0–100)</span><input type="number" name="finalScore" min="0" max="100" step="1" value="${review.autoScore}" required></label><label class="mock-field"><span>Review feedback</span><textarea name="feedback" rows="2" maxlength="1000" required></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save review ${icon("arrow")}</button></div></form></article>`).join("") : '<section class="panel"><h2>Review queue is clear</h2><p>No pending attempts exist for courses assigned to you.</p></section>'}</section>`;
    } else if (route === "academic-studio") {
      const [data, staffData] = await Promise.all([
        edupilotApi.request("/api/learning/courses"),
        sessionStorage.getItem("edupilotRole") === "admin"
          ? edupilotApi.request("/api/learning/staff")
          : Promise.resolve({ staff: [] }),
      ]);
      const isAdmin = sessionStorage.getItem("edupilotRole") === "admin";
      const courses = data.courses.filter((course) => isAdmin || course.status !== "published" || course.created_by === currentApiUserId());
      const selectedId = sessionStorage.getItem(learningContextKeys.authorCourse);
      const selected = courses.find((course) => course.id === selectedId);
      content = `<div class="sample-banner">${icon("help")}<span>Authors submit original content. Publishing makes it available in the tenant but does not certify curriculum alignment. A separate content reviewer must publish content-authored drafts.</span></div>
        <section class="panel">${cardHeader("Create a course draft")}<form class="mock-form" data-form="learning-course-create"><div class="mock-fields"><label class="mock-field"><span>Course code</span><input name="courseCode" maxlength="64" required></label><label class="mock-field"><span>Title</span><input name="title" maxlength="180" required></label><label class="mock-field"><span>Subject</span><input name="subject" maxlength="100" required></label><label class="mock-field"><span>Grade</span><input name="grade" maxlength="80" required></label><label class="mock-field"><span>Curriculum mapping label</span><input name="curriculum" maxlength="180" placeholder="Mapping status remains unverified" required></label><label class="mock-field"><span>Description</span><textarea name="description" rows="2" maxlength="1200"></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Create draft ${icon("arrow")}</button></div></form></section>
        <section class="panel">${cardHeader("Drafts and authored courses")}${courses.length ? courses.map((course) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml(course.course_code)} · ${escapeHtml(course.status)} · ${escapeHtml(course.alignment_status)}${isAdmin ? ` · ${course.public_listing ? "Publicly listed" : "Private listing"}` : ""}</small></span><button class="secondary-button" type="button" data-action="select-author-course" data-course-id="${escapeHtml(course.id)}">Manage content</button>${isAdmin && course.status === "published" ? `<button class="secondary-button" type="button" data-action="toggle-learning-public-course" data-course-id="${escapeHtml(course.id)}" data-public-listing="${course.public_listing}">${course.public_listing ? "Remove public listing" : "List publicly"}</button>` : ""}</article>`).join("") : "<p>No drafts yet.</p>"}</section>
        ${selected ? `<section class="panel">${cardHeader(`Add lesson · ${escapeHtml(selected.title)}`)}<form class="mock-form" data-form="learning-lesson-create" data-course-id="${escapeHtml(selected.id)}"><div class="mock-fields"><label class="mock-field"><span>Sequence number</span><input type="number" name="sequence" min="1" step="1" required></label><label class="mock-field"><span>Lesson title</span><input name="title" maxlength="180" required></label><label class="mock-field"><span>Summary</span><input name="summary" maxlength="1000"></label><label class="mock-field"><span>Estimated minutes</span><input type="number" name="estimatedMinutes" min="1" max="240" value="10" required></label><label class="mock-field"><span>Objectives · one per line</span><textarea name="objectives" rows="3"></textarea></label><label class="mock-field"><span>Original lesson content</span><textarea name="content" rows="8" maxlength="20000" required></textarea></label><label class="mock-field"><span>Source title or publisher</span><input name="sourceLabel" maxlength="180"></label><label class="mock-field"><span>Source URL · HTTPS only</span><input name="sourceUrl" type="url" maxlength="1000" placeholder="https://..."></label><label class="mock-field"><span>Edition / publication date</span><input name="sourceEdition" maxlength="160"></label><label class="mock-field"><span>Page or section</span><input name="sourcePage" maxlength="120"></label><label class="mock-field"><span>Rights / license reference</span><input name="licenseReference" maxlength="1000"></label><label class="mock-field"><span>Provenance notes</span><textarea name="provenanceNote" rows="2" maxlength="1200"></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save draft lesson ${icon("arrow")}</button></div></form>
        <form class="mock-form" data-form="learning-assessment-create" data-course-id="${escapeHtml(selected.id)}"><h3>Add assessment</h3><label class="mock-field"><span>Assessment title</span><input name="title" maxlength="180" required></label><label class="mock-field"><span>Type</span><select name="kind"><option value="practice">Practice</option><option value="diagnostic">Diagnostic</option><option value="assessment">Assessment</option></select></label><label class="mock-field"><span>Questions JSON</span><textarea name="questions" rows="8" required placeholder='[{"prompt":"Question","choices":["A","B"],"answerIndex":0,"explanation":"Why","objective":"Skill"}]'></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Save draft assessment ${icon("arrow")}</button></div></form>
        ${sessionStorage.getItem("edupilotRole") === "admin" ? `<form class="mock-form" data-form="learning-staff-assign" data-course-id="${escapeHtml(selected.id)}"><h3>Assign teacher or tutor</h3><label class="mock-field"><span>Course staff</span><select name="staffUserId" required><option value="">Choose staff</option>${staffData.staff.map((staff) => `<option value="${staff.id}">${escapeHtml(staff.name)} · ${escapeHtml(staff.role)}</option>`).join("")}</select></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Assign reviewer</button></div></form>` : ""}
        ${selected.status === "draft" ? `<button class="secondary-button" type="button" data-action="publish-learning-course" data-course-id="${escapeHtml(selected.id)}">Submit for publication ${icon("arrow")}</button>` : ""}</section>` : ""}`;
    }
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = renderShell(content, titles[route], subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = renderShell(learningServiceError(error.message), titles[route], subtitle);
  }
}

async function handleLearningServiceClick(actionButton, action) {
  if (!action || (!action.includes("learning-") && action !== "select-author-course")) return false;
  const courseId = actionButton.dataset.courseId;
  try {
    if (action === "open-learning-course") {
      sessionStorage.setItem(learningContextKeys.course, courseId);
      window.location.hash = "course-detail";
    } else if (action === "enroll-learning-course") {
      await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}/enroll`, { method: "POST" });
      sessionStorage.setItem(learningContextKeys.course, courseId);
      showDemoToast("You are enrolled. Lessons and progress are saved to your account.");
      render();
    } else if (action === "open-learning-lesson") {
      sessionStorage.setItem(learningContextKeys.lesson, actionButton.dataset.lessonId);
      window.location.hash = "lesson";
    } else if (action === "complete-learning-lesson") {
      const progress = await edupilotApi.request(
        `/api/learning/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(actionButton.dataset.lessonId)}/progress`,
        { method: "POST", body: JSON.stringify({ status: "completed" }) },
      );
      const rewards = await refreshStudentRewardState();
      showDemoToast(progress.rewardRecorded && rewards
        ? `Lesson saved: +${rewards.policy.rules.lesson.xp} XP and +${rewards.policy.rules.lesson.coins} demo coins. This does not verify mastery.`
        : "Lesson activity saved. This does not mark mastery as verified.");
      render();
    } else if (action === "start-learning-assessment") {
      sessionStorage.setItem(learningContextKeys.assessment, actionButton.dataset.assessmentId);
      window.location.hash = actionButton.dataset.assessmentKind === "diagnostic" ? "diagnostic-question" : "assessment-attempt";
    } else if (action === "open-learning-attempt") {
      sessionStorage.setItem(learningContextKeys.attempt, actionButton.dataset.attemptId);
      window.location.hash = "results";
    } else if (action === "set-learning-plan-status") {
      await edupilotApi.request(`/api/learning/study-plan/${encodeURIComponent(actionButton.dataset.planId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: actionButton.dataset.planStatus }),
      });
      showDemoToast(actionButton.dataset.planStatus === "completed" ? "Study activity marked complete." : "Study activity reopened.");
      render();
    } else if (action === "delete-learning-plan-item") {
      await edupilotApi.request(`/api/learning/study-plan/${encodeURIComponent(actionButton.dataset.planId)}`, {
        method: "DELETE",
      });
      showDemoToast("Study activity removed from your plan.");
      render();
    } else if (action === "select-author-course") {
      sessionStorage.setItem(learningContextKeys.authorCourse, courseId);
      render();
    } else if (action === "publish-learning-course") {
      await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(courseId)}/publish`, { method: "POST" });
      showDemoToast("Course published. Curriculum alignment remains unverified.");
      render();
    } else if (action === "toggle-learning-public-course") {
      const publicListing = actionButton.dataset.publicListing !== "true";
      await edupilotApi.request(
        `/api/learning/courses/${encodeURIComponent(courseId)}/public-listing`,
        { method: "POST", body: JSON.stringify({ publicListing }) },
      );
      showDemoToast(publicListing
        ? "Course listed in the public catalog. Its curriculum alignment is unchanged."
        : "Course removed from the public catalog.");
      render();
    } else {
      return false;
    }
    return true;
  } catch (error) {
    showDemoToast(error.message);
    return true;
  }
}

async function handleLearningServiceForm(form) {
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
      await edupilotApi.request("/api/learning/study-plan", {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || "").trim(),
          plannedFor: String(values.get("plannedFor") || ""),
          plannedMinutes: Number(values.get("plannedMinutes")),
          lessonId: String(values.get("lessonId") || "") || null,
        }),
      });
      showDemoToast("Study activity saved to your learner account.");
      render();
    } else if (form.dataset.form === "learning-result-review") {
      await edupilotApi.request(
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
      showDemoToast("Recheck request sent to the assigned educator.");
      render();
    } else if (form.dataset.form === "learning-result-review-decision") {
      const revisedScore = String(values.get("revisedScore") || "").trim();
      await edupilotApi.request(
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
      showDemoToast("Result recheck response saved and shared.");
      render();
    } else if (form.dataset.form === "learning-assessment-attempt") {
      const answers = {};
      for (const [name, value] of values.entries()) {
        if (name.startsWith("answer-")) answers[name.slice("answer-".length)] = Number(value);
      }
      const data = await edupilotApi.request(
        `/api/learning/assessments/${encodeURIComponent(form.dataset.assessmentId)}/attempts`,
        { method: "POST", body: JSON.stringify({ answers }) },
      );
      const rewards = data.rewardRecorded ? await refreshStudentRewardState() : null;
      if (rewards) {
        showDemoToast(`Practice saved: +${rewards.policy.rules.practiceSet.xp} XP and demo coins.`);
      }
      sessionStorage.setItem(learningContextKeys.attempt, data.attempt.id);
      window.location.hash = "results";
    } else if (form.dataset.form === "learning-review") {
      await edupilotApi.request(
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
      showDemoToast("Teacher review saved to the learning record.");
      render();
    } else if (form.dataset.form === "learning-course-create") {
      const data = await edupilotApi.request("/api/learning/courses", {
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
      showDemoToast("Draft course created. Add lessons and an assessment before review.");
      render();
    } else if (form.dataset.form === "learning-lesson-create") {
      const objectives = String(values.get("objectives") || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
      await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/lessons`, {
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
      showDemoToast("Draft lesson saved to PostgreSQL.");
      render();
    } else if (form.dataset.form === "learning-assessment-create") {
      let questions;
      try {
        questions = JSON.parse(String(values.get("questions") || ""));
      } catch {
        throw new Error("Questions must be valid JSON.");
      }
      await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/assessments`, {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || ""),
          kind: String(values.get("kind") || ""),
          questions,
        }),
      });
      showDemoToast("Draft assessment saved. Correct answers remain server-side during learner attempts.");
      render();
    } else if (form.dataset.form === "learning-staff-assign") {
      await edupilotApi.request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/staff`, {
        method: "POST",
        body: JSON.stringify({ staffUserId: Number(values.get("staffUserId")) }),
      });
      showDemoToast("Teacher or tutor assigned to the course.");
      render();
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

const aiAssistantOptions = [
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
const aiServiceRoutes = new Set(["tutor", "ai-assistant-lab", "ai-learning-center", "tutor-agent-hub", "recommendation-center", "learning-intelligence", "adaptive-profile"]);

function renderAiRecommendation(item, id) {
  let recommendation;
  try {
    recommendation = JSON.parse(item.response);
  } catch {
    console.error("Stored AI recommendation is not valid JSON.", id);
    return "";
  }
  if (!recommendation || typeof recommendation !== "object" || typeof recommendation.title !== "string") return "";
  const minutes = Number(recommendation.minutes);
  return `<article class="panel ai-recommendation-card">
    <div class="section-heading"><div><span class="tag tag-blue">AI-GENERATED · HUMAN REVIEW</span><h3>${escapeHtml(recommendation.title)}</h3></div><span class="status-chip status-progress">${escapeHtml(recommendation.difficulty || "Suggestion")} · ${escapeHtml(recommendation.priority || "Review")}</span></div>
    <p>${escapeHtml(recommendation.rationale || "")}</p>
    <div class="spec-record-list">
      ${renderHomeOperationsRecord("Suggested activity", recommendation.activity || "", `${Number.isInteger(minutes) ? minutes : "—"} minutes`)}
      ${renderHomeOperationsRecord("Expected outcome", recommendation.expectedOutcome || "", "Not guaranteed")}
      ${renderHomeOperationsRecord("Suggested resource", recommendation.resource || "", "Review before use")}
      ${renderHomeOperationsRecord("Success measure", recommendation.successMeasure || "", "Teacher / learner review")}
      ${renderHomeOperationsRecord("Evidence limitations", recommendation.evidenceLimitations || "", "No automated academic decision")}
    </div>
    <p class="demo-disclaimer">Generated by ${escapeHtml(item.model)}. This is a suggestion, not an assessment, placement, diagnosis, or verified curriculum recommendation.</p>
    <button class="secondary-button" type="button" data-action="add-ai-recommendation" data-recommendation-id="${escapeHtml(id)}" data-topic="${escapeHtml(recommendation.title)}" data-minutes="${Number.isInteger(minutes) ? minutes : 15}">Add to my study plan</button>
  </article>`;
}

async function renderAIServicePage(route) {
  const app = document.querySelector("#app");
  const initialRoute = window.location.hash.slice(1);
  const pageInfo = {
    tutor: ["AI tutor", "AI-GENERATED TUTORING · SERVER-CONFIGURED PROVIDER"],
    "ai-assistant-lab": ["AI learning assistant", "LIVE AI ASSISTANT · SERVER-CONFIGURED PROVIDER"],
    "ai-learning-center": ["AI learning assistant", "LIVE AI ASSISTANT · SERVER-CONFIGURED PROVIDER"],
    "tutor-agent-hub": ["Specialized tutor agents", "LIVE SPECIALIST ASSISTANTS · SERVER-CONFIGURED PROVIDER"],
    "recommendation-center": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
    "learning-intelligence": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
    "adaptive-profile": ["AI learning recommendations", "AI-GENERATED SUGGESTIONS · HUMAN REVIEW REQUIRED"],
  };
  const [title, subtitle] = pageInfo[route];
  app.innerHTML = renderShell('<section class="panel"><p role="status">Connecting to AI service…</p></section>', title, subtitle);
  try {
    const status = await edupilotApi.request("/api/ai/status");
    const configuredBanner = status.configured
      ? `<div class="sample-banner">${icon("check")}<span>AI provider configured: ${escapeHtml(status.provider)} · ${escapeHtml(status.model)}. Your prompt is sent to this provider and saved in your account history. Never include passwords, contact details, or sensitive personal information.</span></div>`
      : `<div class="sample-banner">${icon("help")}<span>${escapeHtml(status.setup)} The API key stays on the server and is never placed in browser code.</span></div>`;
    let content = configuredBanner;
    if (route === "tutor") {
      const history = await edupilotApi.request("/api/tutor/messages");
      const messages = history.messages.map((message) => `<div class="chat-row ${message.sender === "learner" ? "student-message" : "tutor-message"}"><span class="chat-avatar">${message.sender === "learner" ? "You" : icon("sparkles")}</span><div><small>${message.sender === "learner" ? "YOU" : message.source === "legacy" ? "EARLIER SAVED TUTOR RESPONSE · PREVIEW" : `AI TUTOR · ${escapeHtml(status.model || "provider")}`}</small><div class="chat-bubble">${escapeHtml(message.message)}</div></div></div>`).join("");
      const selectedCourse = sessionStorage.getItem(learningContextKeys.course) || "";
      const selectedLesson = sessionStorage.getItem(learningContextKeys.lesson) || "";
      content += `<div class="tutor-layout"><section class="panel tutor-panel"><div class="tutor-top"><div class="tutor-identity"><span class="tutor-avatar">${icon("sparkles")}</span><span><strong>Your AI tutor</strong><small>${status.configured ? "Live provider response" : "Provider not configured"}</small></span></div></div>
        <div class="tutor-chat"><div class="chat-date">YOUR SAVED CONVERSATION</div>${messages || '<p class="empty-state">Ask a learning question to start. Conversation history is private to your account.</p>'}</div>
        <form class="chat-composer ai-chat-composer" data-form="ai-tutor"><label class="sr-only" for="ai-tutor-subject">Subject</label><select id="ai-tutor-subject" name="subject"><option>Mathematics</option><option>General Science</option><option>English</option><option>Computer Science</option></select><textarea name="message" maxlength="2000" placeholder="Ask about an idea, step, or example…" rows="2" aria-label="Message your AI tutor" required></textarea><label class="mock-check ai-consent"><input type="checkbox" name="providerConsent" required><span>I understand my question is sent to the configured AI provider and saved to my account.</span></label><p class="inline-feedback" role="status" aria-live="polite"></p><button class="send-button" type="submit" ${status.configured ? "" : "disabled"} aria-label="Send message">${icon("arrow")}</button></form>
        <p class="tutor-disclaimer">AI can make mistakes. Check answers with your teacher. It does not award grades or certify curriculum content.</p>
        ${selectedCourse && selectedLesson ? `<p class="demo-disclaimer">A lesson is selected for optional context. The lesson text is shared with the AI provider when you send a prompt.</p>` : ""}</section>
        <aside class="tutor-rail"><section class="panel tutor-rail-card">${cardHeader("Try a prompt")}<div class="prompt-list"><button type="button" data-prompt="Give me a small hint about this idea.">${icon("sparkles")}<span>Give me a hint</span>${icon("arrow")}</button><button type="button" data-prompt="Show me a different worked example.">${icon("book")}<span>Another example</span>${icon("arrow")}</button><button type="button" data-prompt="Ask me one practice question about this topic.">${icon("clipboard")}<span>Help me practise</span>${icon("arrow")}</button></div></section><a class="support-link" href="#support">${icon("help")} Ask your teacher for help</a></aside></div>`;
    } else if (route === "ai-assistant-lab" || route === "ai-learning-center") {
      const history = await edupilotApi.request("/api/ai/interactions?feature=assistant");
      content += `<section class="panel">${cardHeader("Ask the learning assistant")}<p class="report-copy">Use the assistant for explanations, hints, practice prompts, or help understanding a mistake. Avoid personal information.</p>
        <form class="mock-form" data-form="ai-assistant"><div class="mock-fields">
          <label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science"].map((subject) => `<option>${subject}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Help style</span><select name="style">${["Explain a concept", "Give a hint", "Create practice questions", "Explain an incorrect answer"].map((style) => `<option>${style}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Your learning question</span><textarea name="prompt" rows="4" maxlength="2000" required></textarea></label>
          <label class="mock-check"><input type="checkbox" name="providerConsent" required><span>I understand my prompt is sent to the configured AI provider and saved to my account.</span></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit" ${status.configured ? "" : "disabled"}>Ask AI assistant ${icon("arrow")}</button></div></form></section>
        ${history.interactions.map((item) => `<section class="panel"><span class="tag tag-blue">${escapeHtml(item.subject)} · ${escapeHtml(item.model)}</span><h3>${escapeHtml(item.prompt)}</h3><div class="ai-response">${learningParagraphs(item.response)}</div><small>${new Date(item.created_at).toLocaleString()}</small></section>`).join("")}`;
    } else if (route === "tutor-agent-hub") {
      const history = await edupilotApi.request("/api/ai/interactions?feature=agent");
      content += `<section class="panel">${cardHeader("Choose a specialist assistant")}<p class="report-copy">Each role is a prompt configuration for the same provider, not a separately trained or certified agent.</p>
        <form class="mock-form" data-form="ai-agent"><div class="mock-fields">
          <label class="mock-field"><span>Assistant</span><select name="agent">${aiAssistantOptions.map(([agent, label]) => `<option value="${agent}">${escapeHtml(label)}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Coding", "Creative project", "Parent support"].map((subject) => `<option>${subject}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Explanation style</span><select name="style">${["Step by step", "Hint first", "Worked example", "Short summary", "Ask a follow-up"].map((style) => `<option>${style}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Your learning prompt</span><textarea name="prompt" rows="4" maxlength="2000" required></textarea></label>
          <label class="mock-check"><input type="checkbox" name="providerConsent" required><span>I understand my prompt is sent to the configured AI provider and saved to my account.</span></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit" ${status.configured ? "" : "disabled"}>Ask specialist assistant ${icon("arrow")}</button></div></form></section>
        <section class="panel">${cardHeader("Private assistant history")}${history.interactions.map((item) => `<article class="ai-history-row"><span class="tag tag-blue">${escapeHtml((aiAssistantOptions.find(([value]) => value === item.agent) || ["", item.agent])[1])} · ${escapeHtml(item.subject)}</span><p><strong>You:</strong> ${escapeHtml(item.prompt)}</p><div class="ai-response">${learningParagraphs(item.response)}</div><small>${escapeHtml(item.model)} · ${new Date(item.created_at).toLocaleString()}</small></article>`).join("") || '<p class="empty-state">No assistant sessions yet.</p>'}</section>`;
    } else {
      const [history, learningPreferences] = await Promise.all([
        edupilotApi.request("/api/ai/interactions?feature=recommendation"),
        Promise.resolve(readLearningDemoState().learningPreferences),
      ]);
      content += `<section class="panel">${cardHeader("Generate a learning recommendation")}<p class="report-copy">Suggestions use your stated goal and, when available, teacher-reviewed assessment evidence from your account. Learner-entered sample evidence is not treated as verified. Review suggestions with a teacher or guardian before changing a plan.</p>
        <form class="mock-form" data-form="ai-recommendation"><div class="mock-fields">
          <label class="mock-field"><span>Subject</span><select name="subject">${["Mathematics", "General Science", "English", "Computer Science", "General learning"].map((subject) => `<option ${learningPreferences.focusSubject === subject ? "selected" : ""}>${subject}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Topic</span><input name="topic" maxlength="120" placeholder="What are you working on?" required></label>
          <label class="mock-field"><span>Your learning goal</span><textarea name="goal" rows="3" maxlength="500" placeholder="What would you like to be able to do?" required></textarea></label>
          <label class="mock-field"><span>Preferred pace</span><select name="pace">${["Step by step", "Balanced", "Challenge me", "No preference"].map((pace) => `<option ${learningPreferences.pace === pace ? "selected" : ""}>${pace}</option>`).join("")}</select></label>
          <label class="mock-check"><input type="checkbox" name="providerConsent" required><span>I understand my topic and goal are sent to the configured AI provider and saved with this recommendation.</span></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit" ${status.configured ? "" : "disabled"}>Generate AI suggestion ${icon("arrow")}</button></div></form></section>
        <section class="panel">${cardHeader(`Your saved AI recommendations · ${history.interactions.length}`)}<div class="ai-recommendation-list">${history.interactions.map((item) => renderAiRecommendation(item, item.id)).join("") || '<p class="empty-state">No AI recommendations yet.</p>'}</div></section>`;
    }
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== initialRoute) return;
    app.innerHTML = renderShell(learningServiceError(error.message), title, subtitle);
  }
}

async function handleAiServiceForm(form) {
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
      data = await edupilotApi.request("/api/tutor/messages", {
        method: "POST",
        body: JSON.stringify({
          message: String(values.get("message") || "").trim(),
          subject: String(values.get("subject") || ""),
          courseId: sessionStorage.getItem(learningContextKeys.course) || undefined,
          lessonId: sessionStorage.getItem(learningContextKeys.lesson) || undefined,
        }),
      });
    } else if (formType === "ai-assistant") {
      data = await edupilotApi.request("/api/ai/assistant", {
        method: "POST",
        body: JSON.stringify({
          subject: String(values.get("subject") || ""),
          style: String(values.get("style") || ""),
          prompt: String(values.get("prompt") || "").trim(),
        }),
      });
    } else if (formType === "ai-agent") {
      data = await edupilotApi.request("/api/ai/agents", {
        method: "POST",
        body: JSON.stringify({
          agent: String(values.get("agent") || ""),
          subject: String(values.get("subject") || ""),
          style: String(values.get("style") || ""),
          prompt: String(values.get("prompt") || "").trim(),
        }),
      });
    } else {
      data = await edupilotApi.request("/api/recommendations", {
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
      render();
      return true;
    }
    showDemoToast("AI response saved to your account.");
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (submitButton) submitButton.disabled = false;
  }
  return true;
}

async function renderAccountServicePage(route) {
  const app = document.querySelector("#app");
  const routeAtStart = window.location.hash.slice(1);
  const pageInfo = {
    "family-setup": ["Child access and family linking", "LOCAL ACCOUNT-LINKED FAMILY SETUP"],
    "account-profile": ["Account profile and security", "POSTGRESQL ACCOUNT SETTINGS"],
    notifications: ["Notifications", "ACCOUNT NOTIFICATIONS · LIVE IN-APP DELIVERY"],
    support: ["Academic support", "LOCAL SUPPORT REQUESTS · STAFF FOLLOW-UP"],
  };
  const [title, subtitle] = pageInfo[route];
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading your account data…</p></section>', title, subtitle);
  try {
    let content = "";
    if (route === "family-setup") {
      const { learners } = await edupilotApi.request("/api/family/learners");
      const rows = learners.map((learner) => {
        const statusLabels = {
          approved: "Active",
          pending_verification: "Verify email",
          profile_incomplete: "Complete profile",
          pending_phone_verification: "Verify phone",
          pending_review: "Awaiting approval",
          rejected: "Not approved",
        };
        const status = learner.account_approval_status || "approved";
        return `<article class="spec-record">
          <span class="spec-record-mark">${icon("users")}</span>
          <span class="spec-record-copy"><strong>${escapeHtml(learner.learner_name)}</strong><small>${escapeHtml(learner.learner_email)} · ${escapeHtml(learner.relationship)} · Linked ${new Date(learner.created_at).toLocaleString()}</small></span>
          <span class="status-chip ${status === "approved" ? "status-complete" : status === "rejected" ? "status-locked" : "status-progress"}">${statusLabels[status] || "Setup required"}</span>
          <button class="secondary-button" type="button" data-action="unlink-family-learner" data-learner-id="${escapeHtml(learner.learner_id)}">Unlink</button>
        </article>`;
      }).join("");
      content = `<div class="sample-banner">${icon("shield")}<span>Student accounts need email verification, profile completion, phone verification, and administrator approval before learning features unlock. Guardian consent is recorded, but legal identity or guardianship is not independently verified.</span></div>
        <section class="panel">${cardHeader(`Linked learner accounts · ${learners.length}`)}<div class="spec-record-list">${rows || '<p class="empty-state">No learner accounts are linked to your family yet.</p>'}</div></section>
        <section class="panel">${cardHeader("Create and link a learner account")}<p class="report-copy">Set the learner's email and initial password. They must verify their email, sign in to complete their profile and phone verification, then wait for administrator approval.</p>
        <form class="mock-form" data-form="family-link"><div class="mock-fields">
          <label class="mock-field"><span>Learner name</span><input name="name" maxlength="100" autocomplete="name" required></label>
          <label class="mock-field"><span>Learner email / sign-in</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>
          <label class="mock-field"><span>Initial password</span><input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
          <label class="mock-field"><span>Your relationship</span><select name="relationship" required><option value="">Choose relationship</option><option>Parent</option><option>Legal guardian</option><option>Caregiver</option></select></label>
          <label class="mock-check"><input type="checkbox" name="guardianConsent" required><span>I confirm I am authorized to create and manage this learner account.</span></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Create learner and link account</button></div></form></section>`;
    } else if (route === "account-profile") {
      const { user, profile } = await edupilotApi.request("/api/auth/profile");
      const educator = ["teacher", "tutor"].includes(user.primary_role);
      const mfaSetup = sessionStorage.getItem("edupilotMfaSetup");
      content = `<section class="panel">${cardHeader("Personal account")}<form class="mock-form" data-form="account-profile"><div class="mock-fields">
        <label class="mock-field"><span>Display name</span><input name="name" maxlength="100" value="${escapeHtml(user.name)}" required></label>
        <label class="mock-field"><span>Account email</span><input type="email" value="${escapeHtml(user.email)}" readonly><small>Email changes require a verified address and aren’t available here.</small></label>
        <label class="mock-field"><span>Preferred language</span><select name="preferredLanguage">${["English", "Urdu"].map((item) => `<option ${profile.preferredLanguage === item ? "selected" : ""}>${item}</option>`).join("")}</select><small>Preference is saved; translation/localization is not enabled.</small></label>
        <label class="mock-field"><span>Text size</span><select name="textSize">${["Default", "Large", "Extra large"].map((item) => `<option ${profile.textSize === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label class="mock-check"><input type="checkbox" name="reduceMotion" ${profile.reduceMotion ? "checked" : ""}><span>Reduce motion</span></label>
        <label class="mock-check"><input type="checkbox" name="captions" ${profile.captions ? "checked" : ""}><span>Prefer captions when available</span></label>
        <label class="mock-field"><span>Weekly summary preference</span><select name="weeklySummary">${["In-app", "Email", "Off"].map((item) => `<option ${profile.weeklySummary === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        ${educator ? `<label class="mock-check educator-role-toggle"><input type="checkbox" name="dualEducator" ${user.secondary_role ? "checked" : ""}><span>Enable both Teacher and Tutor workspaces</span></label><p class="field-hint">When enabled, a workspace switch appears beside Log out. Disable it here to remove access to the other educator workspace.</p>` : ""}
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save account settings</button></div></form></section>
      <section class="panel">${cardHeader("Account security", '<span class="subtle-label">LOCAL SERVER · POSTGRESQL · TOTP MFA</span>')}
        ${mfaSetup ? `<div class="adaptive-profile-grid"><div><p class="report-copy">Scan this QR code in an authenticator app, then enter its 6-digit code to enable MFA.</p><img src="${mfaSetup}" alt="TOTP QR setup" style="width:180px;height:180px"></div><form class="mock-form" data-form="enable-mfa"><div class="mock-fields"><label class="mock-field"><span>Authenticator code</span><input name="mfaCode" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="button button-primary" type="submit">Enable MFA</button></div></form></div>` : user.mfa_enabled ? '<p class="report-copy">Multi-factor authentication is enabled for this account.</p><span class="status-chip status-complete">MFA enabled</span>' : `<p class="report-copy">Protect your account with an authenticator app.</p><button class="secondary-button" type="button" data-action="setup-mfa">${icon("shield")} Set up MFA</button>`}
        <div class="spec-record-actions"><a class="secondary-button" href="#${user.primary_role === "student" ? "student-forgot" : user.primary_role === "parent" ? "parent-forgot" : ["teacher", "tutor"].includes(user.primary_role) ? `${user.role}-forgot` : "admin-forgot"}">Reset password</a></div></section>`;
    } else if (route === "notifications") {
      const { notifications } = await edupilotApi.request("/api/notifications");
      const unread = notifications.filter((item) => !item.read_at).length;
      const rows = notifications.map((item) => `<article class="spec-record ${item.read_at ? "" : "notification-unread"}">
        <span class="spec-record-mark">${icon(item.read_at ? "bell" : "warning")}</span>
        <span class="spec-record-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.body)} · ${new Date(item.created_at).toLocaleString()}</small></span>
        ${item.read_at ? '<span class="status-chip status-complete">Read</span>' : `<button class="secondary-button" type="button" data-action="mark-notification-read" data-notification-id="${escapeHtml(item.id)}">Mark read</button>`}
      </article>`).join("");
      content = `<section class="panel">${cardHeader(`Your notifications · ${unread} unread`)}<p class="report-copy">Notifications are stored on this server and new in-app items arrive over the live connection. Email requires SMTP and SMS requires the configured SMS API plus a verified phone number. Automatically generated account alerts currently arrive in-app; outbound email or SMS is sent only when explicitly selected in the delivery form.</p>
        <div class="spec-record-list">${rows || '<p class="empty-state">You have no notifications.</p>'}</div></section>`;
    } else {
      const { requests, canReview } = await edupilotApi.request("/api/support/requests");
      const rows = requests.map((item) => `<article class="panel support-ticket">
        <div class="section-heading"><div><span class="tag tag-blue">REQUEST #${escapeHtml(item.id)} · ${escapeHtml(item.category)}</span><h3>${escapeHtml(item.requester_name || "Your request")}</h3></div><span class="status-chip ${item.status === "resolved" ? "status-complete" : "status-progress"}">${escapeHtml(item.status.replace("_", " "))}</span></div>
        <p>${escapeHtml(item.message)}</p><small>Submitted ${new Date(item.created_at).toLocaleString()}</small>
        ${item.staff_response ? `<div class="ai-response"><strong>Support team response</strong><p>${escapeHtml(item.staff_response)}</p></div>` : ""}
        ${canReview ? `<form class="mock-form support-response-form" data-form="support-response" data-request-id="${escapeHtml(item.id)}"><label class="mock-field"><span>Response</span><textarea name="response" maxlength="2000" rows="2" placeholder="Reply to the requester"></textarea></label><label class="mock-field"><span>Status</span><select name="status"><option value="open" ${item.status === "open" ? "selected" : ""}>Open</option><option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>In progress</option><option value="resolved" ${item.status === "resolved" ? "selected" : ""}>Resolved</option></select></label><div class="mock-form-footer"><p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Update request</button></div></form>` : ""}
      </article>`).join("");
      content = `${canReview ? `<div class="sample-banner">${icon("shield")}<span>Staff queue for this tenant. Responding creates a notification for the requester.</span></div>` : `<div class="support-intro panel"><span class="support-hero-icon">${icon("help")}</span><span><h2>How can we help?</h2><p>Send a request to the local support team. If someone is in immediate danger, contact a trusted adult or local emergency services.</p></span></div>
        <section class="panel">${cardHeader("Request help")}<form class="mock-form" data-form="support-request"><div class="mock-fields">
          <label class="mock-field"><span>Topic</span><select name="category" required><option value="">Choose a topic</option>${["Understanding a lesson", "Study plan or workload", "Assessment review", "Account or access", "Other academic support"].map((item) => `<option>${item}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Message</span><textarea name="message" rows="4" maxlength="1000" required placeholder="Describe what you need help with. Avoid passwords or sensitive personal information."></textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Submit support request</button></div></form></section>`}
        <section class="panel">${cardHeader(canReview ? "Support queue" : "Your support requests")}<div class="support-request-list">${rows || '<p class="empty-state">No support requests yet.</p>'}</div></section>`;
    }
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(learningServiceError(error.message), title, subtitle);
  }
}

async function handleAccountServiceForm(form) {
  const formType = form.dataset.form;
  if (!["family-link", "account-profile", "support-request", "support-response"].includes(formType)) return false;
  const values = new FormData(form);
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    if (formType === "family-link") {
      const data = await edupilotApi.request("/api/family/learners", {
        method: "POST",
        body: JSON.stringify({
          name: String(values.get("name") || "").trim(),
          email: String(values.get("email") || "").trim(),
          password: String(values.get("password") || ""),
          relationship: String(values.get("relationship") || ""),
          guardianConsent: values.has("guardianConsent"),
        }),
      });
      renderFamilyAccountEmailVerificationStep(form, data);
      return true;
    } else if (formType === "account-profile") {
      const data = await edupilotApi.request("/api/auth/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: String(values.get("name") || "").trim(),
          profile: {
            preferredLanguage: String(values.get("preferredLanguage") || "English"),
            textSize: String(values.get("textSize") || "Default"),
            reduceMotion: values.has("reduceMotion"),
            captions: values.has("captions"),
            weeklySummary: String(values.get("weeklySummary") || "In-app"),
          },
        }),
      });
      let updatedUser = { ...currentApiUser(), ...data.user, profile: data.profile };
      if (["teacher", "tutor"].includes(updatedUser.primary_role)
          && values.has("dualEducator") !== Boolean(updatedUser.secondary_role)) {
        const roleData = await edupilotApi.request("/api/auth/educator-access", {
          method: "PUT",
          body: JSON.stringify({ enabled: values.has("dualEducator") }),
        });
        updatedUser = { ...updatedUser, ...roleData.user, profile: data.profile };
      }
      edupilotApi.setSession(updatedUser);
      if (feedback) feedback.textContent = "Account settings saved.";
      applyAcademyPreferences();
      render();
      return true;
    } else if (formType === "support-request") {
      await edupilotApi.request("/api/support/requests", {
        method: "POST",
        body: JSON.stringify({
          category: String(values.get("category") || ""),
          message: String(values.get("message") || "").trim(),
        }),
      });
      showDemoToast("Support request submitted.");
    } else {
      await edupilotApi.request(`/api/support/requests/${encodeURIComponent(form.dataset.requestId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: String(values.get("status") || ""),
          response: String(values.get("response") || "").trim(),
        }),
      });
      showDemoToast("Support request updated.");
    }
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
  return true;
}

async function renderEducatorApplicationsPage() {
  const app = document.querySelector("#app");
  const routeAtStart = window.location.hash.slice(1);
  const title = "Account approval requests";
  const isSystemAdmin = currentApiUser()?.role === "system";
  const subtitle = isSystemAdmin ? "SUPER ADMIN REVIEW" : "EDUCATOR, PARENT & STUDENT REVIEW";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading applications…</p></section>', title, subtitle);
  try {
    const [{ applications }, { applications: familyApplications }, adminData] = await Promise.all([
      edupilotApi.request("/api/educator-applications"),
      edupilotApi.request("/api/account-applications"),
      isSystemAdmin
        ? edupilotApi.request("/api/admin-applications")
        : Promise.resolve({ applications: [], tenants: [] }),
    ]);
    const familyRows = familyApplications.map((application) => {
      const profile = application.profile || {};
      const actions = application.status === "pending_review"
        ? `<form class="mock-form educator-review-form" data-form="account-review" data-application-id="${escapeHtml(application.id)}">
            <label class="mock-field"><span>Decision</span><select name="status"><option value="approved">Approve account</option><option value="rejected">Reject application</option></select></label>
            <label class="mock-field"><span>Review note</span><textarea name="reviewNote" rows="2" maxlength="1000" placeholder="Reason or review notes (optional)"></textarea></label>
            <p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Save decision</button>
          </form>`
        : `<p class="report-copy">${application.review_note ? escapeHtml(application.review_note) : "No review note."}</p>`;
      return `<article class="panel educator-application-card">
        <div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(application.role)} · ${escapeHtml(application.status.replace(/_/g, " "))}</span><h3>${escapeHtml(application.name)}</h3></div><span class="status-chip ${application.status === "approved" ? "status-complete" : application.status === "rejected" ? "status-locked" : "status-progress"}">${escapeHtml(application.status.replace(/_/g, " "))}</span></div>
        <div class="educator-application-details">
          <p><strong>Email:</strong> ${escapeHtml(application.email)} · ${application.email_verified_at ? "verified" : "not verified"}</p>
          <p><strong>Phone:</strong> ${escapeHtml(application.phone_e164 || "Not provided")} · ${application.phone_verified_at ? "verified" : "not verified"}</p>
          <p><strong>Display name:</strong> ${escapeHtml(profile.displayName || application.name)}</p>
          <p><strong>City / timezone:</strong> ${escapeHtml(profile.city || "Not provided")} · ${escapeHtml(profile.timezone || "Not provided")}</p>
          <p><strong>Preferred language:</strong> ${escapeHtml(profile.preferredLanguage || "Not provided")}</p>
          ${application.role === "student" ? `<p><strong>Grade:</strong> ${escapeHtml(profile.gradeLevel || "Not provided")}</p><p><strong>School:</strong> ${escapeHtml(profile.schoolName || "Not provided")}</p>
            <p><strong>Parent/guardian:</strong> ${escapeHtml(application.guardian_name || "Not provided")} · ${escapeHtml(application.guardian_email || "")}</p>
            <p><strong>Relationship:</strong> ${escapeHtml(application.relationship || "Not provided")} · Consent recorded ${application.guardian_consent_recorded_at ? "yes" : "no"}</p>` : ""}
          <p><strong>Applied:</strong> ${new Date(application.created_at).toLocaleString()}</p>
        </div>${actions}
      </article>`;
    }).join("");
    const rows = applications.map((application) => {
      const profile = application.professional_profile || {};
      const sensitive = application.sensitiveDetails || {};
      const detail = (value) => escapeHtml(value ?? "Not provided");
      const actions = application.status === "pending_review"
        ? `<form class="mock-form educator-review-form" data-form="educator-review" data-application-id="${escapeHtml(application.id)}">
            <label class="mock-field"><span>Decision</span><select name="status"><option value="approved">Approve application</option><option value="rejected">Reject application</option></select></label>
            <label class="mock-field"><span>Review note</span><textarea name="reviewNote" rows="2" maxlength="1000" placeholder="Reason or review notes (optional)"></textarea></label>
            <p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Save decision</button>
          </form>`
        : `<p class="report-copy">${application.review_note ? escapeHtml(application.review_note) : "No review note."}</p>`;
      return `<article class="panel educator-application-card">
        <div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(application.role)} · ${escapeHtml(application.status.replace(/_/g, " "))}</span><h3>${escapeHtml(application.name)}</h3></div><span class="status-chip ${application.status === "approved" ? "status-complete" : application.status === "rejected" ? "status-locked" : "status-progress"}">${escapeHtml(application.status.replace(/_/g, " "))}</span></div>
        <div class="educator-application-details">
          <p><strong>Email:</strong> ${escapeHtml(application.email)} · ${application.email_verified_at ? "verified" : "not verified"}</p><p><strong>Phone:</strong> ${escapeHtml(application.phone_e164)} · ${application.phone_verified_at ? "verified" : "not verified"}</p>
          <p><strong>Registration ID:</strong> ${escapeHtml(application.teacher_registration_id)}</p><p><strong>Qualification:</strong> ${escapeHtml(application.qualification)}</p>
          <p><strong>Institution:</strong> ${escapeHtml(application.institution)}</p><p><strong>Subject:</strong> ${escapeHtml(application.subject_specialization)}</p>
          <p><strong>Experience:</strong> ${escapeHtml(application.experience_years)} years</p><p><strong>Applied:</strong> ${new Date(application.created_at).toLocaleString()}</p>
          <a class="secondary-button" href="/api/educator-applications/${encodeURIComponent(application.id)}/educator-id-document">Review educator ID · ${escapeHtml(application.educator_id_document_name || "document unavailable")}</a>
          <a class="secondary-button" href="/api/educator-applications/${encodeURIComponent(application.id)}/document">Review qualification · ${escapeHtml(application.qualification_document_name)}</a>
          <a class="secondary-button" href="/api/educator-applications/${encodeURIComponent(application.id)}/identity-document">Review national ID · ${escapeHtml(application.identity_document_name || "document unavailable")}</a>
          ${application.profile_photo_name ? `<a class="secondary-button" href="/api/educator-applications/${encodeURIComponent(application.id)}/profile-photo">Review profile image · ${escapeHtml(application.profile_photo_name)}</a>` : ""}
          ${application.background_check_document_name ? `<a class="secondary-button" href="/api/educator-applications/${encodeURIComponent(application.id)}/background-check-document">Review background check · ${escapeHtml(application.background_check_document_name)}</a>` : ""}
        </div>
        <details class="educator-review-details"><summary>Professional profile, identity and payout details</summary>
          <section><h4>Profile and teaching</h4><div class="educator-application-details">
            <p><strong>Display name:</strong> ${detail(profile.displayName)}</p><p><strong>Professional title:</strong> ${detail(profile.professionalTitle)}</p>
            <p><strong>Bio:</strong> ${detail(profile.bio)}</p><p><strong>Location / timezone:</strong> ${detail(profile.city)} · ${detail(profile.timezone)}</p>
            <p><strong>Previous roles:</strong> ${detail(profile.previousRoles)}</p><p><strong>Previous institutions:</strong> ${detail(profile.previousInstitutions)}</p>
            <p><strong>Certifications:</strong> ${detail(profile.certifications)}</p><p><strong>Certificate expiry:</strong> ${detail(profile.certificateExpiry)}</p>
            <p><strong>Grades / levels:</strong> ${detail(profile.gradeLevels)}</p><p><strong>Curriculum experience:</strong> ${detail(profile.curriculumExperience)}</p>
            <p><strong>Teaching languages:</strong> ${detail(profile.teachingLanguages)}</p><p><strong>Teaching mode:</strong> ${detail(profile.teachingMode)}</p>
            <p><strong>Availability:</strong> ${detail(profile.availability)}</p><p><strong>Preferred class size:</strong> ${detail(profile.classSizePreference)}</p>
            <p><strong>Hourly rate:</strong> ${profile.hourlyRate == null ? "Not provided" : `${escapeHtml(profile.hourlyRate)} ${escapeHtml(profile.rateCurrency)}`}</p>
            <p><strong>Awards / publications:</strong> ${detail(profile.awardsPublications)}</p><p><strong>Portfolio:</strong> ${detail(profile.portfolioUrl)}</p>
            <p><strong>References:</strong> ${detail(sensitive.references || "Not provided")}</p><p><strong>Reference-sharing consent:</strong> ${profile.referencesConsent ? "Confirmed" : "Not applicable"}</p>
          </div></section>
          <section><h4>Identity verification</h4><div class="educator-application-details">
            <p><strong>National ID / NIC:</strong> ${detail(sensitive.nationalId)}</p>
          </div></section>
          <section><h4>Bank / payout details</h4><div class="educator-application-details">
            <p><strong>Account holder:</strong> ${detail(sensitive.accountHolderName)}</p><p><strong>Bank:</strong> ${detail(sensitive.bankName)}</p>
            <p><strong>Bank country:</strong> ${detail(sensitive.bankCountry)}</p><p><strong>IBAN / account:</strong> ${detail(sensitive.payoutAccount)}</p>
            <p><strong>Routing code:</strong> ${detail(sensitive.routingCode || "Not provided")}</p><p><strong>SWIFT / BIC:</strong> ${detail(sensitive.swiftBic || "Not provided")}</p>
            <p><strong>Payout currency:</strong> ${detail(sensitive.payoutCurrency)}</p><p><strong>Manual payout consent:</strong> ${profile.payoutConsent ? "Confirmed" : "Not confirmed"}</p>
          </div></section>
          <p class="demo-disclaimer">Identity, reference and bank details are sensitive. Access and use them only for application review and authorized payment processing.</p>
        </details>${actions}
      </article>`;
    }).join("");
    const adminRows = adminData.applications.map((application) => {
      const actions = application.status === "pending_review"
        ? `<form class="mock-form educator-review-form" data-form="admin-review" data-application-id="${escapeHtml(application.id)}">
            <label class="mock-field"><span>Decision</span><select name="status"><option value="approved">Approve admin access</option><option value="rejected">Reject application</option></select></label>
            <label class="mock-field"><span>Assign organization (required to approve)</span><select name="tenantId"><option value="">Choose organization</option>${adminData.tenants.map((tenant) => `<option value="${Number(tenant.id)}">${escapeHtml(tenant.name)} · ${Number(tenant.id)}</option>`).join("")}<option value="new">Create organization from applicant's name</option></select></label>
            <label class="mock-field"><span>Review note</span><textarea name="reviewNote" rows="2" maxlength="1000" placeholder="Reason or review notes (optional)"></textarea></label>
            <p class="mock-feedback" role="status"></p><button class="secondary-button" type="submit">Save Super Admin decision</button>
          </form>`
        : `<p class="report-copy">${application.review_note ? escapeHtml(application.review_note) : "No review note."}${application.tenant_id ? ` · Assigned tenant ${Number(application.tenant_id)}` : ""}</p>`;
      return `<article class="panel educator-application-card">
        <div class="section-heading"><div><span class="tag tag-blue">Tenant admin · ${escapeHtml(application.status.replace(/_/g, " "))}</span><h3>${escapeHtml(application.name)}</h3></div><span class="status-chip ${application.status === "approved" ? "status-complete" : application.status === "rejected" ? "status-locked" : "status-progress"}">${escapeHtml(application.status.replace(/_/g, " "))}</span></div>
        <div class="educator-application-details">
          <p><strong>Email:</strong> ${escapeHtml(application.email)} · ${application.email_verified_at ? "verified" : "not verified"}</p>
          <p><strong>Requested organization:</strong> ${escapeHtml(application.organization_name)}</p>
          <p><strong>Applied:</strong> ${new Date(application.created_at).toLocaleString()}</p>
          <a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/identity-document">Review government ID · ${escapeHtml(application.identity_document_name)}</a>
          <a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/authorization-document">Review organization authorization · ${escapeHtml(application.authorization_document_name)}</a>
          <a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/profile-photo">Review profile photo · ${escapeHtml(application.profile_photo_name)}</a>
        </div>${actions}
      </article>`;
    }).join("");
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(`<div class="sample-banner">${icon("shield")}<span>Approve only after reviewing the submitted profile, required contact verification, and guardian consent for student accounts. Educator documents and payout information remain available in the educator queue.</span></div>
      ${isSystemAdmin ? `<section class="panel">${cardHeader(`Admin access requests · ${adminData.applications.length}`)}<p class="report-copy">Only the Super Admin can approve a tenant-admin request. Approval assigns the selected organization; rejected or pending applicants do not receive admin privileges.</p><div class="educator-application-list">${adminRows || '<p class="empty-state">No admin access requests have been submitted.</p>'}</div></section>` : ""}
      <section class="panel">${cardHeader(`Parent and student applications · ${familyApplications.length}`)}<div class="educator-application-list">${familyRows || '<p class="empty-state">No parent or student account applications have been submitted.</p>'}</div></section>
      <section class="panel">${cardHeader(`Teacher and tutor applications · ${applications.length}`)}<div class="educator-application-list">${rows || '<p class="empty-state">No educator requests have been submitted.</p>'}</div></section>`, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(learningServiceError(error.message), title, subtitle);
  }
}

function renderEducatorOnboardingPage() {
  const account = currentApiUser();
  const status = account?.educator_approval_status;
  const applicationId = account?.educator_application_id;
  const content = status === "profile_incomplete"
    ? `<section class="panel educator-onboarding-panel">${cardHeader("Complete your educator profile")}
        <p>Complete your professional profile, identity check, and payout details. Your documents and payment information are visible only to authorized tenant/system admins for verification and payment processing. Dashboard operations stay locked until an administrator approves your application.</p>
        <form class="mock-form educator-profile-form" data-form="educator-profile" data-application-id="${escapeHtml(applicationId || "")}" enctype="multipart/form-data">
          <fieldset class="educator-profile-section"><legend>Profile and contact</legend><div class="mock-fields">
            <label class="mock-field"><span>Phone number (international format)</span><input type="tel" name="phone" placeholder="+923001234567" pattern="\\+[1-9][0-9]{7,14}" autocomplete="tel" required></label>
            <label class="mock-field"><span>Profile image (optional)</span><input name="profilePhoto" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"><small>JPG or PNG; maximum 10 MB.</small></label>
            <label class="mock-field"><span>Display name</span><input name="displayName" maxlength="100" required></label>
            <label class="mock-field"><span>Professional title</span><input name="professionalTitle" maxlength="120" placeholder="e.g. Mathematics Teacher" required></label>
            <label class="mock-field"><span>City / region</span><input name="city" maxlength="120" required></label>
            <label class="mock-field"><span>Timezone</span><input name="timezone" maxlength="80" placeholder="e.g. Asia/Karachi" required></label>
            <label class="mock-field"><span>Professional bio / teaching philosophy</span><textarea name="bio" rows="4" maxlength="1500" required></textarea></label>
          </div></fieldset>
          <fieldset class="educator-profile-section"><legend>Qualifications and teaching experience</legend><div class="mock-fields">
            <label class="mock-field"><span>Educator registration ID</span><input name="registrationId" maxlength="64" required></label>
            <label class="mock-field"><span>Highest relevant qualification</span><input name="qualification" maxlength="120" placeholder="e.g. B.Ed, M.Ed, subject degree" required></label>
            <label class="mock-field"><span>Institution or awarding body</span><input name="institution" maxlength="160" required></label>
            <label class="mock-field"><span>Teaching subject / specialization</span><input name="subject" maxlength="120" required></label>
            <label class="mock-field"><span>Years of teaching experience</span><input name="experienceYears" type="number" min="0" max="60" step="1" required></label>
            <label class="mock-field"><span>Previous roles / teaching experience</span><textarea name="previousRoles" rows="3" maxlength="2000"></textarea></label>
            <label class="mock-field"><span>Previous schools / institutions</span><textarea name="previousInstitutions" rows="3" maxlength="2000"></textarea></label>
            <label class="mock-field"><span>Certifications and licenses</span><textarea name="certifications" rows="3" maxlength="2000"></textarea></label>
            <label class="mock-field"><span>Relevant certificate expiry date (optional)</span><input name="certificateExpiry" type="date"></label>
            <label class="mock-field"><span>Subjects / grade levels taught</span><input name="gradeLevels" maxlength="300" placeholder="e.g. Mathematics, Grades 6-10" required></label>
            <label class="mock-field"><span>Curriculum / board experience</span><textarea name="curriculumExperience" rows="3" maxlength="1200"></textarea></label>
            <label class="mock-field"><span>Teaching languages</span><input name="teachingLanguages" maxlength="500" placeholder="e.g. English, Urdu" required></label>
            <label class="mock-field"><span>Awards / publications (optional)</span><textarea name="awardsPublications" rows="3" maxlength="1500"></textarea></label>
            <label class="mock-field"><span>Portfolio URL (optional, HTTPS)</span><input name="portfolioUrl" type="url" maxlength="500" placeholder="https://"></label>
          </div></fieldset>
          <fieldset class="educator-profile-section"><legend>Teaching preferences</legend><div class="mock-fields">
            <label class="mock-field"><span>Teaching mode</span><select name="teachingMode" required><option value="">Choose mode</option><option value="online">Online</option><option value="in_person">In person</option><option value="both">Both</option></select></label>
            <label class="mock-field"><span>Availability / working hours</span><textarea name="availability" rows="3" maxlength="1200" placeholder="Include days and times in your timezone" required></textarea></label>
            <label class="mock-field"><span>Preferred maximum class size (optional)</span><input name="classSizePreference" type="number" min="1" max="100" step="1"></label>
            <label class="mock-field"><span>Optional hourly rate</span><input name="hourlyRate" type="number" min="0" max="100000" step="0.01"></label>
            <label class="mock-field"><span>Rate currency</span><select name="rateCurrency" required><option>PKR</option><option>USD</option><option>GBP</option><option>EUR</option><option>AED</option><option>CAD</option><option>AUD</option></select></label>
            <label class="mock-field"><span>Professional references (optional)</span><textarea name="references" rows="3" maxlength="2000" placeholder="Names and work contact details; get their permission first."></textarea></label>
          </div>
          <label class="mock-check educator-confirmation"><input type="checkbox" name="referencesConsent" value="true"><span>I have permission to share the reference contact details entered above.</span></label></fieldset>
          <fieldset class="educator-profile-section"><legend>Identity verification</legend><div class="mock-fields">
            <label class="mock-field"><span>National ID / NIC number</span><input name="nationalId" maxlength="32" autocomplete="off" required></label>
            <label class="mock-field"><span>Educator ID / registration document</span><input name="educatorIdDocument" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required><small>PDF, JPG, or PNG; maximum 10 MB.</small></label>
            <label class="mock-field"><span>Qualification document</span><input name="qualificationDocument" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required><small>PDF, JPG, or PNG; maximum 10 MB.</small></label>
            <label class="mock-field"><span>National ID document</span><input name="identityDocument" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required><small>PDF, JPG, or PNG; maximum 10 MB.</small></label>
            <label class="mock-field"><span>Background-check document (optional)</span><input name="backgroundCheckDocument" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><small>Only provide if applicable; PDF, JPG, or PNG, maximum 10 MB.</small></label>
          </div></fieldset>
          <fieldset class="educator-profile-section"><legend>Bank / payout details</legend><p class="field-hint">Authorized admins can view these details to verify and process educator payments. National ID and payout details are encrypted in storage.</p><div class="mock-fields">
            <label class="mock-field"><span>Account holder name</span><input name="accountHolderName" maxlength="120" autocomplete="name" required></label>
            <label class="mock-field"><span>Bank name</span><input name="bankName" maxlength="120" required></label>
            <label class="mock-field"><span>Bank country</span><input name="bankCountry" maxlength="80" required></label>
            <label class="mock-field"><span>IBAN or account number</span><input name="payoutAccount" maxlength="64" autocomplete="off" required></label>
            <label class="mock-field"><span>Routing / local bank code (if applicable)</span><input name="routingCode" maxlength="40" autocomplete="off"></label>
            <label class="mock-field"><span>SWIFT / BIC (if applicable)</span><input name="swiftBic" maxlength="11" autocomplete="off"></label>
            <label class="mock-field"><span>Payout currency</span><select name="payoutCurrency" required><option>PKR</option><option>USD</option><option>GBP</option><option>EUR</option><option>AED</option><option>CAD</option><option>AUD</option></select></label>
          </div></fieldset>
          <label class="mock-check educator-confirmation"><input type="checkbox" name="payoutConsent" value="true" required><span>I authorize EduPilot and its authorized administrators to view and use these details for manual educator payouts.</span></label>
          <label class="mock-check educator-confirmation"><input type="checkbox" name="detailsConfirmed" value="true" required><span>I confirm that the information and documents above are accurate and belong to me.</span></label>
          <p class="demo-disclaimer">Documents are stored for administrator review and are not independently validated or antivirus-scanned. Bank and identity data are restricted to authorized admins; do not use this local app with real financial details unless the device and database are secured.</p>
          <p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Submit profile for phone verification</button>
        </form></section>`
    : status === "pending_phone_verification"
      ? `<section class="panel educator-onboarding-panel">${cardHeader("Verify your phone number")}
          <p>Enter the 6-digit code sent to ${escapeHtml(account.phone_e164 || account.masked_phone || "your phone")}. In local development, the code is printed in the server terminal.</p>
          <form class="mock-form" data-form="educator-phone-verify" data-application-id="${escapeHtml(applicationId || "")}">
            <label class="mock-field"><span>Phone verification code</span><input name="phoneCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
            <p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Verify and submit for review</button>
            <button class="secondary-button" type="button" data-action="resend-educator-code" data-channel="phone">Resend phone code</button>
          </form></section>`
      : `<section class="panel educator-onboarding-panel educator-pending-panel">${cardHeader(status === "approved" ? "Profile approved" : status === "rejected" ? "Profile not approved" : "Profile under review")}
          <p role="status">${status === "pending_review"
            ? "Your profile and documents have been submitted. Wait until an administrator reviews and approves your profile; educator dashboard operations are locked until then."
            : status === "rejected"
              ? "Your educator profile was not approved. Contact your academy administrator for the review outcome."
              : "Educator application status could not be determined. Please contact an administrator."}</p>
          ${account?.educator_application_status === "rejected" && account.educator_review_note ? `<p>${escapeHtml(account.educator_review_note)}</p>` : ""}
          <button class="secondary-button" type="button" data-action="logout">Log out</button></section>`;
  const title = status === "profile_incomplete" ? "Complete educator profile"
    : status === "pending_phone_verification" ? "Phone verification"
      : "Application status";
  document.querySelector("#app").innerHTML = renderShell(content, title, "EDUCATOR APPLICATION");
}

function renderFamilyAccountOnboardingPage() {
  const account = currentApiUser();
  const role = account?.primary_role || account?.role;
  const status = account?.account_approval_status;
  const applicationId = account?.family_application_id;
  const isStudent = role === "student";
  const profile = account?.profile || {};
  const content = status === "profile_incomplete"
    ? `<section class="panel educator-onboarding-panel">${cardHeader(isStudent ? "Complete learner profile" : "Complete parent/guardian profile")}
        <p>Verify a contact phone number, confirm your profile, and submit it for administrator review. Account features stay locked until approval.${isStudent ? " A parent or guardian may help complete this form." : ""}</p>
        <form class="mock-form" data-form="family-account-profile" data-application-id="${escapeHtml(applicationId || "")}">
          <div class="mock-fields">
            <label class="mock-field"><span>${isStudent ? "Student or guardian phone for OTP" : "Phone number for OTP"} (international format)</span><input type="tel" name="phone" placeholder="+923001234567" pattern="\\+[1-9][0-9]{7,14}" autocomplete="tel" required></label>
            <label class="mock-field"><span>Display name</span><input name="displayName" maxlength="100" value="${escapeHtml(profile.displayName || account.name || "")}" required></label>
            <label class="mock-field"><span>City / region</span><input name="city" maxlength="120" value="${escapeHtml(profile.city || "")}" required></label>
            <label class="mock-field"><span>Timezone</span><input name="timezone" maxlength="80" placeholder="e.g. Asia/Karachi" value="${escapeHtml(profile.timezone || "")}" required></label>
            <label class="mock-field"><span>Preferred language</span><select name="preferredLanguage" required>${["English", "Urdu"].map((language) => `<option ${profile.preferredLanguage === language ? "selected" : ""}>${language}</option>`).join("")}</select></label>
            ${isStudent ? `<label class="mock-field"><span>Grade / year level</span><input name="gradeLevel" maxlength="40" value="${escapeHtml(profile.gradeLevel || "")}" required></label>
              <label class="mock-field"><span>School (optional)</span><input name="schoolName" maxlength="160" value="${escapeHtml(profile.schoolName || "")}"></label>` : ""}
            <label class="mock-check"><input type="checkbox" name="phoneConsent" required><span>I am authorized to receive the verification code at this phone number.</span></label>
            <label class="mock-check"><input type="checkbox" name="profileConfirmed" required><span>I confirm these account profile details are accurate.</span></label>
          </div>
          <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save and send phone code</button></div>
        </form></section>`
    : status === "pending_phone_verification"
      ? `<section class="panel educator-onboarding-panel">${cardHeader("Verify phone number")}
          <p>Enter the 6-digit code sent to ${escapeHtml(account.family_contact_phone || "your phone")}. In local development, the code appears in the server terminal.</p>
          <form class="mock-form" data-form="family-account-phone-verify" data-application-id="${escapeHtml(applicationId || "")}">
            <label class="mock-field"><span>Phone verification code</span><input name="phoneCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
            <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Verify and submit for review</button>
              <button class="secondary-button" type="button" data-action="resend-family-code" data-channel="phone">Resend phone code</button></div>
          </form></section>`
      : `<section class="panel educator-onboarding-panel educator-pending-panel">${cardHeader(status === "rejected" ? "Account not approved" : "Account under review")}
          <p role="status">${status === "pending_review"
            ? "Your profile and contact checks are complete. Wait until an administrator reviews and approves your account; portal operations remain locked."
            : status === "rejected"
              ? "Your account application was not approved. Review the note below or contact your administrator."
              : "Account application status could not be determined. Please contact an administrator."}</p>
          ${account?.family_review_note ? `<p>${escapeHtml(account.family_review_note)}</p>` : ""}
          <button class="secondary-button" type="button" data-action="logout">Log out</button></section>`;
  const title = status === "profile_incomplete" ? "Complete account profile"
    : status === "pending_phone_verification" ? "Phone verification"
      : "Account application status";
  document.querySelector("#app").innerHTML = renderShell(content, title, "PARENT & STUDENT ACCOUNT REVIEW");
}

function formatSchoolworkDate(value) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Invalid date" : date.toLocaleString();
}

function renderSchoolworkFiles(files, submissionId) {
  if (!Array.isArray(files) || !files.length || !submissionId) return "";
  return `<div class="spec-record-actions">${files.map((file) => `<a class="secondary-button" href="/api/schoolwork/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(file.id)}">${escapeHtml(file.name)} · Download</a>`).join("")}</div>`;
}

function renderSchoolworkItem(item, role) {
  const submitted = Boolean(item.submission_id);
  const status = item.submission_status === "graded"
    ? `Reviewed · ${item.score}/${item.max_score}`
    : item.submission_status === "needs_revision" ? "Revision requested"
      : item.submission_status === "submitted" ? "Awaiting educator review" : "Not submitted";
  const statusClass = item.submission_status === "graded" ? "status-complete"
    : item.submission_status ? "status-progress" : "status-locked";
  const schedule = item.kind === "exam"
    ? `Opens ${formatSchoolworkDate(item.starts_at)} · closes ${formatSchoolworkDate(item.due_at)}`
    : `Due ${formatSchoolworkDate(item.due_at)}`;
  const isManager = ["teacher", "tutor", "admin", "system"].includes(role);
  const canSubmit = role === "student" && (!submitted || item.submission_status === "needs_revision");
  const examOpen = item.kind !== "exam"
    || (Date.now() >= new Date(item.starts_at).getTime() && Date.now() <= new Date(item.due_at).getTime());
  const learnerAction = canSubmit && examOpen
    ? `<form class="mock-form schoolwork-submit-form" data-form="schoolwork-submit" data-item-id="${escapeHtml(item.id)}">
        <label class="mock-field"><span>Written response</span><textarea name="responseText" rows="3" maxlength="20000" placeholder="Write your response, or attach a file"></textarea></label>
        <label class="mock-field"><span>Attach files · up to 5 files, 10 MB each</span><input name="files" type="file" multiple></label>
        <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${submitted ? "Resubmit revised work" : "Submit work"}</button></div>
      </form>`
    : canSubmit && !examOpen
      ? `<p class="field-hint">Exam submissions are available only during the scheduled window.</p>`
      : "";
  const reviewForm = isManager && item.submission_status === "submitted"
    ? (() => {
      const criteria = Array.isArray(item.rubric_criteria) && item.rubric_criteria.length
        ? item.rubric_criteria
        : [{ criterion: "Overall quality", maxPoints: Number(item.max_score) }];
      return `<form class="mock-form schoolwork-review-form" data-form="schoolwork-review" data-submission-id="${escapeHtml(item.submission_id)}" data-max-score="${escapeHtml(item.max_score)}">
        <div class="mock-fields">
          <label class="mock-field"><span>Review decision</span><select name="decision" required><option value="graded">Grade and release mark</option><option value="needs_revision">Request revision</option></select></label>
          ${criteria.map((criterion, index) => `<label class="mock-field"><span>${escapeHtml(criterion.criterion)} · out of ${escapeHtml(criterion.maxPoints)}</span><input name="rubricScores" data-rubric-score type="number" min="0" max="${escapeHtml(criterion.maxPoints)}" value="0" required aria-label="${escapeHtml(criterion.criterion)} score"></label>`).join("")}
          <label class="mock-field"><span>Feedback</span><textarea name="feedback" rows="2" maxlength="2000" required></textarea></label>
        </div>
        <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save review</button></div>
      </form>`;
    })()
    : "";
  const rubricFeedback = item.rubric_scores?.length
    ? `<p class="field-hint">Rubric: ${item.rubric_scores.map((score, index) => {
      const criterion = item.rubric_criteria?.[index];
      return `${escapeHtml(criterion?.criterion || `Criterion ${index + 1}`)} ${escapeHtml(score)}/${escapeHtml(criterion?.maxPoints ?? "")}`;
    }).join(" · ")}</p>`
    : "";
  const response = submitted && item.response_text
    ? `<p class="report-copy"><strong>Submission:</strong> ${escapeHtml(item.response_text)}</p>`
    : "";
  const feedback = item.feedback
    ? `<p class="report-copy"><strong>Educator feedback:</strong> ${escapeHtml(item.feedback)}</p>`
    : "";
  return `<article class="panel schoolwork-record">
    <div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(item.subject)} · ${escapeHtml(item.grade)} · ${escapeHtml(item.kind)}</span><h2>${escapeHtml(item.title)}</h2></div><span class="status-chip ${statusClass}">${escapeHtml(status)}</span></div>
    <p>${escapeHtml(item.course_title)} · ${escapeHtml(item.learner_name)} · ${escapeHtml(schedule)} · Maximum ${escapeHtml(item.max_score)} points${item.is_late ? " · Submitted late" : ""}</p>
    ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
    ${response}
    ${rubricFeedback}
    ${item.submitted_at ? `<p class="field-hint">Submitted ${formatSchoolworkDate(item.submitted_at)}${item.reviewed_at ? ` · reviewed ${formatSchoolworkDate(item.reviewed_at)}` : ""}</p>` : ""}
    ${feedback}
    ${renderSchoolworkFiles(item.submission_files, item.submission_id)}
    ${learnerAction}${reviewForm}
  </article>`;
}

function renderSchoolworkReport(rows, role) {
  schoolworkReportRows = rows;
  const grouped = new Map();
  for (const row of rows) {
    const key = String(row.learner_id);
    if (!grouped.has(key)) grouped.set(key, { name: row.learner_name, records: [] });
    grouped.get(key).records.push(row);
  }
  const learnerReports = [...grouped.values()].map(({ name, records }) => `
    <section class="panel schoolwork-report-card">
      <div class="section-heading"><h2>${escapeHtml(name)} · Unofficial report</h2><span class="status-chip status-complete">${records.length} reviewed mark${records.length === 1 ? "" : "s"}</span></div>
      <div class="spec-record-list">${records.map((row) => `<article class="spec-record">
        <span class="spec-record-copy"><strong>${escapeHtml(row.course_title)} · ${escapeHtml(row.title)}</strong>
        <small>${escapeHtml(row.subject)} · ${escapeHtml(row.kind)} · ${row.score}/${row.max_score} · Reviewed ${formatSchoolworkDate(row.reviewed_at)}</small>
        ${row.feedback ? `<small>Feedback: ${escapeHtml(row.feedback)}</small>` : ""}</span>
      </article>`).join("")}</div>
      <p class="demo-disclaimer">Reviewed marks are shown individually; no weighted average or official grade is calculated.</p>
    </section>`).join("");
  return `<section class="sample-banner">${icon("shield")}<span>Unofficial report cards contain only educator-reviewed marks for learners you are authorized to view. They are not certified transcripts or official school records.</span></section>
    <div class="spec-record-actions"><button class="secondary-button" type="button" data-action="schoolwork-download-report" ${rows.length ? "" : "disabled"}>Download unofficial report CSV</button></div>
    ${learnerReports || `<section class="panel"><h2>No reviewed marks yet</h2><p>${role === "parent" ? "Reviewed records for actively linked learners will appear here." : "Educator-reviewed marks will appear here. Unsubmitted and provisional work is excluded."}</p></section>`}`;
}

async function renderContentIntakePage(route) {
  const app = document.querySelector("#app");
  const title = route === "content-ingestion" ? "Content intake" : "Content review queue";
  const subtitle = "CLAMAV-SCANNED UPLOADS · HUMAN RIGHTS REVIEW · NOT AUTO-PUBLISHED";
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading scanned content records…</p></section>', title, subtitle);
  try {
    const data = await edupilotApi.request("/api/content-intake");
    const items = data.items || [];
    const rows = items.map((item) => {
      const details = `${item.board} · ${item.grade} · ${item.subject} · ${item.chapter_edition} · License: ${item.license_reference} · ${item.original_name} (${item.size_bytes} bytes)`;
      const controls = route === "content-approval" && item.status === "pending_review"
        ? `<label class="mock-field"><span>Reviewer note</span><input id="content-review-note-${escapeHtml(item.id)}" maxlength="1000" placeholder="Rights, quality, and alignment notes"></label>
          <div class="spec-record-actions"><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="approve">Approve for internal use</button><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="revision">Request revision</button><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="reject">Reject</button></div>`
        : "";
      return `<article class="panel"><div class="section-heading"><h3>${escapeHtml(item.chapter_edition)}</h3><span class="status-chip ${demoStatusClass(item.status)}">${escapeHtml(item.status.replaceAll("_", " "))}</span></div><p>${escapeHtml(details)}</p><p class="report-copy">Malware scan: ${escapeHtml(item.scan_status)} · Submitted by ${escapeHtml(item.creator_name)} · ${new Date(item.created_at).toLocaleString()}${item.reviewer_name ? ` · Reviewed by ${escapeHtml(item.reviewer_name)}` : ""}${item.reviewer_note ? ` · Note: ${escapeHtml(item.reviewer_note)}` : ""}</p><a class="secondary-button" href="/api/content-intake/${encodeURIComponent(item.id)}/file">Download scanned file</a>${controls}</article>`;
    }).join("");
    const intakeForm = route === "content-ingestion"
      ? `<section class="panel"><h2>Submit a licensed learning resource</h2><p>Files are scanned by the local ClamAV service before they are stored. Clean files enter a human review queue and are not published or embedded automatically.</p><form class="mock-form" data-form="content-intake"><div class="mock-fields">
          <label class="mock-field"><span>Resource file · PDF, DOC/DOCX, RTF, or TXT · 10 MB maximum</span><input name="file" type="file" accept=".pdf,.doc,.docx,.rtf,.txt" required></label>
          <label class="mock-field"><span>Board or curriculum</span><input name="board" maxlength="100" required></label>
          <label class="mock-field"><span>Grade</span><input name="grade" maxlength="40" required></label>
          <label class="mock-field"><span>Subject</span><input name="subject" maxlength="100" required></label>
          <label class="mock-field"><span>Chapter and edition</span><input name="chapterEdition" maxlength="160" required></label>
          <label class="mock-field"><span>License or permission reference</span><textarea name="licenseReference" rows="3" maxlength="1000" required></textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Scan and queue for review</button></div></form></section>`
      : "";
    const content = `<div class="sample-banner">${icon("shield")}<span>Only files with a clean ClamAV scan enter this queue. Virus scanning does not verify copyright, curriculum alignment, accuracy, or safety. Approval permits internal review only; publishing remains a separate action.</span></div>
      ${intakeForm}<section class="panel"><h2>${route === "content-ingestion" ? "Submitted content" : "Review content"}</h2><div class="spec-record-list">${rows || '<p class="empty-state">No content has been submitted in this tenant.</p>'}</div></section>`;
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Content service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`, title, subtitle);
  }
}

async function renderHomeLegacyRecordsPage(route) {
  const app = document.querySelector("#app");
  const kind = route === "home-legacy-assignments" ? "assignment" : "exam";
  const title = kind === "assignment" ? "Home School assignments" : "Home School mock exams";
  const subtitle = "PARENT-ACCOUNT RECORDS · SEPARATE FROM SHARED COURSE SCHOOLWORK";
  if (currentApiUser()?.role !== "parent") {
    app.innerHTML = renderShell('<section class="panel home-gate"><h2>Parent account required</h2><p>Sign in with an approved parent account to manage private Home School records.</p><a class="button button-primary" href="#parent-login">Parent sign in</a></section>', title, subtitle);
    return;
  }
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading Home School records…</p></section>', title, subtitle);
  try {
    const data = await edupilotApi.request(`/api/home-school/legacy-records?kind=${kind}`);
    const records = data.records || [];
    const rows = records.map((record) => {
      const details = record.details || {};
      const score = details.score === undefined ? "" : ` · Result: ${details.score}/${details.maxScore} (family-entered, not official)`;
      let action = "";
      if (kind === "assignment" && record.status === "planned") {
        action = `<form class="mock-form" data-form="home-legacy-record-action" data-record-id="${escapeHtml(record.id)}" data-action-kind="submit"><label class="mock-field"><span>Learner response</span><textarea name="response" rows="3" maxlength="5000" required></textarea></label><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save submission</button></div></form>`;
      } else if (kind === "assignment" && record.status === "submitted") {
        action = `<button class="secondary-button" type="button" data-action="home-legacy-complete" data-record-id="${escapeHtml(record.id)}">Mark completed by family</button>`;
      } else if (kind === "exam" && details.score === undefined) {
        action = `<form class="mock-form" data-form="home-legacy-record-action" data-record-id="${escapeHtml(record.id)}" data-action-kind="record-result"><div class="mock-fields"><label class="mock-field"><span>Result score</span><input name="score" type="number" min="0" max="${Number(details.maxScore)}" step="1" required></label><label class="mock-field"><span>Family review note</span><input name="note" maxlength="1000"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Record result</button></div></form>`;
      }
      const detailLine = `${record.subject} · ${record.event_date ? String(record.event_date).slice(0, 10) : "No date"}${details.instructions ? ` · ${details.instructions}` : ""}${kind === "exam" ? ` · ${details.questionCount} questions · ${details.examType}` : ""}${score}`;
      return `<article class="panel"><div class="section-heading"><div><h3>${escapeHtml(record.title)}</h3><small>${escapeHtml(record.learner_name)}</small></div><span class="status-chip ${demoStatusClass(record.status)}">${escapeHtml(record.status)}</span></div><p>${escapeHtml(detailLine)}</p>${details.resultNote ? `<p class="report-copy">Review note: ${escapeHtml(details.resultNote)}</p>` : ""}${action}</article>`;
    }).join("");
    const examForm = kind === "exam";
    const createForm = `<section class="panel"><h2>${examForm ? "Schedule a family mock exam" : "Create a Home School assignment"}</h2><p>Records are private to this parent account. Learner names are family-entered labels, not verified identities. ${examForm ? "This records a mock exam and its result; it is not an online test engine or an official grade." : "These assignments are separate from educator-published shared course schoolwork."}</p>
      <form class="mock-form" data-form="home-legacy-create" data-record-kind="${kind}"><div class="mock-fields">
        <label class="mock-field"><span>Learner name</span><input name="learnerName" maxlength="100" required></label>
        <label class="mock-field"><span>${examForm ? "Exam title" : "Assignment title"}</span><input name="title" maxlength="160" required></label>
        <label class="mock-field"><span>Subject</span><input name="subject" maxlength="100" required></label>
        <label class="mock-field"><span>${examForm ? "Exam date" : "Due date"}</span><input name="date" type="date" required></label>
        ${examForm ? `<label class="mock-field"><span>Mock exam type</span><select name="examType"><option>Practice test</option><option>Revision check</option><option>Term preparation</option></select></label><label class="mock-field"><span>Question count</span><input name="questionCount" type="number" min="1" max="200" value="10" required></label>` : ""}
        <label class="mock-field"><span>Maximum points</span><input name="maxScore" type="number" min="1" max="1000" value="10" required></label>
        <label class="mock-field"><span>${examForm ? "Topics and notes" : "Instructions"}</span><textarea name="instructions" rows="3" maxlength="1000"></textarea></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${examForm ? "Schedule mock exam" : "Create assignment"}</button></div></form></section>`;
    const content = `<div class="sample-banner">${icon("shield")}<span>Saved to PostgreSQL under the signed-in parent account. These records are isolated from the shared assignments/exams service and do not create official grades, school enrollment, or verified learner identity.</span></div>
      ${createForm}<section class="panel"><h2>${examForm ? "Mock exams and results" : "Assignments and submissions"}</h2><div class="spec-record-list">${rows || '<p class="empty-state">No family-created records yet.</p>'}</div></section>`;
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Home School record service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`, title, subtitle);
  }
}

async function renderSchoolworkPage(route) {
  const app = document.querySelector("#app");
  const title = route === "assignments-hub" ? "Assignments and homework" : "Exams and report cards";
  const subtitle = "SHARED COURSE WORKFLOW · REVIEWED SCORES ONLY · UNOFFICIAL RECORDS";
  const role = currentApiUser()?.role || sessionStorage.getItem("edupilotRole");
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading shared schoolwork…</p></section>', title, subtitle);
  try {
    const kind = route === "assignments-hub" ? "assignment" : "exam";
    const [itemData, coursesData, reportsData] = await Promise.all([
      edupilotApi.request(`/api/schoolwork?kind=${kind}`),
      ["teacher", "tutor", "admin", "system"].includes(role)
        ? edupilotApi.request("/api/schoolwork/courses")
        : Promise.resolve({ courses: [] }),
      route === "exams-reports"
        ? edupilotApi.request("/api/schoolwork/reports")
        : Promise.resolve({ rows: [] }),
    ]);
    const manager = ["teacher", "tutor", "admin", "system"].includes(role);
    const courses = coursesData.courses.filter((course) => course.enrolled_learners > 0);
    const courseOptions = courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(course.title)} · ${escapeHtml(course.subject)} · ${course.enrolled_learners} learner${course.enrolled_learners === 1 ? "" : "s"}</option>`).join("");
    let createForm = "";
    if (manager) {
      createForm = courses.length ? `<section class="panel">
        <h2>${kind === "assignment" ? "Publish an assignment" : "Schedule an exam"}</h2>
        <p>Published work is assigned to all approved learners actively enrolled in the selected course. Their linked parents can view progress and reviewed marks.</p>
        <form class="mock-form" data-form="schoolwork-create" data-kind="${kind}">
          <div class="mock-fields">
            <label class="mock-field"><span>Course</span><select name="courseId" required>${courseOptions}</select></label>
            <label class="mock-field"><span>Title</span><input name="title" maxlength="180" required></label>
            <label class="mock-field"><span>Description / instructions</span><textarea name="description" rows="3" maxlength="4000"></textarea></label>
            ${kind === "exam" ? '<label class="mock-field"><span>Exam opens</span><input name="startsAt" type="datetime-local" required></label>' : ""}
            <label class="mock-field"><span>${kind === "exam" ? "Exam closes" : "Due date and time"}</span><input name="dueAt" type="datetime-local" required></label>
            <label class="mock-field"><span>Maximum points</span><input name="maxScore" type="number" min="1" max="1000" value="100" required></label>
            <label class="mock-field"><span>Rubric criteria · one per line as criterion | points</span><textarea name="rubricCriteria" rows="3" placeholder="Accuracy | 60&#10;Explanation | 40"></textarea><small class="field-hint">Point values must total the maximum score. Leave blank for one overall-quality criterion.</small></label>
          </div>
          <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">${kind === "exam" ? "Publish exam" : "Publish assignment"}</button></div>
        </form>
      </section>` : `<section class="panel"><h2>No available course roster</h2><p>Only published courses assigned to your educator account with approved, enrolled learners can receive schoolwork.</p></section>`;
    }
    const records = itemData.items.map((item) => renderSchoolworkItem(item, role)).join("");
    const report = route === "exams-reports" ? renderSchoolworkReport(reportsData.rows, role) : "";
    const content = `<section class="sample-banner">${icon("shield")}<span>Assignments, submissions, feedback, and marks are shared through the EduPilot Homeschooling service. Marks are educational records only; this feature does not issue official grades or certificates.</span></section>
      ${createForm}
      <section class="schoolwork-record-list">${records || `<section class="panel"><h2>No ${kind === "assignment" ? "assignments" : "exams"} available</h2><p>${role === "parent" ? "Work assigned to your actively linked learners will appear here." : role === "student" ? "Work assigned to your enrolled courses will appear here." : "Published schoolwork and learner submissions for your assigned courses will appear here."}</p></section>`}</section>
      ${report}`;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    app.innerHTML = renderShell(`<section class="panel"><h2>Unable to load schoolwork</h2><p role="alert">${escapeHtml(error.message)}</p><button class="secondary-button" type="button" data-action="reload-workspace">Try again</button></section>`, title, subtitle);
  }
}

const academyOperationalRoutes = new Set([
  "tutor-dashboard", "tutor-roster", "tutor-scheduling", "rubric-workspace",
  "curriculum-catalog", "question-bank", "question-editor", "assessment-blueprint",
  "assessment-studio", "academy-overview", "enrollment-admin", "tutor-assignments",
]);

const academyOperationalTitles = {
  "tutor-dashboard": "Tutor dashboard",
  "tutor-roster": "Educator roster",
  "tutor-scheduling": "Tutor class scheduling",
  "rubric-workspace": "Educator review workspace",
  "curriculum-catalog": "Curriculum objectives",
  "question-bank": "Question bank",
  "question-editor": "Question editor",
  "assessment-blueprint": "Assessment blueprint",
  "assessment-studio": "Assessment studio",
  "academy-overview": "Academy overview",
  "enrollment-admin": "Enrollment administration",
  "tutor-assignments": "Tutor assignments",
};

function academyOpsForm(op, id, fields, submitLabel) {
  return `<form class="mock-form" data-form="academy-ops" data-op="${escapeHtml(op)}"${id ? ` data-id="${escapeHtml(id)}"` : ""}>
    <div class="mock-fields">${fields}</div>
    <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">${escapeHtml(submitLabel)}</button></div>
  </form>`;
}

function academyOptions(items, valueKey, labelFor, placeholder) {
  return `<option value="">${escapeHtml(placeholder)}</option>${items.map((item) =>
    `<option value="${escapeHtml(item[valueKey])}">${escapeHtml(labelFor(item))}</option>`,
  ).join("")}`;
}

function academyStatusChip(status) {
  const classes = {
    approved: "status-complete",
    published: "status-complete",
    active: "status-complete",
    in_review: "status-progress",
    draft: "status-locked",
    rejected: "status-locked",
    withdrawn: "status-locked",
  };
  return `<span class="status-chip ${classes[status] || "status-progress"}">${escapeHtml(String(status).replaceAll("_", " "))}</span>`;
}

function academyReviewControls(kind, record, userId) {
  if (record.status === "in_review" && String(record.assigned_reviewer) === String(userId)) {
    return academyOpsForm(`review-${kind}`, record.id, `
      <label class="mock-field"><span>Decision</span><select name="decision" required><option value="approved">Approve</option><option value="rejected">Return for changes</option></select></label>
      <label class="mock-field"><span>Review note</span><textarea name="reviewerNote" rows="2" maxlength="2000" required></textarea></label>`, "Save review");
  }
  if (["draft", "rejected"].includes(record.status) && String(record.created_by) === String(userId)) {
    return `<a class="field-hint" href="#${escapeHtml(kind === "objective" ? "curriculum-catalog" : kind === "question" ? "question-editor" : "assessment-blueprint")}">Edit this record in its authoring workspace before resubmitting.</a>`;
  }
  return "";
}

async function renderAcademyOperationsPage(route) {
  const app = document.querySelector("#app");
  const title = academyOperationalTitles[route] || "Academy operations";
  const account = currentApiUser();
  if (!account) {
    app.innerHTML = renderShell('<section class="panel"><h2>Sign in to continue</h2><p>Academy records are available to authorized account roles.</p><a class="button button-primary" href="#login">Sign in</a></section>', title, "LIVE ACADEMY RECORDS");
    return;
  }
  app.innerHTML = renderShell('<section class="panel"><p role="status">Loading live academy records…</p></section>', title, "POSTGRESQL RECORDS · TENANT-SCOPED ACCESS");
  try {
    let content = "";
    const role = account.role;
    const userId = account.id;
    if (route === "tutor-scheduling") {
      await refreshLiveClasses();
      const livePage = renderLiveLearningPage("live-classes");
      content = livePage?.content ?? '<section class="panel"><h2>Unable to load class schedule</h2></section>';
    } else if (route === "tutor-roster") {
      const data = await edupilotApi.request("/api/learning/roster");
      const groups = new Map();
      for (const row of data.roster) {
        if (!groups.has(row.course_id)) groups.set(row.course_id, { title: row.course_title, subject: row.subject, grade: row.grade, learners: [] });
        groups.get(row.course_id).learners.push(row);
      }
      const rows = [...groups.values()].map((group) => `<section class="panel"><div class="section-heading"><div><h2>${escapeHtml(group.title)}</h2><p>${escapeHtml(group.subject)} · ${escapeHtml(group.grade)}</p></div><span class="status-chip status-complete">${group.learners.length} active learner${group.learners.length === 1 ? "" : "s"}</span></div>
        <div class="spec-record-list">${group.learners.map((learner) => `<article class="spec-record"><span class="spec-record-mark">${icon("users")}</span><span class="spec-record-copy"><strong>${escapeHtml(learner.learner_name)}</strong><small>${escapeHtml(learner.learner_email)} · enrolled ${escapeHtml(new Date(learner.enrolled_at).toLocaleDateString())}</small></span>${academyStatusChip(learner.enrollment_status)}</article>`).join("")}</div></section>`).join("");
      content = `<div class="sample-banner">${icon("shield")}<span>Roster entries come from approved learners with active enrollments in courses assigned to your educator account.</span></div>${rows || '<section class="panel"><h2>No assigned learners</h2><p>Approved learners appear here after enrollment in your published course.</p></section>'}`;
    } else if (route === "tutor-dashboard") {
      const roster = await edupilotApi.request("/api/learning/roster");
      const assignments = roster.roster;
      const courseCount = new Set(assignments.map((row) => row.course_id)).size;
      const reviewData = ["teacher", "tutor", "admin"].includes(role)
        ? await edupilotApi.request("/api/learning/reviews")
        : { reviews: [] };
      const schoolwork = ["teacher", "tutor", "admin"].includes(role)
        ? await edupilotApi.request("/api/schoolwork?kind=assignment")
        : { items: [] };
      const pendingAssignments = schoolwork.items.filter((item) => item.submission_status === "submitted").length;
      content = `<div class="sample-banner">${icon("shield")}<span>Live operational summary from assigned courses, approved enrollments, submitted work, and assessment reviews.</span></div>
        <div class="spec-stats"><article class="spec-stat-card"><strong>${courseCount}</strong><small>Assigned courses</small></article><article class="spec-stat-card"><strong>${assignments.length}</strong><small>Active learners</small></article><article class="spec-stat-card"><strong>${reviewData.reviews.length + pendingAssignments}</strong><small>Items awaiting review</small></article></div>
        <section class="panel"><h2>Educator actions</h2><div class="spec-record-actions"><a class="secondary-button" href="#tutor-roster">Open learner roster ${icon("arrow")}</a><a class="secondary-button" href="#tutor-scheduling">Schedule a live class ${icon("arrow")}</a><a class="secondary-button" href="#rubric-workspace">Review submitted work ${icon("arrow")}</a><a class="secondary-button" href="#marking-queue">Review assessment attempts ${icon("arrow")}</a></div></section>
        <section class="panel"><h2>Recent course roster</h2><div class="spec-record-list">${assignments.slice(0, 8).map((row) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(row.learner_name)}</strong><small>${escapeHtml(row.course_title)} · ${escapeHtml(row.subject)} · ${escapeHtml(row.grade)}</small></span>${academyStatusChip(row.enrollment_status)}</article>`).join("") || '<p class="empty-state">No learners are enrolled in your assigned courses yet.</p>'}</div></section>`;
    } else if (route === "rubric-workspace") {
      const [schoolwork, reviews] = await Promise.all([
        edupilotApi.request("/api/schoolwork?kind=assignment"),
        ["teacher", "tutor", "admin"].includes(role) ? edupilotApi.request("/api/learning/reviews") : Promise.resolve({ reviews: [] }),
      ]);
      const submitted = schoolwork.items.filter((item) => item.submission_status === "submitted");
      content = `<div class="sample-banner">${icon("shield")}<span>Scores and feedback are written to shared schoolwork records. This workspace reviews written assignment submissions; objective assessment attempts use the linked marking queue.</span></div>
        <section class="panel"><div class="section-heading"><h2>Written work awaiting review</h2><span class="status-chip status-progress">${submitted.length} submitted</span></div>
          <div class="schoolwork-record-list">${submitted.map((item) => renderSchoolworkItem(item, role)).join("") || '<p class="empty-state">No submitted assignment work is waiting for review.</p>'}</div></section>
        <section class="panel"><h2>Objective assessment attempts</h2><p>${reviews.reviews.length} attempts are waiting for an educator decision.</p><a class="button button-primary" href="#marking-queue">Open assessment marking queue ${icon("arrow")}</a></section>`;
    } else if (route === "curriculum-catalog") {
      const [data, reviewersData] = await Promise.all([
        edupilotApi.request("/api/academy/curriculum-objectives"),
        edupilotApi.request("/api/academy/operations/reviewers"),
      ]);
      const reviewers = reviewersData.reviewers.filter((reviewer) => String(reviewer.id) !== String(userId));
      const records = data.objectives.map((record) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(record.board)} · ${escapeHtml(record.grade)} · ${escapeHtml(record.subject)}</span><h2>${escapeHtml(record.topic || "Learning objective")}</h2></div>${academyStatusChip(record.status)}</div>
        <p>${escapeHtml(record.objective)}</p><p class="field-hint">Created by ${escapeHtml(record.author_name)}${record.reviewer_name ? ` · reviewer ${escapeHtml(record.reviewer_name)}` : ""}${record.reviewer_note ? ` · note: ${escapeHtml(record.reviewer_note)}` : ""}</p>
        ${record.status === "approved" ? '<p class="field-hint">Approved in this tenant’s review workflow; this is not an external board accreditation.</p>' : ""}
        ${academyReviewControls("objective", record, userId)}
        ${["draft", "rejected"].includes(record.status) && String(record.created_by) === String(userId) ? academyOpsForm("submit-objective", record.id, `<label class="mock-field"><span>Assign reviewer</span><select name="reviewerId" required>${academyOptions(reviewers, "id", (item) => `${item.name} · ${item.role}`, "Choose reviewer")}</select></label>`, "Submit for review") : ""}</article>`).join("");
      const createForm = academyOpsForm("create-objective", "", `
        <label class="mock-field"><span>Board / framework</span><input name="board" maxlength="120" required></label>
        <label class="mock-field"><span>Grade</span><input name="grade" maxlength="60" required></label>
        <label class="mock-field"><span>Subject</span><input name="subject" maxlength="120" required></label>
        <label class="mock-field"><span>Topic / chapter</span><input name="topic" maxlength="180"></label>
        <label class="mock-field"><span>Objective</span><textarea name="objective" rows="3" maxlength="1000" required></textarea></label>`, "Save objective draft");
      content = `<section class="panel"><h2>Add curriculum objective</h2><p>New objectives start as drafts and must be reviewed before questions can reference them. Approval is an internal workflow, not official curriculum endorsement.</p>${createForm}</section>${records || '<section class="panel"><p class="empty-state">No curriculum objectives recorded for this tenant.</p></section>'}`;
    } else if (route === "question-bank" || route === "question-editor") {
      const [data, objectivesData, reviewersData] = await Promise.all([
        edupilotApi.request("/api/academy/questions"),
        edupilotApi.request("/api/academy/curriculum-objectives"),
        edupilotApi.request("/api/academy/operations/reviewers"),
      ]);
      const approvedObjectives = objectivesData.objectives.filter((item) => item.status === "approved");
      const reviewers = reviewersData.reviewers.filter((reviewer) => String(reviewer.id) !== String(userId));
      const records = data.questions.map((record) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(record.board)} · ${escapeHtml(record.grade)} · ${escapeHtml(record.subject)} · ${escapeHtml(record.difficulty)}</span><h2>${escapeHtml(record.prompt)}</h2></div>${academyStatusChip(record.status)}</div>
        <ol>${record.choices.map((choice, index) => `<li>${escapeHtml(choice)}${index === record.answer_index ? " · correct answer" : ""}</li>`).join("")}</ol>
        <p>${escapeHtml(record.objective)}</p>${record.explanation ? `<p class="field-hint">Explanation: ${escapeHtml(record.explanation)}</p>` : ""}
        ${record.source_reference ? `<p class="field-hint">Source: ${escapeHtml(record.source_reference)}</p>` : ""}
        ${record.reviewer_note ? `<p class="field-hint">Review note: ${escapeHtml(record.reviewer_note)}</p>` : ""}
        ${academyReviewControls("question", record, userId)}
        ${["draft", "rejected"].includes(record.status) && String(record.created_by) === String(userId) ? academyOpsForm("submit-question", record.id, `<label class="mock-field"><span>Assign reviewer</span><select name="reviewerId" required>${academyOptions(reviewers, "id", (item) => `${item.name} · ${item.role}`, "Choose reviewer")}</select></label>`, "Submit for review") : ""}</article>`).join("");
      let editor = "";
      if (route === "question-editor") {
        const objectiveOptions = approvedObjectives.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(`${item.board} · ${item.grade} · ${item.subject} · ${item.topic || item.objective}`)}</option>`).join("");
        editor = `<section class="panel"><h2>Create a question</h2><p>Only questions linked to an internally approved objective can be saved. Source citations are retained for review; licensing must still be verified by your organization.</p>${approvedObjectives.length ? academyOpsForm("create-question", "", `
          <label class="mock-field"><span>Approved objective</span><select name="objectiveId" required><option value="">Choose objective</option>${objectiveOptions}</select></label>
          <label class="mock-field"><span>Question prompt</span><textarea name="prompt" rows="3" maxlength="1000" required></textarea></label>
          <label class="mock-field"><span>Answer choices · one per line</span><textarea name="choices" rows="4" required></textarea></label>
          <label class="mock-field"><span>Correct choice number</span><input name="answerIndex" type="number" min="1" value="1" required><small class="field-hint">Count from 1, in the same order as the choices.</small></label>
          <label class="mock-field"><span>Explanation</span><textarea name="explanation" rows="2" maxlength="2000"></textarea></label>
          <label class="mock-field"><span>Source reference</span><input name="sourceReference" maxlength="500"></label>
          <label class="mock-field"><span>Difficulty</span><select name="difficulty"><option value="introductory">Introductory</option><option value="standard" selected>Standard</option><option value="advanced">Advanced</option></select></label>`, "Save question draft") : '<p class="empty-state">Approve a curriculum objective before authoring a question.</p>'}</section>`;
      }
      content = `${editor}<section class="panel"><div class="section-heading"><h2>${route === "question-bank" ? "Question bank records" : "Recent questions"}</h2><a class="secondary-button" href="#${route === "question-bank" ? "question-editor" : "question-bank"}">${route === "question-bank" ? "Create question" : "Open question bank"} ${icon("arrow")}</a></div><p>Answer keys are visible only to authorized educator and content roles.</p></section>${records || '<section class="panel"><p class="empty-state">No questions have been added to this tenant’s question bank.</p></section>'}`;
    } else if (route === "assessment-blueprint" || route === "assessment-studio") {
      const [blueprintData, questionsData, reviewersData, coursesData] = await Promise.all([
        edupilotApi.request("/api/academy/assessment-blueprints"),
        edupilotApi.request("/api/academy/questions"),
        edupilotApi.request("/api/academy/operations/reviewers"),
        edupilotApi.request("/api/academy/operations/courses"),
      ]);
      const approvedQuestions = questionsData.questions.filter((question) => question.status === "approved");
      const courses = coursesData.courses || [];
      const reviewersDataItems = reviewersData.reviewers.filter((reviewer) => String(reviewer.id) !== String(userId));
      const questionSelect = approvedQuestions.map((question) => `<option value="${escapeHtml(question.id)}">${escapeHtml(`${question.subject} · ${question.grade} · ${question.prompt}`)}</option>`).join("");
      const courseSelect = courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(`${course.title} · ${course.subject} · ${course.grade}`)}</option>`).join("");
      const createBlueprint = courses.length && approvedQuestions.length ? academyOpsForm("create-blueprint", "", `
        <label class="mock-field"><span>Published course</span><select name="courseId" required><option value="">Choose course</option>${courseSelect}</select></label>
        <label class="mock-field"><span>Assessment title</span><input name="title" maxlength="180" required></label>
        <label class="mock-field"><span>Assessment type</span><select name="kind"><option value="practice">Practice</option><option value="assessment">Assessment</option></select></label>
        <label class="mock-field"><span>Blueprint version</span><input name="version" type="number" min="1" max="1000" value="1" required></label>
        <label class="mock-field"><span>Approved questions</span><select name="questionIds" multiple required size="6">${questionSelect}</select><small class="field-hint">Select 1–50 questions. Use Ctrl or Command to select multiple.</small></label>
        <label class="mock-field"><span>Assign independent reviewer</span><select name="reviewerId" required>${academyOptions(reviewersDataItems, "id", (item) => `${item.name} · ${item.role}`, "Choose reviewer")}</select></label>`, "Save blueprint draft") : '<p class="empty-state">A published course, approved question, and independent reviewer are needed to create a blueprint.</p>';
      const records = blueprintData.blueprints.map((record) => {
        let controls = "";
        if (["draft", "rejected"].includes(record.status) && String(record.created_by) === String(userId)) {
          controls = academyOpsForm("submit-blueprint", record.id, "", "Submit for review");
        } else if (record.status === "in_review" && String(record.assigned_reviewer) === String(userId)) {
          controls = academyOpsForm("review-blueprint", record.id, `
            <label class="mock-field"><span>Decision</span><select name="decision"><option value="approved">Approve</option><option value="rejected">Return for changes</option></select></label>
            <label class="mock-field"><span>Review note</span><textarea name="reviewerNote" rows="2" maxlength="2000" required></textarea></label>`, "Save review");
        } else if (record.status === "approved" && !record.assessment_id) {
          controls = academyOpsForm("publish-blueprint", record.id, `<label class="mock-field"><span>Release note</span><input name="releaseNote" maxlength="1000" required></label>`, "Publish assessment");
        }
        return `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(record.course_title)} · ${escapeHtml(record.kind)} · v${record.version}</span><h2>${escapeHtml(record.title)}</h2></div>${academyStatusChip(record.status)}</div>
          <p>${record.question_ids.length} approved question${record.question_ids.length === 1 ? "" : "s"} · authored by ${escapeHtml(record.author_name)}${record.reviewer_name ? ` · reviewer ${escapeHtml(record.reviewer_name)}` : ""}</p>
          ${record.reviewer_note ? `<p class="field-hint">Review note: ${escapeHtml(record.reviewer_note)}</p>` : ""}
          ${record.release_note ? `<p class="field-hint">Release note: ${escapeHtml(record.release_note)}</p>` : ""}
          ${record.assessment_id ? `<a class="secondary-button" href="#courses">Published assessment is available in course ${icon("arrow")}</a>` : ""}
          ${controls}</article>`;
      }).join("");
      content = `<section class="panel"><h2>Create assessment blueprint</h2><p>Blueprint publication creates a real learning assessment for enrolled learners. Independent review is required; release is limited to published courses.</p>${createBlueprint}</section>
        <section class="panel"><h2>Blueprint and release workflow</h2><p>Approval is internal to this tenant and does not represent board certification.</p></section>${records || '<section class="panel"><p class="empty-state">No assessment blueprints created yet.</p></section>'}`;
    } else if (route === "academy-overview") {
      const data = await edupilotApi.request("/api/academy/operations/overview");
      const overview = data.overview;
      content = `<div class="sample-banner">${icon("shield")}<span>Tenant totals are derived from approved accounts, published courses, active enrollments, and submitted review queues.</span></div>
        <div class="spec-stats"><article class="spec-stat-card"><strong>${overview.learners}</strong><small>Approved learners</small></article><article class="spec-stat-card"><strong>${overview.educators}</strong><small>Approved educators</small></article><article class="spec-stat-card"><strong>${overview.published_courses}</strong><small>Published courses</small></article><article class="spec-stat-card"><strong>${overview.active_enrollments}</strong><small>Active enrollments</small></article><article class="spec-stat-card"><strong>${overview.pending_academic_approvals}</strong><small>Academic approvals pending</small></article><article class="spec-stat-card"><strong>${overview.pending_assessment_reviews}</strong><small>Assessment reviews pending</small></article><article class="spec-stat-card"><strong>${overview.pending_schoolwork_reviews}</strong><small>Schoolwork reviews pending</small></article></div>
        <section class="panel"><h2>Manage live academy records</h2><div class="spec-record-actions"><a class="secondary-button" href="#enrollment-admin">Enrollment administration ${icon("arrow")}</a><a class="secondary-button" href="#tutor-assignments">Tutor assignments ${icon("arrow")}</a><a class="secondary-button" href="#curriculum-catalog">Curriculum workflow ${icon("arrow")}</a><a class="secondary-button" href="#assessment-blueprint">Assessment studio ${icon("arrow")}</a></div></section>`;
    } else if (route === "enrollment-admin") {
      const [data, candidates] = await Promise.all([
        edupilotApi.request("/api/academy/operations/enrollments"),
        edupilotApi.request("/api/academy/operations/candidates"),
      ]);
      const form = candidates.courses.length && candidates.learners.length ? academyOpsForm("create-enrollment", "", `
        <label class="mock-field"><span>Published course</span><select name="courseId" required>${academyOptions(candidates.courses, "id", (item) => `${item.title} · ${item.subject} · ${item.grade}`, "Choose course")}</select></label>
        <label class="mock-field"><span>Approved learner</span><select name="learnerId" required>${academyOptions(candidates.learners, "id", (item) => `${item.name} · ${item.email}`, "Choose learner")}</select></label>`, "Activate enrollment") : '<p class="empty-state">A published course and approved learner are required.</p>';
      const rows = data.enrollments.map((record) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(record.learner_name)} · ${escapeHtml(record.course_title)}</strong><small>${escapeHtml(record.learner_email)} · ${escapeHtml(record.subject)} · ${escapeHtml(record.grade)} · updated ${escapeHtml(new Date(record.updated_at).toLocaleString())}</small></span>${academyStatusChip(record.status)}${academyOpsForm("update-enrollment", record.id, `<label class="mock-field"><span>Status</span><select name="status"><option value="active" ${record.status === "active" ? "selected" : ""}>Active</option><option value="withdrawn" ${record.status === "withdrawn" ? "selected" : ""}>Withdrawn</option></select></label>`, "Update")}</article>`).join("");
      content = `<section class="panel"><h2>Enroll an approved learner</h2><p>Enrollment is available only for approved learners and published courses in this tenant.</p>${form}</section><section class="panel"><h2>Current and past enrollments</h2><div class="spec-record-list">${rows || '<p class="empty-state">No enrollments recorded.</p>'}</div></section>`;
    } else if (route === "tutor-assignments") {
      if (!["admin", "system"].includes(role)) {
        content = '<section class="panel"><h2>Administrator access required</h2><p>Only tenant administrators can assign or remove educator course staffing.</p></section>';
      } else {
        const [assignments, candidates] = await Promise.all([
          edupilotApi.request("/api/academy/operations/staff-assignments"),
          edupilotApi.request("/api/academy/operations/candidates"),
        ]);
        const courseOptions = academyOptions(candidates.courses, "id", (item) => `${item.title} · ${item.subject} · ${item.grade}`, "Choose published course");
        const staffOptions = academyOptions(candidates.staff, "id", (item) => `${item.name} · ${item.role}`, "Choose approved educator");
        const form = candidates.courses.length && candidates.staff.length ? academyOpsForm("assign-staff", "", `
          <label class="mock-field"><span>Published course</span><select name="courseId" required>${courseOptions}</select></label>
          <label class="mock-field"><span>Educator</span><select name="staffUserId" required>${staffOptions}</select></label>`, "Assign educator") : '<p class="empty-state">A published course and approved educator are required.</p>';
        const rows = assignments.assignments.map((record) => `<article class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(record.staff_name)} · ${escapeHtml(record.course_title)}</strong><small>${escapeHtml(record.staff_role)} · ${escapeHtml(record.subject)} · ${escapeHtml(record.grade)} · assigned ${escapeHtml(new Date(record.assigned_at).toLocaleDateString())}</small></span><form class="mock-form" data-form="academy-ops" data-op="remove-staff" data-course-id="${escapeHtml(record.course_id)}" data-staff-id="${escapeHtml(record.staff_user_id)}"><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Remove assignment</button></div></form></article>`).join("");
        content = `<section class="panel"><h2>Assign educator to a course</h2><p>Assigned teachers and tutors receive course roster and review access.</p>${form}</section><section class="panel"><h2>Current staffing assignments</h2><div class="spec-record-list">${rows || '<p class="empty-state">No course staffing assignments recorded.</p>'}</div></section>`;
      }
    }
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, "LIVE ACADEMY RECORDS · TENANT-SCOPED ACCESS");
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Unable to load academy records</h2><p role="alert">${escapeHtml(error.message)}</p><button class="secondary-button" type="button" data-action="reload-workspace">Try again</button></section>`, title, "LIVE ACADEMY RECORDS");
  }
}

async function handleAcademyOperationsForm(form) {
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const value = (name) => String(values.get(name) || "").trim();
  const op = form.dataset.op;
  const id = encodeURIComponent(form.dataset.id || "");
  const request = async (path, method, body) => edupilotApi.request(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving live record…";
  try {
    if (op === "create-objective") {
      await request("/api/academy/curriculum-objectives", "POST", {
        board: value("board"), grade: value("grade"), subject: value("subject"),
        topic: value("topic"), objective: value("objective"),
      });
    } else if (op === "submit-objective") {
      await request(`/api/academy/curriculum-objectives/${id}/submit`, "POST", { reviewerId: value("reviewerId") });
    } else if (op === "review-objective") {
      await request(`/api/academy/curriculum-objectives/${id}/review`, "POST", {
        decision: value("decision"), reviewerNote: value("reviewerNote"),
      });
    } else if (op === "create-question") {
      const choices = value("choices").split(/\r?\n/).map((choice) => choice.trim()).filter(Boolean);
      await request("/api/academy/questions", "POST", {
        objectiveId: value("objectiveId"), prompt: value("prompt"), choices,
        answerIndex: Number(value("answerIndex")) - 1, explanation: value("explanation"),
        sourceReference: value("sourceReference"), difficulty: value("difficulty"),
      });
    } else if (op === "submit-question") {
      await request(`/api/academy/questions/${id}/submit`, "POST", { reviewerId: value("reviewerId") });
    } else if (op === "review-question") {
      await request(`/api/academy/questions/${id}/review`, "POST", {
        decision: value("decision"), reviewerNote: value("reviewerNote"),
      });
    } else if (op === "create-blueprint") {
      await request("/api/academy/assessment-blueprints", "POST", {
        courseId: value("courseId"), title: value("title"), kind: value("kind"),
        version: Number(value("version")),
        questionIds: values.getAll("questionIds").map(String), reviewerId: value("reviewerId"),
      });
    } else if (op === "submit-blueprint") {
      await request(`/api/academy/assessment-blueprints/${id}/submit`, "POST", {});
    } else if (op === "review-blueprint") {
      await request(`/api/academy/assessment-blueprints/${id}/review`, "POST", {
        decision: value("decision"), reviewerNote: value("reviewerNote"),
      });
    } else if (op === "publish-blueprint") {
      await request(`/api/academy/assessment-blueprints/${id}/publish`, "POST", { releaseNote: value("releaseNote") });
    } else if (op === "create-enrollment") {
      await request("/api/academy/operations/enrollments", "POST", {
        courseId: value("courseId"), learnerId: Number(value("learnerId")),
      });
    } else if (op === "update-enrollment") {
      await request(`/api/academy/operations/enrollments/${id}`, "PATCH", { status: value("status") });
    } else if (op === "assign-staff") {
      await request(`/api/learning/courses/${encodeURIComponent(value("courseId"))}/staff`, "POST", {
        staffUserId: Number(value("staffUserId")),
      });
    } else if (op === "remove-staff") {
      await request(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/staff/${encodeURIComponent(form.dataset.staffId)}`, "DELETE");
    } else {
      throw new Error("Unknown academy operation.");
    }
    showDemoToast("Academy record updated.");
    await renderAcademyOperationsPage(window.location.hash.slice(1));
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
}

async function handleSchoolworkForm(form) {
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const value = (name) => String(values.get(name) || "").trim();
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    if (form.dataset.form === "schoolwork-create") {
      const dueAt = new Date(value("dueAt"));
      const startsAt = form.dataset.kind === "exam" ? new Date(value("startsAt")) : null;
      if (Number.isNaN(dueAt.getTime()) || (startsAt && Number.isNaN(startsAt.getTime()))) {
        throw new Error("Choose valid start and due dates.");
      }
      const rubricLines = value("rubricCriteria").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const rubricCriteria = rubricLines.map((line) => {
        const [criterion, pointsText, ...extra] = line.split("|").map((part) => part.trim());
        const maxPoints = Number(pointsText);
        if (!criterion || !pointsText || extra.length || !Number.isInteger(maxPoints) || maxPoints < 1) {
          throw new Error("Enter each rubric criterion as: criterion | positive whole-number points.");
        }
        return { criterion, maxPoints };
      });
      await edupilotApi.request("/api/schoolwork", {
        method: "POST",
        body: JSON.stringify({
          kind: form.dataset.kind,
          courseId: value("courseId"),
          title: value("title"),
          description: value("description"),
          startsAt: startsAt?.toISOString(),
          dueAt: dueAt.toISOString(),
          maxScore: Number(value("maxScore")),
          ...(rubricCriteria.length ? { rubricCriteria } : {}),
        }),
      });
      showDemoToast(form.dataset.kind === "exam" ? "Exam published to enrolled learners." : "Assignment published to enrolled learners.");
    } else if (form.dataset.form === "schoolwork-submit") {
      const files = values.getAll("files").filter((file) => file instanceof File && file.name);
      if (files.length > 5) throw new Error("Attach no more than five files.");
      if (!value("responseText") && !files.length) throw new Error("Enter a response or attach at least one file.");
      const body = new FormData();
      body.append("responseText", value("responseText"));
      files.forEach((file) => body.append("files", file));
      await edupilotApi.request(`/api/schoolwork/${encodeURIComponent(form.dataset.itemId)}/submissions`, {
        method: "POST",
        body,
      });
      showDemoToast("Your work was submitted to the assigned educator.");
    } else if (form.dataset.form === "schoolwork-review") {
      const decision = value("decision");
      const rubricScores = values.getAll("rubricScores").map(Number);
      const rubricInputs = [...form.querySelectorAll("[data-rubric-score]")];
      if (decision === "graded" && (rubricScores.length !== rubricInputs.length
          || rubricScores.some((score, index) => !Number.isInteger(score) || score < 0
            || score > Number(rubricInputs[index].max)))) {
        throw new Error("Enter a whole-number score within every rubric criterion’s point limit.");
      }
      if (decision === "graded" && rubricScores.reduce((total, score) => total + score, 0) > Number(form.dataset.maxScore)) {
        throw new Error(`Rubric points cannot total more than ${form.dataset.maxScore}.`);
      }
      await edupilotApi.request(`/api/schoolwork/submissions/${encodeURIComponent(form.dataset.submissionId)}/review`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          rubricScores: decision === "graded" ? rubricScores : [],
          feedback: value("feedback"),
        }),
      });
      showDemoToast(decision === "graded" ? "Reviewed mark shared with the learner and linked parent." : "Revision request shared with the learner and linked parent.");
    }
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
}

function render() {
  const app = document.querySelector("#app");
  const route = window.location.hash.slice(1) || "splash";
  applyAcademyPreferences();
  const account = currentApiUser();
  if (isRestrictedFamilyAccount(account)) {
    if (route !== "family-onboarding") {
      window.location.hash = "family-onboarding";
      return;
    }
    renderFamilyAccountOnboardingPage();
    return;
  }
  if (isRestrictedEducator(account)) {
    const status = account.educator_approval_status;
    const onboardingRoute = status === "pending_review" || status === "rejected"
      ? "educator-pending" : "educator-profile";
    if (route !== onboardingRoute) {
      if (route && !["educator-profile", "educator-pending"].includes(route)) {
        showDemoToast(status === "pending_review"
          ? "Wait until an administrator reviews and approves your educator profile."
          : "Complete your educator profile before using dashboard features.");
      }
      window.location.hash = onboardingRoute;
      return;
    }
    renderEducatorOnboardingPage();
    return;
  }
  const publicPage = renderPublicPage(route);
  if (publicPage) {
    document.body.classList.remove("menu-open");
    app.innerHTML = publicPage;
    if (editablePublicPageRoutes.includes(route)) void loadPublicPageContent(route);
    if (["public-programs", "public-curriculum"].includes(route)) void loadPublicCatalogPage(route);
    return;
  }
  if (route === "home-login") {
    window.location.hash = "parent-login";
    return;
  }
  if (route === "staff-login") {
    window.location.hash = "admin-login";
    return;
  }
  if (route === "staff-forgot") {
    window.location.hash = "admin-forgot";
    return;
  }
  if (["teacher-login", "tutor-login"].includes(route)) {
    window.location.hash = "educator-login";
    return;
  }
  if (["teacher-forgot", "tutor-forgot"].includes(route)) {
    window.location.hash = "educator-forgot";
    return;
  }
  if (["splash", "login", "home-login", "student-login", "parent-login", "educator-login", "admin-login", "student-forgot", "parent-forgot", "educator-forgot", "admin-forgot", "signup", "admin-signup", "forgot"].includes(route)) {
    document.body.classList.remove("menu-open");
    app.innerHTML = renderAuth(route);
    if (route === "signup") sessionStorage.removeItem("edupilotPendingEducatorApplication");
    if (route === "splash") void loadPublicHomeCatalog();
    return;
  }
  if (["family-setup", "account-profile", "notifications", "support"].includes(route)) {
    void renderAccountServicePage(route);
    return;
  }
  if (route === "educator-applications") {
    void renderEducatorApplicationsPage();
    return;
  }
  const pageTitles = {
    dashboard: "Overview",
    "tutor-dashboard": sessionStorage.getItem("edupilotRole") === "teacher" ? "Teacher dashboard" : "Tutor dashboard",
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
    challenges: "Challenges",
    rewards: "Rewards",
    leaderboard: "Leaderboard",
    "live-classes": "Live classes",
    support: "Academic support",
    "diagnostic-question": "Starting check",
    "assessment-attempt": "Practice check",
    "parent-report": "Family report",
    "parent-dashboard": "Parent & family overview",
    "learner-catalog": "My courses and chapters",
    "screen-index": "EduPilot screen directory",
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
    "family-records": "Family and learner records",
    "academic-year": "Curriculum and academic year",
    "learning-materials": "Teaching materials",
    "timetable-attendance": "Timetable and attendance",
    "assignments-hub": "Assignments and homework",
    "exams-reports": "Exams and report cards",
    "parent-monitoring": "Parent monitoring",
    "family-rewards": "Family rewards",
    "development-library": "Library and child development",
    "tutor-management": "Teacher and tutor management",
    "ai-learning-center": "AI learning assistant",
    "school-admin-settings": "Homeschool administration",
    "platform-architecture": "Platform architecture blueprint",
    "development-roadmap": "Feature development roadmap",
    "learning-intelligence": "Learning intelligence engine",
    "recommendation-center": "Recommendation decision center",
    "competition-center": "Rewards and competition center",
    "assessment-intelligence": "Assessment intelligence engine",
    "tutor-agent-hub": "Specialized tutor agent hub",
    "family-insights": "Family learning insights",
    "experiential-studio": "Experiential project studio",
    "analytics-studio": "Advanced learning analytics",
    "learning-systems": "Digital twin and learning passport",
  };
  if (aiServiceRoutes.has(route)) {
    void renderAIServicePage(route);
    return;
  }
  if (learningServiceRoutes.has(route)) {
    void renderLearningService(route);
    return;
  }
  if (["assignments-hub", "exams-reports"].includes(route)) {
    void renderSchoolworkPage(route);
    return;
  }
  if (academyOperationalRoutes.has(route)) {
    void renderAcademyOperationsPage(route);
    return;
  }
  if (["family-planner", "home-calendar", "parent-monitoring"].includes(route)) {
    if (account?.role !== "parent") {
      const title = route === "home-calendar" ? "Home learning calendar" : "Family planner";
      app.innerHTML = renderShell(
        `<section class="panel home-gate">${icon("lock")}<h2>Parent account required</h2><p>Sign in with an approved parent account to manage family planner records.</p><a class="button button-primary" href="#parent-login">Parent sign in ${icon("arrow")}</a></section>`,
        title,
        "PARENT-MANAGED FAMILY RECORDS",
      );
      return;
    }
    void loadFamilyPlannerPage(route);
    return;
  }
  if (familyCollaborationRoutes[route]) {
    void renderFamilyCollaborationPage(route);
    return;
  }
  const homePage = renderHomeSchoolPage(route);
  if (homePage) {
    app.innerHTML = renderShell(homePage.content, homePage.title, homePage.subtitle);
    return;
  }
  if (route === "school-admin-settings" && account?.role === "system") void loadPublicSiteAdmin();
  const homeOperationsPage = renderHomeOperationsPage(route);
  if (homeOperationsPage) {
    app.innerHTML = renderShell(homeOperationsPage.content, homeOperationsPage.title, homeOperationsPage.subtitle);
    return;
  }
  if (["content-ingestion", "content-approval"].includes(route)) {
    void renderContentIntakePage(route);
    return;
  }
  if (["home-legacy-assignments", "home-legacy-exams"].includes(route)) {
    void renderHomeLegacyRecordsPage(route);
    return;
  }
  if (["analytics-overview", "analytics-studio"].includes(route)) {
    void renderOperationsAnalyticsPage(route);
    return;
  }
  if (route === "learning-intelligence") {
    void renderOperationsAnalyticsPage(route);
    return;
  }
  if (route === "gamification-admin") {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderGamificationPolicyPage(), screen?.title ?? "Reward policy", "GAMIFICATION RULES · ACCOUNT-SAVED DEMO");
    return;
  }
  if (route === "adaptive-profile") {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderAdaptiveLearningPage(), screen?.title ?? "Learning profile", "ADAPTIVE LEARNING · FICTIONAL SESSION EVIDENCE");
    return;
  }
  if (route === "analytics-overview") {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderAnalyticsDemoPage(), screen?.title ?? "Learning analytics", "ACCOUNT-SAVED SAMPLE METRICS · NOT PREDICTIVE");
    return;
  }
  if (route === "ai-assistant-lab") {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderAIAssistantLabPage(), screen?.title ?? "AI learning assistant", "LIVE AI SERVICE · SERVER-CONFIGURED PROVIDER");
    return;
  }
  if (route === "learning-experience-hub") {
    void renderLearningExperienceService();
    return;
  }
  if (route === "platform-architecture" || route === "development-roadmap") {
    const screen = specScreenByRoute[route];
    const content = route === "platform-architecture" ? renderPlatformArchitecturePage() : renderDevelopmentRoadmapPage();
    app.innerHTML = renderShell(content, screen?.title ?? pageTitles[route], "LOCAL DEPLOYMENT STATUS · REMAINING GAPS SHOWN");
    return;
  }
  if (route === "assessment-intelligence") {
    void renderAssessmentIntelligenceService();
    return;
  }
  if (route === "family-insights") {
    void renderFamilyInsightsService();
    return;
  }
  const advancedPages = {
    "learning-intelligence": () => renderLearningIntelligenceWorkspace() + renderErrorClassificationPanel(),
    "recommendation-center": renderRecommendationDecisionCenter,
    "competition-center": renderCompetitionCenter,
    "tutor-agent-hub": renderTutorAgentHub,
    "experiential-studio": renderExperientialStudio,
    "analytics-studio": renderAdvancedAnalyticsStudio,
    "learning-systems": renderLearningSystemsHub,
  };
  if (advancedPages[route]) {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(advancedPages[route](), screen?.title ?? pageTitles[route], "INTERACTIVE SESSION DEMO · FICTIONAL DATA");
    return;
  }
  if (route === "screen-index") {
    app.innerHTML = renderShell(renderScreenIndex(), "EduPilot screen directory", `${screenCatalog.length} APP SCREENS · UI-ONLY DEMO`);
    return;
  }
  const page = renderParentPortalPage(route) ?? renderLiveLearningPage(route) ?? renderLearningPage(route);
  const specPage = page ? null : renderSpecPage(route);
  app.innerHTML = renderShell(
    page?.content ?? specPage ?? `<section class="placeholder-card"><div class="placeholder-icon">${icon("grid")}</div><h2>Screen not found</h2><p>Use the screen index to open a documented Academy view.</p><a class="button button-primary" href="#screen-index">Open screen index ${icon("arrow")}</a></section>`,
    pageTitles[route] ?? specScreenByRoute[route]?.title ?? "Overview",
    page?.subtitle,
  );
  if (!page && specPageData[route]?.fields?.length) void loadOperationsRecords(route);
  if (account?.role === "parent" && ["parent-dashboard", "plan-subscription", "checkout", "invoices"].includes(route)) {
    void loadParentBillingData(route);
  }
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
        pageContent.insertAdjacentHTML("beforeend", `<section class="panel student-session-evidence">${cardHeader("Account activity recorded", '<span class="subtle-label">NOT VERIFIED MASTERY</span>')}<div class="report-stat-row"><div><strong>${state.lessonCompleted ? "Complete" : "In progress"}</strong><span>Sample lesson</span></div><div><strong>${state.practiceAnswers.length}</strong><span>Practice responses · not graded</span></div><div><strong>${enrollmentCount}</strong><span>Enrollment requests · pending</span></div></div><p class="report-copy">Only completed demo actions appear here. These activity records are not teacher-verified academic evidence and do not change mastery.</p>${rubricReview ? `<p class="report-copy">Tutor decision: ${escapeHtml(rubricReview.status)} · sample only, not a mastery change.</p>` : ""}<div class="spec-record-actions"><a class="secondary-button" href="#courses">Review course requests ${icon("arrow")}</a><a class="secondary-button" href="#parent-report">Open family report ${icon("arrow")}</a></div></section>`);
      }
    }
  }
  if (route === "dashboard") {
    const pageContent = app.querySelector(".page-content");
    if (pageContent) pageContent.insertAdjacentHTML("beforeend", renderStudentDashboardFeatures(readLearningDemoState()));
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

function startLocalExamCountdown(output, expiresAt) {
  window.clearInterval(localExamTimer);
  const timer = output.querySelector("[data-exam-countdown]");
  const update = () => {
    const remaining = Math.max(0, Date.parse(expiresAt) - Date.now());
    const totalSeconds = Math.ceil(remaining / 1000);
    if (timer) timer.textContent = `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
    if (remaining === 0) {
      window.clearInterval(localExamTimer);
      const form = output.querySelector('[data-form="local-exam-attempt"]');
      if (form) {
        form.querySelectorAll("input, button").forEach((control) => { control.disabled = true; });
        const feedback = form.querySelector(".mock-feedback");
        if (feedback) feedback.textContent = "The time limit has expired; this attempt can no longer be submitted.";
      }
    }
  };
  update();
  localExamTimer = window.setInterval(update, 1000);
}

document.addEventListener("click", async (event) => {
  const liveToolButton = event.target.closest("[data-live-tool]");
  if (liveToolButton) {
    const selectedTool = liveToolButton.dataset.liveTool;
    document.querySelectorAll("[data-live-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.livePanel !== selectedTool;
    });
    document.querySelectorAll("[data-live-tool]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button === liveToolButton));
    });
    return;
  }
  const formatButton = event.target.closest("[data-live-format]");
  if (formatButton) {
    const editor = document.querySelector('[data-live-resource="document"]');
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = editor.value.slice(start, end) || "text";
    const format = formatButton.dataset.liveFormat;
    const prefix = format === "bold" ? "**" : format === "italic" ? "_" : format === "heading" ? "## " : "- ";
    const suffix = format === "bold" ? "**" : format === "italic" ? "_" : "";
    editor.setRangeText(`${prefix}${selected}${suffix}`, start, end, "select");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  const plannerButton = event.target.closest("[data-planner-action]");
  if (plannerButton) {
    await handleFamilyPlannerAction(plannerButton);
    return;
  }
  const actionButton = event.target.closest("[data-action], [data-home-action], [data-parent-action], [data-homeops-action]");
  const action = actionButton?.dataset.action;
  if (action === "delete-family-record") {
    if (!window.confirm("Delete this draft? The draft will be removed from the workspace.")) return;
    try {
      await edupilotApi.request(`/api/home-school/family-records/${encodeURIComponent(actionButton.dataset.recordId)}`, {
        method: "DELETE",
      });
      showDemoToast("Draft deleted.");
      await renderFamilyCollaborationPage(window.location.hash.slice(1));
    } catch (error) {
      showDemoToast(`Unable to delete draft: ${error.message}`);
    }
    return;
  }
  if (action === "delete-learning-experience") {
    if (!window.confirm("Delete this learning-experience record?")) return;
    try {
      await edupilotApi.request(`/api/operations/records/${encodeURIComponent(actionButton.dataset.recordId)}`, {
        method: "DELETE",
      });
      await renderLearningExperienceService();
      showDemoToast("Learning-experience record deleted.");
    } catch (error) {
      showDemoToast(`Unable to delete record: ${error.message}`);
    }
    return;
  }
  if (action === "reload-public-page-content") {
    const route = window.location.hash.slice(1);
    if (editablePublicPageRoutes.includes(route)) void loadPublicPageContent(route, true);
    return;
  }
  if (action === "reload-public-catalog") {
    const route = window.location.hash.slice(1);
    if (["public-programs", "public-curriculum"].includes(route)) void loadPublicCatalogPage(route);
    return;
  }
  if (action === "reload-parent-billing") {
    const route = window.location.hash.slice(1);
    if (["parent-dashboard", "plan-subscription", "checkout", "invoices"].includes(route)) {
      void loadParentBillingData(route, true);
    }
    return;
  }
  if (action === "review-content-intake") {
    const itemId = actionButton?.dataset.itemId;
    const decision = actionButton?.dataset.decision;
    if (!itemId || !["approve", "revision", "reject"].includes(decision)) return;
    if (decision === "approve" && !window.confirm("Confirm that you reviewed the license/permission evidence and the content is suitable for internal use. This does not publish it.")) return;
    const note = document.getElementById(`content-review-note-${itemId}`);
    if (actionButton) actionButton.disabled = true;
    try {
      await edupilotApi.request(`/api/content-intake/${encodeURIComponent(itemId)}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewerNote: note?.value || "" }),
      });
      await renderContentIntakePage("content-approval");
    } catch (error) {
      showDemoToast(`Unable to save content review: ${error.message}`);
      if (actionButton) actionButton.disabled = false;
    }
    return;
  }
  if (action === "home-legacy-complete") {
    const recordId = actionButton?.dataset.recordId;
    if (!recordId || !window.confirm("Mark this family assignment as completed? This is a parent-entered record, not an educator grade.")) return;
    actionButton.disabled = true;
    try {
      await edupilotApi.request(`/api/home-school/legacy-records/${encodeURIComponent(recordId)}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "complete" }),
      });
      await renderHomeLegacyRecordsPage("home-legacy-assignments");
    } catch (error) {
      showDemoToast(`Unable to update assignment: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "purchase-public-plan") {
    if (currentApiUser()?.role !== "parent") {
      window.location.hash = "parent-login";
      return;
    }
    const offerId = actionButton?.dataset.offerId || "";
    const feedback = actionButton?.closest(".public-plan-card")?.querySelector(".mock-feedback");
    if (!offerId || !actionButton) return;
    actionButton.disabled = true;
    if (feedback) feedback.textContent = "Preparing JazzCash sandbox checkout…";
    try {
      const result = await edupilotApi.request("/api/checkout", {
        method: "POST",
        body: JSON.stringify({ offerId }),
      });
      const checkoutUrl = new URL(result.checkout?.url || "");
      if (checkoutUrl.protocol !== "https:"
        || checkoutUrl.hostname !== "sandbox.jazzcash.com.pk"
        || checkoutUrl.pathname !== "/CustomerPortal/transactionmanagement/merchantform/"
        || !result.checkout.fields || typeof result.checkout.fields !== "object") {
        throw new Error("The server returned an invalid JazzCash sandbox checkout.");
      }
      parentBillingState.loadedAt = 0;
      if (feedback) feedback.textContent = `Invoice ${result.invoice.invoice_ref} created. Redirecting to JazzCash sandbox…`;
      const gatewayForm = document.createElement("form");
      gatewayForm.method = "POST";
      gatewayForm.action = checkoutUrl.href;
      Object.entries(result.checkout.fields).forEach(([name, value]) => {
        if (typeof value !== "string") return;
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = name;
        field.value = value;
        gatewayForm.append(field);
      });
      document.body.append(gatewayForm);
      gatewayForm.submit();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      else showDemoToast(`Unable to create invoice: ${error.message}`);
    } finally {
      if (actionButton.isConnected) actionButton.disabled = false;
    }
    return;
  }
  if (action === "schoolwork-download-report") {
    if (!schoolworkReportRows.length) return;
    downloadDemoCsv("edupilot-unofficial-schoolwork-report.csv", [
      ["Learner", "Course", "Subject", "Schoolwork", "Type", "Reviewed score", "Maximum score", "Reviewed at", "Educator feedback"],
      ...schoolworkReportRows.map((row) => [
        row.learner_name, row.course_title, row.subject, row.title, row.kind,
        row.score, row.max_score, formatSchoolworkDate(row.reviewed_at), row.feedback || "",
      ]),
    ]);
    return;
  }
  if (action === "add-ai-recommendation") {
    const topic = String(actionButton.dataset.topic || "").trim();
    const minutes = Number(actionButton.dataset.minutes);
    if (!topic || !Number.isInteger(minutes) || minutes < 5 || minutes > 60) return;
    try {
      await edupilotApi.request("/api/learning/study-plan", {
        method: "POST",
        body: JSON.stringify({
          title: topic,
          plannedMinutes: minutes,
          plannedFor: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
        }),
      });
      showDemoToast("Suggestion added to your saved study plan. Review it with a teacher or guardian.");
    } catch (error) {
      showDemoToast(`Unable to add this suggestion to your study plan: ${error.message}`);
    }
    return;
  }
  if (await handleLearningServiceClick(actionButton, action)) {
    event.preventDefault();
    return;
  }
  const homeOpsAction = actionButton?.dataset.homeopsAction;
  if (action === "reload-workspace") {
    await initializeApp();
    return;
  }
  if (action === "reload-public-site-admin") {
    publicSiteAdminState.loadedAt = 0;
    await loadPublicSiteAdmin(true);
    return;
  }
  if (action === "public-inquiry-reviewed" || action === "public-inquiry-archive") {
    const inquiryId = actionButton.dataset.inquiryId;
    const status = action === "public-inquiry-reviewed" ? "reviewed" : "archived";
    try {
      const result = await edupilotApi.request(`/api/admin/public-site/inquiries/${encodeURIComponent(inquiryId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      publicSiteAdminState.inquiries = publicSiteAdminState.inquiries.map((item) =>
        item.id === inquiryId ? { ...item, status: result.inquiry.status, reviewedAt: result.inquiry.reviewedAt } : item,
      );
      publicSiteAdminState.loadedAt = Date.now();
      render();
      showDemoToast(status === "reviewed" ? "Inquiry marked reviewed." : "Inquiry archived.");
    } catch (error) {
      showDemoToast(`Unable to update inquiry: ${error.message}`);
    }
    return;
  }
  if (action === "reset-public-content") {
    const pageRoute = actionButton.dataset.page;
    try {
      await edupilotApi.request(`/api/admin/public-site/pages/${encodeURIComponent(pageRoute)}`, { method: "DELETE" });
      delete publicSiteAdminState.pages[pageRoute];
      delete publicPageContentCache[pageRoute];
      publicSiteAdminState.loadedAt = Date.now();
      publicPageContentLoadedAt = Date.now();
      render();
      showDemoToast("Public page restored to its default copy.");
    } catch (error) {
      showDemoToast(`Unable to restore page defaults: ${error.message}`);
    }
    return;
  }
  if (action === "download-offline-pack") {
    const title = actionButton.dataset.packTitle || "";
    if (!["Mathematics · linear equations", "Reading · short stories", "Science · observation journal"].includes(title)) {
      showDemoToast("That sample pack is no longer available.");
      return;
    }
    downloadDemoJson("edupilot-offline-demo-pack.json", offlinePackDocument(title));
    showDemoToast("Original text-only sample pack downloaded to this device.");
    return;
  }
  if (action === "schedule-retention-review") {
    const topic = String(actionButton.dataset.topic ?? "").trim();
    if (!topic) return;
    const advanced = readAdvancedFeatureState();
    const existing = advanced.retentionReviews.find((item) => item.topic === topic);
    if (existing) {
      existing.status = "Due · demo";
      existing.dueDate = new Date().toISOString().slice(0, 10);
    } else {
      advanced.retentionReviews.unshift({
        id: `retention-${Date.now()}`, topic, intervalDays: 1,
        dueDate: new Date().toISOString().slice(0, 10), status: "Due · demo",
      });
    }
    writeAdvancedFeatureState(advanced);
    render();
    showDemoToast("Spaced-review reminder scheduled locally.");
    return;
  }
  if (action === "complete-retention-review") {
    const advanced = readAdvancedFeatureState();
    const review = advanced.retentionReviews.find((item) => item.id === actionButton.dataset.reviewId);
    if (!review) return;
    const intervals = [1, 3, 7, 14];
    const index = intervals.indexOf(Number(review.intervalDays));
    const nextInterval = intervals[Math.min(index + 1, intervals.length - 1)];
    review.intervalDays = nextInterval;
    review.dueDate = new Date(Date.now() + nextInterval * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    review.status = "Scheduled · demo";
    writeAdvancedFeatureState(advanced);
    render();
    showDemoToast(`Next sample review scheduled in ${nextInterval} days.`);
    return;
  }
  if (action === "approve-advanced-recommendation" || action === "dismiss-advanced-recommendation") {
    const advanced = readAdvancedFeatureState();
    const item = advanced.recommendationRuns.find((entry) => entry.id === actionButton.dataset.recommendationId);
    if (!item) return;
    const role = sessionStorage.getItem("edupilotRole");
    const adultRoles = ["parent", "homeschool-parent", "teacher", "tutor", "adult-educator", "admin"];
    if (action === "dismiss-advanced-recommendation") {
      item.status = "Dismissed · demo";
    } else if (!adultRoles.includes(role)) {
      item.status = "Awaiting adult approval";
      showDemoToast("Recommendation sent to the local adult-review queue; no one was notified.");
    } else {
      item.status = "Approved · demo";
      const learning = readLearningDemoState();
      if (!learning.planItems.some((planItem) => planItem.topic === item.title && planItem.adultReviewed)) {
        learning.planItems.push({
          id: `reviewed-plan-${Date.now()}`, day: "Thursday",
          topic: item.title, minutes: String(item.minutes), status: "Planned", adultReviewed: true,
        });
      }
      writeLearningDemoState(learning);
      showDemoToast("Adult-approved demo recommendation added to the study plan.");
    }
    writeAdvancedFeatureState(advanced);
    render();
    return;
  }
  if (action === "advanced-redeem-reward") {
    const learning = readLearningDemoState();
    const advanced = readAdvancedFeatureState();
    const rewardId = String(actionButton.dataset.rewardId ?? "");
    const cost = Number(actionButton.dataset.rewardCost);
    const title = String(actionButton.dataset.rewardTitle ?? "Demo reward");
    if (!rewardId || !Number.isInteger(cost) || cost < 0 || !title) return;
    if (rewardId === "family-reward") {
      advanced.familyApprovals.unshift({
        id: `reward-request-${Date.now()}`, activity: title, learner: "Active demo learner",
        reason: `${cost} demo coins · parent approval required`, status: "Awaiting approval",
      });
      writeAdvancedFeatureState(advanced);
      render();
      showDemoToast("Real-world reward request saved for parent approval; coins were not charged.");
      return;
    }
    if (learning.rewards.redeemedRewards.includes(rewardId)) {
      showDemoToast("This sample reward was already redeemed.");
      return;
    }
    if (learning.rewards.coins < cost) {
      showDemoToast("Not enough demo coins for this reward.");
      return;
    }
    learning.rewards.coins -= cost;
    learning.rewards.redeemedRewards.push(rewardId);
    writeLearningDemoState(learning);
    render();
    showDemoToast("Sample reward redeemed; demo coins have no cash value.");
    return;
  }
  if (action === "start-advanced-assessment") {
    const advanced = readAdvancedFeatureState();
    const assessment = advanced.assessmentRuns.find((item) => item.id === actionButton.dataset.assessmentId);
    if (!assessment) return;
    assessment.attempt = Number(assessment.attempt || 0) + 1;
    assessment.status = "In progress · demo";
    if (assessment.attempt > 1) {
      const previous = assessment.score;
      assessment.currentDifficulty = previous < 50 ? "Foundational" : previous >= 90 ? "Extending" : "Mixed";
    }
    advanced.activeAssessmentId = assessment.id;
    writeAdvancedFeatureState(advanced);
    render();
    return;
  }
  if (action === "version-advanced-assessment") {
    const advanced = readAdvancedFeatureState();
    const assessment = advanced.assessmentRuns.find((item) => item.id === actionButton.dataset.assessmentId);
    if (!assessment) return;
    const versionNumber = Number.parseFloat(assessment.version) || 1;
    const newVersion = {
      ...assessment,
      id: `assessment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      version: `${(versionNumber + 0.1).toFixed(1)}`,
      attempt: 0,
      response: "",
      score: 0,
      partialCredit: 0,
      misconceptions: 0,
      status: "Draft · demo",
    };
    advanced.assessmentRuns.unshift(newVersion);
    writeAdvancedFeatureState(advanced);
    render();
    showDemoToast(`Assessment version ${newVersion.version} created as a new draft; the prior version is preserved.`);
    return;
  }
  if (action === "review-family-approval") {
    const role = sessionStorage.getItem("edupilotRole");
    if (!["parent", "homeschool-parent"].includes(role)) {
      showDemoToast("Only the parent demo role can approve this activity.");
      return;
    }
    const advanced = readAdvancedFeatureState();
    const request = advanced.familyApprovals.find((item) => item.id === actionButton.dataset.approvalId);
    if (!request) return;
    request.status = "Approved · demo";
    writeAdvancedFeatureState(advanced);
    render();
    showDemoToast("Family activity approval saved to your account.");
    return;
  }
  if (action === "recognize-project") {
    const role = sessionStorage.getItem("edupilotRole");
    if (!["parent", "homeschool-parent", "teacher", "tutor", "adult-educator"].includes(role)) {
      showDemoToast("A parent, teacher, or tutor demo role must review this project.");
      return;
    }
    const advanced = readAdvancedFeatureState();
    const project = advanced.projects.find((item) => item.id === actionButton.dataset.projectId);
    if (!project || project.status === "Skill recognized · demo") return;
    project.status = "Skill recognized · demo";
    advanced.currencies.skillPoints += 5;
    writeAdvancedFeatureState(advanced);
    render();
    showDemoToast("Five demo skill points awarded after adult review; no credential was issued.");
    return;
  }
  if (action === "export-advanced-analytics") {
    const learning = readLearningDemoState();
    const rows = [["Subject", "Topic", "Latest sample score", "Previous sample score", "Attempts", "Errors"]];
    learning.learningEvidence.forEach((item) => rows.push([
      item.subject, item.topic, item.score, item.previousScore ?? "", item.attempts ?? "", item.incorrect ?? "",
    ]));
    downloadDemoCsv("edupilot-advanced-analytics-demo.csv", rows);
    showDemoToast("Fictional analytics CSV exported locally.");
    return;
  }
  if (action === "export-learning-passport") {
    const learning = readLearningDemoState();
    const advanced = readAdvancedFeatureState();
    downloadDemoJson("edupilot-sample-learning-passport.json", {
      generatedAt: new Date().toISOString(),
      notice: "Fictional account-saved demo data; no skills or awards are verified.",
      evidence: learning.learningEvidence,
      projects: advanced.projects,
      certificates: learning.rewards.certificates,
    });
    showDemoToast("Sample learning passport downloaded; it contains no verified credentials.");
    return;
  }
  if (homeOpsAction) {
    const state = readHomeOperationsState();
    const learner = homeOperationsProfile(state);
    if (homeOpsAction === "select-profile") {
      if (!state.profiles.some((profile) => profile.id === actionButton.dataset.profileId)) return;
      state.activeProfileId = actionButton.dataset.profileId;
      homeOperationsAudit(state, "Switched active learner", state.activeProfileId);
    } else if (homeOpsAction === "toggle-objective") {
      const plan = state.academicPlans[state.activeProfileId];
      const objective = plan?.objectives?.[Number(actionButton.dataset.objectiveIndex)];
      if (!objective) return;
      objective.status = objective.status === "Complete" ? "Planned" : "Complete";
      homeOperationsAudit(state, "Updated curriculum objective", objective.title);
    } else if (homeOpsAction === "preview-material") {
      const material = state.materials.find((item) => item.id === actionButton.dataset.materialId);
      if (!material) return;
      material.status = "Preview opened · local";
      homeOperationsAudit(state, "Previewed material metadata", material.title);
    } else if (homeOpsAction === "resubmit-assignment") {
      const assignment = state.assignments.find((item) => item.id === actionButton.dataset.assignmentId && item.profileId === learner?.id);
      if (!assignment) return;
      assignment.status = "Resubmission requested · demo";
      assignment.submission = { ...(assignment.submission ?? {}), resubmissionRequestedAt: new Date().toISOString() };
      homeOperationsAudit(state, "Requested assignment resubmission", assignment.title);
    } else if (homeOpsAction === "approve-reward") {
      const reward = state.rewardRequests.find((item) => item.id === actionButton.dataset.rewardId && item.profileId === learner?.id);
      if (!reward || reward.status !== "Awaiting parent approval") return;
      const learningState = readLearningDemoState();
      const availableCoins = Number(learningState.rewards?.coins ?? 0);
      if (Number(reward.cost) > availableCoins) {
        showDemoToast(`This request needs ${reward.cost} demo coins; only ${availableCoins} are available.`);
        return;
      }
      learningState.rewards.coins = availableCoins - Number(reward.cost);
      learningState.rewards.redeemedRewards ??= [];
      learningState.rewards.redeemedRewards.push({ id: reward.id, title: reward.title, cost: reward.cost, status: "Parent approved · demo" });
      writeLearningDemoState(learningState);
      reward.status = "Redeemed · parent approved · demo";
      reward.approvedAt = new Date().toISOString();
      homeOperationsAudit(state, "Approved demo reward", reward.title);
    } else if (homeOpsAction === "toggle-bookmark") {
      const resource = state.resources.find((item) => item.id === actionButton.dataset.resourceId);
      if (!resource) return;
      resource.bookmarked = !resource.bookmarked;
      homeOperationsAudit(state, resource.bookmarked ? "Bookmarked library resource" : "Removed library bookmark", resource.title);
    } else if (homeOpsAction === "preview-download") {
      const resource = state.resources.find((item) => item.id === actionButton.dataset.resourceId);
      if (!resource) return;
      downloadDemoJson(`${resource.id}-demo-resource.json`, {
        title: resource.title,
        format: resource.format,
        subject: resource.subject,
        grade: resource.grade,
        source: resource.source ?? "Fictional local example",
        note: "Metadata and prompt only; no original media or external curriculum was downloaded.",
        prompt: `Write one question or reflection about ${resource.title}.`,
        generatedAt: new Date().toISOString(),
      });
      resource.access = "Downloaded sample JSON · demo";
      homeOperationsAudit(state, "Downloaded sample library activity", resource.title);
      writeHomeOperationsState(state);
      render();
      showDemoToast("Text-only sample activity downloaded; no external resource was fetched.");
      return;
    } else if (homeOpsAction === "download-academic-report") {
      if (!learner) return;
      const assignments = state.assignments.filter((item) => item.profileId === learner.id && item.status.startsWith("Graded"));
      const exams = state.exams.filter((item) => item.profileId === learner.id && item.score !== undefined);
      const objectives = state.academicPlans[learner.id]?.objectives ?? [];
      const rows = [["Record type", "Title", "Subject", "Result", "Feedback / note"]];
      assignments.forEach((item) => rows.push(["Assignment · provisional", item.title, item.subject, `${item.score}/${item.maxScore}`, item.feedback ?? ""]));
      exams.forEach((item) => rows.push(["Exam · provisional", item.title, item.subject, `${item.score}/${item.maxScore}`, item.gradeLabel ?? ""]));
      objectives.forEach((item) => rows.push(["Curriculum objective · demo", item.title, item.subject, item.status, item.targetDate ?? ""]));
      downloadDemoCsv("edupilot-demo-report-card.csv", rows);
      homeOperationsAudit(state, "Exported demo academic report", learner.name);
    } else if (homeOpsAction === "download-family-report") {
      const rows = [["Record type", "Learner", "Date", "Activity", "Status"]];
      state.profiles.forEach((profile) => {
        state.assignments.filter((item) => item.profileId === profile.id).forEach((item) => rows.push(["Assignment", profile.name, item.dueDate, item.title, item.status]));
        state.exams.filter((item) => item.profileId === profile.id).forEach((item) => rows.push(["Examination", profile.name, item.date, item.title, item.resultStatus ?? "Planned"]));
        state.goals.filter((item) => item.profileId === profile.id).forEach((item) => rows.push(["Family goal", profile.name, item.reviewDate, item.title, item.status]));
      });
      downloadDemoCsv("edupilot-family-demo-report.csv", rows);
      homeOperationsAudit(state, "Exported demo family report", "All demo learner profiles");
    } else if (homeOpsAction === "download-demo-backup") {
      homeOperationsAudit(state, "Downloaded demo backup", "Account-saved fictional records");
      writeHomeOperationsState(state);
      downloadDemoJson("edupilot-demo-backup.json", {
        format: "edupilot-demo-backup",
        version: 1,
        generatedAt: new Date().toISOString(),
        disclaimer: "Fictional account-saved demo data; not a production backup.",
        homeschoolOperations: state,
        homeschoolWorkflow: readHomeschoolState(),
        studentLearning: readLearningDemoState(),
        advancedFeatures: readAdvancedFeatureState(),
        publicSite: readPublicSiteState(),
        academyActions: readAcademyDemoActions(),
        academyWorkflow: readAcademyWorkflowEvents(),
      });
      showDemoToast("Versioned local demo backup downloaded; it is not a production backup.");
      return;
    } else {
      return;
    }
    writeHomeOperationsState(state);
    render();
    return;
  }
  if (action === "use-demo-login") {
    const form = actionButton.closest(".auth-form-wrap")?.querySelector('form[data-form="login"]');
    if (form) {
      form.elements.account.value = actionButton.dataset.account ?? "";
      form.elements.password.value = actionButton.dataset.password ?? "";
      form.querySelector(".form-feedback").textContent = "Sample credentials filled in. Select Sign in to continue.";
    }
  }
  if (action === "resend-educator-code") {
    const form = actionButton.closest('form[data-form="educator-verify"], form[data-form="educator-phone-verify"]');
    if (!form) return;
    actionButton.disabled = true;
    try {
      const data = await edupilotApi.request(
        `/api/auth/educator-applications/${encodeURIComponent(form.dataset.applicationId)}/resend`,
        {
          method: "POST",
          body: JSON.stringify({ channel: actionButton.dataset.channel }),
        },
      );
      showDemoToast(data.message);
    } catch (error) {
      showDemoToast(error.message);
    } finally {
      actionButton.disabled = false;
    }
  }
  if (action === "resend-admin-code") {
    const form = actionButton.closest('form[data-form="admin-verify"]');
    if (!form) return;
    actionButton.disabled = true;
    try {
      const data = await edupilotApi.request(
        `/api/auth/admin-applications/${encodeURIComponent(form.dataset.applicationId)}/resend`,
        { method: "POST", body: "{}" },
      );
      showDemoToast(data.message);
    } catch (error) {
      showDemoToast(error.message);
    } finally {
      actionButton.disabled = false;
    }
  }
  if (action === "resend-family-code") {
    const form = actionButton.closest('form[data-form="family-account-email-verify"], form[data-form="family-account-phone-verify"]');
    if (!form) return;
    actionButton.disabled = true;
    try {
      const channel = actionButton.dataset.channel;
      const endpoint = channel === "phone" ? "resend-phone" : "resend";
      const data = await edupilotApi.request(
        `/api/auth/family-applications/${encodeURIComponent(form.dataset.applicationId)}/${endpoint}`,
        { method: "POST", body: JSON.stringify({ channel }) },
      );
      showDemoToast(data.message);
    } catch (error) {
      showDemoToast(error.message);
    } finally {
      actionButton.disabled = false;
    }
  }
  if (action === "setup-mfa") {
    try {
      const data = await edupilotApi.request("/api/auth/mfa/setup", { method: "POST", body: "{}" });
      sessionStorage.setItem("edupilotMfaSetup", data.qrDataUrl);
      render();
      showDemoToast("MFA QR prepared. Scan it in your authenticator app.");
    } catch (error) {
      showDemoToast(error.message);
    }
  }
  if (action === "load-audit-events") {
    const output = document.getElementById("local-audit-output");
    try {
      const data = await edupilotApi.request("/api/audit");
      if (output) output.innerHTML = data.events.map((event) => renderHomeOperationsRecord(
        event.action,
        `${event.target_type || "system"} · ${event.target_id || "-"} · ${new Date(event.created_at).toLocaleString()}`,
        "Audited",
      )).join("") || '<p class="empty-state">No audit events found.</p>';
    } catch (error) {
      if (output) output.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
    }
  }
  if (action === "load-database-backups") {
    const output = document.getElementById("database-backup-output");
    try {
      const data = await edupilotApi.request("/api/database-backups");
      const rows = data.backups.map((backup) => `<div class="spec-record"><span class="spec-record-mark">${icon("download")}</span><span class="spec-record-copy"><strong>${escapeHtml(backup.filename)}</strong><small>${escapeHtml(backup.target)} database · ${Number(backup.sizeBytes)} bytes · ${new Date(backup.createdAt).toLocaleString()}</small></span><button class="secondary-button" type="button" data-action="verify-database-backup" data-filename="${escapeHtml(backup.filename)}">Verify</button></div>`).join("");
      if (output) output.innerHTML = `<p class="report-copy">Encryption key: ${data.encryptionConfigured ? "configured" : "missing"} · Retention: ${Number(data.retentionDays)} days · Restore controls are not available in the browser.</p>${rows || '<p class="empty-state">No encrypted database backups found. Run <code>npm run db:backup</code> on the operator host.</p>'}`;
    } catch (error) {
      if (output) output.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
    }
  }
  if (action === "verify-database-backup") {
    const filename = actionButton?.dataset.filename;
    if (!filename || !actionButton) return;
    actionButton.disabled = true;
    try {
      const result = await edupilotApi.request(`/api/database-backups/${encodeURIComponent(filename)}/verify`, { method: "POST" });
      actionButton.textContent = result.verified ? "Verified" : "Not verified";
      actionButton.title = `Verified ${result.target} backup (${Number(result.sizeBytes)} bytes)`;
    } catch (error) {
      actionButton.textContent = "Verification failed";
      actionButton.title = error.message;
      actionButton.disabled = false;
    }
  }
  if (action === "download-postgres-backup") {
    try {
      const data = await edupilotApi.request("/api/backup");
      downloadDemoJson("edupilot-postgres-backup.json", data);
      showDemoToast("PostgreSQL backup JSON downloaded.");
    } catch (error) {
      showDemoToast(error.message);
    }
  }
  if (action === "download-learning-passport") {
    try {
      const data = await edupilotApi.request("/api/interop/passport");
      downloadDemoJson("edupilot-learning-passport.json", data);
      showDemoToast("Draft learning passport exported.");
    } catch (error) {
      showDemoToast(error.message);
    }
  }
  if (action === "load-postgres-analytics") {
    const output = document.getElementById("postgres-analytics-output");
    try {
      const data = await edupilotApi.request("/api/analytics/summary");
      if (output) output.innerHTML = [
        [`${data.evidenceCount}`, "Evidence records"],
        [`${data.practiceAverage}%`, "Practice average"],
        [`${data.examAverage}%`, "Exam average"],
        [`${data.practiceMinutes}`, "Practice minutes"],
      ].map(([value, label]) => `<article class="spec-stat-card"><strong>${escapeHtml(String(value))}</strong><small>${escapeHtml(String(label))}</small></article>`).join("");
    } catch (error) {
      if (output) output.innerHTML = `<article class="spec-stat-card"><strong>Unavailable</strong><small>${escapeHtml(error.message)}</small></article>`;
    }
  }
  if (action === "load-local-finance") {
    const output = document.getElementById("local-finance-output");
    try {
      const data = await edupilotApi.request("/api/invoices");
      if (output) output.innerHTML = renderFinanceInvoices(data.invoices);
    } catch (error) {
      if (output) output.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
    }
  }
  if (action === "verify-manual-invoice") {
    const invoiceId = actionButton?.dataset.invoiceId;
    if (!invoiceId || !window.confirm("Confirm you have independently verified the JazzCash transfer. This will mark the invoice paid and create a one-month active plan record.")) return;
    actionButton.disabled = true;
    try {
      await edupilotApi.request(`/api/invoices/${encodeURIComponent(invoiceId)}/manual-status`, {
        method: "POST",
        body: JSON.stringify({ status: "paid_manual", manualReference: "JazzCash transfer verified by Finance" }),
      });
      showDemoToast("Transfer verified; the one-month plan record is active.");
      const data = await edupilotApi.request("/api/invoices");
      const output = document.getElementById("local-finance-output");
      if (output) output.innerHTML = renderFinanceInvoices(data.invoices);
    } catch (error) {
      showDemoToast(`Unable to verify payment: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "start-local-exam") {
    const output = document.getElementById("local-exam-output");
    actionButton.disabled = true;
    try {
      const data = await edupilotApi.request("/api/exams/draft/start", {
        method: "POST",
        body: "{}",
      });
      if (!output) throw new Error("The exam panel is no longer available.");
      const questions = data.questions.map((question, index) => `
        <fieldset class="mock-field">
          <legend>Question ${index + 1}</legend>
          <p>${escapeHtml(question.prompt)}</p>
          ${question.choices.map((choice, choiceIndex) => `<label class="mock-check"><input type="radio" name="${escapeHtml(question.id)}" value="${choiceIndex}"><span>${escapeHtml(choice)}</span></label>`).join("")}
        </fieldset>`).join("");
      output.innerHTML = `<div class="spec-record"><span class="spec-record-copy"><strong>${escapeHtml(data.subject)} · ${escapeHtml(data.attemptId)}</strong><small>Started ${new Date(data.startedAt).toLocaleString()} · expires ${new Date(data.expiresAt).toLocaleString()}</small></span><span class="status-chip status-progress">Active attempt</span></div><p class="report-copy">Time remaining: <strong data-exam-countdown></strong></p><form class="mock-form" data-form="local-exam-attempt" data-expires-at="${escapeHtml(data.expiresAt)}"><input type="hidden" name="attemptId" value="${escapeHtml(data.attemptId)}"><div class="mock-fields">${questions}</div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Submit local exam</button></div></form>`;
      startLocalExamCountdown(output, data.expiresAt);
    } catch (error) {
      if (output) output.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
      actionButton.disabled = false;
    }
  }
  if (action === "open-menu") document.body.classList.add("menu-open");
  if (action === "close-menu") document.body.classList.remove("menu-open");
  if (action === "switch-educator-role") {
    const role = String(actionButton.dataset.role || "");
    try {
      const { user } = await edupilotApi.request("/api/auth/active-role", {
        method: "POST",
        body: JSON.stringify({ role }),
      });
      edupilotApi.setSession({ ...currentApiUser(), ...user });
      sessionStorage.setItem("edupilotRole", user.role);
      sessionStorage.setItem("edupilotWorkspace", "Tutor portal");
      lastWorkspaceArea = "Tutor portal";
      window.location.hash = "tutor-dashboard";
      render();
    } catch (error) {
      showDemoToast(`Workspace switch failed: ${error.message}`);
    }
  }
  if (action === "mark-notification-read") {
    try {
      await edupilotApi.request(`/api/notifications/${encodeURIComponent(actionButton.dataset.notificationId)}/read`, {
        method: "PATCH",
      });
      render();
    } catch (error) {
      showDemoToast(`Notification update failed: ${error.message}`);
    }
  }
  if (action === "unlink-family-learner") {
    const learnerId = String(actionButton.dataset.learnerId || "");
    if (!learnerId || !window.confirm("Unlink this learner from your family account? The learner login will remain active.")) return;
    try {
      await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}`, { method: "DELETE" });
      render();
    } catch (error) {
      showDemoToast(`Learner could not be unlinked: ${error.message}`);
    }
  }
  if (action === "logout") {
    const role = sessionStorage.getItem("edupilotRole");
    try {
      await edupilotApi.request("/api/auth/logout", { method: "POST" });
    } catch (error) {
      showDemoToast(`Server session could not be revoked: ${error.message}`);
    }
    edupilotApi.setSession(null);
    const loginRoute = role === "parent" || role === "homeschool-parent" ? "parent-login"
      : role === "admin" ? "admin-login"
        : role === "teacher" || role === "tutor" || role === "adult-educator" ? "educator-login"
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
    if (state.lessonCompleted) return;
    if (isServerStudentRewardsEnabled()) {
      showDemoToast("This sample lesson does not earn XP. Complete a published course lesson to update your account.");
      return;
    }
    awardDemoReward(state, "lesson-complete", 10, 2, "lesson");
    state.lessonCompleted = true;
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
    if (action === "complete-plan-item") {
      state.planItems[itemIndex].status = "Complete";
      if (!isServerStudentRewardsEnabled()) awardDemoReward(state, state.planItems[itemIndex].id, 10, 2, "studyActivity");
    }
    else state.planItems.splice(itemIndex, 1);
    writeLearningDemoState(state);
    render();
  }
  if (action === "claim-student-challenge") {
    const challenge = getStudentChallenges().find((item) => item.id === actionButton.dataset.challengeId);
    if (!isServerStudentRewardsEnabled() || !challenge || challenge.progress < challenge.target || challenge.completed) return;
    try {
      applyStudentRewardSnapshot(await edupilotApi.request(
        `/api/student-rewards/challenges/${encodeURIComponent(challenge.id)}/claim`,
        { method: "POST", body: "{}" },
      ));
      render();
      showDemoToast(`Challenge reward saved: ${challenge.xp} XP and ${challenge.coins} coins.`);
    } catch (error) {
      showDemoToast(`Unable to claim challenge: ${error.message}`);
    }
  }
  if (action === "add-demo-recommendation") {
    const state = readLearningDemoState();
    const topic = String(actionButton.dataset.topic ?? "").trim();
    const minutes = Number(actionButton.dataset.minutes);
    if (!topic || topic.length > 120 || !Number.isInteger(minutes) || minutes < 5 || minutes > 180) return;
    state.planItems.push({
      id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      day: "Thursday",
      topic,
      minutes: String(minutes),
      status: "Planned",
    });
    writeLearningDemoState(state);
    render();
    showDemoToast("Suggested activity added to your demo study plan.");
  }
  if (action === "approve-demo-recommendation" || action === "defer-demo-recommendation") {
    const role = sessionStorage.getItem("edupilotRole");
    if (!["parent", "homeschool-parent", "teacher", "tutor", "adult-educator"].includes(role)) {
      showDemoToast("Switch to a parent, teacher, or tutor demo workspace to review this recommendation.");
      return;
    }
    const state = readLearningDemoState();
    const topic = String(actionButton.dataset.topic ?? "").trim();
    const minutes = Number(actionButton.dataset.minutes);
    if (!topic || topic.length > 200) return;
    state.recommendationReviews ??= {};
    if (action === "approve-demo-recommendation") {
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) return;
      state.recommendationReviews[topic] = "Approved · demo";
      if (!state.planItems.some((item) => item.topic === topic && item.status !== "Removed")) {
        state.planItems.push({
          id: `approved-plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          day: "Thursday",
          topic,
          minutes: String(minutes),
          status: "Planned",
          adultReviewed: true,
        });
      }
      showDemoToast("Recommendation approved and added to your account study plan.");
    } else {
      state.recommendationReviews[topic] = "Changes requested · demo";
      showDemoToast("Change request saved to your account; no authoritative plan was changed.");
    }
    writeLearningDemoState(state);
    render();
  }
  if (action === "generate-smart-plan") {
    const state = readLearningDemoState();
    const weeklyTarget = Math.max(30, Math.min(1200, Number(state.learningPreferences.weeklyMinutes) || 120));
    const focusedTopics = state.learningEvidence.filter((item) => item.subject === state.learningPreferences.focusSubject && Number(item.score) < 80);
    const selectedTopics = [...(focusedTopics.length ? focusedTopics : state.learningEvidence.filter((item) => Number(item.score) < 80))]
      .sort((a, b) => Number(a.score) - Number(b.score))
      .slice(0, Math.min(4, Math.floor(weeklyTarget / 15)));
    const topics = selectedTopics.length
      ? selectedTopics
      : [{ subject: state.learningPreferences.focusSubject, topic: "guided review" }];
    state.planItems = state.planItems.filter((item) => !item.generated);
    const days = ["Monday", "Wednesday", "Friday", "Saturday"];
    topics.forEach((item, index) => {
      state.planItems.push({
        id: `smart-plan-${Date.now()}-${index}`,
        day: days[index],
        topic: `${item.subject} · ${item.topic}${item.prerequisites ? ` · prerequisite review: ${item.prerequisites}` : ""}`,
        minutes: "15",
        status: "Planned",
        generated: true,
      });
    });
    writeLearningDemoState(state);
    render();
    showDemoToast("Suggested study week built from fictional sample evidence and preferences.");
  }
  if (action === "remove-learning-evidence") {
    const state = readLearningDemoState();
    const evidenceId = actionButton.dataset.evidenceId;
    if (!evidenceId || !state.learningEvidence.some((item) => item.id === evidenceId)) return;
    state.learningEvidence = state.learningEvidence.filter((item) => item.id !== evidenceId);
    writeLearningDemoState(state);
    render();
    showDemoToast("Sample evidence removed from your account.");
  }
  if (action === "flip-flashcard") {
    const flipped = actionButton.dataset.flipped !== "true";
    const card = actionButton.closest(".learning-flashcard");
    const prompt = card?.querySelector("strong");
    if (!prompt) return;
    prompt.textContent = flipped ? actionButton.dataset.back || "" : actionButton.dataset.front || "";
    actionButton.dataset.flipped = String(flipped);
    actionButton.textContent = flipped ? "Show prompt" : "Show answer";
  }
  if (action === "flag-discussion") {
    const recordId = actionButton.dataset.recordId;
    if (!recordId) return;
    actionButton.disabled = true;
    try {
      const result = await edupilotApi.request(`/api/operations/records/${encodeURIComponent(recordId)}/report`, { method: "POST" });
      showDemoToast(result.message);
      await renderLearningExperienceService();
    } catch (error) {
      showDemoToast(`Unable to report discussion post: ${error.message}`);
      actionButton.disabled = false;
    }
  }
  if (action === "student-reward-action") {
    const rewardId = actionButton.dataset.rewardId;
    const reward = studentRewardSnapshot?.catalog?.find((item) => item.id === rewardId);
    if (!isServerStudentRewardsEnabled() || !reward) return;
    const redeemed = studentRewardSnapshot.redeemedRewards.includes(reward.id);
    try {
      applyStudentRewardSnapshot(await edupilotApi.request(
        redeemed ? "/api/student-rewards/active-unlock" : "/api/student-rewards/redemptions",
        {
          method: redeemed ? "PUT" : "POST",
          body: JSON.stringify({ rewardId: reward.id }),
        },
      ));
      render();
      showDemoToast(redeemed ? `${reward.title} activated.` : `${reward.title} unlocked.`);
    } catch (error) {
      showDemoToast(`Unable to update in-app reward: ${error.message}`);
    }
  }
  if (action === "select-live-class") {
    if (joinedLiveClassId && joinedLiveClassId !== actionButton.dataset.classId) await leaveLiveClassRoom();
    setActiveLiveClass(actionButton.dataset.classId);
    window.location.hash = "class-details";
    return;
  }
  if (action === "start-live-class") {
    const classId = actionButton.dataset.classId;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}/status`, {
        method: "POST", body: JSON.stringify({ status: "live" }),
      });
      setActiveLiveClass(classId);
      await refreshLiveClasses();
      window.location.hash = "classroom";
      await joinLiveClassRoom(classId);
    } catch (error) {
      showDemoToast(`Unable to start class: ${error.message}`);
    }
    return;
  }
  if (action === "join-live-class") {
    const classId = actionButton.dataset.classId || activeLiveClassId;
    try {
      await joinLiveClassRoom(classId);
    } catch (error) {
      console.error("Unable to join live class.", error);
      showDemoToast(`Unable to join class: ${error.message}`);
    }
    return;
  }
  if (action === "request-live-recording") {
    try {
      await requestLiveClassRecording(actionButton.dataset.classId || activeLiveClassId);
    } catch (error) {
      console.error("Unable to request lecture recording.", error);
      showDemoToast(`Unable to request recording: ${error.message}`);
      updateLiveRecordingStatus(`Recording request failed: ${error.message}`);
    }
    return;
  }
  if (action === "stop-live-recording") {
    await stopLiveClassRecording();
    return;
  }
  if (action === "leave-live-class") {
    await leaveLiveClassRoom();
    return;
  }
  if (action === "end-live-class") {
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(actionButton.dataset.classId)}/status`, {
        method: "POST", body: JSON.stringify({ status: "ended" }),
      });
      await refreshLiveClasses();
    } catch (error) {
      showDemoToast(`Unable to end class: ${error.message}`);
    }
    return;
  }
  if (action === "delete-live-recording") {
    if (!window.confirm("Permanently delete this lecture recording from the app server?")) return;
    try {
      await edupilotApi.request(
        `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings/${encodeURIComponent(actionButton.dataset.recordingId)}`,
        { method: "DELETE" },
      );
      await refreshLiveRecordings();
      render();
      showDemoToast("Lecture recording permanently deleted.");
    } catch (error) {
      console.error("Unable to delete lecture recording.", error);
      showDemoToast(`Recording could not be deleted: ${error.message}`);
    }
    return;
  }
  if (action === "toggle-live-camera" || action === "toggle-live-microphone") {
    const trackKind = action === "toggle-live-camera" ? "video" : "audio";
    const track = localMediaStream?.getTracks().find((item) => item.kind === trackKind);
    if (!track) return showDemoToast(`No ${trackKind} device is currently available.`);
    track.enabled = !track.enabled;
    actionButton.textContent = trackKind === "video"
      ? track.enabled ? "Turn camera off" : "Turn camera on"
      : track.enabled ? "Mute microphone" : "Unmute microphone";
    return;
  }
  if (action === "share-live-screen") {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Screen sharing is not supported in this browser.");
      screenMediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenMediaStream.getVideoTracks()[0];
      const localVideo = document.querySelector("#live-local-video");
      if (localVideo) localVideo.srcObject = screenMediaStream;
      for (const connection of livePeerConnections.values()) {
        const sender = connection.getSenders().find((item) => item.track?.kind === "video");
        if (sender) await sender.replaceTrack(screenTrack);
      }
      screenTrack.addEventListener("ended", async () => {
        const cameraTrack = localMediaStream?.getVideoTracks()[0] || null;
        for (const connection of livePeerConnections.values()) {
          const sender = connection.getSenders().find((item) => item.track?.kind === "video");
          if (sender) await sender.replaceTrack(cameraTrack);
        }
        const localVideo = document.querySelector("#live-local-video");
        if (localVideo) localVideo.srcObject = localMediaStream;
        screenMediaStream = null;
      }, { once: true });
    } catch (error) {
      console.error("Unable to share the screen.", error);
      showDemoToast(`Screen share failed: ${error.message}`);
    }
    return;
  }
  if (action === "clear-live-canvas") {
    clearLiveCanvas(actionButton.dataset.canvas);
    return;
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
    saveAcademyDemoAction("audit-integrations", "Account-saved sample audit activity exported; no external systems were queried.");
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
  if (input.matches("[data-family-learner]")) {
    const form = input.closest("form");
    const educatorSelect = form?.querySelector("[data-family-educator]");
    if (educatorSelect) {
      for (const option of educatorSelect.options) {
        if (!option.value) continue;
        option.hidden = option.dataset.learnerId !== input.value;
        if (option.selected && option.hidden) educatorSelect.value = "";
      }
    }
  }
  if (input.matches("select[data-signup-role]")) {
    const form = input.closest("form");
    const dualRole = form?.querySelector(".dual-educator-signup");
    const applicationFields = form?.querySelector(".educator-application-fields");
    const educatorSelected = ["teacher", "tutor"].includes(input.value);
    if (dualRole) {
      dualRole.hidden = !educatorSelected;
      if (dualRole.hidden) dualRole.querySelector('input[name="dualEducator"]').checked = false;
    }
    if (applicationFields) {
      applicationFields.hidden = !educatorSelected;
      applicationFields.disabled = !educatorSelected;
    }
  }
  if (input.matches('input[name="test-answer"]') && input.checked) {
    saveAssessmentAnswer(Number(input.value));
    const feedback = input.closest("form")?.querySelector(".inline-feedback");
    if (feedback) feedback.textContent = "Answer saved to your account. You can change it before finishing.";
  }
});

function handleAdvancedFeatureForm(form) {
  const formType = form.dataset.form;
  if (!formType?.startsWith("advanced-")) return false;
  const values = new FormData(form);
  const feedback = form.querySelector(".mock-feedback");
  const invalid = (message) => {
    if (feedback) feedback.textContent = message;
    return true;
  };
  const value = (name) => String(values.get(name) ?? "").trim();
  const save = (state, message) => {
    writeAdvancedFeatureState(state);
    render();
    showDemoToast(message);
    return true;
  };
  const state = readAdvancedFeatureState();

  if (formType === "advanced-error-classification") {
    const learning = readLearningDemoState();
    const evidence = learning.learningEvidence.find((item) => item.id === value("evidenceId"));
    if (!evidence || !["Conceptual", "Procedural", "Calculation / careless", "Not enough evidence"].includes(value("category"))) {
      return invalid("Select a valid sample evidence item and error category.");
    }
    state.errorClassifications[evidence.id] = { category: value("category"), note: value("note").slice(0, 160), updatedAt: new Date().toISOString() };
    evidence.errorCategory = value("category");
    writeLearningDemoState(learning);
    return save(state, "Sample error classification saved for adult review.");
  }
  if (formType === "advanced-adaptation") {
    const choices = {
      contentDensity: ["Short chunks", "Balanced", "Detailed"],
      questionDifficulty: ["Foundational", "Practice", "Challenge"],
      adaptationRule: ["Adult approval before change", "Suggest only", "Keep current sequence"],
    };
    if (!Object.entries(choices).every(([key, options]) => options.includes(value(key)))) return invalid("Choose valid adaptation settings.");
    state.adaptationPreferences = Object.fromEntries(Object.keys(choices).map((key) => [key, value(key)]));
    return save(state, "Adaptive lesson preferences saved to your account.");
  }
  if (formType === "advanced-recommendation") {
    const engine = value("engine");
    const minutes = Number(value("minutes"));
    if (!advancedRecommendationTypes.includes(engine) || !value("topic") || !Number.isInteger(minutes) || minutes < 5 || minutes > 180) {
      return invalid("Check the recommendation type, topic, and duration.");
    }
    state.recommendationRuns.unshift({
      id: `recommendation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      engine, subject: value("subject"), title: `${engine}: ${value("topic")}`,
      reason: `Suggested from a learner-entered goal and the ${engine.toLowerCase()} workflow; review the cited sample data before use.`,
      evidence: `Current sample topic: ${value("topic")} · ${value("subject")}`,
      outcome: value("outcome").slice(0, 160), difficulty: value("difficulty"), minutes,
      priority: value("priority"), resource: value("resource").slice(0, 120),
      successMetric: value("successMetric").slice(0, 120), status: "Awaiting adult review",
      createdAt: new Date().toISOString(),
    });
    return save(state, `${engine} recommendation saved for adult review.`);
  }
  if (formType === "advanced-recommendation-edit") {
    const item = state.recommendationRuns.find((entry) => entry.id === form.dataset.recommendationId);
    const minutes = Number(value("minutes"));
    if (!item || !Number.isInteger(minutes) || minutes < 5 || minutes > 180 || !value("successMetric")) return invalid("Enter a valid duration and success measure.");
    item.minutes = minutes;
    item.priority = value("priority");
    item.successMetric = value("successMetric").slice(0, 120);
    item.status = "Modified · awaiting adult review";
    return save(state, "Recommendation changes saved; a real plan was not changed.");
  }
  if (formType === "advanced-ranking") {
    const keys = Object.keys(advancedFeatureDefaults.rankingWeights);
    const weights = Object.fromEntries(keys.map((key) => [key, Number(values.get(key))]));
    if (keys.some((key) => !Number.isInteger(weights[key]) || weights[key] < 0 || weights[key] > 100)
      || Object.values(weights).reduce((sum, item) => sum + item, 0) !== 100) {
      return invalid("Enter whole-number weights from 0 to 100 that total exactly 100.");
    }
    state.rankingWeights = weights;
    return save(state, "Configurable demo ranking weights saved.");
  }
  if (formType === "advanced-competition") {
    state.competitions.unshift({
      id: `competition-${Date.now()}`,
      title: value("title"), category: value("category"), group: value("group"),
      accessibility: value("accessibility"), safety: value("safety"),
      status: value("safety") === "Guardian approved · demo" ? "Entered · demo" : "Awaiting guardian approval",
      createdAt: new Date().toISOString(),
    });
    return save(state, "Competition entry saved privately in this demo.");
  }
  if (formType === "advanced-assessment") {
    const count = Number(value("questionCount"));
    const minutes = Number(value("minutes"));
    const topic = value("topic");
    if (!value("title") || !topic || !Number.isInteger(count) || count < 1 || count > 20 || !Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
      return invalid("Check the title, topic, question count, and time limit.");
    }
    const difficultyScore = readLearningDemoState().learningEvidence
      .filter((item) => item.subject === value("subject"))
      .reduce((sum, item, _, rows) => sum + Number(item.score) / (rows.length || 1), 0);
    const questionDifficulty = difficultyScore && difficultyScore < 50 ? "Foundational"
      : difficultyScore >= 80 ? "Extending" : value("difficulty");
    state.assessmentRuns.unshift({
      id: `assessment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: value("title").slice(0, 100), topic, purpose: value("purpose"), subject: value("subject"),
      format: value("purpose"), questionCount: count, minutes, pool: value("pool"),
      accessibility: value("accessibility"), randomized: values.has("randomized"),
      plagiarismReview: values.has("plagiarismReview"), version: "1.0", attempt: 0,
      currentDifficulty: questionDifficulty,
      sampleQuestion: `${value("subject")}: explain or solve one sample problem about ${topic}. Show your reasoning.`,
      status: "Draft · demo", response: "", score: 0, partialCredit: 0, misconceptions: 0,
    });
    return save(state, "Assessment blueprint and scripted question template saved.");
  }
  if (formType === "advanced-assessment-response") {
    const assessment = state.assessmentRuns.find((item) => item.id === form.dataset.assessmentId);
    const rubric = value("rubric");
    if (!assessment || !value("response") || value("response").length > 800) return invalid("Enter a response of up to 800 characters.");
    const score = Number(rubric.match(/\d+/)?.[0] ?? 0);
    assessment.response = value("response").slice(0, 800);
    assessment.rubric = rubric;
    assessment.partialCredit = score;
    assessment.score = Math.round((score / 3) * 100);
    assessment.misconceptions = score < 2 ? 1 : 0;
    assessment.status = "Completed · rubric demo";
    assessment.currentDifficulty = score === 0 ? "Foundational" : score === 3 ? "Extending" : assessment.currentDifficulty;
    state.activeAssessmentId = "";
    return save(state, "Response and partial-credit rubric recorded; difficulty updated for the next demo attempt.");
  }
  if (formType === "advanced-tutor") {
    const prompt = value("prompt");
    if (!prompt || prompt.length > 500) return invalid("Enter a fictional prompt of up to 500 characters.");
    const responseByStyle = {
      "Step by step": "Start with what the question asks. Work through one small step, then check it with an adult or approved lesson.",
      "Hint first": "Hint: identify the key idea in the prompt before choosing an operation or writing a response.",
      "Worked example": "Compare the prompt with a worked example from the approved lesson, then explain one similarity.",
      "Short summary": "Summarize the key idea in one sentence, then test it with a short practice question.",
      "Ask a follow-up": "What part have you already tried? Share only fictional learning details in this prototype.",
    };
    state.tutorSessions.unshift({
      id: `tutor-preview-${Date.now()}`, agent: value("agent"), subject: value("subject"),
      prompt: prompt.slice(0, 500), response: responseByStyle[value("style")] ?? "Review the sample lesson and ask a trusted adult for help.",
      attachment: form.elements.attachment.files?.[0]?.name ?? "No attachment", createdAt: new Date().toLocaleString(),
    });
    return save(state, "Scripted tutor-agent preview saved; no AI or media analysis occurred.");
  }
  if (formType === "advanced-family-controls") {
    const minutes = Number(value("dailyScreenMinutes"));
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 720) return invalid("Enter a screen-time budget from 0 to 720 minutes.");
    state.familyControls = {
      dailyScreenMinutes: minutes,
      adultApprovalRequired: values.has("adultApprovalRequired"),
      safetyReminder: values.has("safetyReminder"),
    };
    return save(state, "Family safety and screen-time preferences saved to your account.");
  }
  if (formType === "advanced-family-meeting") {
    if (!value("date") || !value("attendees")) return invalid("Choose a date and enter the meeting attendees.");
    state.familyMeetings.unshift({
      id: `meeting-${Date.now()}`, date: value("date"), topic: value("topic"),
      attendees: value("attendees").slice(0, 100), note: value("note").slice(0, 160),
    });
    return save(state, "Parent-teacher meeting plan saved locally; no invitation was sent.");
  }
  if (formType === "advanced-family-approval") {
    if (!value("activity") || !value("reason")) return invalid("Enter the activity and a short safety/reason note.");
    state.familyApprovals.unshift({
      id: `family-approval-${Date.now()}`, activity: value("activity").slice(0, 100),
      learner: value("learner"), reason: value("reason").slice(0, 160), status: "Awaiting approval",
    });
    return save(state, "Family activity request saved for demo parent approval.");
  }
  if (formType === "advanced-project") {
    if (!value("title") || !value("goal") || !value("skills") || !value("mentor")) return invalid("Complete the project title, goal, skills, and reviewer.");
    state.projects.unshift({
      id: `project-${Date.now()}`, title: value("title").slice(0, 100), category: value("category"),
      goal: value("goal").slice(0, 240), skills: value("skills").slice(0, 160), rubric: value("rubric"),
      mentor: value("mentor").slice(0, 80), attachment: form.elements.attachment.files?.[0]?.name ?? "",
      feedback: "", status: "Draft · adult review needed",
    });
    return save(state, "Project draft saved; attachment remains on this device.");
  }
  if (formType === "advanced-project-feedback") {
    const project = state.projects.find((item) => item.id === form.dataset.projectId);
    if (!project || !value("feedback") || !value("reviewer")) return invalid("Enter feedback and the reviewer label.");
    project.feedback = value("feedback").slice(0, 400);
    project.reviewer = value("reviewer").slice(0, 80);
    project.status = "Feedback saved · adult review";
    return save(state, "Mentor feedback saved locally; no external reviewer was contacted.");
  }
  if (formType === "advanced-digital-twin") {
    const minutes = Number(value("minutes"));
    const weeks = Number(value("weeks"));
    const baseline = Number(value("baseline"));
    const scenario = Number(value("scenario"));
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 2000 || !Number.isInteger(weeks) || weeks < 1 || weeks > 52
      || !Number.isInteger(baseline) || baseline < 0 || baseline > 100 || !Number.isInteger(scenario) || scenario < 0 || scenario > 100) {
      return invalid("Enter valid scenario values within the displayed ranges.");
    }
    state.digitalTwinRuns.unshift({ id: `scenario-${Date.now()}`, minutes, weeks, baseline, scenario });
    return save(state, "User-entered schedule scenario saved; this is not a forecast.");
  }
  if (formType === "advanced-analytics") {
    state.analyticsView = { dashboard: value("dashboard"), window: value("window"), group: value("group"), savedAt: new Date().toISOString() };
    return save(state, "Analytics view saved to your account.");
  }
  return false;
}

async function handlePublicSiteForm(form) {
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = form.dataset.form === "public-contact" ? "Sending inquiry…" : "Publishing page…";
  try {
    if (form.dataset.form === "public-contact") {
      const values = new FormData(form);
      const result = await edupilotApi.request("/api/public/inquiries", {
        method: "POST",
        body: JSON.stringify({
          name: String(values.get("name") ?? "").trim(),
          email: String(values.get("email") ?? "").trim(),
          topic: String(values.get("topic") ?? ""),
          message: String(values.get("message") ?? "").trim(),
        }),
      });
      form.reset();
      publicSiteAdminState.loadedAt = 0;
      if (feedback) {
        const deliveryMessage = result.emailDelivery === "sent"
          ? " A copy was emailed to EduPilot's contact inbox."
          : result.emailDelivery === "failed"
            ? " It is saved in the admin inbox, but email forwarding failed; administrators can still review it."
            : " Email forwarding is not configured; administrators can still review it in the inbox.";
        feedback.textContent = `Thank you. Your inquiry was received (reference ${result.inquiry.id}).${deliveryMessage}`;
      }
      return;
    }

    const values = new FormData(form);
    const route = String(values.get("page") ?? "");
    const title = String(values.get("title") ?? "").trim();
    const intro = String(values.get("intro") ?? "").trim();
    const cardLines = String(values.get("cards") ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const cards = cardLines.map((line) => line.split("|").map((part) => part.trim()));
    if (!editablePublicPageRoutes.includes(route) || !title || title.length > 120 || !intro || intro.length > 400
      || cards.length > 6 || cards.some(([cardTitle, detail, note = ""]) =>
        !cardTitle || !detail || cardTitle.length > 80 || detail.length > 240 || note.length > 80)) {
      if (feedback) feedback.textContent = "Check the page, headline, introduction, and feature-card limits.";
      return;
    }
    const result = await edupilotApi.request(`/api/admin/public-site/pages/${encodeURIComponent(route)}`, {
      method: "PUT",
      body: JSON.stringify({ title, intro, cards }),
    });
    publicSiteAdminState.pages[route] = result.page;
    publicSiteAdminState.editorRoute = route;
    publicSiteAdminState.loadedAt = Date.now();
    publicPageContentCache[route] = result.page;
    publicPageContentLoadedAt = Date.now();
    if (feedback) feedback.textContent = "Page content published.";
    showDemoToast("Public page content published.");
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  const submitter = event.submitter;
  if (["public-contact", "public-content-editor"].includes(form.dataset.form)) {
    await handlePublicSiteForm(form);
    return;
  }
  if (form.dataset.form === "leaderboard-consent") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving guardian consent…";
    try {
      await edupilotApi.request(
        `/api/family/leaderboard-consent/${encodeURIComponent(form.dataset.learnerId)}`,
        {
          method: "PUT",
          body: JSON.stringify({ optIn: new FormData(form).has("optIn") }),
        },
      );
      familyPlannerState.loadedAt = 0;
      await loadFamilyPlannerPage("parent-monitoring", true);
      showDemoToast("Learner leaderboard privacy saved.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (["family-record-submit", "family-record-update"].includes(form.dataset.form)) {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const files = values.getAll("files").filter((file) => file instanceof File && file.name);
    if (files.length > 5 || files.some((file) => file.size > 10 * 1024 * 1024)) {
      if (feedback) feedback.textContent = "Attach no more than five files, each up to 10 MB.";
      return;
    }
    const intent = submitter?.value === "draft" ? "draft" : "submit";
    const title = familyRecordTitleFromForm(form.dataset.route, values);
    if (!title) {
      if (feedback) feedback.textContent = "Enter a title for this family record.";
      return;
    }
    let body;
    let url = "/api/home-school/family-records";
    if (form.dataset.form === "family-record-update") {
      body = JSON.stringify({
        kind: form.dataset.kind,
        title,
        details: familyRecordDetailsFromForm(form.dataset.route, values),
        intent,
      });
      url += `/${encodeURIComponent(form.dataset.recordId)}`;
    } else {
      body = new FormData();
      body.append("kind", form.dataset.kind);
      body.append("learnerId", String(values.get("learnerId") || ""));
      body.append("assignedTo", String(values.get("assignedTo") || ""));
      body.append("title", title);
      body.append("details", JSON.stringify(familyRecordDetailsFromForm(form.dataset.route, values)));
      body.append("status", intent);
      files.forEach((file) => body.append("files", file));
    }
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = files.length ? "Scanning and uploading attachments…" : intent === "draft" ? "Saving draft…" : "Submitting for review…";
    try {
      await edupilotApi.request(url, { method: form.dataset.form === "family-record-update" ? "PATCH" : "POST", body });
      showDemoToast(intent === "draft" ? "Draft saved." : "Record submitted for review.");
      await renderFamilyCollaborationPage(form.dataset.route);
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-record-review") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = submitter;
    const decision = button?.value;
    if (!["request_changes", "finalize"].includes(decision)) return;
    if (decision === "request_changes" && !String(values.get("note") || "").trim()) {
      if (feedback) feedback.textContent = "Add a note explaining the requested changes.";
      return;
    }
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Recording review…";
    try {
      await edupilotApi.request(`/api/home-school/family-records/${encodeURIComponent(form.dataset.recordId)}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, note: String(values.get("note") || "").trim() }),
      });
      showDemoToast(decision === "finalize" ? "Review finalized." : "Changes requested from the record owner.");
      await renderFamilyCollaborationPage(window.location.hash.slice(1));
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-record-message") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending reply…";
    try {
      await edupilotApi.request(`/api/home-school/family-records/${encodeURIComponent(form.dataset.recordId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ message: String(values.get("message") || "").trim() }),
      });
      showDemoToast("Reply sent.");
      await renderFamilyCollaborationPage(window.location.hash.slice(1));
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "content-intake") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Uploading and scanning file…";
    try {
      const result = await edupilotApi.request("/api/content-intake", {
        method: "POST",
        body: new FormData(form),
      });
      if (feedback) feedback.textContent = result.message;
      await renderContentIntakePage("content-ingestion");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "home-legacy-create") {
    const values = new FormData(form);
    const kind = form.dataset.recordKind;
    const details = {
      maxScore: Number(values.get("maxScore")),
      instructions: String(values.get("instructions") || "").trim().slice(0, 1000),
    };
    if (kind === "exam") {
      details.examType = String(values.get("examType") || "");
      details.questionCount = Number(values.get("questionCount"));
    }
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await edupilotApi.request("/api/home-school/legacy-records", {
        method: "POST",
        body: JSON.stringify({
          kind,
          learnerName: String(values.get("learnerName") || "").trim(),
          title: String(values.get("title") || "").trim(),
          subject: String(values.get("subject") || "").trim(),
          date: String(values.get("date") || ""),
          details,
        }),
      });
      await renderHomeLegacyRecordsPage(window.location.hash.slice(1));
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "home-legacy-record-action") {
    const values = new FormData(form);
    const recordId = form.dataset.recordId;
    const action = form.dataset.actionKind;
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await edupilotApi.request(`/api/home-school/legacy-records/${encodeURIComponent(recordId)}/action`, {
        method: "POST",
        body: JSON.stringify({
          action,
          response: String(values.get("response") || "").trim(),
          score: values.get("score"),
          note: String(values.get("note") || "").trim(),
        }),
      });
      await renderHomeLegacyRecordsPage(window.location.hash.slice(1));
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-planner") {
    await handleFamilyPlannerForm(form);
    return;
  }
  if (form.dataset.form === "invoice-payment-reference") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const invoiceId = form.dataset.invoiceId;
    const values = new FormData(form);
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending transaction reference to Finance…";
    try {
      const result = await edupilotApi.request(`/api/invoices/${encodeURIComponent(invoiceId)}/payment-reference`, {
        method: "POST",
        body: JSON.stringify({ paymentReference: String(values.get("paymentReference") || "").trim() }),
      });
      if (feedback) feedback.textContent = result.message;
      parentBillingState.loadedAt = 0;
      showDemoToast(result.message);
      await loadParentBillingData(window.location.hash.slice(1), true);
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (["schoolwork-create", "schoolwork-submit", "schoolwork-review"].includes(form.dataset.form)) {
    await handleSchoolworkForm(form);
    return;
  }
  if (form.dataset.form === "academy-ops") {
    await handleAcademyOperationsForm(form);
    return;
  }
  if (form.dataset.form === "live-class-create") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const scheduledDate = new Date(String(values.get("scheduledAt") || ""));
    if (Number.isNaN(scheduledDate.getTime())) {
      if (feedback) feedback.textContent = "Choose a valid class date and time.";
      return;
    }
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Scheduling class and inviting learners…";
    try {
      const result = await edupilotApi.request("/api/live/classes", {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || "").trim(),
          subject: String(values.get("subject") || "").trim(),
          scheduledAt: scheduledDate.toISOString(),
          durationMinutes: Number(values.get("durationMinutes")),
          studentEmails: String(values.get("studentEmails") || "").split(",").map((email) => email.trim()).filter(Boolean),
        }),
      });
      setActiveLiveClass(result.class.id);
      await refreshLiveClasses();
      form.reset();
      showDemoToast("Class scheduled. Invited learners can now see it in their calendar.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-account-email-verify") {
    const values = new FormData(form);
    const feedback = form.querySelector(".form-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying email code…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/account-applications/${encodeURIComponent(form.dataset.applicationId)}/verify`,
        { method: "POST", body: JSON.stringify({ emailCode: String(values.get("emailCode") || "").trim() }) },
      );
      renderFamilyAccountEmailVerifiedStep(form, result);
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "admin-verify") {
    const values = new FormData(form);
    const feedback = form.querySelector(".form-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying email code…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/admin-applications/${encodeURIComponent(form.dataset.applicationId)}/verify`,
        { method: "POST", body: JSON.stringify({ emailCode: String(values.get("emailCode") || "").trim() }) },
      );
      renderAdminApplicationVerificationStep(form, {
        applicationId: form.dataset.applicationId,
        status: result.status,
        message: result.message,
      });
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-account-profile") {
    const values = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".mock-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving profile and sending a phone verification code…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/family-applications/${encodeURIComponent(form.dataset.applicationId)}/profile`,
        {
          method: "POST",
          body: JSON.stringify({
            phone: String(values.get("phone") || "").trim(),
            displayName: String(values.get("displayName") || "").trim(),
            city: String(values.get("city") || "").trim(),
            timezone: String(values.get("timezone") || "").trim(),
            preferredLanguage: String(values.get("preferredLanguage") || ""),
            gradeLevel: String(values.get("gradeLevel") || "").trim(),
            schoolName: String(values.get("schoolName") || "").trim(),
            phoneConsent: values.has("phoneConsent"),
            profileConfirmed: values.has("profileConfirmed"),
          }),
        },
      );
      edupilotApi.setSession({
        ...currentApiUser(),
        family_contact_phone: result.maskedPhone,
        account_approval_status: result.status,
        family_application_status: result.status,
      });
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "family-account-phone-verify") {
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".mock-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying phone number…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/family-applications/${encodeURIComponent(form.dataset.applicationId)}/verify-phone`,
        { method: "POST", body: JSON.stringify({ phoneCode: String(new FormData(form).get("phoneCode") || "").trim() }) },
      );
      edupilotApi.setSession({
        ...currentApiUser(),
        account_approval_status: result.status,
        family_application_status: result.status,
      });
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-verify") {
    const values = new FormData(form);
    const feedback = form.querySelector(".form-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying email code…";
    try {
      const applicationId = form.dataset.applicationId;
      const result = await edupilotApi.request(`/api/auth/educator-applications/${encodeURIComponent(applicationId)}/verify`, {
        method: "POST",
        body: JSON.stringify({
          emailCode: String(values.get("emailCode") || "").trim(),
        }),
      });
      renderEducatorVerificationStep(form, applicationId, {
        status: result.status,
        role: form.dataset.educatorRole,
      });
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-profile") {
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".mock-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving your profile and sending a phone verification code…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/educator-applications/${encodeURIComponent(form.dataset.applicationId)}/profile`,
        { method: "POST", body: new FormData(form) },
      );
      const user = currentApiUser();
      edupilotApi.setSession({
        ...user,
        masked_phone: result.maskedPhone,
        educator_approval_status: result.status,
        educator_application_status: result.status,
      });
      if (feedback) feedback.textContent = result.message;
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-phone-verify") {
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".mock-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying your phone number…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/educator-applications/${encodeURIComponent(form.dataset.applicationId)}/verify-phone`,
        {
          method: "POST",
          body: JSON.stringify({ phoneCode: String(new FormData(form).get("phoneCode") || "").trim() }),
        },
      );
      const user = currentApiUser();
      edupilotApi.setSession({
        ...user,
        educator_approval_status: result.status,
        educator_application_status: result.status,
      });
      if (feedback) feedback.textContent = result.message;
      window.location.hash = "educator-pending";
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (["educator-review", "account-review", "admin-review"].includes(form.dataset.form)) {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving decision…";
    try {
      const endpoint = form.dataset.form === "account-review"
        ? "account-applications"
        : form.dataset.form === "admin-review" ? "admin-applications" : "educator-applications";
      const reviewBody = {
        status: String(values.get("status") || ""),
        reviewNote: String(values.get("reviewNote") || "").trim(),
      };
      if (form.dataset.form === "admin-review") {
        reviewBody.tenantId = String(values.get("tenantId") || "");
      }
      await edupilotApi.request(`/${endpoint}/${encodeURIComponent(form.dataset.applicationId)}`, {
        method: "PATCH",
        body: JSON.stringify(reviewBody),
      });
      await renderEducatorApplicationsPage();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (await handleAccountServiceForm(form)) return;
  if (await handleAiServiceForm(form)) return;
  if (await handleLearningServiceForm(form)) return;
  if (handleAdvancedFeatureForm(form)) return;
  if (form.dataset.form === "local-exam-attempt") {
    const formData = new FormData(form);
    const output = document.getElementById("local-exam-output");
    const feedback = form.querySelector(".mock-feedback");
    const submitButton = form.querySelector('button[type="submit"]');
    const answers = {};
    for (const [questionId, answer] of formData.entries()) {
      if (questionId !== "attemptId") answers[questionId] = Number(answer);
    }
    if (submitButton) submitButton.disabled = true;
    if (feedback) feedback.textContent = "Submitting attempt…";
    try {
      const data = await edupilotApi.request("/api/exams/submit", {
        method: "POST",
        body: JSON.stringify({ attemptId: String(formData.get("attemptId") || ""), answers }),
      });
      window.clearInterval(localExamTimer);
      if (output) output.innerHTML = `<div class="spec-record"><span class="spec-record-copy"><strong>Local exam submitted</strong><small>${escapeHtml(data.attempt.subject)} · Attempt #${escapeHtml(data.attempt.id)} · ${new Date(data.attempt.submitted_at).toLocaleString()}</small></span><span class="status-chip status-complete">${escapeHtml(data.attempt.score)}%</span></div><p class="demo-disclaimer">${escapeHtml(data.notice)}</p>`;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (submitButton && Date.now() < Date.parse(form.dataset.expiresAt || "invalid")) submitButton.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "gamification-policy") {
    const formData = new FormData(form);
    const state = readLearningDemoState();
    const feedback = form.querySelector(".mock-feedback");
    const ruleKeys = ["lesson", "practiceSet", "studyActivity", "dailyChallenge", "weeklyChallenge", "skillChallenge", "assignmentComplete", "quizPassed", "scoreAbove90", "learningStreak7"];
    const nextRules = {};
    for (const key of ruleKeys) {
      const xp = Number(formData.get(`${key}Xp`));
      const coins = Number(formData.get(`${key}Coins`));
      if (!Number.isInteger(xp) || xp < 0 || xp > 1000 || !Number.isInteger(coins) || coins < 0 || coins > 500) {
        if (feedback) feedback.textContent = "Enter whole-number rewards within the displayed limits.";
        return;
      }
      nextRules[key] = { xp, coins };
    }
    const policy = {
      rules: nextRules,
      parentApprovalRequired: formData.has("parentApprovalRequired"),
      certificatePreviews: formData.has("certificatePreviews"),
    };
    if (currentApiUser()?.role === "admin") {
      try {
        adminGamificationPolicy = await edupilotApi.request("/api/student-rewards/policy", {
          method: "PUT",
          body: JSON.stringify(policy),
        });
      } catch (error) {
        if (feedback) feedback.textContent = `Unable to save tenant reward policy: ${error.message}`;
        return;
      }
    }
    state.gamificationRules = {
      ...state.gamificationRules,
      ...policy.rules,
      parentApprovalRequired: policy.parentApprovalRequired,
      certificatePreviews: policy.certificatePreviews,
    };
    writeLearningDemoState(state);
    render();
    showDemoToast(currentApiUser()?.role === "admin"
      ? "Tenant reward policy saved for future sample rewards."
      : "Demo reward policy saved to this browser session.");
    return;
  }
  if (form.dataset.form === "adaptive-preferences") {
    const values = new FormData(form);
    const weeklyMinutes = Number(values.get("weeklyMinutes"));
    const subject = String(values.get("focusSubject") ?? "");
    const pace = String(values.get("pace") ?? "");
    const interest = String(values.get("interest") ?? "").trim();
    const feedback = form.querySelector(".mock-feedback");
    if (!["Mathematics", "General Science", "English", "Computer Science"].includes(subject)
      || !["Step by step", "Balanced", "Challenge me"].includes(pace)
      || !interest || interest.length > 60 || !Number.isInteger(weeklyMinutes) || weeklyMinutes < 30 || weeklyMinutes > 1200) {
      if (feedback) feedback.textContent = "Check the focus, pace, interest, and weekly goal fields.";
      return;
    }
    const state = readLearningDemoState();
    state.learningPreferences = { focusSubject: subject, pace, interest, weeklyMinutes };
    writeLearningDemoState(state);
    render();
    showDemoToast("Learner preferences saved to your account.");
    return;
  }
  if (form.dataset.form === "learning-evidence") {
    const values = new FormData(form);
    const score = Number(values.get("score"));
    const previousScore = Number(values.get("previousScore"));
    const attempts = Number(values.get("attempts"));
    const incorrect = Number(values.get("incorrect"));
    const timeMinutes = Number(values.get("timeMinutes"));
    const topic = String(values.get("topic") ?? "").trim();
    const subject = String(values.get("subject") ?? "");
    const feedback = form.querySelector(".mock-feedback");
    if (!topic || topic.length > 80 || !["Mathematics", "General Science", "English", "Computer Science"].includes(subject)
      || !Number.isInteger(score) || score < 0 || score > 100
      || !Number.isInteger(previousScore) || previousScore < 0 || previousScore > 100
      || !Number.isInteger(attempts) || attempts < 1 || attempts > 20
      || !Number.isInteger(incorrect) || incorrect < 0 || incorrect > 20
      || !Number.isInteger(timeMinutes) || timeMinutes < 1 || timeMinutes > 240) {
      if (feedback) feedback.textContent = "Check the topic and numeric values; use the displayed ranges.";
      return;
    }
    const state = readLearningDemoState();
    state.learningEvidence.push({
      id: `evidence-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      subject,
      topic,
      score,
      previousScore,
      attempts,
      incorrect,
      timeMinutes,
      prerequisites: String(values.get("prerequisites") ?? "").trim().slice(0, 100),
      interest: String(values.get("interest") ?? "").trim().slice(0, 60),
    });
    try {
      await edupilotApi.request("/api/evidence", {
        method: "POST",
        body: JSON.stringify({
          subject,
          topic,
          score,
          previousScore,
          attempts,
          incorrect,
          timeMinutes,
          prerequisites: String(values.get("prerequisites") ?? "").trim().slice(0, 100),
          interest: String(values.get("interest") ?? "").trim().slice(0, 60),
        }),
      });
    } catch (error) {
      if (feedback) feedback.textContent = `Saved in session, but PostgreSQL evidence failed: ${error.message}`;
    }
    writeLearningDemoState(state);
    render();
    showDemoToast("Fictional learning evidence saved to your account.");
    return;
  }
  if (form.dataset.form === "experience-preferences") {
    const values = new FormData(form);
    const language = String(values.get("language") ?? "");
    const learningMode = String(values.get("learningMode") ?? "");
    const feedback = form.querySelector(".mock-feedback");
    if (!["English", "Urdu", "Arabic", "Other"].includes(language)
      || !["Online", "Download for offline · preview", "Text-first", "Project-based"].includes(learningMode)) {
      if (feedback) feedback.textContent = "Choose one of the sample language and learning mode options.";
      return;
    }
    try {
      await saveLearningExperienceRecord(
        "preferences",
        "Learning experience preferences updated",
        { language, learningMode },
        form.dataset.recordId,
      );
      showDemoToast("Preferences saved to your account. Lesson text is unchanged.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "offline-pack") {
    const pack = String(new FormData(form).get("pack") ?? "");
    const allowed = ["Mathematics · linear equations", "Reading · short stories", "Science · observation journal"];
    if (!allowed.includes(pack)) return;
    const feedback = form.querySelector(".mock-feedback");
    try {
      await saveLearningExperienceRecord("offline-pack", "Text-only sample learning pack prepared", {
        title: pack,
        size: pack.startsWith("Mathematics") ? 4 : 3,
        status: "Ready · download available",
      });
      showDemoToast("Sample pack record saved. Download the text-only activity file from the list.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "flashcard") {
    const values = new FormData(form);
    const front = String(values.get("front") ?? "").trim();
    const back = String(values.get("back") ?? "").trim();
    const feedback = form.querySelector(".mock-feedback");
    if (!front || front.length > 100 || !back || back.length > 300) {
      if (feedback) feedback.textContent = "Enter a prompt up to 100 characters and an answer up to 300 characters.";
      return;
    }
    try {
      await saveLearningExperienceRecord("flashcard", "Flashcard added to your account deck", { front, back });
      showDemoToast("Flashcard saved to your account.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "discussion-post") {
    const values = new FormData(form);
    const topic = String(values.get("topic") ?? "");
    const message = String(values.get("message") ?? "").trim();
    const feedback = form.querySelector(".mock-feedback");
    if (!["Study tips", "Project reflection", "Question for a teacher"].includes(topic)
      || !message || message.length > 300) {
      if (feedback) feedback.textContent = "Choose a topic and enter a post of up to 300 characters.";
      return;
    }
    try {
      await saveLearningExperienceRecord("discussion-post", "Tenant discussion post", {
        topic, message, flagged: false,
      }, "", submitter?.value === "draft" ? "draft" : "submit");
      showDemoToast(submitter?.value === "draft" ? "Private discussion draft saved." : "Discussion post published to signed-in members of this tenant.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "virtual-lab") {
    const values = new FormData(form);
    const trialA = Number(values.get("trialA"));
    const trialB = Number(values.get("trialB"));
    const observation = String(values.get("observation") ?? "").trim().slice(0, 150);
    const feedback = form.querySelector(".mock-feedback");
    if (!Number.isInteger(trialA) || trialA < 0 || trialA > 10000
      || !Number.isInteger(trialB) || trialB < 0 || trialB > 10000) {
      if (feedback) feedback.textContent = "Enter whole-number distances between 0 and 10,000 cm.";
      return;
    }
    const summary = `Mean distance ${((trialA + trialB) / 2).toFixed(1)} cm; difference ${Math.abs(trialA - trialB)} cm${observation ? `; note: ${observation}` : ""}`;
    try {
      await saveLearningExperienceRecord("virtual-lab", "Paper-airplane distance comparison", {
        title: "Paper-airplane distance comparison", summary, trialA, trialB, observation,
      });
      showDemoToast("Arithmetic comparison saved to your account. It is not a scientific measurement.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "learning-experience-update") {
    const values = new FormData(form);
    const kind = form.dataset.kind;
    const feedback = form.querySelector(".mock-feedback");
    const recordId = form.dataset.recordId;
    const intent = submitter?.value === "draft" ? "draft" : "submit";
    let data;
    let summary;
    if (kind === "preferences") {
      data = { language: String(values.get("language") || ""), learningMode: String(values.get("learningMode") || "") };
      summary = "Learning experience preferences updated";
    } else if (kind === "offline-pack") {
      data = { title: String(values.get("title") || ""), size: 3, status: "Ready · download available" };
      summary = "Text-only sample learning pack prepared";
    } else if (kind === "flashcard") {
      data = { front: String(values.get("front") || "").trim(), back: String(values.get("back") || "").trim() };
      summary = "Flashcard updated in your account deck";
    } else if (kind === "discussion-post") {
      data = { topic: String(values.get("topic") || ""), message: String(values.get("message") || "").trim() };
      summary = "Tenant discussion post updated";
    } else if (kind === "virtual-lab") {
      data = {
        trialA: Number(values.get("trialA")),
        trialB: Number(values.get("trialB")),
        observation: String(values.get("observation") || "").trim(),
      };
      summary = "Paper-airplane distance comparison";
    } else {
      if (feedback) feedback.textContent = "This learning-experience record type cannot be edited.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving changes…";
    try {
      await saveLearningExperienceRecord(kind, summary, data, recordId, intent);
      showDemoToast(kind === "discussion-post" && intent === "draft"
        ? "Private discussion draft saved."
        : kind === "discussion-post" ? "Discussion post submitted for review."
          : "Learning-experience record updated.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "discussion-review") {
    const values = new FormData(form);
    const decision = submitter?.value;
    const note = String(values.get("note") || "").trim();
    const feedback = form.querySelector(".mock-feedback");
    if (!["finalize", "request_changes", "remove"].includes(decision)
        || (decision === "request_changes" && !note)) {
      if (feedback) feedback.textContent = "Add a note when requesting changes.";
      return;
    }
    if (submitter) submitter.disabled = true;
    if (feedback) feedback.textContent = "Saving moderator decision…";
    try {
      await edupilotApi.request(`/api/operations/records/${encodeURIComponent(form.dataset.recordId)}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      });
      showDemoToast("Discussion post review saved.");
      await renderLearningExperienceService();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (submitter) submitter.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "ai-assistant-preview") {
    const values = new FormData(form);
    const subject = String(values.get("subject") ?? "");
    const helpStyle = String(values.get("helpStyle") ?? "");
    const question = String(values.get("question") ?? "").trim();
    const source = String(values.get("source") ?? "");
    const allowedSubjects = ["Mathematics", "General Science", "English", "Computer Science"];
    const allowedStyles = ["Explain a concept", "Give a hint", "Create practice questions", "Explain an incorrect answer"];
    const allowedSources = ["Grade 9 mathematics · sample lesson", "Approved library excerpt · demo", "No source selected"];
    const feedback = form.querySelector(".mock-feedback");
    if (!allowedSubjects.includes(subject) || !allowedStyles.includes(helpStyle) || !allowedSources.includes(source) || !question || question.length > 300) {
      if (feedback) feedback.textContent = "Choose sample options and enter a fictional question up to 300 characters.";
      return;
    }
    const topic = question.replace(/[<>]/g, "").slice(0, 120);
    const responses = {
      "Explain a concept": `Start with one familiar example of ${topic}, name the key idea, and check each step against the selected lesson.`,
      "Give a hint": `For ${topic}, identify what is known first. What is one small step you can try before looking at a worked example?`,
      "Create practice questions": `Teacher-review draft for ${topic}: (1) Explain the idea in your own words. (2) Give a new example. (3) Describe one step that could be checked. These are templates, not curriculum-validated questions.`,
      "Explain an incorrect answer": `For ${topic}, compare the first step with the source, then check whether the same operation or reasoning was applied consistently. Ask a teacher if the source does not explain the error.`,
    };
    const state = readLearningDemoState();
    state.aiAssistantPreviews.unshift({
      subject,
      helpStyle,
      question,
      source,
      response: `${responses[helpStyle]}${values.has("safetyReminder") ? " For personal or urgent concerns, ask a trusted adult." : ""}`,
      createdAt: new Date().toLocaleDateString(),
    });
    state.aiAssistantPreviews = state.aiAssistantPreviews.slice(0, 20);
    writeLearningDemoState(state);
    render();
    showDemoToast("Scripted preview saved locally; no AI request was made.");
    return;
  }
  if (form.dataset.form === "home-ops") {
    const formData = new FormData(form);
    const values = homeOperationsFormValues(form);
    const value = (key) => String(formData.get(key) ?? "").trim();
    const state = readHomeOperationsState();
    const learner = homeOperationsProfile(state);
    const flow = form.dataset.homeFlow;
    const feedback = form.querySelector(".mock-feedback");
    const save = (action, summary, message) => {
      homeOperationsAudit(state, action, summary, values);
      writeHomeOperationsState(state);
      if (feedback) feedback.textContent = message;
      render();
      showDemoToast(message);
    };

    if (flow === "switch-profile") {
      if (!state.profiles.some((profile) => profile.id === value("profileId"))) return;
      state.activeProfileId = value("profileId");
      save("Switched active learner", state.activeProfileId, "Active demo learner changed.");
      return;
    }
    if (!learner) {
      if (feedback) feedback.textContent = "Add a demo learner profile before recording homeschool activity.";
      return;
    }

    if (flow === "add-profile") {
      const profile = {
        id: homeOperationsId("learner"),
        name: value("name"),
        ageBand: value("ageBand"),
        grade: value("grade"),
        curriculum: value("curriculum"),
        guardianName: value("guardianName"),
        relationship: value("relationship"),
        emergencyName: value("emergencyName") || "Not provided",
        emergencyPhone: value("emergencyPhone") || "Not provided",
        preferences: value("preferences"),
        document: values.document || "No document added",
        permissions: { tutor: formData.has("tutorAccess"), reports: formData.has("reportsAccess") },
      };
      if (!profile.name || !profile.grade || !profile.guardianName) {
        if (feedback) feedback.textContent = "Provide the learner, grade, and guardian details.";
        return;
      }
      state.profiles.push(profile);
      state.activeProfileId = profile.id;
      save("Added demo learner profile", profile.name, "Fictional learner profile added to your account.");
      return;
    }
    if (flow === "save-academic-plan") {
      const existing = state.academicPlans[learner.id];
      state.academicPlans[learner.id] = {
        ...(existing ?? {}),
        academicYear: value("academicYear"),
        semester: value("semester"),
        curriculum: value("curriculum"),
        grade: value("grade"),
        subjects: value("subjects"),
        weeklyHours: Number(value("weeklyHours")),
        promotionTarget: value("promotionTarget"),
        annualGoal: value("annualGoal"),
        chapter: value("chapter"),
        objectives: existing?.objectives ?? [],
        updatedAt: new Date().toISOString(),
      };
      learner.grade = value("grade");
      learner.curriculum = value("curriculum");
      save("Saved sample academic-year plan", learner.name, "Academic-year plan saved to your account.");
      return;
    }
    if (flow === "add-objective") {
      const plan = state.academicPlans[learner.id] ?? {
        academicYear: "Unplanned",
        semester: "Not set",
        curriculum: learner.curriculum,
        grade: learner.grade,
        weeklyHours: 0,
        subjects: "",
        objectives: [],
      };
      plan.objectives.push({
        id: homeOperationsId("objective"),
        title: value("title"),
        subject: value("subject"),
        targetDate: value("targetDate"),
        period: value("period"),
        status: "Planned",
      });
      state.academicPlans[learner.id] = plan;
      save("Added curriculum objective", value("title"), "Planning objective added to the active learner.");
      return;
    }
    if (flow === "add-material") {
      const material = {
        id: homeOperationsId("material"),
        profileId: learner.id,
        title: value("title"),
        format: value("format"),
        subject: value("subject"),
        grade: value("grade"),
        chapter: value("chapter"),
        source: value("source"),
        file: values.file,
        offline: formData.has("offline"),
        status: "Saved · metadata only",
        previewed: false,
      };
      state.materials.push(material);
      save("Added learning material metadata", material.title, "Material preview saved; no file was uploaded.");
      return;
    }
    if (flow === "create-assignment") {
      const assignment = {
        id: homeOperationsId("assignment"),
        profileId: learner.id,
        title: value("title"),
        type: value("type"),
        subject: value("subject"),
        chapter: value("chapter"),
        dueDate: value("dueDate"),
        maxScore: Number(value("maxScore")),
        gradingMode: value("gradingMode"),
        latePolicy: value("latePolicy"),
        attachment: values.attachment,
        tutorId: state.tutorAssignments.find((item) => item.profileId === learner.id && item.subject === value("subject"))?.tutorId ?? "",
        status: "Planned · demo",
        submission: null,
        createdAt: new Date().toISOString(),
      };
      state.assignments.push(assignment);
      save("Created sample assignment", assignment.title, "Assignment added; no real deadline or grading was created.");
      return;
    }
    if (flow === "submit-assignment") {
      const assignment = state.assignments.find((item) => item.id === value("assignmentId") && item.profileId === learner.id);
      if (!assignment) {
        if (feedback) feedback.textContent = "Select an assignment belonging to the active learner.";
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      const wasLate = Boolean(assignment.dueDate && assignment.dueDate < today);
      assignment.submission = {
        response: value("response"),
        file: values.submissionFile,
        submittedAt: new Date().toISOString(),
        resubmissionRequestedAt: "",
      };
      assignment.status = wasLate ? "Submitted · late demo" : "Submitted · demo";
      homeOperationsAudit(state, "Saved learner assignment submission", assignment.title, values);
      await writeHomeOperationsState(state);
      const learning = readLearningDemoState();
      if (!isServerStudentRewardsEnabled()) {
        awardDemoReward(learning, `assignment-${assignment.id}-submitted`, 20, 5, "assignmentComplete");
        writeLearningDemoState(learning);
      }
      if (feedback) feedback.textContent = "Submission details saved locally; no file was uploaded.";
      render();
      showDemoToast("Submission details saved locally; no file was uploaded.");
      return;
    }
    if (flow === "grade-assignment") {
      const assignment = state.assignments.find((item) => item.id === value("assignmentId") && item.profileId === learner.id);
      const score = Number(value("score"));
      if (!assignment || !assignment.submission) {
        if (feedback) feedback.textContent = "A submitted assignment for the active learner is required before review.";
        return;
      }
      if (!Number.isFinite(score) || score < 0 || score > assignment.maxScore) {
        if (feedback) feedback.textContent = `Enter a sample score from 0 to ${assignment.maxScore}.`;
        return;
      }
      assignment.score = score;
      assignment.feedback = value("feedback");
      assignment.nextStep = value("nextStep");
      assignment.status = assignment.nextStep === "Revise and resubmit" ? "Graded · revision requested" : "Graded · provisional";
      assignment.gradedAt = new Date().toISOString();
      save("Recorded provisional assignment feedback", assignment.title, "Feedback saved; this is not an official grade.");
      return;
    }
    if (flow === "create-exam") {
      const exam = {
        id: homeOperationsId("exam"),
        profileId: learner.id,
        title: value("title"),
        type: value("type"),
        subject: value("subject"),
        chapter: value("chapter"),
        date: value("date"),
        format: value("format"),
        questionCount: Number(value("questionCount")),
        gradingMode: value("gradingMode"),
        resultStatus: "Scheduled · demo",
      };
      state.exams.push(exam);
      save("Scheduled mock examination", exam.title, "Mock examination scheduled locally.");
      return;
    }
    if (flow === "record-exam-result") {
      const exam = state.exams.find((item) => item.id === value("examId") && item.profileId === learner.id);
      const score = Number(value("score"));
      const maxScore = Number(value("maxScore"));
      if (!exam || !Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore < 1 || score < 0 || score > maxScore) {
        if (feedback) feedback.textContent = "Select an exam and enter a valid sample score within the maximum.";
        return;
      }
      const percent = Math.round((score / maxScore) * 100);
      exam.score = score;
      exam.maxScore = maxScore;
      exam.markerNote = value("markerNote");
      exam.gradeLabel = percent >= 90 ? "A · provisional" : percent >= 80 ? "B · provisional" : percent >= 70 ? "C · provisional" : percent >= 60 ? "D · provisional" : "Needs review · provisional";
      exam.resultStatus = "Result recorded · provisional";
      save("Recorded mock exam result", exam.title, "Provisional sample result saved; no official grade was issued.");
      return;
    }
    if (flow === "save-performance-baseline") {
      const previousPercent = Number(value("previousPercent"));
      if (!Number.isInteger(previousPercent) || previousPercent < 0 || previousPercent > 100) {
        if (feedback) feedback.textContent = "Enter a previous-period sample percentage from 0 to 100.";
        return;
      }
      const baseline = state.performanceBaselines.find((item) => item.profileId === learner.id && item.subject === value("subject"));
      if (baseline) {
        baseline.period = value("period");
        baseline.previousPercent = previousPercent;
      } else {
        state.performanceBaselines.push({
          id: homeOperationsId("baseline"),
          profileId: learner.id,
          subject: value("subject"),
          period: value("period"),
          previousPercent,
        });
      }
      save("Saved performance comparison baseline", value("subject"), "Fictional comparison baseline saved; no trend was verified.");
      return;
    }
    if (flow === "add-goal") {
      const goal = {
        id: homeOperationsId("goal"),
        profileId: learner.id,
        title: value("title"),
        target: value("target"),
        reviewDate: value("reviewDate"),
        supportNote: value("supportNote"),
        status: "Active · family demo",
      };
      state.goals.push(goal);
      save("Added family learning goal", goal.title, "Family goal saved in the current session.");
      return;
    }
    if (flow === "send-tutor-message") {
      const message = {
        id: homeOperationsId("message"),
        profileId: learner.id,
        subject: value("subject"),
        note: value("note"),
        status: "Draft · not sent",
        createdAt: new Date().toISOString(),
      };
      state.tutorMessages.push(message);
      save("Saved tutor communication preview", message.subject, "Message preview saved locally; no tutor was contacted.");
      return;
    }
    if (flow === "save-parent-settings") {
      state.parentSettings = {
        notifications: value("notifications"),
        assignmentAlerts: formData.has("assignmentAlerts"),
        attendanceAlerts: formData.has("attendanceAlerts"),
        leaderboardOptIn: formData.has("leaderboardOptIn"),
      };
      const learning = readLearningDemoState();
      learning.leaderboardOptIn = state.parentSettings.leaderboardOptIn;
      writeLearningDemoState(learning);
      save("Saved parent notification preference", state.parentSettings.notifications, "Notification preference saved; nothing was sent.");
      return;
    }
    if (flow === "add-expense") {
      const expense = {
        id: homeOperationsId("expense"),
        profileId: learner.id,
        title: value("title"),
        category: value("category"),
        amount: value("amount") || "Not specified",
        date: value("date"),
      };
      state.expenses.push(expense);
      save("Added family expense note", expense.title, "Expense note saved as a planning preview; no payment was made.");
      return;
    }
    if (flow === "request-family-reward") {
      const request = {
        id: homeOperationsId("reward"),
        profileId: learner.id,
        title: value("title"),
        milestone: value("milestone"),
        rewardType: value("rewardType"),
        cost: Number(value("cost")),
        status: "Awaiting parent approval",
        createdAt: new Date().toISOString(),
      };
      state.rewardRequests.push(request);
      save("Requested family reward", request.title, "Reward request saved for demo parent approval.");
      return;
    }
    if (flow === "add-resource") {
      const resource = {
        id: homeOperationsId("resource"),
        title: value("title"),
        format: value("format"),
        subject: value("subject"),
        grade: value("grade"),
        access: values.file || "Preview only · no file attached",
        source: value("source"),
        bookmarked: false,
      };
      state.resources.push(resource);
      save("Added library resource metadata", resource.title, "Library entry added; no resource file was uploaded.");
      return;
    }
    if (flow === "add-development-activity") {
      const activity = {
        id: homeOperationsId("development"),
        profileId: learner.id,
        area: value("area"),
        title: value("title"),
        minutes: Number(value("minutes")),
        reflection: value("reflection"),
        date: new Date().toLocaleDateString(),
      };
      state.development.push(activity);
      save("Recorded child-development activity", activity.title, "Portfolio activity saved locally; not verified evidence.");
      return;
    }
    if (flow === "add-tutor") {
      const tutor = {
        id: homeOperationsId("tutor"),
        name: value("name"),
        qualifications: value("qualifications"),
        subjects: value("subjects"),
        availability: value("availability"),
        performance: value("performance") || "No verified performance data",
        paymentNote: value("paymentNote") || "No payment configured",
      };
      state.tutors.push(tutor);
      save("Added tutor profile preview", tutor.name, "Fictional tutor profile saved locally.");
      return;
    }
    if (flow === "assign-tutor") {
      const tutor = state.tutors.find((item) => item.id === value("tutorId"));
      const profile = state.profiles.find((item) => item.id === value("profileId"));
      if (!tutor || !profile) {
        if (feedback) feedback.textContent = "Select a valid demo tutor and learner.";
        return;
      }
      state.tutorAssignments.push({
        id: homeOperationsId("allocation"),
        tutorId: tutor.id,
        profileId: profile.id,
        subject: value("subject"),
        schedule: value("schedule"),
        status: "Assigned · demo, not sent",
      });
      save("Saved tutor allocation preview", `${profile.name} · ${value("subject")}`, "Tutor allocation saved locally; no one was notified.");
      return;
    }
    if (flow === "add-tutor-payment") {
      const tutor = state.tutors.find((item) => item.id === value("tutorId"));
      if (!tutor) {
        if (feedback) feedback.textContent = "Select a valid demo tutor.";
        return;
      }
      const payment = {
        id: homeOperationsId("payment-note"),
        tutorId: tutor.id,
        tutorName: tutor.name,
        period: value("period"),
        note: value("note"),
        status: "Planning note · unpaid",
      };
      state.tutorPayments.push(payment);
      save("Saved tutor payment note", tutor.name, "Payment note saved; no invoice or payment was created.");
      return;
    }
    if (flow === "run-ai-preview") {
      const templates = {
        "Quiz question": "Template: try one example, then explain your reasoning. An adult should review any answer.",
        "Adaptive difficulty suggestion": "Template: practise the current topic once more, then adjust difficulty with a teacher or parent.",
        "Learning gap analysis": "Template: compare completed practice with the learning objectives; this prototype has no measured evidence.",
        "Weekly lesson plan": "Template: plan short sessions across the week, with breaks and a parent review.",
        "Parent progress summary": "Template: review the learner's saved demo activity together; no verified progress data is available.",
        "Tutor feedback draft": "Template: note one strength, one next step, and a question for the learner.",
        "Voice input preview": "Template: voice transcription is not connected; no audio was analyzed.",
        "Image input preview": "Template: image analysis is not connected; no image was analyzed.",
      };
      const preview = {
        id: homeOperationsId("ai-preview"),
        profileId: learner.id,
        mode: value("mode"),
        subject: value("subject"),
        topic: value("topic"),
        difficulty: value("difficulty"),
        inputFile: values.inputFile,
        output: templates[value("mode")] ?? "Template preview unavailable.",
        createdAt: new Date().toLocaleString(),
      };
      state.aiPreviews.push(preview);
      save("Ran scripted learning preview", preview.mode, "Fixed template displayed; no AI model was called.");
      return;
    }
    if (flow === "save-admin-settings") {
      state.adminSettings = {
        organization: value("organization"),
        academicYear: value("academicYear"),
        curriculum: value("curriculum"),
        termStructure: value("termStructure"),
        approval: value("approval"),
        retention: value("retention"),
        privacyReviewed: formData.has("privacyReviewed"),
        securityReviewed: formData.has("securityReviewed"),
      };
      save("Updated homeschool admin preview settings", state.adminSettings.organization, "Admin settings saved to your account.");
      return;
    }
    if (flow === "add-role-entry") {
      const roleEntry = {
        id: homeOperationsId("role"),
        name: value("name"),
        role: value("role"),
        scope: value("scope"),
        status: "Preview only · no permissions granted",
      };
      state.roleEntries.push(roleEntry);
      save("Added role access preview", `${roleEntry.name} · ${roleEntry.role}`, "Role label saved; no access was granted.");
      return;
    }
    if (flow === "record-recovery-request") {
      const recoveryFile = formData.get("recoveryFile");
      if (!(recoveryFile instanceof File) || !recoveryFile.name || recoveryFile.size > 2_000_000) {
        if (feedback) feedback.textContent = "Select a JSON backup smaller than 2 MB.";
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => {
        if (feedback) feedback.textContent = "The selected backup could not be read.";
        console.error("Unable to read selected demo backup.", reader.error);
      };
      reader.onload = () => {
        let backup;
        try {
          backup = JSON.parse(String(reader.result ?? ""));
        } catch (error) {
          if (feedback) feedback.textContent = "This is not valid JSON. No demo records were changed.";
          console.warn("Rejected malformed demo backup JSON.", error);
          return;
        }
        const isRecord = (item) => item && typeof item === "object" && !Array.isArray(item);
        const valid = isRecord(backup)
          && backup.format === "edupilot-demo-backup"
          && backup.version === 1
          && isRecord(backup.homeschoolOperations)
          && Array.isArray(backup.homeschoolOperations.profiles)
          && Array.isArray(backup.homeschoolOperations.calendar)
          && Array.isArray(backup.homeschoolOperations.assignments)
          && Array.isArray(backup.homeschoolOperations.exams)
          && isRecord(backup.homeschoolWorkflow)
          && Array.isArray(backup.homeschoolWorkflow.blocks)
          && isRecord(backup.studentLearning)
          && Array.isArray(backup.studentLearning.learningEvidence)
          && Array.isArray(backup.studentLearning.planItems)
          && isRecord(backup.advancedFeatures)
          && Array.isArray(backup.advancedFeatures.assessmentRuns)
          && Array.isArray(backup.advancedFeatures.projects)
          && isRecord(backup.publicSite)
          && isRecord(backup.publicSite.content)
          && Array.isArray(backup.publicSite.inquiries)
          && isRecord(backup.academyActions)
          && Array.isArray(backup.academyWorkflow);
        if (!valid) {
          if (feedback) feedback.textContent = "This backup is not a supported EduPilot demo export. No records were changed.";
          return;
        }
        const restoredValues = {
          edupilotHomeOperations: backup.homeschoolOperations,
          edupilotHomeschool: backup.homeschoolWorkflow,
          edupilotLearningDemo: backup.studentLearning,
          edupilotAdvancedFeatures: backup.advancedFeatures,
          edupilotPublicSite: backup.publicSite,
          edupilotAcademyActions: backup.academyActions,
          edupilotAcademyWorkflow: backup.academyWorkflow,
        };
        const previousValues = Object.fromEntries(Object.keys(restoredValues).map((key) => [key, sessionStorage.getItem(key)]));
        try {
          Object.entries(restoredValues).forEach(([key, value]) => sessionStorage.setItem(key, JSON.stringify(value)));
          Object.entries(restoredValues).forEach(([key, value]) => {
            if (persistentStateKeys.has(key)) writePersistentSessionState(key, JSON.stringify(value));
          });
        } catch (error) {
          try {
            Object.entries(previousValues).forEach(([key, value]) => {
              if (value === null) sessionStorage.removeItem(key);
              else sessionStorage.setItem(key, value);
            });
          } catch (rollbackError) {
            console.error("Unable to roll back a failed demo backup restore.", rollbackError);
          }
          if (feedback) feedback.textContent = "The backup could not be restored because browser storage rejected the data.";
          console.error("Unable to restore demo backup to account state.", error);
          return;
        }
        const restored = readHomeOperationsState();
        const recovery = {
          id: homeOperationsId("recovery"),
          filename: recoveryFile.name,
          size: recoveryFile.size,
          note: value("recoveryNote"),
          date: new Date().toLocaleString(),
          status: "Restored · local demo",
        };
        restored.recoveryEvents.unshift(recovery);
        homeOperationsAudit(restored, "Restored demo backup", recovery.filename);
        writeHomeOperationsState(restored);
        writeHomeschoolState(readHomeschoolState());
        writeLearningDemoState(readLearningDemoState());
        writeAdvancedFeatureState(readAdvancedFeatureState());
        writePublicSiteState(readPublicSiteState());
        if (feedback) feedback.textContent = "Validated backup restored to this account. Demo records remain illustrative.";
        render();
        showDemoToast("Supported account backup restored.");
      };
      reader.readAsText(recoveryFile);
      return;
    }
    if (feedback) feedback.textContent = "This demo workflow is not available.";
    return;
  }
  if (form.dataset.form === "home-workflow") {
    const state = readHomeschoolState();
    const formData = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    if (form.dataset.homeFlow === "onboarding") {
      state.childProfile = Object.fromEntries(formData.entries());
      state.guardianVerified = true;
      state.enrollmentStatus = "Parent verified";
      if (feedback) feedback.textContent = "Demo profile saved to your account.";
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
      if (feedback) feedback.textContent = "Activity added to the account-saved demo portfolio.";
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
        : "Pathway notes saved to your account; confirm requirements with the provider.";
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
      state.checkout = { plan, email: String(values.email ?? ""), status: "Awaiting payment · not charged", createdAt: new Date().toLocaleDateString() };
      try {
        await edupilotApi.request("/api/checkout", {
          method: "POST",
          body: JSON.stringify({ plan, amountPaisa: plan.includes("Live") ? 1000000 : 500000 }),
        });
        state.checkout.status = "Local invoice created · manual payment";
      } catch (error) {
        if (feedback) feedback.textContent = `Local session saved, but PostgreSQL invoice failed: ${error.message}`;
      }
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
    if (feedback) feedback.textContent = "Saved to your account. No tutor was contacted.";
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
    if (state.practiceIndex === practiceQuestions.length) {
      const correct = state.practiceAnswers.filter((answer) => answer.correct).length;
      if (!isServerStudentRewardsEnabled()) {
        awardDemoReward(state, "practice-set-complete", 15, 5, "practiceSet");
        if (correct >= 2) awardDemoReward(state, "practice-set-passed", 25, 7, "quizPassed");
        if (correct / practiceQuestions.length > 0.9) awardDemoReward(state, "practice-set-above-90", 40, 10, "scoreAbove90");
      }
    }
    writeLearningDemoState(state);
    render();
    return;
  }
  if (form.dataset.form === "study-plan") {
    const state = readLearningDemoState();
    const values = new FormData(form);
    state.planItems.push({
      id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
    const values = new FormData(form);
    const email = String(values.get("email") || "").trim();
    const token = String(values.get("token") || "").trim();
    const password = String(values.get("password") || "");
    try {
      if (token) {
        const data = await edupilotApi.request("/api/auth/reset", {
          method: "POST",
          body: JSON.stringify({ token, password }),
        });
        form.querySelector(".form-feedback").textContent = data.message;
        form.reset();
        form.querySelector(".reset-token-field").hidden = true;
        form.querySelector('button[type="submit"]').textContent = "Send reset instructions";
      } else {
        const data = await edupilotApi.request("/api/auth/forgot", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        const tokenField = form.querySelector(".reset-token-field");
        tokenField.hidden = false;
        form.querySelector('input[name="token"]').value = data.localResetToken || "";
        form.querySelector('button[type="submit"]').textContent = "Change password";
        form.querySelector(".form-feedback").textContent = data.localResetToken
          ? `Local reset token: ${data.localResetToken}. Enter a new password to finish.`
          : data.message;
      }
    } catch (error) {
      form.querySelector(".form-feedback").textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "chat") {
    const composer = form.querySelector("textarea");
    const prompt = composer.value.trim();
    if (!prompt) return;
    try {
      const data = await edupilotApi.request("/api/tutor/messages", {
        method: "POST",
        body: JSON.stringify({ message: prompt }),
      });
      const state = readLearningDemoState();
      state.tutorMessages.push({ prompt, response: data.response.message });
      writeLearningDemoState(state);
      render();
    } catch (error) {
      const feedback = form.querySelector(".inline-feedback");
      if (feedback) feedback.textContent = error.message;
      else showDemoToast(error.message);
    }
    return;
  }
  if (form.dataset.form === "enable-mfa") {
    const code = String(new FormData(form).get("mfaCode") || "").trim();
    const feedback = form.querySelector(".mock-feedback");
    try {
      const data = await edupilotApi.request("/api/auth/mfa/enable", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      sessionStorage.removeItem("edupilotMfaSetup");
      if (feedback) feedback.textContent = data.message;
      showDemoToast(data.message);
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "local-notification") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    try {
      const data = await edupilotApi.request("/api/notifications/send", {
        method: "POST",
        body: JSON.stringify({
          channel: String(values.get("channel") || "inapp"),
          title: String(values.get("title") || "").trim(),
          body: String(values.get("body") || "").trim(),
        }),
      });
      if (feedback) feedback.textContent = `${data.delivery.status}: ${data.notification.title}`;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "local-upload") {
    const values = new FormData(form);
    const file = values.get("file");
    const feedback = form.querySelector(".mock-feedback");
    if (!(file instanceof File) || !file.name) {
      if (feedback) feedback.textContent = "Choose a file.";
      return;
    }
    try {
      const data = await edupilotApi.request("/api/upload", {
        method: "POST",
        body: (() => {
          const formData = new FormData();
          formData.append("file", file);
          return formData;
        })(),
      });
      if (feedback) feedback.textContent = `Uploaded locally: ${data.upload.original_name}`;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "mock-screen") {
    const route = window.location.hash.slice(1);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const values = {};
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving to PostgreSQL…";
    try {
      for (const [key, value] of new FormData(form).entries()) {
        if (typeof File !== "undefined" && value instanceof File) {
          if (!value.name) continue;
          const uploadForm = new FormData();
          uploadForm.append("file", value);
          const uploaded = await edupilotApi.request("/api/upload", { method: "POST", body: uploadForm });
          values[key] = {
            uploadId: uploaded.upload.id,
            fileName: uploaded.upload.original_name,
            sizeBytes: uploaded.upload.size_bytes,
            scanStatus: uploaded.upload.scan_status,
          };
        } else if (String(value).trim()) {
          values[key] = String(value).trim().slice(0, 2000);
        }
      }
      const summary = Object.values(values)
        .filter((value) => typeof value === "string")
        .slice(0, 2)
        .join(" · ")
        .slice(0, 500) || `${specScreenByRoute[route]?.title || route} record`;
      await edupilotApi.request("/api/operations/records", {
        method: "POST",
        body: JSON.stringify({ route, summary, payload: values }),
      });
      if (feedback) feedback.textContent = "Record saved to PostgreSQL with account or tenant-staff visibility.";
      showDemoToast("Operations record saved.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "admin-signup") {
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".form-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Submitting documents for malware scanning…";
    try {
      const application = await edupilotApi.request("/api/auth/admin-applications", {
        method: "POST",
        body: new FormData(form),
      });
      renderAdminApplicationVerificationStep(form, application);
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "signup") {
    const role = String(form.elements.role.value || "");
    const values = new FormData(form);
    try {
      if (["teacher", "tutor"].includes(role)) {
        const application = await edupilotApi.request("/api/auth/educator-applications", {
          method: "POST",
          body: JSON.stringify({
            name: String(values.get("name") || "").trim(),
            email: String(values.get("email") || "").trim(),
            password: String(values.get("password") || ""),
            role,
            dualEducator: values.has("dualEducator"),
            termsAccepted: values.has("termsAccepted"),
          }),
        });
        form.dataset.educatorRole = role;
        renderEducatorVerificationStep(form, application.applicationId, application);
        return;
      }
      if (role === "parent") {
        const application = await edupilotApi.request("/api/auth/account-applications", {
          method: "POST",
          body: JSON.stringify({
            name: String(values.get("name") || "").trim(),
            email: String(values.get("email") || "").trim(),
            password: String(values.get("password") || ""),
            role,
            termsAccepted: values.has("termsAccepted"),
          }),
        });
        renderFamilyAccountEmailVerificationStep(form, application);
        return;
      }
      const data = await edupilotApi.request("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          name: String(values.get("name") || "").trim(),
          email: String(values.get("email") || "").trim(),
          password: String(values.get("password") || ""),
          role,
          termsAccepted: values.has("termsAccepted"),
        }),
      });
      await refreshAccountProfile(data.user);
      await hydratePersistentState();
      const workspace = "Parent portal";
      sessionStorage.setItem("edupilotRole", role);
      sessionStorage.setItem("edupilotWorkspace", workspace);
      lastWorkspaceArea = workspace;
      window.location.hash = "family-setup";
    } catch (error) {
      const feedback = form.querySelector(".form-feedback");
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "login") {
    const portal = form.dataset.role;
    const loginData = new FormData(form);
    const accountValue = String(loginData.get("account") ?? "").trim().toLowerCase();
    const passwordValue = String(loginData.get("password") ?? "");
    const mfaCode = String(loginData.get("mfaCode") ?? "").trim();
    const feedback = form.querySelector(".form-feedback");
    try {
      const data = await edupilotApi.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ account: accountValue, email: accountValue, password: passwordValue, mfaCode, requestedRole: portal }),
      });
      const account = await refreshAccountProfile(data.user);
      if (isRestrictedEducator(account) || isRestrictedFamilyAccount(account)) {
        sessionStorage.setItem("edupilotRole", account.role);
        sessionStorage.setItem("edupilotWorkspace", workspaceForRole(account.role));
        lastWorkspaceArea = workspaceForRole(account.role);
        window.location.hash = isRestrictedFamilyAccount(account)
          ? "family-onboarding"
          : account.educator_approval_status === "pending_review"
            || account.educator_approval_status === "rejected"
            ? "educator-pending" : "educator-profile";
        render();
        return;
      }
      await hydratePersistentState();
      const roleRoute = {
        student: ["Student learning", "dashboard"],
        parent: ["Parent portal", "parent-dashboard"],
        teacher: ["Tutor portal", "tutor-dashboard"],
        tutor: ["Tutor portal", "tutor-dashboard"],
        admin: ["Academy operations", "academy-overview"],
        content: ["Content operations", "curriculum-catalog"],
        finance: ["Finance operations", "finance-reconciliation"],
        system: ["System operations", "audit-integrations"],
      };
      const [workspace, route] = roleRoute[data.user.role] || roleRoute.student;
      sessionStorage.setItem("edupilotRole", data.user.role);
      sessionStorage.setItem("edupilotWorkspace", workspace);
      lastWorkspaceArea = workspace;
      window.location.hash = route;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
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
  if (event.target.matches('form[data-form="public-content-editor"] select[name="page"]')) {
    const form = event.target.form;
    const route = event.target.value;
    const page = publicPageData[route];
    if (!form || !page) return;
    publicSiteAdminState.editorRoute = route;
    const saved = publicSiteAdminState.pages[route] ?? {};
    form.elements.title.value = saved.title ?? page.title;
    form.elements.intro.value = saved.intro ?? page.intro;
    const cards = Array.isArray(saved.cards) ? saved.cards : page.cards;
    form.elements.cards.value = cards.map(([title, detail, note = "Explore the demo"]) => `${title} | ${detail} | ${note}`).join("\n");
    return;
  }
  if (event.target.matches("[data-leaderboard-filter]")) {
    const state = readLearningDemoState();
    const key = event.target.dataset.leaderboardFilter;
    if (key === "category" && ["global", "community", "grade", "subject", "most-improved", "consistency", "quiz-score", "personal-best", "team-challenges"].includes(event.target.value)) {
      state.leaderboardView.category = event.target.value;
    } else if (key === "subject" && ["Mathematics", "General Science", "English", "Computer Science"].includes(event.target.value)) {
      state.leaderboardView.subject = event.target.value;
    }
    writeLearningDemoState(state);
    render();
    return;
  }
  if (event.target.matches("[data-course-filters] select")) applyCourseCatalogFilters();
  if (event.target.matches('form[data-form="mock-screen"] select')) applySpecRecordFilters(event.target.form);
  if (event.target.matches('.mock-field input[type="file"]')) {
    const label = event.target.closest(".mock-field");
    const hint = label?.querySelector(".field-hint");
    if (hint) hint.textContent = event.target.files?.[0]?.name ?? "No file selected. Files are not uploaded.";
  }
});

let activeLiveStroke = null;
document.addEventListener("input", (event) => {
  const editor = event.target.closest("[data-live-resource]");
  if (!editor) return;
  const kind = editor.dataset.liveResource;
  const scope = editor.dataset.liveScope;
  const content = { text: editor.value };
  if (kind === "document") updateLiveDocumentPreview();
  scheduleLiveResourceSave(kind, scope, content);
});

document.addEventListener("pointerdown", (event) => {
  const canvas = event.target.closest("[data-live-canvas]");
  if (!canvas || !joinedLiveClassId) return;
  event.preventDefault();
  const kind = canvas.dataset.liveCanvas;
  const context = canvas.getContext("2d");
  if (!context) return;
  const bounds = canvas.getBoundingClientRect();
  const point = [
    Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
    Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)),
  ];
  activeLiveStroke = {
    canvas,
    kind,
    pointerId: event.pointerId,
    stroke: {
      color: document.querySelector(`[data-live-color="${kind}"]`)?.value || "#1f5f9f",
      width: 4,
      points: [point],
    },
  };
  canvas.setPointerCapture(event.pointerId);
  context.fillStyle = activeLiveStroke.stroke.color;
  context.beginPath();
  context.arc(point[0], point[1], 2, 0, Math.PI * 2);
  context.fill();
});

document.addEventListener("pointermove", (event) => {
  if (!activeLiveStroke || activeLiveStroke.pointerId !== event.pointerId) return;
  const { canvas, stroke } = activeLiveStroke;
  const bounds = canvas.getBoundingClientRect();
  const point = [
    Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
    Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)),
  ];
  const previous = stroke.points[stroke.points.length - 1];
  stroke.points.push(point);
  const context = canvas.getContext("2d");
  if (context) {
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(previous[0], previous[1]);
    context.lineTo(point[0], point[1]);
    context.stroke();
  }
});

document.addEventListener("pointerup", (event) => {
  if (!activeLiveStroke || activeLiveStroke.pointerId !== event.pointerId) return;
  const { kind, stroke } = activeLiveStroke;
  activeLiveStroke = null;
  const current = liveClassResources[kind];
  const strokes = Array.isArray(current?.strokes) ? current.strokes.slice(-999) : [];
  strokes.push(stroke);
  const content = { strokes };
  liveClassResources[kind] = content;
  if (kind === "whiteboard") {
    if (realtimeSocket?.readyState === WebSocket.OPEN) {
      realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: joinedLiveClassId, kind, payload: { stroke } }));
    }
    return;
  }
  scheduleLiveResourceSave(kind, "private", content);
});

window.addEventListener("hashchange", () => {
  const route = window.location.hash.slice(1);
  if (joinedLiveClassId && route !== "classroom") void leaveLiveClassRoom();
  if (route === "recordings" && activeLiveClassId) {
    void Promise.all([refreshLiveAttendance(), refreshLiveRecordings()]).then(() => {
      if (window.location.hash.slice(1) === "recordings") render();
    }).catch((error) => {
      console.error("Unable to load class records.", error);
      showDemoToast(`Class records could not load: ${error.message}`);
    });
  }
  if (route === "classroom" && activeLiveClassId) {
    const loadResources = currentApiUser()?.role === "parent"
      ? loadParentLiveResources(activeLiveClassId)
      : liveResourcesLoadedForClass !== activeLiveClassId
        ? loadLiveClassResources(activeLiveClassId)
        : Promise.resolve();
    void loadResources.then(() => {
      if (route === "classroom" && currentApiUser()?.role === "parent") {
        render();
        updateLiveDocumentPreview();
        drawSavedLiveStrokes("whiteboard");
      }
    }).catch((error) => {
      console.error("Unable to load classroom resources.", error);
      showDemoToast(`Classroom resources could not load: ${error.message}`);
    });
  }
  render();
});
void initializeApp();
