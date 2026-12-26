import { icon, escapeHtml, classText, localCodeNote } from "./client/utils.js";
import {
  epAvatar, epBadge, epIconBadge, epMetaChips, epNotice, epEmptyState, epLoadingState, epPage, epRecord, epStat,
} from "./client/components/ui-kit.js";
import { publicPageLinks } from "./client/components/site-shell.js";
import { renderPortalTopbar } from "./client/components/portal-header.js";
import {
  renderAuth, loadAdminOnboardingMode, renderFamilyAccountEmailVerifiedStep,
  renderAdminApplicationVerificationStep, renderSuperAdminBootstrapVerificationStep,
} from "./client/pages/auth.js";
import { currentApiUser, currentApiUserId } from "./client/session.js";
import { renderMyProfilePage, myProfileRoles, ownPhotoUrl } from "./client/pages/my-profile.js";
import {
  renderPublicHome, renderPublicPage, loadPublicPageContent, loadPublicCatalogPage,
  loadPublicHomeCatalog, readPublicSiteState, editablePublicPageRoutes, publicPageContentCache,
  markPublicPageContentFresh, publicPageData, formatPublicPlanPrice, formatInvoiceStatus,
  invoiceStatusClass,
} from "./client/pages/public.js";
import {
  readLearningDemoState, writeLearningDemoState, awardDemoReward, getStudentChallenges,
  renderSignedInStudentLeaderboard, renderLearningExperienceService, saveLearningExperienceRecord,
  renderAssessmentIntelligenceService,
  renderLearningSystemsHub,
  renderLearningPage, learningServiceRoutes, renderLearningService, handleLearningServiceClick,
  handleLearningServiceForm, aiServiceRoutes, renderAIServicePage, handleAiServiceForm,
  renderPrivateStudentProfile, advancedRecommendationTypes, learningServiceError,
} from "./client/pages/student.js";
import { aiChatRoutes, renderAiChatPage, handleAiChatRealtime } from "./client/pages/ai-chat.js";
import { growthFilters, growthQuery, renderApplicantGrowth } from "./client/pages/admin-growth.js";
import { renderApplicantProfile } from "./client/pages/applicant-profile.js";
import { peopleRoutes, peopleQuery, setPeopleFilters, renderPeoplePage } from "./client/pages/admin-people.js";
import { teacherProfileRoutes, renderTeacherProfilePage, shouldOfferCvImport } from "./client/pages/teacher-profile.js";
import { findTeacherRoutes, renderFindTeachersPage, handleFindTeachersRealtime } from "./client/pages/find-teachers.js";
import { teacherRequestRoutes, renderTeacherRequestsPage, handleTeacherRequestsRealtime } from "./client/pages/teacher-requests.js";
import { messagesRoutes, renderMessagesPage, handleMessagesRealtime, checkIncomingCall } from "./client/pages/messages.js";
import { curriculumRoutes, renderCurriculumPage, handleCurriculumRealtime } from "./client/pages/curriculum.js";
import { mySubjectsRoutes, renderMySubjectsPage } from "./client/pages/my-subjects.js";
import { learningRoutes, renderLearningPage as renderCurriculumLearningPage, handleLearningRealtime } from "./client/pages/learning.js";
import { lessonPlanRoutes, renderLessonPlansPage, handleLessonPlansRealtime } from "./client/pages/lesson-plans.js";
import { curriculumContentRoutes, renderCurriculumContentPage, handleCurriculumContentRealtime } from "./client/pages/curriculum-content.js";
import { curriculumInsightRoutes, renderCurriculumInsightsPage } from "./client/pages/curriculum-insights.js";
import { materialRoutes, renderMaterialsPage, handleMaterialsRealtime } from "./client/pages/materials.js";
import { teachRoutes, legacyTeachRoutes, renderTeachPage, handleTeachRealtime } from "./client/pages/teach.js";
import { studentPermissions } from "./client/components/teach-common.js";
import { attendanceRoutes, renderAttendancePage, handleAttendanceRealtime } from "./client/pages/attendance.js";
import { enhancePublicPage } from "./client/components/public-motion.js";

// Hidden from a child whose parent turned the AI tutor off.
const studentAiRoutes = new Set(["tutor", "ai-assistant-lab", "tutor-agent-hub", "ai-learning-center"]);
import { loadCurriculumOptions, curriculumPicker, pickerStateFrom, readCurriculumChoice, moveToNextClass } from "./client/components/curriculum-picker.js";
import { learnerImportStrip } from "./client/components/learner-import.js";
import { registerDownload, downloadButton, block } from "./client/components/document-download.js";
import {
  readHomeschoolState, writeHomeschoolState, readHomeOperationsState, writeHomeOperationsState,
  homeOperationsId, homeOperationsAudit, homeOperationsFormValues,
  renderFamilyInsightsService,
  renderParentDashboardPage, renderParentPortalPage, summarizeCourseEnrollmentRequests,
  parentBillingState, familyPlannerState, loadParentBillingData, loadFamilyPlannerPage,
  handleFamilyPlannerForm, handleFamilyPlannerAction, renderHomeSchoolPage,
  familyRecordDetailsFromForm, familyRecordTitleFromForm, renderFamilyCollaborationPage,
  familyCollaborationRoutes, renderHomeOperationsPage, renderFamilyStudyPlanService,
} from "./client/pages/family.js";
import {
  academyOperationalRoutes, renderAcademyOperationsPage, handleAcademyOperationsForm,
  handleEducatorGuardianMessage,
} from "./client/pages/educator.js";

localStorage.removeItem("edupilotApiToken");
sessionStorage.removeItem("edupilotMfaSetup");
const persistentStateKeys = new Set([
  "edupilotHomeschool",
  "edupilotHomeOperations",
  "edupilotAcademyActions",
  "edupilotAcademyWorkflow",
  "edupilotLiveLearning",
  "edupilotAdvancedFeatures",
  "edupilotLearningDemo",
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
      const error = new Error(data.error || "Something went wrong. Please try again.");
      error.status = response.status;
      error.code = data.code;
      error.planCode = data.planCode;
      error.body = data;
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
window.edupilotApi = edupilotApi;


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

let liveClassesCache = [];
let liveClassLoadError = "";
let liveEducatorRosterCache = [];
let liveConnectionRequestsCache = [];
let liveEducatorsCache = [];
let liveFamilyLearnersCache = [];
let liveBatchesCache = [];
let liveUserConnectionsCache = [];
let activeLiveClassId = sessionStorage.getItem("edupilotActiveLiveClassId") || "";
let joinedLiveClassId = "";
let liveJoinConfirmed = false;
let liveAttendanceCache = [];
let liveKitRoom = null;
let liveClassDetailCache = null;
let liveResourcesLoadedForClass = "";
let liveHeartbeatTimer = null;
let liveRecordingsCache = [];
let liveRecorder = null;
let liveRecordingChunks = [];
let liveRecordingCanvasTimer = null;
let liveRecordingAudioContext = null;
let liveRecordingRequestId = "";
let liveAdmissionResolver = null;
let liveAdmissionTimeout = null;
let liveRaisedHands = new Map();
let liveRoomReactions = [];
let liveWhiteboardPage = 1;
let liveDevicePreviewStream = null;
let liveClassResources = { notes: "", document: "", paint: { strokes: [] }, whiteboard: { strokes: [] } };
let liveResourceSaveTimers = new Map();
let liveClassParticipants = new Map();

let realtimeSocket = null;
let realtimeSocketAuthenticated = false;
let realtimeReconnectTimer = null;
let realtimeNeedsRefresh = false;
let schoolworkReportRows = [];
let homeSchoolAdminState = {
  activeTab: "calendar",
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  learners: [],
  events: [],
  audit: [],
  google: null,
  editingEventId: null,
};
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
        if (message.type === "ai-conversations-updated") {
          void handleAiChatRealtime(message);
          return;
        }
        if (message.type === "curriculum-library-updated") {
          handleCurriculumRealtime(message);
          handleCurriculumContentRealtime(message);
          return;
        }
        if (message.type === "materials-updated") {
          handleMaterialsRealtime(message);
          handleLearningRealtime(message);
          return;
        }
        if (message.type === "lesson-plans-updated" || message.type === "learning-progress-updated") {
          handleLearningRealtime(message);
          handleLessonPlansRealtime(message);
          handleTeachRealtime(message);
          handleAttendanceRealtime(message);
          return;
        }
        if (message.type === "teach-updated" || message.type === "schoolwork-updated") {
          handleTeachRealtime(message);
          handleAttendanceRealtime(message);
          if (message.type === "teach-updated") return;
        }
        if (typeof message.type === "string" && (message.type.startsWith("chat-") || message.type.startsWith("call-"))) {
          handleMessagesRealtime(message);
          return;
        }
        if (message.type === "teacher-requests-updated" || message.type === "conversation-updated") {
          handleTeacherRequestsRealtime(message);
          handleFindTeachersRealtime(message);
          return;
        }
        if (message.type === "educator-connections-updated") handleTeacherRequestsRealtime(message);
        if (message.type === "connected") {
          if (realtimeSocket === socket) {
            realtimeSocketAuthenticated = true;
            void checkIncomingCall();
            if (joinedLiveClassId) socket.send(JSON.stringify({ type: "live-class-join", classId: joinedLiveClassId }));
            if (realtimeNeedsRefresh) {
              realtimeNeedsRefresh = false;
              if (learningRoute === "marking-queue") render();
              if (learningRoute === "rubric-workspace") void renderAcademyOperationsPage(learningRoute);
              if (learningRoute === "educator-studio") void renderAcademyOperationsPage(learningRoute);
            }
          }
          return;
        }
        if (["calendar-updated", "learners-updated", "attendance-updated"].includes(message.type)
            && currentApiUser()?.role === "system"
            && learningRoute === "homeschool-admin") {
          void renderHomeSchoolAdminPage();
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
        if (message.type === "educator-connections-updated"
            && Number(message.userId) === Number(currentApiUserId())) {
          void refreshLiveClasses().then(() => {
            const route = window.location.hash.slice(1);
            if (route === "live-classes") render();
            if (["teacher", "tutor"].includes(currentApiUser()?.role) && route === "tutor-dashboard") render();
          }).catch((error) => {
            console.error("Unable to refresh educator connections.", error);
            showDemoToast(`Connection refresh failed: ${error.message}`);
          });
          return;
        }
        if (message.type === "schoolwork-updated") {
          if (Number(message.tenantId) !== Number(currentApiUser()?.tenant_id)) return;
          const route = window.location.hash.slice(1);
          if (["assignments-hub", "exams-reports"].includes(route)) void renderSchoolworkPage(route);
          if (route === "family-insights" && currentApiUser()?.role === "parent") void renderFamilyInsightsService();
          if (["rubric-workspace", "tutor-dashboard", "educator-studio", "academy-overview"].includes(route)) void renderAcademyOperationsPage(route);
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
        if (message.type === "refund-updated"
            && Number(message.tenantId ?? message.invoice?.tenant_id) === Number(currentApiUser()?.tenant_id)
            && ["invoices", "refund-admin"].includes(learningRoute)
            && ["finance", "admin", "system"].includes(currentApiUser()?.role)) {
          void renderAdminOperationsPage(learningRoute);
          return;
        }
        if (message.type === "refund-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && currentApiUser()?.role === "parent"
            && ["invoices", "parent-dashboard", "plan-subscription"].includes(learningRoute)) {
          parentBillingState.loadedAt = 0;
          void loadParentBillingData(learningRoute, true);
          return;
        }
        if (message.type === "access-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && currentApiUser()?.role === "system"
            && learningRoute === "access-admin") {
          void renderAdminOperationsPage(learningRoute);
          return;
        }
        if (message.type === "safety-case-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && currentApiUser()?.role === "system"
            && learningRoute === "safety-review") {
          void renderAdminOperationsPage(learningRoute);
          return;
        }
        if (message.type === "safety-case-reporter-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "safety-review") {
          void renderAdminOperationsPage(learningRoute);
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
        if (message.type === "advanced-feature-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && (
              (message.userId != null && Number(message.userId) === Number(currentApiUserId()))
              || [
                "adaptive-profile", "ai-assistant-lab", "tutor-agent-hub",
                "competition-center", "experiential-studio", "learning-systems",
              ].includes(learningRoute)
            )
            && message.route === learningRoute) {
          void hydrateAdvancedFeatureRecords(learningRoute).then(() => {
            render();
            showDemoToast("Workspace updated live.");
          });
          return;
        }
        if (message.type === "learning-tenant-attempt-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)) {
          if (learningRoute === "assessment-intelligence") void renderAssessmentIntelligenceService();
          if (learningRoute === "exams-reports" && ["student", "parent"].includes(currentApiUser()?.role)) void renderSchoolworkPage(learningRoute);
          if (learningRoute === "analytics-studio" && ["student", "parent"].includes(currentApiUser()?.role)) void renderOperationsAnalyticsPage(learningRoute);
          if (learningRoute === "parent-report" && currentApiUser()?.role === "parent") void renderLearningService(learningRoute);
          if (learningRoute === "family-insights" && currentApiUser()?.role === "parent") void renderFamilyInsightsService();
          if (["parent-dashboard", "home-parent-dashboard"].includes(learningRoute)
              && currentApiUser()?.role === "parent") {
            void renderParentDashboardPage(learningRoute);
          }
          return;
        }
        if (message.type === "learning-tenant-progress-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && currentApiUser()?.role === "parent") {
          if (["parent-dashboard", "home-parent-dashboard"].includes(learningRoute)) {
            void renderParentDashboardPage(learningRoute);
          }
          if (learningRoute === "family-insights") void renderFamilyInsightsService();
          return;
        }
        if (["learning-attempt-updated", "learning-result-review-updated", "learning-review-queue-updated"].includes(message.type)
            && learningRoute === "assessment-intelligence"
            && (Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
              || Number(message.userId) === Number(currentApiUserId()))) {
          void renderAssessmentIntelligenceService();
          return;
        }
        if (["learning-review-queue-updated", "learning-result-review-updated"].includes(message.type)
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && currentApiUser()?.role === "parent"
            && ["parent-dashboard", "home-parent-dashboard", "family-insights"].includes(learningRoute)) {
          if (learningRoute === "family-insights") void renderFamilyInsightsService();
          else void renderParentDashboardPage(learningRoute);
          return;
        }
        if (message.type.startsWith("live-class-")) {
          handleAttendanceRealtime(message);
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
        if (message.type === "student-reward-redemption-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && currentApiUser()?.role === "parent"
            && learningRoute === "parent-monitoring") {
          familyPlannerState.loadedAt = 0;
          void loadFamilyPlannerPage("parent-monitoring", true);
          return;
        }
        if (message.type === "content-intake-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["content-ingestion", "content-approval"].includes(learningRoute)) {
          void renderContentIntakePage(learningRoute);
          return;
        }
        if (message.type === "academy-curriculum-catalog-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)) {
          if (learningRoute === "curriculum-catalog") void renderAcademyOperationsPage(learningRoute);
          if (learningRoute === "academic-year") void renderFamilyCollaborationPage(learningRoute);
          return;
        }
        if (["learning-progress-updated", "learning-attempt-updated"].includes(message.type)
          && Number(message.userId) === Number(currentApiUserId())) {
          if (learningServiceRoutes.has(learningRoute)) render();
          return;
        }
        if (message.type === "learning-study-plan-updated"
            && Number(message.userId) === Number(currentApiUserId())) {
          if (learningRoute === "study-plan") void renderFamilyStudyPlanService();
          if (currentApiUser()?.role === "parent" && learningRoute === "family-setup") void renderAccountServicePage("family-setup");
          return;
        }
        if (message.type === "learning-course-updated"
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["courses", "course-detail", "assessments", "educator-studio"].includes(learningRoute)) {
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
            && Number(message.tenantId) === Number(currentApiUser()?.tenant_id)
            && ["marking-queue", "rubric-workspace", "tutor-dashboard"].includes(learningRoute)) {
          if (learningRoute === "marking-queue") render();
          else void renderAcademyOperationsPage(learningRoute);
          return;
        }
        if (["notification", "notification-read", "notifications-read-all", "notification-deleted"].includes(message.type)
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
        const familySetupFlowActive = document.querySelector(
          'form[data-form="family-link"] button[type="submit"]:disabled, form[data-form="family-account-email-verify"], form[data-form="family-account-email-verified"]',
        );
        if (message.type === "family-link-updated"
            && Number(message.userId) === Number(currentApiUserId())
            && learningRoute === "family-setup"
            && !familySetupFlowActive) {
          void renderAccountServicePage("family-setup");
          return;
        }
        if (["notification", "refund-updated", "tutor-message", "evidence-updated"].includes(message.type)) {
          showDemoToast(message.type.replaceAll("-", " ").replace(/^\w/, (char) => char.toUpperCase()));
        }
      } catch {}
    });
    socket.addEventListener("close", () => {
      if (realtimeSocket === socket) {
        if (realtimeSocketAuthenticated && localStorage.getItem("edupilotApiUser")) {
          realtimeNeedsRefresh = true;
        }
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

function loginRouteForRole(role) {
  if (["parent", "homeschool-parent"].includes(role)) return "parent-login";
  if (["teacher", "tutor", "adult-educator"].includes(role)) return "educator-login";
  if (["admin", "system"].includes(role)) return "admin-login";
  return "student-login";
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
    app.innerHTML = `<main class="ep-portal ep-fullpage-state"><section class="ep-card ep-gate">${epIconBadge("info", "orange")}<h1>Workspace could not load</h1><p role="alert">${escapeHtml(error.message)}</p><button class="ep-button ep-button-primary" type="button" data-action="reload-workspace">Try again</button></section></main>`;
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
    liveClassDetailCache = null;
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

const learnerGenderLabels = { female: "Female", male: "Male", other: "Other", prefer_not_to_say: "Prefer not to say" };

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
  "Parent portal": ["Parent portal"],
  "Tutor portal": ["Tutor portal", "Live learning", "Shared communication", "Identity"],
  "Content operations": ["Content operations", "Shared communication", "Identity", "Academy operations"],
  "Academy operations": ["Academy operations"],
  "Finance operations": ["Finance operations", "Shared communication", "Identity"],
  "System operations": ["System operations", "Academy operations", "Content operations", "Finance operations", "Shared communication", "Identity"],
};

const workspaceExtraRoutes = {
  "Student learning": ["assignments-hub", "exams-reports", "family-rewards", "development-library", "ai-learning-center", "learning-intelligence", "recommendation-center", "tutor-agent-hub", "assessment-intelligence", "experiential-studio", "learning-systems", "analytics-studio", "family-insights", "competition-center"],
  "Parent portal": [],
  "Tutor portal": ["educator-studio", "assessment-studio", "family-records", "academic-year", "learning-materials", "timetable-attendance", "assignments-hub", "exams-reports", "tutor-management", "tutor-agent-hub", "assessment-intelligence", "experiential-studio", "analytics-studio"],
  "Content operations": ["assessment-blueprint", "academic-studio", "assessment-studio", "academic-year", "learning-materials", "assignments-hub", "exams-reports", "tutor-management", "assessment-intelligence"],
  "Academy operations": ["content-ingestion", "academic-studio", "assessment-studio", "gamification-admin", "analytics-overview", "academic-year", "assignments-hub", "exams-reports", "tutor-management", "assessment-intelligence", "competition-center", "analytics-studio", "interoperability-hub"],
  "Finance operations": ["invoices", "analytics-overview"],
  "System operations": ["platform-controls", "interoperability-hub", "analytics-overview", "school-admin-settings", "platform-architecture", "development-roadmap", "analytics-studio", "competition-center", "homeschool-admin", "assessment-blueprint", "academic-studio", "assessment-studio", "academic-year", "learning-materials", "assignments-hub", "exams-reports", "tutor-management", "assessment-intelligence", "content-ingestion", "gamification-admin", "invoices"],
};

const workspaceHomeRoutes = {
  "Student learning": "dashboard",
  "Parent portal": "parent-dashboard",
  "Tutor portal": "tutor-dashboard",
  "Content operations": "curriculum-catalog",
  "Academy operations": "academy-overview",
  "Finance operations": "invoices",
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
  ["A31", "Parent portal", "Invoices", "invoices", "Parent and finance admin"],
  ["A32", "Shared communication", "Notifications", "notifications", "Student, parent, teacher, tutor and admin"],
  ["A33", "Shared communication", "Academic support and escalation", "support", "Student, parent, teacher, tutor and admin"],
  ["A34", "Tutor portal", "Tutor dashboard", "tutor-dashboard", "Teacher and Tutor"],
  ["A35", "Tutor portal", "My learners", "tutor-roster", "Teacher and Tutor"],
  ["A36", "Tutor portal", "Classes", "tutor-scheduling", "Teacher and Tutor"],
  ["A37", "Tutor portal", "Marking review queue", "marking-queue", "Teacher, tutor and assigned assessor"],
  ["A38", "Tutor portal", "Rubric review", "rubric-workspace", "Teacher, tutor and assigned assessor"],
  ["A39", "Content operations", "Curriculum and objective catalog", "curriculum-catalog", "Subject expert"],
  ["A40", "Content operations", "Content review queue", "content-ingestion", "Subject expert and academy admin"],
  ["A41", "Content operations", "Content approval workspace", "content-approval", "Subject expert"],
  ["A42", "Content operations", "Question bank", "question-bank", "Subject expert"],
  ["A43", "Content operations", "Question editor and approval", "question-editor", "Subject expert"],
  ["A44", "Academy operations", "Assessment blueprint and publishing", "assessment-blueprint", "Academy admin and subject expert"],
  ["A45", "Academy operations", "Academy overview", "academy-overview", "Academy admin"],
  ["A46", "Academy operations", "Enrollment and access administration", "enrollment-admin", "Academy admin"],
  ["A47", "Academy operations", "Tutor assignments and class coverage", "tutor-assignments", "Academy admin"],
  ["A49", "Finance operations", "Refund and subscription administration", "refund-admin", "Finance admin"],
  ["A50", "System operations", "Roles and access administration", "access-admin", "System admin"],
  ["A51", "System operations", "Safety incident review", "safety-review", "System admin and assigned safety reviewer"],
  ["A52", "System operations", "AI usage and service monitoring", "ai-monitoring", "System admin"],
  ["A53", "System operations", "Integrations and audit trail", "audit-integrations", "System admin"],
  ["A54", "Content operations", "Academic course authoring", "academic-studio", "Subject expert and academy admin"],
  ["A55", "Assessment", "Assessment design", "assessment-studio", "Teacher, tutor, academy admin and subject expert"],
  ["A56", "Student learning", "Adaptive learning profile", "adaptive-profile", "Student"],
  ["A57", "Student learning", "AI learning assistant", "ai-assistant-lab", "Student"],
  ["A58", "Student learning", "Learning library and experiences", "learning-experience-hub", "Student"],
  ["A59", "Parent portal", "Family planning and wellbeing", "family-planner", "Parent"],
  ["A60", "Tutor portal", "Teaching studio", "educator-studio", "Teacher and Tutor"],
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
  ["A74", "Tutor portal", "Tutoring requests", "tutor-management", "Teacher, tutor and academy admin"],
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
  ["A85", "Student learning", "Project studio", "experiential-studio", "Student, parent, teacher and tutor"],
  ["A86", "Student learning", "Advanced learning analytics", "analytics-studio", "Student, parent, teacher, tutor and admin"],
  ["A87", "Student learning", "Digital twin and learning passport", "learning-systems", "Student, parent, teacher and tutor"],
  ["A88", "System operations", "Home School calendar and attendance", "homeschool-admin", "Super Admin"],
];

const specScreenByRoute = Object.fromEntries(
  screenCatalog.map(([id, area, title, route, audience]) => [
    route,
    { id, area, title, audience },
  ]),
);

let lastWorkspaceArea = sessionStorage.getItem("edupilotWorkspace") === "Home School parent"
  ? "Parent portal"
  : sessionStorage.getItem("edupilotWorkspace") ?? "Student learning";
function renderHomeOperationsRecord(title, detail, status, action = "") {
  return `<div class="spec-record"><span class="spec-record-mark">${icon(status.toLowerCase().includes("complete") || status.toLowerCase().includes("approved") ? "check" : "file")}</span><span class="spec-record-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></span><span class="status-chip ${demoStatusClass(status)}">${escapeHtml(status)}</span>${action}</div>`;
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
  "content-ingestion": "Received locally",
  "content-approval": "Approval recorded · demo",
  "curriculum-catalog": "Objective saved (demo)",
  "enrollment-admin": "Enrollment review saved (demo)",
  "question-editor": "Submitted (demo)",
  "assessment-blueprint": "Submitted for review · demo",
  "refund-admin": "Decision recorded",
  "access-admin": "Access review recorded · demo",
  "safety-review": "Triage recorded · demo",
  "ai-monitoring": "Demo usage summary exported",
  "audit-integrations": "Demo audit report exported",
  "result-review": "Recheck request sent to assigned educator",
  "assessment-attempt": "Response saved · not graded",
  "academic-studio": "Course draft saved · demo",
  "adaptive-profile": "Learning preferences saved · demo",
  "ai-assistant-lab": "Assistant preview saved · not sent",
  "learning-experience-hub": "Learning preference saved · demo",
  "family-planner": "Family plan saved · demo",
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
  "refund-admin": ["invoices", "audit-integrations"],
  "access-admin": ["audit-integrations", "safety-review"],
  "safety-review": ["audit-integrations", "support"],
  support: ["safety-review", "audit-integrations", "notifications"],
  notifications: ["support", "tutor-dashboard", "audit-integrations"],
  "ai-monitoring": ["audit-integrations"],
  "audit-integrations": ["access-admin", "invoices", "safety-review", "ai-monitoring"],
  "academic-studio": ["curriculum-catalog", "content-ingestion", "content-approval", "assessment-studio", "academy-overview"],
  "assessment-studio": ["question-bank", "assessment-blueprint", "educator-studio", "assessments", "audit-integrations"],
  "adaptive-profile": ["study-plan", "progress", "tutor", "parent-report"],
  "ai-assistant-lab": ["tutor", "source-viewer", "support", "ai-monitoring"],
  "learning-experience-hub": ["lesson", "experiential-studio", "live-classes", "support"],
  "family-planner": ["teach-timetable", "teach-plan", "teach-reports", "support"],
  "educator-studio": ["tutor-roster", "tutor-scheduling", "marking-queue", "assessment-studio"],
  "gamification-admin": ["challenges", "rewards", "leaderboard", "parent-report"],
  "analytics-overview": ["progress", "parent-report", "academy-overview", "invoices"],
  "platform-controls": ["access-admin", "audit-integrations", "ai-monitoring"],
  "interoperability-hub": ["audit-integrations", "invoices", "tutor-scheduling"],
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
    liveClassLoadError = "";
    liveEducatorRosterCache = [];
    liveConnectionRequestsCache = [];
    liveEducatorsCache = [];
    liveFamilyLearnersCache = [];
    liveBatchesCache = [];
    liveUserConnectionsCache = [];
    liveAttendanceCache = [];
    liveRecordingsCache = [];
    return;
  }
  liveClassLoadError = "";
  try {
    const result = await edupilotApi.request("/api/live/classes");
    liveClassesCache = result.classes;
  } catch (error) {
    console.error("Unable to load scheduled live classes.", error);
    liveClassesCache = [];
    liveClassLoadError = error.message;
  }
  if (activeLiveClassId && ["live-classes", "class-details", "classroom", "recordings"].includes(window.location.hash.slice(1))) {
    try {
      liveClassDetailCache = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}`);
    } catch (error) {
      console.error("Unable to load class details.", error);
      liveClassDetailCache = null;
    }
  } else {
    liveClassDetailCache = null;
  }
  if (["teacher", "tutor"].includes(role)) {
    const [roster, batches, connections] = await Promise.all([
      edupilotApi.request("/api/educator-roster"),
      edupilotApi.request("/api/educator-batches"),
      edupilotApi.request("/api/educator-connections"),
    ]);
    liveEducatorRosterCache = roster.students;
    liveConnectionRequestsCache = roster.requests;
    liveBatchesCache = batches.batches;
    liveUserConnectionsCache = connections.connections;
    liveEducatorsCache = [];
    liveFamilyLearnersCache = [];
  } else if (["student", "parent"].includes(role)) {
    const [directory, connections] = await Promise.all([
      edupilotApi.request("/api/educator-directory"),
      edupilotApi.request("/api/educator-connections"),
    ]);
    liveEducatorsCache = directory.educators;
    liveFamilyLearnersCache = directory.learners;
    liveUserConnectionsCache = connections.connections;
    liveEducatorRosterCache = [];
    liveConnectionRequestsCache = [];
    liveBatchesCache = [];
  } else {
    liveEducatorRosterCache = [];
    liveConnectionRequestsCache = [];
    liveEducatorsCache = [];
    liveFamilyLearnersCache = [];
    liveBatchesCache = [];
    liveUserConnectionsCache = [];
  }
  if (activeLiveClassId && !liveClassesCache.some((item) => item.id === activeLiveClassId)) {
    activeLiveClassId = "";
    liveAttendanceCache = [];
    liveRecordingsCache = [];
    sessionStorage.removeItem("edupilotActiveLiveClassId");
  }
}

async function refreshLiveClassDetail(classId = activeLiveClassId) {
  if (!classId) {
    liveClassDetailCache = null;
    return null;
  }
  liveClassDetailCache = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}`);
  return liveClassDetailCache;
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
    liveClassDetailCache = null;
    liveWhiteboardPage = 1;
    liveRaisedHands.clear();
    liveRoomReactions = [];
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
  if (stroke.tool === "text") {
    context.fillStyle = typeof stroke.color === "string" && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : "#1f5f9f";
    context.font = `${Math.max(12, Math.min(64, Number(stroke.width) * 4))}px sans-serif`;
    context.fillText(String(stroke.text || ""), Number(stroke.points[0][0]), Number(stroke.points[0][1]));
    return;
  }
  context.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
  context.beginPath();
  context.moveTo(Number(stroke.points[0][0]), Number(stroke.points[0][1]));
  if (stroke.tool === "rectangle" && stroke.points.length > 1) {
    const [startX, startY] = stroke.points[0];
    const [endX, endY] = stroke.points[stroke.points.length - 1];
    context.strokeRect(startX, startY, endX - startX, endY - startY);
  } else {
    for (const point of stroke.points.slice(1)) context.lineTo(Number(point[0]), Number(point[1]));
    context.stroke();
  }
  context.globalCompositeOperation = "source-over";
}

function drawSavedLiveStrokes(kind) {
  const canvas = document.querySelector(`[data-live-canvas="${kind}"]`);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const strokes = liveClassResources[kind]?.strokes;
  if (Array.isArray(strokes)) strokes.filter((stroke) => kind !== "whiteboard" || Number(stroke.page || 1) === liveWhiteboardPage)
    .slice(-1000).forEach((stroke) => drawLiveStroke(context, stroke));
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
    } else if (message.payload?.action === "clear-page" && Number.isInteger(message.payload.page)) {
      liveClassResources[message.kind] = {
        strokes: strokes.filter((stroke) => Number(stroke.page || 1) !== message.payload.page),
      };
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

function attachLiveKitTrack(track, participant, isLocal = false, source = window.LivekitClient.Track.Source.Camera) {
  const liveKit = window.LivekitClient;
  const participantId = Number(participant.identity);
  if (!Number.isInteger(participantId)) return;
  if (isLocal && source === liveKit.Track.Source.Camera && track.kind === liveKit.Track.Kind.Video) {
    const localVideo = document.querySelector("#live-local-video");
    if (localVideo) track.attach(localVideo);
    return;
  }
  ensureLivePeerVideo({ id: participantId, name: participant.name || "Class participant" });
  const tile = document.querySelector(`[data-live-peer-tile="${participantId}"]`);
  if (!tile) return;
  if (track.kind === liveKit.Track.Kind.Video) {
    let video = source === liveKit.Track.Source.ScreenShare
      ? tile.querySelector("[data-live-peer-screen]")
      : tile.querySelector("video:not([data-live-peer-screen])");
    if (!video) {
      video = document.createElement("video");
      video.autoplay = true;
      video.playsInline = true;
      if (source === liveKit.Track.Source.ScreenShare) {
        video.dataset.livePeerScreen = String(participantId);
        tile.prepend(video);
      }
    }
    if (video) track.attach(video);
  } else {
    const audio = track.attach();
    audio.autoplay = true;
    audio.dataset.livePeerAudio = String(participantId);
    tile.append(audio);
  }
}

function bindLiveKitRoomEvents(room) {
  const { RoomEvent, Track } = window.LivekitClient;
  room
    .on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      attachLiveKitTrack(track, participant, false, publication.source);
      if (publication.source === Track.Source.ScreenShare) {
        const label = document.querySelector("#live-screen-share-status");
        if (label) label.textContent = `${participant.name || "A participant"} is sharing their screen.`;
      }
    })
    .on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      for (const element of track.detach()) {
        if (element.matches("#live-local-video")) element.srcObject = null;
        else if (publication.source === Track.Source.ScreenShare && element.dataset.livePeerScreen) element.remove();
        else if (element.dataset.livePeerAudio) element.remove();
      }
    })
    .on(RoomEvent.ParticipantConnected, (participant) => {
      ensureLivePeerVideo({ id: Number(participant.identity), name: participant.name || "Class participant" });
    })
    .on(RoomEvent.ParticipantDisconnected, (participant) => {
      removeLivePeer(participant.identity);
    })
    .on(RoomEvent.LocalTrackPublished, (publication, participant) => {
      if (publication.source === Track.Source.Camera && publication.track) {
        attachLiveKitTrack(publication.track, participant, true, publication.source);
      } else if (publication.source === Track.Source.ScreenShare) {
        const label = document.querySelector("#live-screen-share-status");
        if (label) label.textContent = "You are sharing your screen. Select Stop sharing to end it.";
        const shareButton = document.querySelector('[data-action="share-live-screen"]');
        if (shareButton) shareButton.textContent = "Stop sharing";
      }
    })
    .on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === Track.Source.Camera) {
        const localVideo = document.querySelector("#live-local-video");
        if (localVideo) localVideo.srcObject = null;
      } else if (publication.source === Track.Source.ScreenShare) {
        const shareButton = document.querySelector('[data-action="share-live-screen"]');
        if (shareButton) shareButton.textContent = "Share screen";
        const label = document.querySelector("#live-screen-share-status");
        if (label) label.textContent = "";
      }
    })
    .on(RoomEvent.Disconnected, () => {
      if (joinedLiveClassId && liveKitRoom === room) {
        const status = document.querySelector("#live-room-status");
        if (status) status.textContent = "RECONNECTING…";
        showDemoToast("Disconnected from the live media server.");
      }
    })
    .on(RoomEvent.Reconnected, () => {
      const status = document.querySelector("#live-room-status");
      if (status) status.textContent = "CONNECTED";
      showDemoToast("Reconnected to the live classroom.");
    })
    .on(RoomEvent.Reconnecting, () => {
      const status = document.querySelector("#live-room-status");
      if (status) status.textContent = "RECONNECTING…";
    });
}

function removeLivePeer(peerId) {
  document.querySelector(`[data-live-peer-tile="${Number(peerId)}"]`)?.remove();
  liveClassParticipants.delete(Number(peerId));
  renderLiveParticipantList();
}

async function handleLiveRealtimeMessage(message) {
  if (message.type === "live-class-recording-consent"
      && Number(message.userId) === Number(currentApiUserId())) {
    const accept = window.confirm(`${message.message || "The teacher requests permission to record this class."}\n\nDo you consent to recording? Your choice will be saved.`);
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(message.classId)}/recordings/${encodeURIComponent(message.recordingId)}/consent`, {
        method: "POST",
        body: JSON.stringify({ consent: accept }),
      });
      showDemoToast(accept ? "Recording consent saved." : "Recording declined. The recording will not start.");
    } catch (error) {
      console.error("Unable to save recording consent.", error);
      showDemoToast(`Recording consent could not be saved: ${error.message}`);
    }
    return;
  }
  if (message.type === "live-class-recording-start"
      && Number(message.userId) === Number(currentApiUserId())
      && message.recordingId === liveRecordingRequestId) {
    try {
      await startLiveClassRecording(message.recordingId);
    } catch (error) {
      console.error("Unable to start classroom recording.", error);
      showDemoToast(`Recording could not start: ${error.message}`);
    }
    return;
  }
  if (message.type === "live-class-recording-state" && message.classId === activeLiveClassId) {
    const status = document.querySelector("#live-recording-status");
    if (status) status.textContent = message.status === "recording"
      ? "RECORDING · CONSENTED"
      : message.status === "awaiting_consent"
        ? "WAITING FOR CONSENT"
        : message.status === "denied" ? "RECORDING DECLINED" : "";
    if (message.status === "denied" && liveRecorder) stopLiveClassRecording();
    if (message.status === "denied") liveRecordingRequestId = "";
    return;
  }
  if (message.type === "live-class-recording-finished" && message.classId === activeLiveClassId) {
    if (liveRecorder) stopLiveClassRecording();
    await refreshLiveRecordings().catch((error) => console.error("Unable to refresh recordings.", error));
    if (window.location.hash.slice(1) === "recordings") render();
    return;
  }
  if (message.type === "live-class-waiting-room-updated") {
    if (Number(message.userId) === Number(currentApiUserId())) {
      void refreshLiveClasses().then(() => {
        if (["class-details", "classroom"].includes(window.location.hash.slice(1))) render();
      });
    }
    return;
  }
  if (["live-class-admitted", "live-class-denied", "live-class-removed"].includes(message.type)
      && Number(message.userId) === Number(currentApiUserId())) {
    if (message.type === "live-class-admitted") {
      liveAdmissionResolver?.resolve("admitted");
    } else {
      liveAdmissionResolver?.reject(new Error(message.message || "The teacher did not admit you."));
    }
    if (message.type === "live-class-removed" && message.classId === joinedLiveClassId) {
      showDemoToast(message.message || "The teacher removed you from class.");
      await leaveLiveClassRoom();
    }
    return;
  }
  if (message.type === "live-class-waiting") {
    if (message.classId === joinedLiveClassId) {
      const status = document.querySelector("#live-room-status");
      if (status) status.textContent = "WAITING FOR TEACHER";
    }
    return;
  }
  if (message.type === "live-class-waiting-room-updated" && message.classId === activeLiveClassId) {
    void refreshLiveClasses().then(() => render());
    return;
  }
  if (message.type === "live-class-error") {
    if (!message.classId || message.classId === joinedLiveClassId) showDemoToast(message.message || "Live class connection failed.");
    if (message.classId === joinedLiveClassId) liveAdmissionResolver?.reject(new Error(message.message || "Classroom connection failed."));
    if (message.classId === joinedLiveClassId && joinedLiveClassId && !liveJoinConfirmed) await leaveLiveClassRoom();
    return;
  }
  if (message.type === "live-class-chat" && message.classId === activeLiveClassId) {
    if (liveClassDetailCache && !liveClassDetailCache.messages.some((item) => item.id === message.entry.id)) {
      liveClassDetailCache.messages.push(message.entry);
      liveClassDetailCache.messages = liveClassDetailCache.messages.slice(-100);
    }
    renderLiveClassMessages();
    return;
  }
  if (message.type === "live-class-hand" && message.classId === activeLiveClassId) {
    if (message.raised) liveRaisedHands.set(Number(message.userId), message.name);
    else liveRaisedHands.delete(Number(message.userId));
    renderLiveRoomSignals();
    return;
  }
  if (message.type === "live-class-reaction" && message.classId === activeLiveClassId) {
    liveRoomReactions.push({ name: message.name, reaction: message.reaction, at: Date.now() });
    liveRoomReactions = liveRoomReactions.slice(-6);
    renderLiveRoomSignals();
    return;
  }
  if (message.type === "live-class-room-control" && message.classId === activeLiveClassId) {
    if (liveClassDetailCache?.class && ["lock", "unlock"].includes(message.action)) {
      liveClassDetailCache.class.room_locked = message.action === "lock";
    }
    if (liveClassDetailCache?.class && ["whiteboard-lock", "whiteboard-unlock"].includes(message.action)) {
      liveClassDetailCache.class.whiteboard_locked = message.action === "whiteboard-lock";
    }
    void refreshLiveClasses().then(() => render());
    return;
  }
  if (message.type === "live-class-operation") {
    applyLiveClassOperation(message);
    return;
  }
  if (message.classId !== joinedLiveClassId) return;
  if (message.type === "live-class-joined") {
    liveJoinConfirmed = true;
    document.querySelector("#live-room-status")?.replaceChildren(document.createTextNode("CONNECTED"));
    liveAdmissionResolver?.resolve("joined");
  } else if (message.type === "live-class-status" && message.status === "ended") {
    showDemoToast("The teacher ended this live class.");
    await leaveLiveClassRoom();
    await refreshLiveClasses();
  }
}

function moveWhiteboardPage(direction) {
  liveWhiteboardPage = Math.max(1, Math.min(100, liveWhiteboardPage + direction));
  const label = document.querySelector("#live-whiteboard-page");
  if (label) label.textContent = `Page ${liveWhiteboardPage}`;
  drawSavedLiveStrokes("whiteboard");
}

async function stopLiveDevicePreview() {
  liveDevicePreviewStream?.getTracks().forEach((track) => track.stop());
  liveDevicePreviewStream = null;
  const video = document.querySelector("#live-device-preview-video");
  if (video) video.srcObject = null;
}

async function startLiveDevicePreview() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser does not support camera and microphone previews.");
  await stopLiveDevicePreview();
  const cameraId = document.querySelector("#live-camera-device")?.value;
  const microphoneId = document.querySelector("#live-microphone-device")?.value;
  const status = document.querySelector("#live-device-preview-status");
  if (status) status.textContent = "Requesting camera and microphone permission…";
  const stream = await navigator.mediaDevices.getUserMedia({
    video: cameraId ? { deviceId: { exact: cameraId } } : true,
    audio: microphoneId ? { deviceId: { exact: microphoneId } } : true,
  });
  liveDevicePreviewStream = stream;
  const video = document.querySelector("#live-device-preview-video");
  if (video) video.srcObject = stream;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const populate = (id, kind, label) => {
    const select = document.querySelector(id);
    if (!select) return;
    const selected = select.value;
    const options = devices.filter((device) => device.kind === kind);
    select.innerHTML = `<option value="">Default ${label}</option>${options.map((device, index) => `<option value="${escapeHtml(device.deviceId)}">${escapeHtml(device.label || `${label} ${index + 1}`)}</option>`).join("")}`;
    if (options.some((device) => device.deviceId === selected)) select.value = selected;
  };
  populateLiveDeviceChoices(devices, populate);
  const started = performance.now();
  await edupilotApi.request("/api/health");
  const latency = Math.round(performance.now() - started);
  if (status) status.textContent = `Camera and microphone are active. App round trip: ${latency} ms. Browser media permission was granted.`;
}

function liveKitMediaStreamTracks(kind) {
  const tracks = [];
  if (!liveKitRoom) return tracks;
  const participants = [liveKitRoom.localParticipant, ...liveKitRoom.remoteParticipants.values()];
  for (const participant of participants) {
    for (const publication of participant.trackPublications.values()) {
      if (kind === "audio" && publication.kind === window.LivekitClient.Track.Kind.Audio
          && publication.track?.mediaStreamTrack) tracks.push(publication.track.mediaStreamTrack);
    }
  }
  return tracks;
}

function populateLiveDeviceChoices(devices, populate = null) {
  const fill = populate || ((id, kind, label) => {
    const select = document.querySelector(id);
    if (!select) return;
    const selected = select.value;
    const options = devices.filter((device) => device.kind === kind);
    select.innerHTML = `<option value="">Default ${label}</option>${options.map((device, index) => `<option value="${escapeHtml(device.deviceId)}">${escapeHtml(device.label || `${label} ${index + 1}`)}</option>`).join("")}`;
    if (options.some((device) => device.deviceId === selected)) select.value = selected;
  });
  fill("#live-camera-device", "videoinput", "camera");
  fill("#live-microphone-device", "audioinput", "microphone");
  fill("#live-speaker-device", "audiooutput", "speaker");
}

async function startLiveClassRecording(recordingId) {
  if (!liveKitRoom || !joinedLiveClassId || !window.MediaRecorder) {
    throw new Error("Join the live class in a browser with MediaRecorder before recording.");
  }
  if (liveRecorder) throw new Error("A recording is already in progress.");
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the private recording canvas.");
  const videoStream = canvas.captureStream(15);
  liveRecordingAudioContext = new AudioContext();
  const destination = liveRecordingAudioContext.createMediaStreamDestination();
  for (const track of liveKitMediaStreamTracks("audio")) {
    const source = liveRecordingAudioContext.createMediaStreamSource(new MediaStream([track]));
    source.connect(destination);
  }
  const stream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...destination.stream.getAudioTracks(),
  ]);
  const draw = () => {
    context.fillStyle = "#101827";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const videos = [...document.querySelectorAll("#live-video-grid video")].filter((video) => video.readyState >= 2);
    const columns = Math.max(1, Math.ceil(Math.sqrt(videos.length)));
    const rows = Math.max(1, Math.ceil(videos.length / columns));
    videos.forEach((video, index) => {
      const width = canvas.width / columns;
      const height = canvas.height / rows;
      const x = (index % columns) * width;
      const y = Math.floor(index / columns) * height;
      try { context.drawImage(video, x, y, width, height); } catch (error) {
        console.error("Unable to draw a participant into the recording.", error);
      }
    });
  };
  liveRecordingCanvasTimer = window.setInterval(draw, 1000 / 15);
  draw();
  const mimeType = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp8", "video/webm"]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    window.clearInterval(liveRecordingCanvasTimer);
    videoStream.getTracks().forEach((track) => track.stop());
    await liveRecordingAudioContext.close();
    liveRecordingAudioContext = null;
    throw new Error("This browser does not support a compatible WebM recording format.");
  }
  const recorder = new MediaRecorder(stream, { mimeType });
  liveRecordingChunks = [];
  liveRecorder = recorder;
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size) liveRecordingChunks.push(event.data);
  });
  recorder.addEventListener("stop", async () => {
    window.clearInterval(liveRecordingCanvasTimer);
    liveRecordingCanvasTimer = null;
    const recording = new Blob(liveRecordingChunks, { type: "video/webm" });
    liveRecordingChunks = [];
    liveRecorder = null;
    stream.getTracks().forEach((track) => track.stop());
    await liveRecordingAudioContext?.close();
    liveRecordingAudioContext = null;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings/${encodeURIComponent(recordingId)}/upload`, {
        method: "POST",
        headers: { "Content-Type": "video/webm" },
        body: recording,
      });
      await refreshLiveRecordings();
      showDemoToast("Class recording saved privately. It will be deleted after 30 days.");
    } catch (error) {
      console.error("Unable to save classroom recording.", error);
      showDemoToast(`Recording could not be saved: ${error.message}`);
    } finally {
      if (["classroom", "recordings"].includes(window.location.hash.slice(1))) render();
    }
  }, { once: true });
  recorder.start(1000);
  showDemoToast("Recording consent is complete. Recording indicator is active.");
}

function stopLiveClassRecording() {
  if (liveRecorder?.state === "recording") liveRecorder.stop();
  window.clearInterval(liveRecordingCanvasTimer);
  liveRecordingCanvasTimer = null;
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
  if (!window.LivekitClient?.Room || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support live audio/video.");
  }
  const room = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}`);
  if (room.class.status !== "live") throw new Error("The teacher has not started this class yet.");
  setActiveLiveClass(classId);
  await loadLiveClassResources(classId);
  const socket = await waitForLiveSocket();
  joinedLiveClassId = classId;
  liveJoinConfirmed = false;
  const statusElement = document.querySelector("#live-room-status");
  if (statusElement) statusElement.textContent = "REQUESTING ADMISSION";
  await new Promise((resolve, reject) => {
    liveAdmissionResolver = { resolve, reject };
    liveAdmissionTimeout = window.setTimeout(() => {
      liveAdmissionResolver = null;
      reject(new Error("Timed out waiting for the teacher to admit you."));
    }, 120000);
    socket.send(JSON.stringify({ type: "live-class-join", classId }));
  }).then(async (result) => {
    if (result === "admitted") {
      socket.send(JSON.stringify({ type: "live-class-join", classId }));
      await new Promise((resolve, reject) => {
        liveAdmissionResolver = { resolve, reject };
        liveAdmissionTimeout = window.setTimeout(() => {
          liveAdmissionResolver = null;
          reject(new Error("The classroom did not confirm admission."));
        }, 15000);
      });
    }
  }).finally(() => {
    window.clearTimeout(liveAdmissionTimeout);
    liveAdmissionResolver = null;
  }).catch((error) => {
    if (realtimeSocket?.readyState === WebSocket.OPEN) {
      realtimeSocket.send(JSON.stringify({ type: "live-class-leave", classId }));
    }
    joinedLiveClassId = "";
    liveJoinConfirmed = false;
    throw error;
  });
  const liveKitAccess = await edupilotApi.request(`/api/live/classes/${encodeURIComponent(classId)}/token`);
  const liveRoom = new window.LivekitClient.Room({ adaptiveStream: true, dynacast: true });
  liveKitRoom = liveRoom;
  bindLiveKitRoomEvents(liveRoom);
  try {
    await liveRoom.connect(liveKitAccess.url, liveKitAccess.token);
    populateLiveDeviceChoices(await navigator.mediaDevices.enumerateDevices());
    try {
      await Promise.all([
          liveRoom.localParticipant.setMicrophoneEnabled(true, { deviceId: document.querySelector("#live-microphone-device")?.value || undefined }),
          liveRoom.localParticipant.setCameraEnabled(true, { deviceId: document.querySelector("#live-camera-device")?.value || undefined }),
      ]);
    } catch (error) {
      console.error("Camera/microphone permission was not granted.", error);
      await Promise.allSettled([
        liveRoom.localParticipant.setMicrophoneEnabled(false),
        liveRoom.localParticipant.setCameraEnabled(false),
      ]);
      if (!window.confirm("Camera or microphone access failed. Join this class without audio or video?")) {
        await liveRoom.disconnect();
        liveKitRoom = null;
        throw new Error("Camera or microphone permission was not granted.");
      }
    }
    const speakerId = document.querySelector("#live-speaker-device")?.value;
    if (speakerId && typeof liveRoom.switchActiveDevice === "function") {
      await liveRoom.switchActiveDevice("audiooutput", speakerId);
    }
  } catch (error) {
    await liveRoom.disconnect();
    liveKitRoom = null;
    throw error;
  }
  try {
    liveClassParticipants.clear();
    renderLiveParticipantList();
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
    joinedLiveClassId = "";
    await liveRoom.disconnect();
    liveKitRoom = null;
    throw error;
  }
}

async function leaveLiveClassRoom() {
  const classId = joinedLiveClassId;
  if (!classId) return;
  if (liveRecorder?.state === "recording") stopLiveClassRecording();
  window.clearInterval(liveHeartbeatTimer);
  window.clearTimeout(liveAdmissionTimeout);
  liveAdmissionResolver?.reject(new Error("You left the class."));
  liveAdmissionResolver = null;
  if (realtimeSocket?.readyState === WebSocket.OPEN) {
    realtimeSocket.send(JSON.stringify({ type: "live-class-leave", classId }));
  }
  joinedLiveClassId = "";
  liveJoinConfirmed = false;
  await liveKitRoom?.disconnect();
  liveKitRoom = null;
  liveClassParticipants.clear();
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
  if (kind === "whiteboard" && !window.confirm(`Clear page ${liveWhiteboardPage} for everyone in this class?`)) return;
  if (kind === "whiteboard") {
    const strokes = Array.isArray(liveClassResources[kind]?.strokes)
      ? liveClassResources[kind].strokes.filter((stroke) => Number(stroke.page || 1) !== liveWhiteboardPage)
      : [];
    liveClassResources[kind] = { strokes };
  } else {
    liveClassResources[kind] = { strokes: [] };
  }
  drawSavedLiveStrokes(kind);
  if (kind === "whiteboard" && joinedLiveClassId && realtimeSocket?.readyState === WebSocket.OPEN) {
    realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: joinedLiveClassId, kind, payload: { action: "clear-page", page: liveWhiteboardPage } }));
    return;
  }
  void saveLiveClassResource(kind, "private", liveClassResources[kind])
    .catch((error) => showDemoToast(`Unable to clear the ${kind}: ${error.message}`));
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
  learningEvidence: [],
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
  currencies: { gems: 0, skillPoints: 0, reputation: 0, masteryPoints: 0 },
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

async function persistAdvancedFeatureRecord(route, summary, payload) {
  if (!currentApiUser()) return;
  try {
    await edupilotApi.request("/api/operations/records", {
      method: "POST",
      body: JSON.stringify({ route, summary, payload }),
    });
  } catch (error) {
    console.error(`Unable to persist ${route} operation.`, error);
    showDemoToast(`Live save failed: ${error.message}`);
  }
}

async function hydrateAdvancedFeatureRecords(route) {
  if (!currentApiUser()) return false;
  if (!["competition-center", "experiential-studio", "learning-systems"].includes(route)) return false;
  try {
    const data = await edupilotApi.request(`/api/operations/records?route=${encodeURIComponent(route)}`);
    const state = readAdvancedFeatureState();
    let changed = false;

    for (const record of data.records || []) {
      const payload = record.payload;
      if (!payload || typeof payload !== "object") continue;
      if (route === "competition-center" && payload.kind === "competition-entry"
        && !state.competitions.some((item) => item.id === payload.id)) {
        state.competitions.unshift(payload);
        changed = true;
      }
      if (route === "experiential-studio" && payload.kind === "experiential-project"
        && !state.projects.some((item) => item.id === payload.id)) {
        state.projects.unshift(payload);
        changed = true;
      }
      if (route === "experiential-studio" && payload.kind === "experiential-project-feedback") {
        const project = state.projects.find((item) => item.id === payload.projectId);
        if (project && (project.feedback !== payload.feedback || project.reviewer !== payload.reviewer || project.status !== payload.status)) {
          project.feedback = payload.feedback;
          project.reviewer = payload.reviewer;
          project.status = payload.status;
          changed = true;
        }
      }
      if (route === "learning-systems" && payload.kind === "digital-twin-scenario"
        && !state.digitalTwinRuns.some((item) => item.id === payload.id)) {
        state.digitalTwinRuns.unshift(payload);
        changed = true;
      }
    }
    if (changed) writeAdvancedFeatureState(state);
    return changed;
  } catch (error) {
    console.error(`Unable to load ${route} live records.`, error);
    showDemoToast(`Live records unavailable: ${error.message}`);
    return false;
  }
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


function renderGamificationPolicyPage() {
  if (currentApiUser()?.role !== "admin") {
    return '<section class="panel"><h2>Tenant administrator access required</h2><p>Sign in as an approved tenant administrator to configure account-backed learning rewards.</p><a class="button button-primary" href="#admin-login">Administrator sign in</a></section>';
  }
  const state = readLearningDemoState();
  const rules = adminGamificationPolicy?.rules ?? state.gamificationRules;
  const catalog = adminGamificationPolicy?.catalog ?? [];
  const redemptionApprovalRequired = adminGamificationPolicy?.redemptionApprovalRequired ?? true;
  const certificatePreviews = adminGamificationPolicy?.certificatePreviews ?? rules.certificatePreviews;
  const earningRules = [
    ["lesson", "Complete a lesson"],
    ["practiceSet", "Submit a practice assessment"],
    ["studyActivity", "Educator-reviewed activity"],
    ["dailyChallenge", "Claim a daily challenge"],
    ["weeklyChallenge", "Claim a weekly challenge"],
    ["skillChallenge", "Claim a skill challenge"],
    ["assignmentComplete", "Receive a reviewed assignment grade"],
    ["quizPassed", "Pass a server-scored practice assessment"],
    ["scoreAbove90", "Score above 90% on server-scored practice"],
    ["learningStreak7", "Reach a 7-day learning streak"],
  ];
  const ruleRows = earningRules.map(([key, label]) => {
    const rule = rules[key] ?? { xp: 0, coins: 0 };
    return `<div class="gamification-rule-row"><strong>${escapeHtml(label)}</strong><label class="mock-field"><span>XP</span><input type="number" min="0" max="1000" step="1" name="${key}Xp" value="${Number(rule.xp)}" required></label><label class="mock-field"><span>Coins</span><input type="number" min="0" max="500" step="1" name="${key}Coins" value="${Number(rule.coins)}" required></label></div>`;
  }).join("");
  const catalogRows = catalog.map((item) => `<div class="gamification-rule-row"><strong>${escapeHtml(item.title)}</strong><label class="mock-field"><span>Coin cost</span><input type="number" min="1" max="5000" step="1" name="catalog-${escapeHtml(item.id)}-cost" value="${Number(item.cost)}" required></label><label class="mock-check"><input type="checkbox" name="catalog-${escapeHtml(item.id)}-active" ${item.active ? "checked" : ""}><span>Available</span></label></div>`).join("");
  return `<div class="sample-banner">${icon("shield")}<span>Configure recorded learning-activity rewards and in-app cosmetic requests. Coins have no cash value; approved items are fulfilled only inside EduPilot.</span></div><section class="panel">${cardHeader("Recorded learning reward rules", '<span class="subtle-label">TENANT POLICY</span>')}<form class="mock-form" data-form="gamification-policy"><div class="gamification-rule-list">${ruleRows}</div><h3>In-app rewards catalog</h3><div class="gamification-rule-list">${catalogRows || '<p class="empty-state">Reward catalog unavailable.</p>'}</div><div class="mock-fields"><p class="field-hint">Leaderboard sharing always requires explicit parent/guardian consent.</p><label class="mock-check"><input name="redemptionApprovalRequired" type="checkbox" ${redemptionApprovalRequired ? "checked" : ""}><span>Require parent/guardian approval before redeeming in-app rewards</span></label><label class="mock-check"><input name="certificatePreviews" type="checkbox" ${certificatePreviews ? "checked" : ""}><span>Create non-accredited completion records when challenges are claimed</span></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save reward policy</button></div></form></section><section class="panel">${cardHeader("Policy connections")}<div class="spec-record-actions"><a class="secondary-button" href="#challenges">Review challenge rewards ${icon("arrow")}</a><a class="secondary-button" href="#leaderboard">Review ranking privacy ${icon("arrow")}</a><a class="secondary-button" href="#parent-monitoring">Parent approvals and consent ${icon("arrow")}</a></div><p class="demo-disclaimer">Changes apply to future account-backed reward events. Past ledger entries remain unchanged.</p></section>`;
}



async function renderOperationsAnalyticsPage(route = "analytics-overview") {
  const app = document.querySelector("#app");
  const title = route === "learning-intelligence"
    ? "Recorded learning progress"
    : route === "analytics-studio" ? "Learning analytics detail" : "Learning and operations analytics";
  const subtitle = "RECORDED ACTIVITY · NO PREDICTIONS";
  app.innerHTML = renderShell(renderLoadingPanel("Loading recorded analytics…"), title, subtitle);
  try {
    const showGrowth = route === "analytics-overview" && ["admin", "system"].includes(currentApiUser()?.role);
    const [data, growth] = await Promise.all([
      edupilotApi.request("/api/analytics/summary"),
      showGrowth ? edupilotApi.request(growthQuery()).catch((error) => ({ error: error.message })) : null,
    ]);
    const growthSection = !growth ? ""
      : growth.error ? `<section class="ep-card ep-message"><h2>Applicant growth unavailable</h2><p>${escapeHtml(growth.error)}</p></section>`
      : renderApplicantGrowth(growth);
    const isTenant = data.scope === "tenant-aggregate";
    // Teachers and tutors have no learning of their own, so they see only the numbers for their courses.
    const isEducator = !isTenant && ["teacher", "tutor"].includes(currentApiUser()?.role);
    const cards = isEducator
      ? [
        [data.enrolledLearningCourses, "Courses with active learners"],
        [data.completedCourseLessons, "Lessons completed by your learners"],
        [data.courseAssessmentAttempts, "Assessment attempts in your courses"],
        [data.teacherReviewedCourseAttempts, "Teacher-reviewed attempts"],
        [data.examScoredCount ? `${data.examAverage}%` : "–", "Average reviewed score"],
      ]
      : isTenant
      ? [
        [data.learnerAndStaffAccounts, "Accounts in tenant"],
        [data.evidenceCount, "Teacher-reviewed evidence rows"],
        [data.practiceAverage, "Average reviewed practice score"],
        [data.practiceMinutes, "Recorded practice minutes"],
        [data.examCount, "Recorded assessment attempts"],
        [data.schoolworkSubmissions, "Schoolwork submissions"],
        [data.storedFiles, "Previously stored files"],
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
        [data.evidenceCount ? `${data.practiceAverage}%` : "–", "Average reviewed practice score"],
        [data.practiceMinutes, "Recorded practice minutes"],
        [data.examCount, "Assessment attempts"],
        [data.examScoredCount ? `${data.examAverage}%` : "–", "Average attempt score"],
        [data.enrolledLearningCourses, "Enrolled learning courses"],
        [data.completedCourseLessons, "Completed course lessons"],
        [data.courseAssessmentAttempts, "Course assessment attempts"],
        [data.teacherReviewedCourseAttempts, "Teacher-reviewed course attempts"],
      ];
    const staff = ["admin", "system"].includes(currentApiUser()?.role);
    const looks = [["shield", "green"], ["chart", "blue"], ["clock", "orange"], ["clipboard-check", "purple"], ["book-open", "teal"]];
    registerDownload("analytics", () => ({
      title,
      subtitle: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
      blocks: [block.table(["Measure", "Value"], cards.map(([value, label]) => [label, value ?? 0]), { primary: true })],
      footer: "Counted from records saved in EduPilot. A zero means nothing has been recorded yet. These numbers do not predict results, grades or mastery.",
    }));
    const content = epPage(`<div class="ep-actions">${downloadButton("analytics")}</div>${growthSection}<div class="ep-notice ep-notice-line ep-tone-blue">${icon("chart")}<span>${isTenant ? escapeHtml(data.notice) : isEducator ? "These numbers come from the courses you created or are assigned to. They do not predict results, grades or mastery." : "These numbers come from your own saved activity. They do not predict results, grades or mastery."}</span></div>
      <div class="ep-grid ep-stats">${cards.map(([value, label], index) => epStat({ value, label, iconName: looks[index % looks.length][0], tone: looks[index % looks.length][1] })).join("")}</div>
      <section class="ep-panel">${panelHeader("What these numbers mean", "", "evidence")}<div class="ep-card ep-panel-body"><p>${isTenant ? "Values are calculated from records saved in this organization." : isEducator ? "Only learners actively enrolled in your courses are counted. The average shows a dash until an attempt has been reviewed." : "Only activity saved on this account is counted. A score shows a dash until there is something to average."} A zero means nothing has been recorded yet.</p>
        ${staff ? '<div class="ep-actions"><a class="ep-button ep-button-secondary" href="#analytics-studio">Open analytics detail</a><a class="ep-button ep-button-secondary" href="#audit-integrations">Open audit and backup tools</a></div>' : currentApiUser()?.role === "student" ? '<div class="ep-actions"><a class="ep-button ep-button-secondary" href="#progress">Open learning report</a></div>' : isEducator ? '<div class="ep-actions"><a class="ep-button ep-button-secondary" href="#teaching-progress">Open learner progress</a></div>' : ""}</div></section>`);
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(epPage(`<section class="ep-card ep-message"><h2>Analytics service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`), title, subtitle);
  }
}

function renderPlatformArchitecturePage() {
  const domains = [
    ["Browser application and API", "Node.js 22 · Express · static browser UI · authenticated account and tenant APIs", "Application"],
    ["EduPilot database", "PostgreSQL 16 · account, learning, billing, operation, and audit records", "Provision separately"],
    ["Home School administration", "Super Admin workspace with its own homeschool_service PostgreSQL database", "Integrated app"],
    ["User file submissions", "New file submissions are disabled; previously stored files remain access-controlled", "Disabled"],
    ["Encrypted database backups", "pg_dump custom archives · AES-256-GCM · 30-day local retention · CLI restore", "Operator workflow"],
  ];
  const stack = [
    ["Runtime", "Node.js 22 and Express 5"],
    ["Database", "Separately provisioned PostgreSQL with EduPilot and Home School databases"],
    ["File submissions", "New profile-photo, document, curriculum, content, and attachment uploads are disabled"],
    ["Backup format", "PostgreSQL custom dump encrypted using AES-256-GCM"],
    ["Deployment", "No Docker or Compose configuration is included in this repository"],
  ];
  return `<div class="sample-banner">${icon("shield")}<span>This architecture preview describes application components, not a provisioned deployment. Configure production TLS, secrets, access controls, monitoring, database services, and backups separately.</span></div><section class="panel">${cardHeader("Application components", '<span class="subtle-label">DEPLOYMENT INDEPENDENT</span>')}<div class="spec-record-list">${domains.map(([title, detail, status]) => renderHomeOperationsRecord(title, detail, status)).join("")}</div></section><section class="panel">${cardHeader("Operational requirements")}<div class="spec-record-list">${stack.map(([title, detail]) => renderHomeOperationsRecord(title, detail, "Must be provisioned")).join("")}</div></section><div class="adaptive-profile-grid"><section class="panel">${cardHeader("Operational controls and limits")}<div class="spec-record-list">${renderHomeOperationsRecord("User file submissions", "New file submissions are disabled; previously stored files remain available through existing access checks.", "Disabled")}${renderHomeOperationsRecord("Database backups", "Both configured PostgreSQL databases are encrypted, retained for 30 days, and verified before CLI restore.", "Local operator only")}${renderHomeOperationsRecord("Authorization", "Application APIs enforce roles and account/tenant filters; PostgreSQL row-level security and independent tenant-isolation certification are not configured.", "Application enforced")}</div></section><section class="panel">${cardHeader("Deployment responsibilities")}<div class="spec-record-list">${renderHomeOperationsRecord("Public hosting and TLS", "Configure a public domain, certificate issuance, edge proxy, and secret manager separately.", "Not provisioned")}${renderHomeOperationsRecord("Monitoring and alerting", "External telemetry, incident response, and managed-service SLAs are not included.", "Not provisioned")}</div></section></div><section class="panel">${cardHeader("Architecture export")}<p class="report-copy">Download the documented local components and deployment responsibilities as JSON for review.</p><button class="secondary-button" type="button" data-action="export-platform-architecture">Download architecture snapshot</button></section>`;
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
  return `<div class="sample-banner">${icon("shield")}<span>Delivery status reflects what is implemented in this local repository. It is not a funded or scheduled commercial roadmap. Predictions and automated decisions require validation and adult oversight.</span></div><section class="panel">${cardHeader("Product phases and actual status", '<span class="subtle-label">12 PHASES · LOCAL LIMITATIONS SHOWN</span>')}<div class="spec-record-list">${phases.map(([phase, title, status, detail]) => renderHomeOperationsRecord(`Phase ${phase} · ${title}`, detail, status)).join("")}</div></section><section class="panel">${cardHeader("Foundation services")}<div class="adaptive-profile-grid"><div>${renderHomeOperationsRecord("Learning Intelligence Engine", "No validated mastery or prerequisite inference is deployed.", "Planned")}</div><div>${renderHomeOperationsRecord("Adaptive Decision Engine", "Recommendations require adult review; autonomous learner decisions are not deployed.", "Limited local preview")}</div><div>${renderHomeOperationsRecord("Achievement and Motivation Engine", "Account-backed rewards exist, but have no cash value and do not certify achievement.", "Limited local feature")}</div></div></section><section class="panel">${cardHeader("Roadmap export")}<p class="report-copy">Export the implemented, partial, and planned 12-phase status snapshot.</p><button class="secondary-button" type="button" data-action="export-development-roadmap">Download roadmap snapshot</button></section>`;
}

function renderLiveStudentOptions(students, inputName, selectedIds = []) {
  const selected = new Set(selectedIds.map(Number));
  if (!students.length) return '<p class="ep-empty-line">No connected learners are available yet. Accept connection requests first.</p>';
  return students.map((student) => {
    const name = String(student.name || "");
    return `<label class="live-student-option" data-live-student-name="${escapeHtml(name.toLocaleLowerCase())}"><input type="checkbox" name="${inputName}" value="${Number(student.id)}" ${selected.has(Number(student.id)) ? "checked" : ""}><span>${escapeHtml(name)}</span></label>`;
  }).join("");
}

function renderLiveClassMessages() {
  const list = document.querySelector("#live-class-chat-messages");
  if (!list) return;
  const messages = liveClassDetailCache?.messages || [];
  list.innerHTML = messages.map((entry) => `<article class="live-chat-message"><strong>${escapeHtml(entry.user_name || "Participant")}</strong><p>${escapeHtml(entry.message)}</p><small>${escapeHtml(new Date(entry.created_at).toLocaleTimeString())}</small></article>`).join("")
    || '<p class="ep-empty-line">No class messages yet.</p>';
  list.scrollTop = list.scrollHeight;
}

function renderLiveRoomSignals() {
  const signals = document.querySelector("#live-room-signals");
  if (!signals) return;
  const hands = [...liveRaisedHands.entries()].map(([id, name]) =>
    `<span class="ep-badge ep-tone-orange" data-hand-user="${id}">${escapeHtml(name)} raised hand</span>`).join("");
  const reactions = liveRoomReactions.map((entry) =>
    `<span class="live-reaction" title="${escapeHtml(entry.name)}">${escapeHtml(entry.reaction)} ${escapeHtml(entry.name)}</span>`).join("");
  signals.innerHTML = `${hands}${reactions}`;
}

function renderEducatorBatchForm(batch = null) {
  const members = Array.isArray(batch?.students) ? batch.students.map((student) => Number(student.id)) : [];
  return `<form class="ep-form educator-batch-form" data-form="educator-batch-save" data-batch-id="${escapeHtml(batch?.id || "")}"><label class="ep-field"><span>Batch name</span><input name="name" maxlength="80" value="${escapeHtml(batch?.name || "")}" placeholder="For example: Class 5 · Morning" required></label><label class="ep-field"><span>Search connected learners</span><input type="search" data-live-student-search placeholder="Search by learner name"></label><div class="live-student-picker">${renderLiveStudentOptions(liveEducatorRosterCache, "learnerIds", members)}</div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">${batch ? "Save batch changes" : "Create batch"}</button></div></form>`;
}

function renderEducatorConnectionPanel() {
  const requests = liveConnectionRequestsCache.length
    ? liveConnectionRequestsCache.map((request) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(request.learner_name)}</strong><small>Request from ${escapeHtml(request.requested_by_name)} · ${escapeHtml(request.requested_by_role)}${request.request_message ? ` · ${escapeHtml(request.request_message)}` : ""}</small></span><div class="ep-actions"><button class="ep-button ep-button-secondary" type="button" data-action="review-educator-connection" data-connection-id="${escapeHtml(request.id)}" data-connection-status="accepted">Accept</button><button class="ep-button ep-button-secondary" type="button" data-action="review-educator-connection" data-connection-id="${escapeHtml(request.id)}" data-connection-status="declined">Decline</button></div></article>`).join("")
    : '<p class="ep-empty-line">No pending learner connection requests.</p>';
  const batches = liveBatchesCache.length
    ? liveBatchesCache.map((batch) => {
      const students = Array.isArray(batch.students) ? batch.students : [];
      return `<details class="ep-item-card"><summary>${escapeHtml(batch.name)} · ${students.length} learners</summary>${renderEducatorBatchForm(batch)}</details>`;
    }).join("")
    : '<p class="ep-empty-line">No batches created yet.</p>';
  const connectedLearners = liveUserConnectionsCache.filter((connection) => connection.status === "accepted").map((connection) => {
    const academic = connection.learner_profile?.academicProfile || {};
    const subjects = Array.isArray(academic.subjects) ? academic.subjects.join(", ") : String(academic.subjects || "Not provided");
    const guardians = Array.isArray(connection.learner_profile?.guardians) ? connection.learner_profile.guardians : [];
    return `<article class="ep-item-card"><h3>${escapeHtml(connection.learner_name)}</h3>
      <p><strong>Parent/guardian:</strong> ${guardians.map((guardian) => `${escapeHtml(guardian.name)} · ${escapeHtml(guardian.relationship)}`).join(", ") || "No linked guardian"}</p>
      <p><strong>Board / curriculum:</strong> ${escapeHtml(academic.board || "Not selected")} · ${escapeHtml(academic.curriculum || "Not selected")} · ${escapeHtml(classText(academic.grade) || "—")}</p>
      <p><strong>Subjects:</strong> ${escapeHtml(subjects)}</p>
      ${renderEducatorConnectionThread(connection, true)}
      ${renderEducatorDemoRequests(connection, true)}
    </article>`;
  }).join("") || '<p class="ep-empty-line">Accept a learner connection to view their shared academic profile and communicate with the family.</p>';
  return `<section class="ep-panel">${panelHeader("Learner connection requests")}<div class="ep-card ep-panel-body"><p class="ep-caption">Only the learner name and the connection note are shown before acceptance. Accepted connections share the learner's academic profile (not DOB or contact details) and linked guardian names.</p><div class="ep-record-list">${requests}</div></div></section><section class="ep-panel">${panelHeader("Connected learner and family workspace")}<div class="ep-card ep-panel-body"><div class="ep-record-list">${connectedLearners}</div></div></section><section class="ep-panel">${panelHeader("Manage learner batches")}<div class="ep-card ep-panel-body"><p class="ep-caption">Create or update batches with up to 100 learners. Only students whose connection you accepted can be added.</p>${renderEducatorBatchForm()}<div class="ep-record-list">${batches}</div></div></section>`;
}

function renderEducatorConnectionThread(connection, educator) {
  const messages = Array.isArray(connection.messages) ? connection.messages : [];
  const rows = messages.map((message) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(message.senderName || "Connection member")}</strong><small>${escapeHtml(message.message)} · ${escapeHtml(new Date(message.createdAt).toLocaleString())}</small></span></article>`).join("");
  return `<details class="ep-disclosure"><summary>Connection messages · ${messages.length}</summary><div class="ep-record-list">${rows || '<p class="ep-empty-line">No messages yet.</p>'}</div><form class="ep-form" data-form="educator-connection-message" data-connection-id="${escapeHtml(connection.id)}"><label class="ep-field"><span>Message to ${educator ? "the learner and linked family" : "the educator"}</span><textarea name="message" maxlength="4000" rows="2" required></textarea></label><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Send message</button></div></form></details>`;
}

function renderEducatorDemoRequests(connection, educator) {
  const requests = Array.isArray(connection.demo_classes) ? connection.demo_classes : [];
  if (!requests.length && !educator) return "";
  const rows = requests.map((request) => {
    const preferredAt = new Date(request.preferredAt);
    const requestDetails = `<div class="educator-class-request-details"><div class="ep-record-copy"><strong>${escapeHtml(request.subject)} · introductory class</strong><small>${escapeHtml(request.status)}${request.scheduledAt ? ` · ${escapeHtml(new Date(request.scheduledAt).toLocaleString())} · ${escapeHtml(request.durationMinutes)} min` : ` · requested ${escapeHtml(Number.isNaN(preferredAt.getTime()) ? request.preferredAt : preferredAt.toLocaleString())}`}${request.note ? ` · ${escapeHtml(request.note)}` : ""}${request.teacherNote ? ` · ${escapeHtml(request.teacherNote)}` : ""}</small></div>${request.liveClassId ? '<a class="ep-button ep-button-secondary" href="#live-classes">View scheduled class</a>' : ""}</div>`;
    if (educator && request.status === "pending") {
      return `<article class="educator-class-request-card"><header>${requestDetails}<span class="ep-badge ep-tone-orange">Pending response</span></header>
        <form class="ep-form educator-class-response-form" data-form="educator-demo-class-response" data-request-id="${escapeHtml(request.id)}"><div class="ep-fields">
          <label class="ep-field"><span>Schedule time (required to accept)</span><input name="scheduledAt" type="datetime-local" value="${escapeHtml(new Date(Date.now() + 86400000).toISOString().slice(0, 16))}"></label>
          <label class="ep-field"><span>Duration</span><select name="durationMinutes"><option>15</option><option selected>30</option><option>45</option><option>60</option></select></label>
          <label class="ep-field"><span>Reply note (optional)</span><input name="teacherNote" maxlength="1000"></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit" name="decision" value="accepted">Accept and schedule free class</button><button class="ep-button ep-button-secondary" type="submit" name="decision" value="declined">Decline</button></div></form></article>`;
    }
    return `<article class="educator-class-request-card"><header>${requestDetails}<span class="ep-badge ${request.status === "accepted" ? "ep-tone-green" : "ep-tone-slate"}">${escapeHtml(request.status)}</span></header></article>`;
  }).join("");
  return `<details class="ep-disclosure"><summary>Introductory class requests · ${requests.length}</summary><div class="ep-record-list">${rows || '<p class="ep-empty-line">No introductory class requests.</p>'}</div></details>`;
}

function renderFamilyEducatorConnectionPanel(role) {
  const connectionRows = liveUserConnectionsCache.length
    ? liveUserConnectionsCache.map((connection) => `<article class="ep-item-card"><strong>${escapeHtml(connection.learner_name)} · ${escapeHtml(connection.teacher_name)}</strong><p>Connection ${escapeHtml(connection.status)}${connection.request_message ? ` · ${escapeHtml(connection.request_message)}` : ""}</p><span class="ep-badge ${connection.status === "accepted" ? "ep-tone-green" : connection.status === "pending" ? "ep-tone-orange" : "ep-tone-slate"}">${escapeHtml(connection.status)}</span>${connection.status === "accepted" ? `${connection.educator_profile ? `<div class="learner-private-profile"><p><strong>Educator profile:</strong> ${escapeHtml(connection.educator_profile.profile?.professionalTitle || connection.educator_profile.role)} · ${escapeHtml(connection.educator_profile.profile?.subject || "Subject not listed")}</p><p>${escapeHtml(connection.educator_profile.profile?.bio || "")}</p></div>` : ""}${renderEducatorConnectionThread(connection, false)}${renderEducatorDemoRequests(connection, false)}` : ""}</article>`).join("")
    : '<p class="ep-empty-line">No educator connections requested yet.</p>';
  const educators = liveEducatorsCache.map((educator) => {
    const roleLabel = educator.role === "teacher" || educator.secondary_role === "teacher" ? "Teacher" : "Tutor";
    const profile = educator.profile || {};
    const courses = Array.isArray(educator.courses) ? educator.courses : [];
    const links = liveUserConnectionsCache.filter((item) => Number(item.teacher_id) === Number(educator.id));
    const courseRows = courses.map((course) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml(course.subject)} · Grade ${escapeHtml(course.grade)} · ${escapeHtml(course.curriculum)}${course.description ? ` · ${escapeHtml(course.description)}` : ""}</small></span></article>`).join("");
    const demoSubjects = [...new Set(courses.map((course) => course.subject).filter(Boolean))];
    const learners = role === "parent"
      ? liveFamilyLearnersCache
      : [{ id: currentApiUser()?.id, name: currentApiUser()?.name || "My account" }];
    const learnerWorkspaces = learners.map((learner) => {
      const connection = links.find((item) => Number(item.learner_id) === Number(learner.id));
      if (connection?.status === "accepted") {
        const demoForm = `<form class="ep-form" data-form="educator-demo-class-request" data-connection-id="${escapeHtml(connection.id)}"><div class="ep-fields"><label class="ep-field"><span>Subject</span><input name="subject" maxlength="80" list="educator-subjects-${Number(educator.id)}-${Number(learner.id)}" value="${escapeHtml(demoSubjects[0] || "")}" required></label><datalist id="educator-subjects-${Number(educator.id)}-${Number(learner.id)}">${demoSubjects.map((subject) => `<option value="${escapeHtml(subject)}"></option>`).join("")}</datalist><label class="ep-field"><span>Preferred date and time</span><input name="preferredAt" type="datetime-local" required></label><label class="ep-field"><span>Note (optional)</span><textarea name="note" maxlength="1000" rows="2"></textarea></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Request a no-charge introductory class</button></div></form>`;
        return `<section class="learner-connection-workspace"><h4>${escapeHtml(learner.name)} · Connected</h4>${renderEducatorConnectionThread(connection, false)}${demoForm}${renderEducatorDemoRequests(connection, false)}</section>`;
      }
      if (connection?.status === "pending") {
        return `<section class="learner-connection-workspace"><h4>${escapeHtml(learner.name)}</h4><span class="ep-badge ep-tone-orange">Connection pending</span></section>`;
      }
      return `<section class="learner-connection-workspace"><h4>${escapeHtml(learner.name)}</h4><form class="ep-form" data-form="educator-connection-request"><input type="hidden" name="teacherId" value="${Number(educator.id)}"><input type="hidden" name="learnerId" value="${Number(learner.id)}"><label class="ep-field"><span>Introductory message (optional)</span><textarea name="message" maxlength="1000" rows="2" placeholder="Tell the educator what support you are looking for."></textarea></label><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Request connection</button></div></form></section>`;
    }).join("") || '<p class="ep-empty-line">Add an approved learner account before requesting a connection.</p>';
    return `<article class="ep-item-card"><h3>${escapeHtml(educator.name)} · ${roleLabel}</h3>
      <p><strong>${escapeHtml(profile.professionalTitle || roleLabel)}</strong>${profile.city ? ` · ${escapeHtml(profile.city)}` : ""}${profile.timezone ? ` · ${escapeHtml(profile.timezone)}` : ""}</p>
      <p>${escapeHtml(profile.bio || "Approved educator profile. Contact them to discuss learning support.")}</p>
      <p><strong>Subjects:</strong> ${escapeHtml(profile.subject || [...new Set(courses.map((course) => course.subject))].join(", ") || "Not listed")} · <strong>Qualification:</strong> ${escapeHtml(profile.qualification || "Not listed")}${profile.experienceYears != null ? ` · ${escapeHtml(profile.experienceYears)} years experience` : ""}</p>
      <details class="ep-disclosure"><summary>View published courses · ${courses.length}</summary><div class="ep-record-list">${courseRows || '<p class="ep-empty-line">No published courses are currently listed for this educator.</p>'}</div></details>
      ${learnerWorkspaces}
    </article>`;
  }).join("") || '<p class="ep-empty-line">No approved educators are available in this workspace yet.</p>';
  return `<section class="ep-panel">${panelHeader("Find a teacher or tutor")}<div class="ep-card ep-panel-body"><p class="ep-caption">Review verified educator profiles and published course summaries, then request a connection. Child academic details and direct communication become available only after the educator accepts. Do not send sensitive personal information in messages.</p><div class="ep-record-list">${educators}</div></div></section><section class="ep-panel">${panelHeader("Your family educator connections")}<div class="ep-card ep-panel-body"><div class="ep-record-list">${connectionRows}</div></div></section>`;
}

function renderLiveClassCard(item) {
  const start = new Date(item.scheduled_at);
  const live = item.status === "live";
  const closed = ["cancelled", "ended"].includes(item.status);
  const tone = live ? "red" : closed ? "slate" : "blue";
  const chip = live
    ? '<span class="ep-live-chip"><i aria-hidden="true"></i>LIVE</span>'
    : `<span class="ep-badge ep-tone-${tone}">${escapeHtml(item.status.charAt(0).toUpperCase() + item.status.slice(1))}</span>`;
  return `<article class="ep-item-card ep-class-card ep-class-${escapeHtml(item.status)}"><div><div class="ep-class-card-top"><span class="ep-record-mark ep-tone-${tone}">${icon(live ? "play" : closed ? "clock" : "calendar")}</span>${chip}</div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.subject)} · ${escapeHtml(item.teacher_name || "Your class teacher")}${item.batch_name ? ` · ${escapeHtml(item.batch_name)}` : ""}</p><small>${escapeHtml(Number.isNaN(start.getTime()) ? item.scheduled_at : start.toLocaleString())} · ${Number(item.duration_minutes)} minutes${Number(item.recurrence_count) > 1 ? ` · ${Number(item.recurrence_index)}/${Number(item.recurrence_count)} recurring` : ""}</small>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}</div><button class="ep-button ep-button-secondary" type="button" data-action="select-live-class" data-class-id="${escapeHtml(item.id)}">Open class ${icon("arrow")}</button></article>`;
}

function renderLiveLearningPage(route) {
  if (!["live-classes", "class-details", "classroom", "recordings"].includes(route)) return null;
  const account = currentApiUser();
  if (!account) return { content: '<section class="ep-card ep-message"><h2>Sign in to use live classes</h2><p>Class schedules and attendance belong to your account.</p><a class="ep-button ep-button-primary" href="#login">Sign in</a></section>', subtitle: "REAL-TIME CLASSROOM" };
  const role = account.role;
  const selectedClass = liveClassesCache.find((item) => item.id === activeLiveClassId);
  const teacher = ["teacher", "tutor"].includes(role);
  const classRows = liveClassesCache.length
    ? liveClassesCache.map(renderLiveClassCard).join("")
    : '<p class="ep-empty-line">No live classes have been scheduled for this account yet.</p>';
  const now = Date.now();
  const upcomingClasses = liveClassesCache.filter((item) => item.status === "scheduled" && new Date(item.scheduled_at).getTime() >= now);
  const inProgressClasses = liveClassesCache.filter((item) => item.status === "live");
  const pastClasses = liveClassesCache.filter((item) => item.status === "ended" || item.status === "cancelled"
    || (item.status === "scheduled" && new Date(item.scheduled_at).getTime() < now));
  const classGroups = `${inProgressClasses.length ? `<section class="ep-panel">${panelHeader("Live now", epBadge(`${inProgressClasses.length} live`, "red"), "live class")}<div class="ep-card ep-panel-body"><div class="ep-class-grid">${inProgressClasses.map(renderLiveClassCard).join("")}</div></div></section>` : ""}<section class="ep-panel">${panelHeader("Upcoming classes", "", "calendar")}<div class="ep-card ep-panel-body"><div class="ep-class-grid">${upcomingClasses.length ? upcomingClasses.map(renderLiveClassCard).join("") : '<p class="ep-empty-line">No upcoming classes.</p>'}</div></div></section><section class="ep-panel">${panelHeader("Past and cancelled", "", "results awaiting review")}<div class="ep-card ep-panel-body"><div class="ep-class-grid">${pastClasses.length ? pastClasses.map(renderLiveClassCard).join("") : '<p class="ep-empty-line">No past classes.</p>'}</div></div></section>`;
  const batchOptions = liveBatchesCache.map((batch) => `<option value="${escapeHtml(batch.id)}">${escapeHtml(batch.name)} · ${Array.isArray(batch.students) ? batch.students.length : 0} learners</option>`).join("");
  const createClassForm = teacher ? `<section class="ep-panel">${panelHeader("Schedule a live class")}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="live-class-create"><div class="ep-fields"><label class="ep-field"><span>Class title</span><input name="title" maxlength="120" required></label><label class="ep-field"><span>Subject</span><input name="subject" maxlength="80" required></label><label class="ep-field"><span>Start date and time</span><input name="scheduledAt" type="datetime-local" required></label><label class="ep-field"><span>Duration (minutes)</span><input name="durationMinutes" type="number" min="15" max="180" value="45" required></label><label class="ep-field"><span>Repeat</span><select name="recurrenceFrequency"><option value="none">Does not repeat</option><option value="weekly">Weekly</option><option value="biweekly">Every two weeks</option></select></label><label class="ep-field"><span>Number of sessions (max 12)</span><input name="recurrenceCount" type="number" min="1" max="12" value="1"></label><label class="ep-field"><span>Batch</span><select name="batchId" data-live-batch-select><option value="">Choose individual learners</option>${batchOptions}</select></label><label class="ep-field"><span>Search connected learners</span><input type="search" data-live-student-search placeholder="Search by learner name"></label></div><label class="ep-field"><span>Description</span><textarea name="description" rows="2" maxlength="3000"></textarea></label><label class="ep-field"><span>Agenda / preparation notes</span><textarea name="agenda" rows="3" maxlength="5000"></textarea></label><fieldset class="live-material-links"><legend>Pre-class materials (HTTPS links only)</legend><div class="ep-fields"><label class="ep-field"><span>Material title</span><input name="attachmentTitle" maxlength="120" placeholder="Optional"></label><label class="ep-field"><span>Material URL</span><input name="attachmentUrl" type="url" pattern="https://.*" maxlength="2000" placeholder="https://..."></label></div></fieldset><p class="ep-caption">Select up to 99 learners; the teacher is the 100th room participant. Recurring sessions are created separately so each can be managed independently.</p><div class="live-student-picker">${renderLiveStudentOptions(liveEducatorRosterCache, "studentIds")}</div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-primary" type="submit">Schedule class</button></div></form></div></section>` : "";
  const classRecord = liveClassDetailCache?.class?.id === activeLiveClassId ? liveClassDetailCache : null;
  const invitedLearnerIds = (classRecord?.participants || [])
    .filter((participant) => Number(participant.id) !== Number(account.id))
    .map((participant) => Number(participant.id));
  const attachmentsMarkup = Array.isArray(classRecord?.class?.attachments)
    ? classRecord.class.attachments.map((item) => `<li><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a></li>`).join("")
    : "";
  const participantRows = (classRecord?.participants || []).map((participant) => {
    const waiting = participant.room_status === "waiting";
    const status = participant.room_status === "teacher" ? "Teacher"
      : waiting ? "Waiting for admission"
        : participant.room_status === "admitted" ? participant.online ? "In class" : "Admitted"
          : participant.room_status || (participant.left_at ? "Left" : "Invited");
    const controls = teacher && selectedClass?.is_teacher && participant.room_status !== "teacher"
      ? waiting
        ? `<button class="ep-button ep-button-secondary" type="button" data-action="admit-live-participant" data-user-id="${Number(participant.id)}" data-decision="admitted">Admit</button><button class="ep-button ep-button-secondary" type="button" data-action="admit-live-participant" data-user-id="${Number(participant.id)}" data-decision="denied">Decline</button>`
        : participant.online
          ? `<button class="ep-button ep-button-secondary" type="button" data-action="control-live-participant" data-user-id="${Number(participant.id)}" data-control="mute">Mute</button><button class="ep-button ep-button-secondary" type="button" data-action="control-live-participant" data-user-id="${Number(participant.id)}" data-control="remove">Remove</button>`
          : ""
      : "";
    return `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(participant.name)}</strong><small>${escapeHtml(status)}${participant.joined_at ? ` · Joined ${escapeHtml(new Date(participant.joined_at).toLocaleString())}` : ""}${participant.left_at ? ` · Left ${escapeHtml(new Date(participant.left_at).toLocaleString())}` : ""}${participant.seconds_attended ? ` · ${Math.floor(Number(participant.seconds_attended) / 60)} min attended` : ""}</small></span><div class="ep-actions">${controls}</div></article>`;
  }).join("");
  const roomControls = teacher && selectedClass?.is_teacher && selectedClass.status === "live"
    ? `<div class="ep-actions"><button class="ep-button ep-button-secondary" type="button" data-action="control-live-room" data-control="${classRecord?.class?.room_locked ? "unlock" : "lock"}">${classRecord?.class?.room_locked ? "Unlock room" : "Lock room"}</button><button class="ep-button ep-button-secondary" type="button" data-action="control-live-room" data-control="${classRecord?.class?.whiteboard_locked ? "whiteboard-unlock" : "whiteboard-lock"}">${classRecord?.class?.whiteboard_locked ? "Unlock whiteboard" : "Lock whiteboard"}</button></div>`
    : "";
  const followupRows = (classRecord?.followups || []).map((item) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.description || "Follow-up resource")}${item.due_at ? ` · Due ${escapeHtml(new Date(item.due_at).toLocaleString())}` : ""}${item.resource_url ? ` · <a href="${escapeHtml(item.resource_url)}" target="_blank" rel="noopener noreferrer">Open resource</a>` : ""}</small></span>${teacher && selectedClass?.is_teacher ? `<button class="ep-button ep-button-secondary" type="button" data-action="delete-live-followup" data-followup-id="${escapeHtml(item.id)}">Delete</button>` : ""}</article>`).join("");
  const followupsPanel = teacher && selectedClass?.is_teacher
    ? `<section class="ep-card ep-message"><h3>Post-class follow-up</h3><form class="ep-form" data-form="live-class-followup" data-class-id="${escapeHtml(selectedClass.id)}"><div class="ep-fields"><label class="ep-field"><span>Title</span><input name="title" maxlength="120" required></label><label class="ep-field"><span>Due date (optional)</span><input name="dueAt" type="datetime-local"></label><label class="ep-field"><span>HTTPS material link (optional)</span><input name="resourceUrl" type="url" pattern="https://.*" maxlength="2000"></label></div><label class="ep-field"><span>Description / assignment</span><textarea name="description" rows="2" maxlength="2000"></textarea></label><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">Share follow-up with class</button></div></form><div class="ep-record-list">${followupRows || '<p class="ep-empty-line">No follow-ups have been shared.</p>'}</div></section>`
    : followupRows ? `<section class="ep-card ep-message"><h3>Class follow-up</h3><div class="ep-record-list">${followupRows}</div></section>` : "";
  const participantsPanel = selectedClass
    ? `<section class="ep-panel">${panelHeader("Class roster and attendance")}<div class="ep-card ep-panel-body">${roomControls}<div class="ep-record-list">${participantRows || '<p class="ep-empty-line">No learners are invited.</p>'}</div></div></section>`
    : "";
  const management = teacher && selectedClass?.is_teacher && selectedClass.status === "scheduled"
    ? `<section class="ep-card ep-message"><details class="ep-disclosure"><summary>Edit schedule, learners, agenda and materials</summary><form class="ep-form" data-form="live-class-edit" data-class-id="${escapeHtml(selectedClass.id)}"><div class="ep-fields"><label class="ep-field"><span>Title</span><input name="title" maxlength="120" value="${escapeHtml(selectedClass.title)}" required></label><label class="ep-field"><span>Subject</span><input name="subject" maxlength="80" value="${escapeHtml(selectedClass.subject)}" required></label><label class="ep-field"><span>Date and time</span><input name="scheduledAt" type="datetime-local" value="${escapeHtml(new Date(selectedClass.scheduled_at).toISOString().slice(0, 16))}" required></label><label class="ep-field"><span>Duration</span><input name="durationMinutes" type="number" min="15" max="180" value="${Number(selectedClass.duration_minutes)}" required></label></div><label class="ep-field"><span>Description</span><textarea name="description" maxlength="3000">${escapeHtml(selectedClass.description || "")}</textarea></label><label class="ep-field"><span>Agenda</span><textarea name="agenda" maxlength="5000">${escapeHtml(selectedClass.agenda || "")}</textarea></label><fieldset><legend>Pre-class materials</legend><label class="ep-field"><span>Material title</span><input name="attachmentTitle" maxlength="120" value="${escapeHtml(classRecord?.class?.attachments?.[0]?.title || "")}"></label><label class="ep-field"><span>HTTPS URL</span><input name="attachmentUrl" type="url" pattern="https://.*" maxlength="2000" value="${escapeHtml(classRecord?.class?.attachments?.[0]?.url || "")}"></label></fieldset><label class="ep-field"><span>Connected learners</span><input type="search" data-live-student-search placeholder="Search learner"></label><div class="live-student-picker">${renderLiveStudentOptions(liveEducatorRosterCache, "studentIds", invitedLearnerIds)}</div><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">Save changes and notify family</button><button class="ep-button ep-button-secondary" type="button" data-action="cancel-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Cancel class</button></div></form></details></section>`
    : "";
  const connectionWorkflow = teacher
    ? renderEducatorConnectionPanel()
    : ["student", "parent"].includes(role) ? renderFamilyEducatorConnectionPanel(role) : "";
  const classError = liveClassLoadError ? `<p class="form-feedback" role="alert">Live class schedule unavailable: ${escapeHtml(liveClassLoadError)}</p>` : "";
  const calendar = `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("video")}<span>${role === "parent" ? "View linked learners' class schedules, attendance, shared materials, and consent requests. Parents cannot join live rooms or view private learner resources." : "Classrooms include admission controls, chat, whiteboard, follow-ups, and recording with everyone's consent."}</span></div>${classError}${role === "parent" ? `${classGroups}${connectionWorkflow}` : `${connectionWorkflow}${createClassForm}${classGroups}`}`;
  const details = !selectedClass
    ? `<section class="ep-panel">${panelHeader("Choose a class")}<div class="ep-card ep-panel-body"><div class="ep-record-list">${classRows}</div></div></section>`
    : `<section class="ep-panel live-workflow-panel">${panelHeader(escapeHtml(selectedClass.title), `<span class="ep-panel-note">${escapeHtml(selectedClass.status.toUpperCase())}</span>`)}<div class="ep-card ep-panel-body"><p class="ep-caption">${escapeHtml(selectedClass.subject)} · ${escapeHtml(selectedClass.teacher_name || "Your class teacher")} · ${new Date(selectedClass.scheduled_at).toLocaleString()} · ${Number(selectedClass.duration_minutes)} minutes</p>${selectedClass.description ? `<p>${escapeHtml(selectedClass.description)}</p>` : ""}${selectedClass.agenda ? `<details><summary>Class agenda and preparation</summary><p>${escapeHtml(selectedClass.agenda)}</p></details>` : ""}${attachmentsMarkup ? `<h4>Class materials</h4><ul>${attachmentsMarkup}</ul>` : ""}<div class="ep-actions">${teacher && selectedClass.is_teacher && selectedClass.status === "scheduled" ? `<button class="ep-button ep-button-primary" type="button" data-action="preview-live-devices" data-class-id="${escapeHtml(selectedClass.id)}">Device &amp; connection check</button><button class="ep-button ep-button-primary" type="button" data-action="start-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Start class</button><button class="ep-button ep-button-secondary" type="button" data-action="cancel-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Cancel class</button>` : ""}${selectedClass.status === "live" && role !== "parent" ? `<button class="ep-button ep-button-primary" type="button" data-action="join-live-class" data-class-id="${escapeHtml(selectedClass.id)}">Join live classroom</button>` : selectedClass.status === "scheduled" ? '<span class="ep-badge ep-tone-orange">Waiting for the teacher to start</span>' : selectedClass.status === "ended" ? '<span class="ep-badge ep-tone-slate">This class has ended</span>' : selectedClass.status === "cancelled" ? '<span class="ep-badge ep-tone-slate">This class was cancelled</span>' : ""}<a class="ep-button ep-button-secondary" href="#recordings">View attendance &amp; recordings</a>${role === "parent" ? '<a class="ep-button ep-button-secondary" href="#classroom">View shared materials</a>' : ""}</div></div></section>${management}${participantsPanel}${followupsPanel}${teacher && selectedClass.is_teacher && selectedClass.status === "scheduled" ? `<section class="ep-panel" id="live-device-preview">${panelHeader("Device and connection check")}<div class="ep-card ep-panel-body"><div class="ep-fields"><label class="ep-field"><span>Camera</span><select id="live-camera-device"><option value="">Default camera</option></select></select></label><label class="ep-field"><span>Microphone</span><select id="live-microphone-device"><option value="">Default microphone</option></select></label><label class="ep-field"><span>Speaker</span><select id="live-speaker-device"><option value="">Default speaker</option></select></label></div><video id="live-device-preview-video" autoplay muted playsinline></video><p id="live-device-preview-status" role="status">Camera, microphone, and network checks require your browser's explicit permission.</p><button class="ep-button ep-button-secondary" type="button" data-action="stop-live-device-preview">Stop preview</button></div></section>` : ""}`;
  let classroom = role === "parent"
    ? !selectedClass
      ? `<section class="ep-card ep-message"><h2>Select a class first</h2><a class="ep-button ep-button-primary" href="#live-classes">Open linked learner classes</a></section>`
      : `<section class="ep-panel classroom-live-panel" id="parent-class-materials" data-class-id="${escapeHtml(selectedClass.id)}">${panelHeader(`${escapeHtml(selectedClass.title)} · shared materials`, '<span class="ep-panel-note">READ ONLY</span>')}<div class="ep-card ep-panel-body"><div class="ep-family-record-head ep-classroom-summary"><span class="ep-record-mark ep-tone-${selectedClass.status === "live" ? "red" : "blue"}">${icon("video")}</span><span class="ep-record-copy"><strong>${escapeHtml(selectedClass.title)}</strong><small>${escapeHtml(selectedClass.subject)} · ${escapeHtml(selectedClass.teacher_name || "Class teacher")}</small></span>${selectedClass.status === "live" ? '<span class="ep-live-chip"><i aria-hidden="true"></i>LIVE</span>' : epBadge(selectedClass.status[0].toUpperCase() + selectedClass.status.slice(1), selectedClass.status === "ended" ? "slate" : "blue")}</div>${epMetaChips([["calendar", new Date(selectedClass.scheduled_at).toLocaleString()], ["clock", `${Number(selectedClass.duration_minutes)} minutes`], ["eye", "View only for parents"]])}<p class="ep-caption">These materials are shared with the class. Your parent account cannot join the meeting or view learner-private notes and sketches.</p><section class="live-tool-panel"><h3 class="ep-thread-title">${icon("file")}<span>Shared class document</span></h3><textarea data-live-resource="document" rows="10" readonly placeholder="Nothing has been added to the shared document yet." aria-label="Read-only shared class document">${escapeHtml(String(liveClassResources.document?.text || ""))}</textarea><div id="live-document-preview" class="live-document-preview" aria-label="Formatted shared document preview"></div></section><section class="live-tool-panel"><h3 class="ep-thread-title">${icon("presentation")}<span>Shared digital whiteboard</span></h3><canvas class="live-drawing-canvas" data-live-canvas="whiteboard" width="1000" height="500" aria-label="Read-only shared classroom whiteboard"></canvas></section><div class="ep-actions"><a class="ep-button ep-button-secondary" href="#class-details">Class details</a><a class="ep-pill-link" href="#recordings">Learner attendance</a></div></div></section>`
    : !selectedClass
    ? `<section class="ep-card ep-message"><h2>Select a class first</h2><a class="ep-button ep-button-primary" href="#live-classes">Open your classes</a></section>`
    : `<section class="ep-panel classroom-live-panel" id="live-classroom" data-class-id="${escapeHtml(selectedClass.id)}">${panelHeader(escapeHtml(selectedClass.title), `<span id="live-room-status" class="ep-panel-note">${joinedLiveClassId === selectedClass.id ? "CONNECTED" : escapeHtml(selectedClass.status.toUpperCase())}</span>`)}<div class="ep-card ep-panel-body"><div class="live-video-grid" id="live-video-grid"><video id="live-local-video" autoplay playsinline muted></video><div class="live-local-label">You</div></div><div class="classroom-controls live-media-controls"><button class="ep-button ep-button-secondary" type="button" data-action="join-live-class" data-class-id="${escapeHtml(selectedClass.id)}" ${joinedLiveClassId === selectedClass.id ? "hidden" : ""}>Join and enable camera/mic</button><button class="ep-button ep-button-secondary" type="button" data-action="toggle-live-camera" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Turn camera off</button><button class="ep-button ep-button-secondary" type="button" data-action="toggle-live-microphone" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Mute microphone</button><button class="ep-button ep-button-secondary" type="button" data-action="share-live-screen" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Share screen</button>${teacher && selectedClass.is_teacher && selectedClass.status === "live" ? `<button class="ep-button ep-button-secondary" type="button" data-action="start-live-recording" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Request recording consent</button><button class="ep-button ep-button-secondary" type="button" data-action="stop-live-recording" ${liveRecorder ? "" : "disabled"}>Stop recording</button><button class="ep-button ep-button-secondary" type="button" data-action="control-live-room" data-control="${classRecord?.class?.room_locked ? "unlock" : "lock"}">${classRecord?.class?.room_locked ? "Unlock room" : "Lock room"}</button><button class="ep-button ep-button-secondary" type="button" data-action="end-live-class" data-class-id="${escapeHtml(selectedClass.id)}">End class</button>` : ""}<button class="ep-button ep-button-primary" type="button" data-action="leave-live-class" ${joinedLiveClassId === selectedClass.id ? "" : "disabled"}>Leave class</button></div><div id="live-participants" class="live-participants" aria-live="polite"></div><nav class="live-tool-tabs" aria-label="Classroom tools"><button type="button" data-live-tool="notes">Notepad</button><button type="button" data-live-tool="document">Wordpad</button><button type="button" data-live-tool="paint">Paint</button><button type="button" data-live-tool="whiteboard">Digital whiteboard</button></nav><section class="live-tool-panel" data-live-panel="notes"><h3>Private class notes</h3><textarea data-live-resource="notes" data-live-scope="private" rows="8" maxlength="30000" placeholder="Only you can see these notes."></textarea><p class="inline-notice" data-live-save-status="notes">Autosaves privately to your account.</p></section><section class="live-tool-panel" data-live-panel="document" hidden><h3>Shared class document</h3><div class="live-document-toolbar"><button type="button" data-live-format="bold"><strong>B</strong></button><button type="button" data-live-format="italic"><em>I</em></button><button type="button" data-live-format="heading">Heading</button><button type="button" data-live-format="bullet">Bullet</button></div><textarea data-live-resource="document" data-live-scope="shared" rows="10" maxlength="30000" placeholder="Write a shared handout or class notes. Use the toolbar to format."></textarea><div id="live-document-preview" class="live-document-preview" aria-label="Formatted document preview"></div><p class="inline-notice" data-live-save-status="document">Shared with everyone in this class.</p></section><section class="live-tool-panel" data-live-panel="paint" hidden><h3>Paint · private sketch</h3><div class="live-canvas-controls"><label>Color <input type="color" data-live-color="paint" value="#1f5f9f"></label><button type="button" data-action="clear-live-canvas" data-canvas="paint">Clear</button></div><canvas class="live-drawing-canvas" data-live-canvas="paint" width="1000" height="500" aria-label="Private paint canvas"></canvas><p class="inline-notice" data-live-save-status="paint">Your sketch is private and autosaved.</p></section><section class="live-tool-panel" data-live-panel="whiteboard" hidden><h3>Shared digital whiteboard</h3><div class="live-canvas-controls"><label>Color <input type="color" data-live-color="whiteboard" value="#1f5f9f"></label><label>Tool <select data-live-whiteboard-tool><option value="pen">Pen</option><option value="rectangle">Rectangle</option><option value="eraser">Eraser</option><option value="text">Text</option></select></label><label>Width <input type="range" min="2" max="30" value="4" data-live-whiteboard-width></label><button type="button" data-action="whiteboard-page" data-direction="-1">Previous page</button><strong id="live-whiteboard-page">Page 1</strong><button type="button" data-action="whiteboard-page" data-direction="1">Next page</button><button type="button" data-action="clear-live-canvas" data-canvas="whiteboard">Clear page</button><button type="button" data-action="export-live-whiteboard">Export PNG</button></div><canvas class="live-drawing-canvas" data-live-canvas="whiteboard" width="1000" height="500" aria-label="Shared classroom whiteboard"></canvas><p class="inline-notice" data-live-save-status="whiteboard">Drawings are shared live and saved with this class.</p></section><section class="live-tool-panel" data-live-panel="chat"><h3>Class chat</h3><div id="live-class-chat-messages" class="live-chat-messages" aria-live="polite"></div><form class="ep-form" data-form="live-class-chat" data-class-id="${escapeHtml(selectedClass.id)}"><label class="ep-field"><span>Message</span><input name="message" maxlength="1000" autocomplete="off" required></label><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">Send</button></div></form></section><div class="ep-actions"><button type="button" class="ep-button ep-button-secondary" data-action="toggle-live-hand">${liveRaisedHands.has(Number(account.id)) ? "Lower hand" : "Raise hand"}</button>    ${["👍", "👏", "❤️", "😂", "🎉"].map((reaction) => `<button type="button" class="ep-button ep-button-secondary" data-action="send-live-reaction" data-reaction="${reaction}">${reaction}</button>`).join("")}<button type="button" class="ep-button ep-button-secondary" data-live-tool="chat">Open chat</button></div><div id="live-room-signals" class="ep-actions" aria-live="polite"></div><div class="ep-actions"><a class="ep-button ep-button-secondary" href="#class-details">Class details</a><a class="ep-pill-link" href="#recordings">Attendance</a></div></div></section>`;
  const liveRoomExtras = classRecord && !teacher
    ? `<section class="ep-card ep-message"><h3>Waiting room</h3><div class="ep-record-list">${participantRows}</div></section>`
    : "";
  if (role !== "parent" && selectedClass) {
    classroom = classroom.replace(
      '<div class="classroom-controls live-media-controls">',
      `<div class="live-device-selection"><label>Camera <select id="live-camera-device"><option value="">Default camera</option></select></label><label>Microphone <select id="live-microphone-device"><option value="">Default microphone</option></select></label><label>Speaker <select id="live-speaker-device"><option value="">Default speaker</option></select></label></div><div class="classroom-controls live-media-controls">`,
    );
    classroom = classroom.replace(
      '<div id="live-participants" class="live-participants" aria-live="polite"></div>',
      '<div id="live-participants" class="live-participants" aria-live="polite"></div><p id="live-screen-share-status" class="live-screen-share-status" aria-live="polite"></p><p id="live-recording-status" class="live-recording-status" aria-live="assertive"></p>',
    );
    classroom = classroom.replace(
      '<a class="ep-pill-link" href="#recordings">Attendance</a></div></section>',
      `<a class="ep-pill-link" href="#recordings">Attendance</a></div></section>${liveRoomExtras}`,
    );
    if (classroom.includes('data-live-panel="whiteboard"')) {
      classroom = classroom.replace(
        '<section class="live-tool-panel" data-live-panel="whiteboard">',
        `<section class="live-tool-panel" data-live-panel="whiteboard">${teacher && selectedClass.is_teacher ? `<form class="ep-form" data-form="live-whiteboard-permissions" data-class-id="${escapeHtml(selectedClass.id)}"><fieldset><legend>Who may edit?</legend>${renderLiveStudentOptions(liveEducatorRosterCache, "userIds", classRecord?.class?.whiteboard_editors || [])}</fieldset><div class="ep-form-footer"><p class="mock-feedback" role="status"></p><button class="ep-button ep-button-secondary" type="submit">Save editor permissions</button></div></form>` : ""}`,
      );
    }
  }
  const recordingRows = liveRecordingsCache.length
    ? liveRecordingsCache.map((recording) => {
      const fileUrl = `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings/${encodeURIComponent(recording.id)}/file`;
      const partial = recording.status === "interrupted";
      const canDelete = teacher && selectedClass?.is_teacher;
      return `<article class="ep-item-card"><div class="live-recording-heading"><strong>${partial ? "Partial recording" : "Recorded lecture"}</strong><span class="ep-badge ${partial ? "ep-tone-orange" : "ep-tone-green"}">${partial ? "Interrupted" : "Ready"}</span></div><small>${escapeHtml(new Date(recording.started_at || recording.created_at).toLocaleString())} · ${Math.round(Number(recording.size_bytes) / 1048576)} MB</small><video controls preload="metadata" src="${fileUrl}" aria-label="Recorded lecture playback"></video><div class="ep-actions"><a class="ep-button ep-button-secondary" href="${fileUrl}" download>Download</a>${canDelete ? `<button class="ep-button ep-button-secondary" type="button" data-action="delete-live-recording" data-recording-id="${escapeHtml(recording.id)}">Delete recording</button>` : ""}</div></article>`;
    }).join("")
    : '<p class="ep-empty-line">No recorded lectures are available for this class.</p>';
  const recordings = `<section class="ep-panel">${panelHeader("Lecture recordings")}<div class="ep-card ep-panel-body"><p class="ep-caption">Recordings are stored privately on this app server. Only this class's teacher, invited students, and parents linked to an invited learner can view them.</p><div class="ep-record-list">${recordingRows}</div></div></section>`;
  const attendance = `<section class="ep-panel">${panelHeader("Class attendance")}<div class="ep-card ep-panel-body">${route === "recordings" ? recordings : ""}<div class="ep-record-list">${liveAttendanceCache.length ? liveAttendanceCache.map((record) => `<article class="ep-record"><span class="ep-record-copy"><strong>${escapeHtml(record.name)}</strong><small>Joined ${escapeHtml(new Date(record.joined_at).toLocaleString())} · ${Number(record.seconds_attended)} seconds recorded</small></span><span class="ep-badge ${record.left_at ? "ep-tone-green" : "ep-tone-orange"}">${record.left_at ? "Left" : "In class"}</span></article>`).join("") : '<p class="ep-empty-line">Attendance will appear after participants join a live room.</p>'}</div><div class="ep-actions"><a class="ep-button ep-button-secondary" href="#live-classes">Back to classes</a></div></div></section>`;
  const content = route === "live-classes" ? calendar
    : route === "class-details" ? details
      : route === "classroom" ? classroom : attendance;
  return { content: epPage(content), subtitle: route === "live-classes" ? "SCHEDULED SESSIONS · INVITED LEARNERS" : "REAL-TIME CLASSROOM · RECORDING ONLY WITH CONSENT" };
}

function metricCardIcon(cardText) {
  const text = cardText.toLowerCase().replace(/(\d)([a-z])/g, "$1 $2");
  const rules = [
    [/\b(enrollment|enrolled courses|course catalog)\b/, "graduation-cap", "blue"],
    [/\b(completed|lessons? complete|approved|success)\b/, "circle-check", "green"],
    [/\b(awaiting|pending|review queue|not reviewed)\b/, "clock", "orange"],
    [/\b(teacher.reviewed|leaderboard|ranking)\b/, "trophy", "purple"],
    [/\b(xp|experience points)\b/, "zap", "orange"],
    [/\b(certificate)\b/, "medal", "gold"],
    [/\b(reward|achievement|badge)\b/, "award", "gold"],
    [/\b(challenge|goal)\b/, "target", "purple"],
    [/\b(attendance)\b/, "calendar-check", "green"],
    [/\b(weekly|activity|calendar|study plan)\b/, "calendar-check", "teal"],
    [/\b(family|parent|learner|student|roster)\b/, "users", "teal"],
    [/\b(feature status|service status|system status)\b/, "activity", "green"],
    [/\b(report|result|submission|evidence)\b/, "file-chart-column", "indigo"],
    [/\b(progress|score|average|analytics|metric|statistics)\b/, "chart-no-axes-combined", "blue"],
    [/\b(question|assessment|exam|quiz)\b/, "clipboard-check", "purple"],
    [/\b(lesson|chapter|course|subject)\b/, "book-open", "blue"],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.slice(1) ?? ["info", "slate"];
}

const sharedSurfaceCardSelector = [
  ".panel:not([data-surface-enhanced])",
  ".course-card:not([data-surface-enhanced])",
  ".learning-course-card:not([data-surface-enhanced])",
  ".student-challenge-card:not([data-surface-enhanced])",
  ".student-badge-card:not([data-surface-enhanced])",
  ".student-certificate:not([data-surface-enhanced])",
  ".student-store-item:not([data-surface-enhanced])",
  ".student-level-panel:not([data-surface-enhanced])",
  ".student-rewards-panel:not([data-surface-enhanced])",
  ".student-challenges-panel:not([data-surface-enhanced])",
  ".student-store-panel:not([data-surface-enhanced])",
  ".student-badges-panel:not([data-surface-enhanced])",
  ".student-certificate-panel:not([data-surface-enhanced])",
  ".family-report-card:not([data-surface-enhanced])",
  ".parent-monitor-card:not([data-surface-enhanced])",
  ".family-submission-card:not([data-surface-enhanced])",
  ".educator-application-card:not([data-surface-enhanced])",
  ".educator-batch-card:not([data-surface-enhanced])",
  ".live-class-card:not([data-surface-enhanced])",
  ".live-recording-card:not([data-surface-enhanced])",
  ".live-peer-tile:not([data-surface-enhanced])",
  ".feature-status-card:not([data-surface-enhanced])",
  ".screen-index-card:not([data-surface-enhanced])",
  ".public-feature-card:not([data-surface-enhanced])",
  ".public-contact-panel:not([data-surface-enhanced])",
  ".public-plan-card:not([data-surface-enhanced])",
  ".portal-choice-card:not([data-surface-enhanced])",
  ".placeholder-card:not([data-surface-enhanced])",
].join(", ");

function decorateSharedCards(root) {
  root.querySelectorAll(".stat-card:not([data-icon-enhanced])").forEach((card) => {
    card.dataset.iconEnhanced = "true";
    const [iconName, tone] = metricCardIcon(card.textContent);
    card.classList.add(`ds-surface-${tone}`);
    if (card.querySelector(".stat-icon")) return;
    const iconTile = document.createElement("span");
    iconTile.className = `stat-icon stat-${tone}`;
    iconTile.setAttribute("aria-hidden", "true");
    iconTile.innerHTML = icon(iconName);
    let statTop = card.querySelector(".stat-top");
    if (!statTop) {
      statTop = document.createElement("div");
      statTop.className = "stat-top";
      card.prepend(statTop);
    }
    statTop.prepend(iconTile);
  });

  root.querySelectorAll(".spec-stat-card:not([data-icon-enhanced])").forEach((card) => {
    card.dataset.iconEnhanced = "true";
    const [iconName, tone] = metricCardIcon(card.textContent);
    card.classList.add(`ds-surface-${tone}`);
    if (card.querySelector(".spec-stat-icon")) return;
    const iconTile = document.createElement("span");
    iconTile.className = `spec-stat-icon ds-tone-${tone}`;
    iconTile.setAttribute("aria-hidden", "true");
    iconTile.innerHTML = icon(iconName);
    card.prepend(iconTile);
  });

  root.querySelectorAll(sharedSurfaceCardSelector).forEach((card) => {
    card.dataset.surfaceEnhanced = "true";
    if (card.classList.contains("learning-course-card")) {
      card.classList.add("ds-surface-blue");
      return;
    }
    const headingIcon = card.querySelector(".section-heading .ds-card-icon, .panel-heading .ds-card-icon");
    const toneClass = Array.from(headingIcon?.classList || []).find((className) => className.startsWith("ds-tone-"));
    const heading = card.querySelector(".section-heading h2, .panel-heading, h2, h3, strong");
    const tone = toneClass?.replace("ds-tone-", "") || (heading ? metricCardIcon(heading.textContent)[1] : "slate");
    if (tone !== "slate") card.classList.add(`ds-surface-${tone}`);
  });
}

const appRoot = document.querySelector("#app");
let sharedCardsUpdateScheduled = false;
const sharedCardsObserver = new MutationObserver(() => {
  if (sharedCardsUpdateScheduled) return;
  sharedCardsUpdateScheduled = true;
  requestAnimationFrame(() => {
    sharedCardsUpdateScheduled = false;
    decorateSharedCards(appRoot);
  });
});
sharedCardsObserver.observe(appRoot, { childList: true, subtree: true });

function renderLoadingState(label) {
  const accessibleLabel = escapeHtml(label);
  return `<div class="ds-loading-state" role="status" aria-label="${accessibleLabel}">
    <span class="sr-only">${accessibleLabel}</span>
    <span class="ds-skeleton ds-skeleton-heading" aria-hidden="true"></span>
    <span class="ds-skeleton ds-skeleton-line" aria-hidden="true"></span>
    <span class="ds-skeleton ds-skeleton-line ds-skeleton-line-short" aria-hidden="true"></span>
  </div>`;
}

function renderLoadingPanel(label) {
  return epPage(epLoadingState(label));
}

function renderShell(content, title, subtitle = "Your learning space") {
  const activeRoute = window.location.hash.slice(1) || "dashboard";
  const account = currentApiUser();
  const role = account?.role || sessionStorage.getItem("edupilotRole");
  const isTeacher = role === "teacher";
  const alternateEducatorRole = ["teacher", "tutor"].includes(role) && account?.secondary_role
    ? role === "teacher" ? "tutor" : "teacher"
    : null;
  const activeScreen = specScreenByRoute[activeRoute];
  const workspaceAreas = Object.keys(workspaceScreenAreas);
  const roleWorkspace = account ? workspaceForRole(role) : null;
  // Home School screens are parent screens; the child-facing ones were removed.
  const homeSchoolArea = activeRoute.startsWith("home-") ? "Parent portal" : null;
  if (!roleWorkspace && activeScreen?.area && workspaceAreas.includes(activeScreen.area)) {
    lastWorkspaceArea = activeScreen.area;
    sessionStorage.setItem("edupilotWorkspace", lastWorkspaceArea);
  }
  let navArea = roleWorkspace ?? homeSchoolArea ?? activeScreen?.area ?? lastWorkspaceArea;
  if (homeSchoolArea && !roleWorkspace) {
    lastWorkspaceArea = homeSchoolArea;
    sessionStorage.setItem("edupilotWorkspace", homeSchoolArea);
  }
  if (!workspaceAreas.includes(navArea) || activeRoute === "screen-index") navArea = roleWorkspace ?? lastWorkspaceArea;
  if (activeRoute === "family-setup" && !roleWorkspace) navArea = "Parent portal";
  if (activeRoute === "homeschool-admin" && account?.role === "system") navArea = "System operations";
  const workspace = navArea.startsWith("Parent") ? "Parent & family workspace"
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
    ownPhotoUrl(account),
  ];
  // Parent sidebar: one home link, then collapsible groups. Only the group holding the open screen starts open.
  const parentNavHome = ["Parent & family overview", "grid", "parent-dashboard"];
  const parentNavGroups = [
    { label: "My children", icon: "users", items: [
      ["Child report", "chart", "parent-report"], ["Progress report", "file-chart-column", "learning-report"],
      ["Learning week", "calendar", "learning-week"], ["Syllabus map", "layers", "learning-map"],
      ["Monitoring", "shield", "parent-monitoring"], ["Family records", "folder-open", "family-records"],
      ["Learning insights", "activity", "family-insights"],
    ] },
    { label: "Teach my children", icon: "graduation-cap", items: [
      ["Today", "house", "teach-today"], ["Home-school setup", "settings", "teach-setup"],
      ["Learning plan", "target", "teach-plan"], ["Timetable", "calendar", "teach-timetable"],
      ["Attendance", "calendar-check", "timetable-attendance"],
      ["Academic year", "book-open", "academic-year"], ["Lesson plans", "presentation", "lesson-plans"],
      ["Assign & check work", "clipboard-check", "teach-work"], ["Portfolio", "award", "teach-portfolio"],
      ["Starting checks", "clipboard", "teach-checks"], ["Reports", "chart", "teach-reports"],
      ["Ask for help", "help", "teach-help"],
    ] },
    { label: "Teachers & classes", icon: "video", items: [
      ["Live classes", "video", "live-classes"], ["Find teachers", "search", "find-teachers"],
      ["My teachers", "users", "my-teachers"], ["Messages", "message", "messages"],
    ] },
    { label: "Family", icon: "house", items: [
      ["Family planning", "calendar", "family-planner"], ["Rewards & milestones", "trophy", "family-rewards"],
      ["Exam pathways", "book", "home-exams"], ["AI parent assistant", "sparkles", "tutor-agent-hub"],
      ["My materials", "folder-open", "materials"],
    ] },
    { label: "Account", icon: "user-round", items: [
      ["Child access", "users", "family-setup"], ["Plans", "credit", "plan-subscription"],
      ["Invoices", "file", "invoices"], ["My profile", "user-round", "my-profile"],
    ] },
  ];
  const roleNavigation = {
    "Student learning": [
      ["Overview", "grid", "dashboard"], ["Course catalog", "book", "courses"],
      ["My courses", "book", "learner-catalog"], ["My subjects", "book-open", "my-subjects"],
      ["My week", "calendar", "learning-week"], ["My syllabus", "layers", "learning-map"], ["My materials", "folder-open", "materials"],
      ["Starting checks", "clipboard-check", "teach-my-checks"],
      ["AI tutor", "sparkles", "tutor"],
      ["Study plan", "calendar", "study-plan"], ["Assessments", "clipboard", "assessments"],
      ["Live classes", "video", "live-classes"], ["Find teachers", "search", "find-teachers"],
      ["My teachers", "users", "my-teachers"], ["Messages", "message", "messages"], ["Progress", "chart", "progress"],
      ["Learning profile", "chart", "adaptive-profile"], ["Learning intelligence", "chart", "learning-intelligence"],
      ["Recommendations", "sparkles", "recommendation-center"], ["Learning library", "book", "learning-experience-hub"],
      ["AI assistant", "sparkles", "ai-assistant-lab"], ["Tutor agents", "sparkles", "tutor-agent-hub"],
      ["Assessment engine", "clipboard", "assessment-intelligence"], ["Project studio", "book", "experiential-studio"],
      ["Learning systems", "grid", "learning-systems"], ["Advanced analytics", "chart", "analytics-studio"],
      ["Rewards & competitions", "sparkles", "competition-center"], ["Challenges", "clipboard", "challenges"],
      ["Rewards", "sparkles", "rewards"], ["Leaderboard", "chart", "leaderboard"],
      ["My profile", "user-round", "my-profile"], ["Support", "help", "support"],
    ],
    // Parent links are shown in collapsible groups (parentNavGroups); this flat list feeds the top bar.
    "Parent portal": [parentNavHome, ...parentNavGroups.flatMap(({ items }) => items)],
    "Tutor portal": [
      [`${isTeacher ? "Teacher" : "Tutor"} dashboard`, "grid", "tutor-dashboard"], ["Requests", "user-plus", "teacher-requests"], ["Messages", "message", "messages"],
      ["My learners", "users", "tutor-roster"], ["Lesson plans", "presentation", "lesson-plans"],
      ["Learner progress", "chart", "teaching-progress"], ["Learning week", "calendar", "learning-week"],
      ["My materials", "folder-open", "materials"],
      ["Classes", "video", "tutor-scheduling"], ["Marking queue", "clipboard", "marking-queue"],
      ["Rubric review", "check", "rubric-workspace"], ["Teaching studio", "book", "educator-studio"],
      ["Assessment design", "clipboard", "assessment-studio"], ["Notifications", "bell", "notifications"],
      ["Learner plans", "target", "teach-learner-plans"], ["Shared by families", "house", "teach-shared"],
      ["Complete profile", "file-pen-line", "teacher-profile-setup"], ["Public profile", "globe", "teacher-public-profile"],
      ["My profile", "user-round", "my-profile"], ["Support", "help", "support"],
    ],
    "Content operations": [
      ["Admin overview", "grid", "academy-overview"],
      ["Curriculum", "book", "curriculum-catalog"], ["Course authoring", "book", "academic-studio"],
      ["Ingestion", "upload", "content-ingestion"],
      ["Approvals", "check", "content-approval"], ["Question bank", "clipboard", "question-bank"],
      ["Question editor", "file", "question-editor"], ["Blueprints", "clipboard", "assessment-blueprint"],
      ["Assessment design", "clipboard", "assessment-studio"],
      ["My materials", "folder-open", "materials"], ["Notifications", "bell", "notifications"],
    ],
    "Academy operations": [
      ["Admin overview", "grid", "academy-overview"], ["Enrollments", "users", "enrollment-admin"],
      ["Course authoring", "book", "academic-studio"], ["Assessment design", "clipboard", "assessment-studio"],
      ["Tutor coverage", "calendar", "tutor-assignments"], ["Gamification", "sparkles", "gamification-admin"],
      ["Learning analytics", "chart", "analytics-overview"],
      ["Applicants", "users", "applicants"], ["Teachers", "presentation", "people-teachers"],
      ["Tutors", "book-open", "people-tutors"], ["Parents", "people", "people-parents"],
      ["Students", "graduation-cap", "people-students"], ["Curriculum settings", "settings", "curriculum-settings"],
      ["Lesson plans", "presentation", "lesson-plans"], ["Curriculum coverage", "chart", "curriculum-coverage"],
      ["My materials", "folder-open", "materials"], ["Family help requests", "help", "teach-help-admin"],
    ],
    "Finance operations": [
      ["Invoices", "file", "invoices"], ["Refunds", "refresh", "refund-admin"],
      ["Learning analytics", "chart", "analytics-overview"], ["My materials", "folder-open", "materials"],
    ],
    "System operations": [
      ["Admin overview", "grid", "academy-overview"], ["Access control", "lock", "access-admin"],
      ["Admin access requests", "users", "admin-applications"],
      ["Safety review", "warning", "safety-review"], ["AI monitoring", "chart", "ai-monitoring"],
      ["Platform controls", "settings", "platform-controls"], ["Interoperability", "grid", "interoperability-hub"],
      ["Learning analytics", "chart", "analytics-overview"],
      ["Audit & integrations", "settings", "audit-integrations"], ["Content review", "check", "content-approval"],
      ["Curriculum library", "book-open", "curriculum-library"], ["Curriculum import", "upload", "curriculum-import"],
      ["Curriculum review", "clipboard-check", "curriculum-review"], ["Curriculum settings", "settings", "curriculum-settings"],
      ["Chapter content", "sparkles", "curriculum-content"], ["Sample lesson plans", "presentation", "lesson-plans"],
      ["Curriculum coverage", "chart", "curriculum-coverage"], ["My materials", "folder-open", "materials"],
      ["Finance operations", "credit", "invoices"],
      ["Applicants", "users", "applicants"], ["Teachers", "presentation", "people-teachers"],
      ["Tutors", "book-open", "people-tutors"], ["Parents", "people", "people-parents"],
      ["Students", "graduation-cap", "people-students"],
      ["Plans", "credit", "plan-admin"],
      ["Home School calendar and attendance", "calendar", "homeschool-admin"],
      ["Family help requests", "help", "teach-help-admin"],
    ],
  };
  // A parent can turn the AI tutor off for their child (Teach → Home-school setup).
  const aiOff = navArea === "Student learning" && studentPermissions()?.aiTutor === false;
  const screenNavigation = (roleNavigation[navArea] ?? navigation.map(({ label, icon: itemIcon, route }) => [label, itemIcon, route]))
    .filter(([, , route]) => !aiOff || !studentAiRoutes.has(route));
  const primaryRoutes = new Set(screenNavigation.map(([, , route]) => route));
  const allowedAreas = new Set(workspaceScreenAreas[navArea] ?? workspaceScreenAreas["Student learning"]);
  const allowedRoutes = new Set(workspaceExtraRoutes[navArea] ?? []);
  const groupedScreens = new Map();
  for (const screen of screenCatalog) {
    const [id, area, label, route, audience] = screen;
    if (["login", "forgot", "signup"].includes(route) || primaryRoutes.has(route)) continue;
    // Teachers and tutors already have "My profile" in the main menu; A05 opens the same page.
    if (navArea === "Tutor portal" && route === "account-profile") continue;
    const audienceText = audience.toLowerCase();
    const audienceMatchesWorkspace = area === "Shared communication"
      || route === "account-profile"
      || (navArea === "Parent portal" && audienceText.includes("parent"))
      || (navArea === "Tutor portal" && audienceText.includes("tutor"))
      || (navArea === "Content operations" && audienceText.includes("subject expert"))
      || (navArea === "Academy operations" && audienceText.includes("academy admin"))
      || (navArea === "Finance operations" && audienceText.includes("finance admin"))
      || (navArea === "System operations" && (
        audienceText.includes("system admin")
        || audienceText.includes("safety reviewer")
        || audienceText.includes("super admin")
        || audienceText.includes("academy admin")
        || audienceText.includes("finance admin")
        || audienceText.includes("subject expert")
        || route === "development-roadmap"
      ))
      || (navArea === "Student learning" && audienceText.includes("student"));
    if (!allowedAreas.has(area) && !allowedRoutes.has(route)) continue;
    if (!audienceMatchesWorkspace) continue;
      const navigationArea = ["Academy operations", "Finance operations"].includes(navArea) ? navArea : area;
      if (!groupedScreens.has(navigationArea)) groupedScreens.set(navigationArea, []);
      groupedScreens.get(navigationArea).push({ id, label, route });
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
          <a class="nav-link nav-link-secondary ${activeRoute === route ? "active" : ""}" href="#${route}" title="${id} · ${label}" aria-label="${escapeHtml(label)}" ${activeRoute === route ? 'aria-current="page"' : ""}>
            ${icon(areaIcons[area] ?? "grid")}<span>${label}</span><small>${id}</small>
          </a>`).join("")}
      </div>
    </details>`).join("");
  const sidebarPlanCard = navArea === "Parent portal"
    ? `<div class="plan-card"><div class="plan-icon">${icon("users")}</div><strong>Your Parent &amp; Family account</strong><p>Manage Academy and Home School learning in one place.</p><a href="#parent-dashboard">Open family overview ${icon("arrow")}</a></div>`
    : navArea === "Student learning"
      ? `<div class="plan-card"><div class="plan-icon">${icon("sparkles")}</div><strong>Your learning plan</strong><p>Plan what you will study next and when.</p><a href="#study-plan">View study plan ${icon("arrow")}</a></div>`
      : `<div class="plan-card"><div class="plan-icon">${icon("grid")}</div><strong>${workspace}</strong><p>Review your role-specific workspace and sample records.</p><a href="#${screenNavigation[0]?.[2] ?? "login"}">Open overview ${icon("arrow")}</a></div>`;
  const renderNavLink = ([label, itemIcon, route]) => itemIcon === null ? `<span class="nav-caption nav-caption-group">${escapeHtml(label)}</span>` : `
            <a class="nav-link ${activeRoute === route ? "active" : ""}" href="#${route}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" ${activeRoute === route ? 'aria-current="page"' : ""}>
              ${icon(itemIcon)}<span>${label}</span>${route === "support" ? '<span class="nav-dot"></span>' : ""}
            </a>`;
  const activeScreenTitle = activeRoute === "tutor-dashboard" && isTeacher ? "Teacher dashboard" : activeScreen?.title;
  const activeTitle = activeScreen ? `${activeScreen.id} · ${activeScreenTitle}` : title;
  const activeCosmetic = isServerStudentRewardsEnabled()
    && String(studentRewardSnapshot?.userId) === String(currentApiUserId())
    ? studentRewardSnapshot.activeCosmetic
    : "";
  const sidebarExpanded = window.matchMedia("(max-width: 760px)").matches
    ? document.body.classList.contains("menu-open")
    : !document.body.classList.contains("sidebar-collapsed");
  const cosmeticClass = activeCosmetic === "study-theme" ? "student-cosmetic-study-theme" : "";
  const avatarCosmeticClass = activeCosmetic === "avatar-frame" ? "student-cosmetic-avatar-frame" : "";
  const studentDesignRoutes = [
    "dashboard", "courses", "course-detail", "diagnostic", "diagnostic-question",
    "results", "learner-catalog", "lesson", "tutor", "source-viewer", "practice",
    "study-plan", "progress", "adaptive-profile", "ai-assistant-lab",
    "learning-experience-hub", "learning-materials", "exams-reports",
    "development-library", "ai-learning-center", "learning-intelligence",
    "recommendation-center", "competition-center", "assessment-intelligence",
    "tutor-agent-hub", "experiential-studio", "analytics-studio", "learning-systems",
  ];
  const portalDesignRoutes = [
    "live-classes", "class-details", "classroom", "recordings", "parent-dashboard",
    "parent-report", "plan-subscription", "invoices", "family-planner",
    "family-records", "academic-year", "timetable-attendance", "parent-monitoring",
    "family-rewards", "family-insights", "notifications", "support", "tutor-dashboard",
    "tutor-roster", "tutor-scheduling", "marking-queue", "rubric-workspace",
    "educator-studio", "assignments-hub", "tutor-management",
    "curriculum-catalog", "content-ingestion", "content-approval", "question-bank",
    "question-editor", "assessment-blueprint", "academy-overview", "enrollment-admin",
    "tutor-assignments", "refund-admin", "access-admin",
    "safety-review", "ai-monitoring", "audit-integrations", "academic-studio",
    "assessment-studio", "gamification-admin", "analytics-overview", "platform-controls",
    "interoperability-hub", "school-admin-settings", "platform-architecture",
    "development-roadmap", "homeschool-admin", "screen-index", "my-profile",
  ];
  return `
    <div class="app-shell ${cosmeticClass} ${["Student learning", "Parent portal"].includes(navArea) ? "ep-soft-portal" : ""} ${["family-setup", "account-profile", "family-onboarding", "educator-profile", "educator-pending", "admin-applications"].includes(activeRoute) ? "identity-design-shell" : ""} ${studentDesignRoutes.includes(activeRoute) ? "student-design-shell" : ""} ${portalDesignRoutes.includes(activeRoute) || activeRoute.startsWith("home-") ? "portal-design-shell" : ""}">
      <div class="sidebar-backdrop" data-action="close-menu"></div>
      <aside class="sidebar" id="sidebar" aria-label="Main navigation">
        <a class="brand" href="#dashboard" aria-label="EduPilot Academy home">
          <img class="brand-logo" src="assets/edupilot-logo.jpeg" alt="EduPilot Home Schooling" />
        </a>
        <button class="icon-button mobile-nav-close" type="button" data-action="close-menu" aria-label="Close navigation">${icon("close")}</button>
        <div class="workspace-label">${workspace.toUpperCase()}</div>
        <a class="learner-switcher" href="#${screenNavigation[0]?.[2] ?? "dashboard"}" aria-label="Open workspace home">
          ${actor[3] ? `<span class="avatar avatar-student avatar-photo ${avatarCosmeticClass}"><img src="${escapeHtml(actor[3])}" alt=""></span>` : `<span class="avatar avatar-student ${avatarCosmeticClass}">${actor[2]}</span>`}
          <span class="learner-info"><strong>${actor[0]}</strong><small>${actor[1]}</small></span>
          ${icon("chevron", "switch-chevron")}
        </a>
        <nav class="side-nav">
          <span class="nav-caption">${isTeacher && navArea === "Tutor portal" ? "TEACHER PORTAL" : role === "system" ? "SUPER ADMIN" : navArea.toUpperCase()}</span>
          ${navArea === "Parent portal" ? renderNavLink(parentNavHome) + parentNavGroups.map(({ label, icon: groupIcon, items }) => {
            const open = items.some(([, , route]) => route === activeRoute);
            return `<details class="nav-group" name="parent-nav" ${open ? "open" : ""}>
              <summary class="nav-group-head ${open ? "has-active" : ""}" title="${escapeHtml(label)}">${icon(groupIcon)}<span>${escapeHtml(label)}</span>${icon("chevron", "nav-group-chevron")}</summary>
              <div class="nav-group-links">${items.map(renderNavLink).join("")}</div>
            </details>`;
          }).join("") : screenNavigation.map(renderNavLink).join("")}
          ${extraNavigation}
          ${navArea === "Student learning" && !primaryRoutes.has("leaderboard") ? `<a class="nav-link ${activeRoute === "leaderboard" ? "active" : ""}" href="#leaderboard" aria-label="XP leaderboard" title="XP leaderboard" ${activeRoute === "leaderboard" ? 'aria-current="page"' : ""}>${icon("sparkles")}<span>XP leaderboard</span></a>` : ""}
        </nav>
        <div class="sidebar-bottom">
          ${sidebarPlanCard}
          ${alternateEducatorRole ? `<button class="workspace-switch-button" type="button" role="switch" aria-checked="${role === "tutor"}" data-action="switch-educator-role" data-role="${alternateEducatorRole}"><span class="workspace-switch-track"><i></i></span><span>Switch to ${alternateEducatorRole === "teacher" ? "Teacher" : "Tutor"} profile</span></button>` : ""}
          <button class="logout-button" type="button" data-action="logout">${icon("logout")}<span>Log out</span></button>
        </div>
      </aside>
      <main class="main-area">
        ${renderPortalTopbar({ navArea, activeRoute, activeTitle, role, actor, avatarCosmeticClass, sidebarExpanded, screenNavigation })}
        <div class="page-content">
          <div class="page-heading"><div><p class="eyebrow">${subtitle}</p><h1>${title}</h1></div><div class="heading-date">${icon("calendar")} ${new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</div></div>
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
      ? "Your email is verified. Sign in to complete your educator profile. File uploads are disabled."
      : status === "pending_phone_verification"
        ? "Your educator profile is being completed. Sign in to verify your phone number."
        : status === "pending_review"
          ? "Your educator profile is complete. Sign in to continue."
          : status === "approved"
            ? "Your email is verified and your educator account is active. Sign in next: you can then fill in your teacher profile automatically by importing your CV, or skip it and do it later."
            : status === "rejected"
              ? `This educator application was not approved.${application.reviewNote ? ` ${application.reviewNote}` : ""}`
              : `Application status: ${status.replace(/_/g, " ")}.`;
    form.dataset.form = "educator-verify-complete";
    form.innerHTML = `<section class="educator-verification-status">
      <h2 class="ep-section-label">${icon("shield")}<span>Educator application status</span></h2>
      <p class="ep-caption">${escapeHtml(message)}</p>
      <a class="ep-button ep-button-primary ep-button-full" href="#educator-login">Continue to sign in ${icon("arrow")}</a></section>`;
    return;
  }
  form.dataset.form = "educator-verify";
  form.innerHTML = `<h2 class="ep-section-label">${icon("mail")}<span>Verify your email</span></h2>
    <p class="ep-caption">Enter the 6-digit code sent to ${escapeHtml(application.email)}.</p>
    ${application.delivery?.status === "failed" ? '<p class="ep-caption" role="alert">We could not send the verification email. Wait 30 seconds, then use Resend email code.</p>' : ""}
    ${application.existing ? `<p class="ep-caption">${escapeHtml(application.message)}</p>` : ""}
    ${localCodeNote("email")}
    <label><span>Email OTP</span><input name="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <p class="form-feedback" role="status" aria-live="polite"></p>
    <button class="ep-button ep-button-primary ep-button-full" type="submit">Verify email</button>
    <button class="ep-button ep-button-secondary ep-button-full" type="button" data-action="resend-educator-code" data-channel="email">Resend email code</button>`;
}

function renderFamilyAccountEmailVerificationStep(form, application) {
  form.dataset.applicationId = application.applicationId;
  form.dataset.accountRole = application.role;
  form.dataset.form = "family-account-email-verify";
  form.innerHTML = `<h2 class="ep-section-label">${icon("mail")}<span>Verify ${application.role === "student" ? "the learner's" : "your"} email</span></h2>
    <p class="ep-caption">Enter the 6-digit code sent to ${escapeHtml(application.email)}.</p>
    ${application.existing ? `<p class="ep-caption">${escapeHtml(application.message)}</p>` : ""}
    ${localCodeNote("email")}
    <label class="mock-field"><span>Email verification code</span><input name="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <p class="form-feedback" role="status" aria-live="polite"></p>
    <button class="ep-button ep-button-primary ep-button-full" type="submit">Verify email</button>
    <button class="ep-button ep-button-secondary ep-button-full" type="button" data-action="resend-family-code" data-channel="email">Resend email code</button>`;
}


let publicSiteAdminState = {
  pages: {},
  inquiries: [],
  loadedAt: 0,
  loading: false,
  error: "",
  editorRoute: "public-about",
};

let applicantsFilterState = "all";
let applicantsMessageTargetId = null;
let applicantsProfileId = null;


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


function cardHeaderIcon(categoryTitle) {
  const plainTitle = String(categoryTitle).replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/gi, " ").toLowerCase();
  const iconRules = [
    [/\b(unavailable|error|failed|failure)\b/, "warning", "orange"],
    [/\bplan activation\b/, "circle-check", "green"],
    [/\bacademy core\b/, "book-open", "blue"],
    [/\blive learning\b/, "video", "red"],
    [/\bfamily home school\b/, "users", "teal"],
    [/\b(curriculum|reference)\b/, "book-open", "indigo"],
    [/\b(confirm with the school|board affiliation)\b/, "shield-check", "green"],
    [/\b(learner-first|learner|student)\b/, "user-round", "blue"],
    [/\b(family-connected|family)\b/, "users", "teal"],
    [/\b(people-supported|educator|teacher|tutor)\b/, "graduation-cap", "indigo"],
    [/\b(enrollment|enrolled courses)\b/, "book-plus", "teal"],
    [/\b(course catalog|courses|course overview|my courses|course|program)\b/, "book-open", "blue"],
    [/\b(lessons? completed|completed lessons)\b/, "circle-check", "green"],
    [/\b(results? awaiting review|pending review)\b/, "clock", "orange"],
    [/\bteacher.reviewed|reviewed results?\b/, "trophy", "purple"],
    [/\b(xp|experience points|reward summary)\b/, "zap", "orange"],
    [/\b(challenge|goal)\b/, "target", "purple"],
    [/\b(badge|achievement)\b/, "award", "gold"],
    [/\b(certificate)\b/, "medal", "gold"],
    [/\b(store item|reward store)\b/, "shopping-bag", "teal"],
    [/\b(level)\b/, "star", "blue"],
    [/\b(leaderboard)\b/, "trophy", "gold"],
    [/\b(family report|family overview|family learning)\b/, "users", "teal"],
    [/\b(parent monitor|monitoring)\b/, "eye", "blue"],
    [/\b(portfolio)\b/, "folder-open", "indigo"],
    [/\b(submission)\b/, "file-up", "purple"],
    [/\b(attendance)\b/, "calendar-check", "green"],
    [/\b(study plan)\b/, "calendar-check", "purple"],
    [/\b(weekly activity|weekly rhythm|calendar)\b/, "calendar-check", "teal"],
    [/\b(learning activity)\b/, "activity", "cyan"],
    [/\b(feature status|service status|system status)\b/, "activity", "green"],
    [/\b(learner row|learner roster|learner list|student roster|my learners)\b/, "user-round", "blue"],
    [/\bbatch\b/, "users-round", "teal"],
    [/\b(approval|consent|safety|verification)\b/, "shield-check", "green"],
    [/\b(policy)\b/, "shield-check", "slate"],
    [/\b(audit|review queue|marking)\b/, "clipboard-list", "slate"],
    [/\b(home workflow|workflow)\b/, "workflow", "teal"],
    [/\b(educator application|registration)\b/, "user-plus", "blue"],
    [/\b(educator onboarding)\b/, "graduation-cap", "indigo"],
    [/\b(class recording|recording)\b/, "video", "purple"],
    [/\b(live class|live classes)\b/, "video", "red"],
    [/\b(video tile|video preview)\b/, "monitor-play", "blue"],
    [/\b(peer tile|class participant)\b/, "user-round", "cyan"],
    [/\b(classroom tools|presentation)\b/, "presentation", "indigo"],
    [/\b(tutor panel|tutor|mentor)\b/, "book-user", "purple"],
    [/\b(subject progress|subject)\b/, "chart-line", "teal"],
    [/\b(progress|learning snapshot|mastery|analytics|statistics)\b/, "chart-no-axes-column-increasing", "blue"],
    [/\b(report summary)\b/, "file-chart-column", "indigo"],
    [/\b(report|result|evidence)\b/, "file-check", "green"],
    [/\b(assessment|exam|quiz)\b/, "clipboard-check", "purple"],
    [/\b(question)\b/, "file-question", "orange"],
    [/\b(chapter|objective|course outline)\b/, "layers", "indigo"],
    [/\b(lesson|learning|practice)\b/, "book-text", "blue"],
    [/\b(screen index|screen directory)\b/, "panels-top-left", "blue"],
    [/\b(specification form|form)\b/, "file-pen-line", "purple"],
    [/\b(specification record|record|source)\b/, "file-text", "indigo"],
    [/\b(service|system)\b/, "server", "teal"],
    [/\b(portal choice|workspace)\b/, "panels-top-left", "blue"],
    [/\b(plan|pricing|subscription|invoice|payment|sandbox)\b/, "crown", "gold"],
    [/\b(contact|inquiry|support|help)\b/, "headset", "teal"],
    [/\b(policy)\b/, "shield-check", "slate"],
    [/\b(search|filter)\b/, "search", "blue"],
    [/\b(login|sign in|password|account)\b/, "log-in", "blue"],
    [/\b(public|features|about)\b/, "sparkles", "purple"],
  ];
  return (iconRules.find(([pattern]) => pattern.test(plainTitle)) ?? ["", "file", "blue"]).slice(1);
}

function cardHeader(title, action = "", categoryTitle = title) {
  const [iconName, tone] = cardHeaderIcon(categoryTitle);
  return `<div class="section-heading"><h2><span class="ds-card-icon ds-tone-${tone}" aria-hidden="true">${icon(iconName)}</span><span class="ds-card-heading-text">${title}</span></h2>${action}</div>`;
}

/* Navy section label for redesigned portal panels; the card body follows it in .ep-panel-body. */
function panelHeader(title, action = "", categoryTitle = title) {
  return `<div class="ep-panel-head"><h2 class="ep-section-label">${icon(cardHeaderIcon(categoryTitle)[0])}<span>${title}</span></h2>${action}</div>`;
}

const specPageData = {
  "family-setup": {
    description: "Create a student login, link it to the signed-in guardian account, and record guardian authorization.",
    notice: "Guardian authorization is recorded locally but identity and legal guardianship are not independently verified.",
    links: [["Learner profile settings", "account-profile"], ["Course catalog", "courses"]],
  },
  "account-profile": {
    description: "Update the signed-in account name, accessibility preferences, notification preference, and educator workspace access.",
    notice: "Your profile and accessibility preferences are saved to your account.",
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
  },
  classroom: {
    description: "Join the teacher-led live class with shared documents, a paint canvas and collaborative whiteboard.",
    notice: "Recording is optional and requires consent from every participant already in the room.",
    stats: [["Video and audio", "Live media"], ["Room-scoped", "Collaboration"], ["100 people", "Room capacity"]],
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
  },
  "plan-subscription": {
    description: "Review the optional monthly plans and any plan records on this account.",
    notice: "Features do not require an active plan. Plan payments are not available at the moment.",
    stats: [["Monthly", "Billing interval"], ["PKR", "Offer currency"], ["Optional", "Plan access"]],
    section: "Plans and subscriptions",
    items: [["Plan pricing", "Set by the Super Admin; sale prices show as a discount.", "Admin-managed"]],
    action: "Review monthly plans",
    links: [["View invoices", "invoices"]],
  },
  invoices: {
    description: "Review invoices already recorded on this account.",
    notice: "This is a read-only history. No new plan invoices are being issued at the moment.",
    section: "Invoice history",
    items: [],
    action: "Review invoices",
    links: [["Review plans", "plan-subscription"]],
  },
  notifications: {
    description: "Read notifications delivered to this account and mark them as read.",
    notice: "Alerts appear in the app. Email and text-message alerts are sent only when you choose them, and text messages need a verified phone number.",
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
    notice: "File intake is disabled. This static demo accepts no uploaded content.",
    stats: [["Disabled", "File intake"], ["Unavailable", "Malware scanning"], ["Expert approval", "Before publish"]],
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
      ["Subscriptions and billing", "Review recorded invoices and refund requests.", "Review", "invoices"],
      ["Reports, settings and audit", "Open sample reports, account preferences and operational audit records.", "Review", "audit-integrations"],
      ["Teaching coverage", "2 sample class slots need teacher or tutor assignment.", "Action needed", "tutor-assignments"],
      ["Service alerts", "No live service or operational telemetry connected.", "Demo only", "ai-monitoring"],
    ],
    action: "Save sample session and grade settings",
    links: [["Enrollment administration", "enrollment-admin"], ["Role administration", "access-admin"], ["Curriculum catalog", "curriculum-catalog"], ["Content approvals", "content-approval"], ["Invoices", "invoices"], ["Reports and audit", "audit-integrations"], ["Settings", "account-profile"]],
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
  "refund-admin": {
    description: "Review subscription changes and refund requests with an auditable decision trail and least-privilege finance access.",
    notice: "The displayed requests are fictional. No cancellation, refund or subscription change can happen here.",
    stats: [["2", "Sample requests"], ["PKR 0", "Refunded"], ["Needs review", "Finance queue"]],
    section: "Refund and subscription requests",
    fields: [["Request reference", "select", "REQ-DEMO-008 · parent refund request|REQ-DEMO-009 · cancel renewal"], ["Decision", "select", "Needs evidence|Approve demo|Decline demo"], ["Finance note", "textarea", "Record the policy reason and next step"]],
    items: [["REQ-DEMO-008", "Sample guardian asks about an unused course period.", "Review"], ["REQ-DEMO-009", "Sample renewal cancellation request · future access terms pending.", "Open"]],
    action: "Record sample finance decision",
    links: [["Invoices", "invoices"], ["Plan subscriptions", "plan-subscription"]],
  },
  "access-admin": {
    description: "Review tenant roles, narrowly-scoped permissions and privileged access before approving role changes.",
    notice: "Never treat a role, tenant ID, learner ID or plan supplied by a browser as authorization.",
    stats: [["7", "Proposed roles"], ["2", "Pending changes"], ["Audited", "Privileged access"]],
    section: "Roles and access matrix",
    fields: [["User or service identity", "text", "DEMO-USER-103"], ["Tenant", "select", "Demo academy tenant"], ["Role", "select", "Student|Parent|Tutor|Super Admin"], ["Permission review note", "textarea", "State the scope and reason for this role"]],
    items: [["Student", "Own records and enrolled courses only", "Restricted"], ["Parent", "Only verified linked-child records and billing", "Linked family"], ["Tutor", "Assigned roster and assigned marking queue", "Assigned roster"], ["Super Admin", "Full academy, finance, content and system configuration with audited access", "High risk"]],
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
    links: [["Access administration", "access-admin"], ["Invoices", "invoices"]],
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
    notice: "Don't include personal details in your prompts. Saved previews stay in your account and are not sent to anyone.",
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
    links: [["Open Project studio", "experiential-studio"], ["View live classes", "live-classes"], ["Read source details", "source-viewer"]],
  },
  "family-planner": {
    description: "Plan family routines, goals, activities and expenses for your linked learners. Entries are saved to your family account.",
  },
  "educator-studio": {
    description: "Manage assigned learners, publish assignments, review submissions, and send in-app updates to linked guardians.",
    notice: "Live learner and assignment records are loaded from assigned courses. Course material drafts require authorized publication before learners can access them.",
    links: [["Assigned learners", "tutor-roster"], ["Class schedule", "tutor-scheduling"], ["Assessment design", "assessment-studio"], ["Marking queue", "marking-queue"]],
  },
  "gamification-admin": {
    description: "Configure account-backed earning rules, parent-reviewed in-app redemptions, completion records, and leaderboard consent.",
    notice: "Awards are based on recorded learning events. In-app cosmetics have no cash value; completion records are non-accredited.",
    stats: [["10", "Recorded challenges"], ["12", "Activity badges"], ["2", "In-app cosmetics"]],
    section: "Tenant reward policy",
    fields: [["Reward trigger", "select", "Complete a lesson|Finish a practice set|Reach a weekly goal|Teacher-reviewed project"], ["Reward type", "select", "XP only|Demo coins|Badge|Certificate preview"], ["Challenge category", "select", "Learning streak|Skill practice|Project completion|Team collaboration"], ["Leaderboard scope", "select", "No public ranking|Private to learner|Guardian-approved group"], ["Parent privacy controls", "checkbox", "Require guardian approval before showing rankings"], ["Certificate rule", "select", "Participation only|Teacher-reviewed achievement|No certificate"], ["Competition review note", "textarea", "Describe fairness, safety, and accessibility considerations"]],
    items: [["Daily practice", "Progress from published, server-scored learning activity.", "Account-backed", "challenges"], ["Study theme", "In-app cosmetic unlock requiring guardian approval.", "Internal only", "rewards"], ["Leaderboard", "Chosen display name only after guardian consent.", "Consent-gated", "leaderboard"]],
    action: "Save tenant reward policy",
    links: [["Student challenges", "challenges"], ["Student rewards", "rewards"], ["Leaderboard preview", "leaderboard"]],
  },
  "analytics-overview": {
    description: "Preview role-scoped reports for learning activity, curriculum coverage, engagement, and finance operations.",
    notice: "All charts and metrics are fabricated. No prediction, risk score, official grade, financial transaction, or learner export is generated.",
    stats: [["72%", "Sample objective coverage"], ["4 / 5", "Sample study days"], ["0", "Live data sources"]],
    section: "Configure a demo report",
    fields: [["Report audience", "select", "Academy leadership|Teacher team|Parent summary|Finance operations"], ["Reporting window", "select", "This week|This month|This term"], ["Measure", "select", "Learning activity|Reviewed evidence|Curriculum coverage|Attendance"], ["Group by", "select", "Subject|Grade|Class|Learner · demo only"], ["Include provisional values", "checkbox", "Label unverified and pending values explicitly"]],
    items: [["Learning activity", "6.5 hours · sample only · not verified evidence.", "Illustrative"], ["Curriculum coverage", "72% of mapped sample objectives · syllabus alignment not approved.", "Illustrative"], ["Engagement", "4 of 5 study days · fabricated demo metric.", "Illustrative"], ["Prediction status", "No risk or outcome prediction is calculated.", "Not configured"]],
    action: "Save report preview",
    links: [["Student progress", "progress"], ["Parent report", "parent-report"], ["Academy overview", "academy-overview"], ["Invoices", "invoices"]],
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
    { label: "Live learning", status: "Local real-time service", tone: "complete", summary: "Teacher-created classes use self-hosted LiveKit media, authenticated room access, server-side attendance, private notes and sketches, a shared text document, and collaborative whiteboard; the SFU requires operator setup." },
    { label: "Parent & family", status: "Functional browser demo", tone: "complete", summary: "Learner records, academic plans, timetables, goals, local communications, expenses, approvals, rewards, reports, and billing previews connect to session data." },
    { label: "Teacher and Tutor portals", status: "Functional browser demo", tone: "complete", summary: "Teaching drafts, allocations, schedules, qualifications, provisional marking, materials, feedback, and tutor notes are saved and linked to local workflows." },
    { label: "Content & academic admin", status: "Functional browser demo", tone: "complete", summary: "Curriculum objectives, course and question drafts, content intake/approval, assessment blueprints, and enrollment decisions flow through local review queues." },
    { label: "Operations & analytics", status: "Functional browser demo", tone: "complete", summary: "Finance decisions, access and safety reviews, local reports, audit exports, validated demo backup/restore, platform settings, and integration plans have browser outcomes." },
    { label: "Architecture & roadmap", status: "Planning UI", tone: "partial", summary: "Target service boundaries, a proposed stack, security gates, three foundation engines, and all 12 development phases are documented; nothing is deployed." },
    { label: "Public site", status: "Functional browser demo", tone: "complete", summary: "Public copy and feature cards can be edited locally; fictional contact inquiries appear in an admin inbox for review." },
  ];
  return `<div class="screen-index-intro panel"><span class="tag tag-blue">EDUPILOT LOCAL APP</span><h2>${screenCatalog.length} app screens · demo navigation</h2><p>Browse the mapped Academy specification screens and additional feature-preview screens. Public website pages are available from the splash screen. Some areas remain demos; live classes, account verification, learning records, and notifications use local server services.</p><div class="screen-index-count"><strong>${screenCatalog.length}</strong><span>app screens mapped</span></div><button class="secondary-button" type="button" data-action="export-screen-directory">Download screen directory JSON</button></div>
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
  if (type === "file") return "";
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
      : route === "tutor-dashboard" || route === "academy-overview" || route === "access-admin"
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
    ? `<section class="panel connected-workflow-panel">${cardHeader("Recent related activity", '<span class="subtle-label">SAVED TO YOUR ACCOUNT</span>')}<div class="spec-record-list">${linkedEvents.map((entry) => `<div class="spec-record"><span class="spec-record-mark">${icon("check")}</span><span class="spec-record-copy"><strong>${escapeHtml(specScreenByRoute[entry.route]?.title ?? "Related action")}</strong><small>${entry.summary ? `${escapeHtml(entry.summary)} · ` : ""}Saved ${new Date(entry.savedAt).toLocaleString()}</small></span><span class="status-chip ${demoStatusClass(entry.status)}">${escapeHtml(entry.status)}</span><a class="icon-button record-link" href="#${entry.route}" aria-label="Open related workspace">${icon("arrow")}</a></div>`).join("")}</div></section>`
    : "";
  const persistedOperationPanel = data.fields?.length
    ? `<section class="panel connected-workflow-panel">${cardHeader("Saved records", '<span class="subtle-label">YOU AND YOUR ORGANIZATION\'S STAFF</span>')}<div id="persistent-operation-records" class="spec-record-list">${renderLoadingState("Loading records…")}</div></section>`
    : "";
  const related = (data.links ?? []).map(([label, link]) => `<a href="#${link}" class="spec-related-link">${icon(relatedLinkIcon(label), "related-link-icon")}<span>${label}</span>${icon("arrow", "related-link-arrow")}</a>`).join("");
  let localBackendPanel = "";
  if (route === "account-profile") {
    localBackendPanel = `<section class="panel">${cardHeader("Password")}
      <div class="spec-record-actions"><a class="secondary-button" href="#${sessionStorage.getItem("edupilotRole") === "student" ? "student-forgot" : "forgot"}">Reset password</a></div></section>`;
  } else if (route === "notifications") {
    localBackendPanel = `<section class="panel">${cardHeader("Test an alert", '<span class="subtle-label">IN-APP · EMAIL · TEXT MESSAGE</span>')}<p class="report-copy">Send a test alert to yourself. Text messages need a verified phone number. If an email or text can't be sent, the alert stays in your in-app inbox.</p><form class="mock-form" data-form="local-notification"><div class="mock-fields"><label class="mock-field"><span>Channel</span><select name="channel"><option value="inapp">In-app</option><option value="email">Email</option><option value="sms">SMS · verified phone only</option></select></label><label class="mock-field"><span>Title</span><input name="title" maxlength="120" required></label><label class="mock-field"><span>Message</span><textarea name="body" rows="3" maxlength="500" required></textarea></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Send notification</button></div></form></section>`;
  } else if (route === "audit-integrations") {
    localBackendPanel = `<section class="panel">${cardHeader("PostgreSQL audit and disaster-recovery backups", '<span class="subtle-label">ENCRYPTED PG_DUMP · LOCAL STORAGE</span>')}<p class="report-copy">List and cryptographically/database-validate encrypted PostgreSQL snapshots. Restore is deliberately CLI-only and requires an operator confirmation; JSON application exports are not database backups.</p><div class="spec-record-actions"><button class="secondary-button" type="button" data-action="load-audit-events">${icon("clock")} Load audit events</button><button class="secondary-button" type="button" data-action="load-database-backups">${icon("download")} List encrypted backups</button></div><div id="local-audit-output" class="spec-record-list"></div><div id="database-backup-output" class="spec-record-list"></div></section>`;
  } else if (route === "learning-systems") {
    localBackendPanel = `<section class="panel">${cardHeader("Local learning passport", '<span class="subtle-label">DRAFT JSON EXPORT</span>')}<p class="report-copy">Export local learner evidence as a clearly labeled, non-certified passport draft.</p><button class="secondary-button" type="button" data-action="download-learning-passport">${icon("download")} Download passport JSON</button></section>`;
  } else if (route === "analytics-studio") {
    localBackendPanel = `<section class="panel">${cardHeader("PostgreSQL learning analytics", '<span class="subtle-label">LOCAL AGGREGATE</span>')}<p class="report-copy">Load aggregate evidence and server-recorded exam values.</p><button class="secondary-button" type="button" data-action="load-postgres-analytics">${icon("chart")} Load local analytics</button><div id="postgres-analytics-output" class="spec-stats"></div></section>`;
  }
  return `<div class="spec-page-intro"><div><span class="tag tag-blue">${screen.area.toUpperCase()}</span><h2>${screenTitle}</h2><p>${data.description}</p></div><a class="secondary-button index-return" href="#${workspaceHomeRoutes[screen.area] ?? workspaceHomeRoutes[lastWorkspaceArea] ?? "dashboard"}">${icon("grid")} Back to workspace</a></div>
    ${data.notice ? `<div class="sample-banner">${icon("shield")}<span>${data.notice}</span></div>` : ""}
    ${savedAction ? `<div class="sample-banner">${icon("check")}<span>Last saved: ${escapeHtml(savedAction.status)}. It's saved to your account and nothing was sent to anyone.</span></div>` : ""}
    ${statCards ? `<div class="spec-stats">${statCards}</div>` : ""}
    <div class="spec-page-grid"><div class="spec-main-column">${fieldContent}${rowContent}${localBackendPanel}    ${workflowContent}${persistedOperationPanel}</div><aside class="spec-side-column"><section class="panel spec-related">${cardHeader("Related screens")}<nav>${related}</nav></section></aside></div>`;
}


function homeSchoolLocalDateTime(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function renderHomeSchoolEventForm(event = null) {
  const activeLearners = homeSchoolAdminState.learners.filter((learner) => learner.active);
  const selectedIds = new Set((event?.learners || []).map((learner) => learner.id));
  const startsAt = event?.startsAt ? new Date(event.startsAt) : new Date(Date.now() + 60 * 60 * 1000);
  const endsAt = event?.endsAt ? new Date(event.endsAt) : new Date(startsAt.getTime() + 60 * 60 * 1000);
  const timezone = event?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return `<section class="panel home-school-admin-form">${cardHeader(event ? "Edit calendar event" : "Schedule an event")}
    <form class="mock-form" data-form="home-school-event" data-event-id="${escapeHtml(event?.id || "")}" data-updated-at="${escapeHtml(event?.updatedAt || "")}">
      <div class="mock-fields">
        <label class="mock-field"><span>Event title</span><input name="title" maxlength="180" value="${escapeHtml(event?.title || "")}" required></label>
        <label class="mock-field"><span>Location</span><input name="location" maxlength="240" value="${escapeHtml(event?.location || "")}"></label>
        <label class="mock-field"><span>Starts</span><input name="startsAt" type="datetime-local" value="${homeSchoolLocalDateTime(startsAt)}" required></label>
        <label class="mock-field"><span>Ends</span><input name="endsAt" type="datetime-local" value="${homeSchoolLocalDateTime(endsAt)}" required></label>
        <label class="mock-field"><span>Time zone</span><input name="timezone" maxlength="80" value="${escapeHtml(timezone)}" required></label>
        <label class="mock-field"><span>Description</span><textarea name="description" rows="3" maxlength="2000">${escapeHtml(event?.description || "")}</textarea></label>
        <fieldset class="mock-field home-school-learner-checks"><legend>Assign active learners</legend>
          ${activeLearners.length ? activeLearners.map((learner) => `<label class="mock-check"><input type="checkbox" name="learnerIds" value="${escapeHtml(learner.id)}" ${selectedIds.has(learner.id) ? "checked" : ""}><span>${escapeHtml(learner.displayName)}${learner.grade ? ` · ${escapeHtml(learner.grade)}` : ""}</span></label>`).join("") : '<p class="field-hint">Add an active learner before scheduling an event.</p>'}
        </fieldset>
      </div>
      <div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit" ${activeLearners.length ? "" : "disabled"}>${event ? "Save event changes" : "Create event"}</button>${event ? '<button class="secondary-button" type="button" data-hs-action="cancel-edit">Cancel</button>' : ""}</div>
    </form>
  </section>`;
}

function renderHomeSchoolCalendarEvent(event) {
  const syncStatus = event.syncStatus || "local";
  const attendanceRows = event.learners.length
    ? event.learners.map((learner) => `<form class="home-school-attendance-row" data-form="home-school-attendance" data-event-id="${escapeHtml(event.id)}" data-learner-id="${escapeHtml(learner.id)}">
        <div><strong>${escapeHtml(learner.name)}</strong><small>${escapeHtml(learner.grade || "Grade not set")}</small></div>
        <label class="mock-field"><span>Attendance</span><select name="status"><option value="unmarked" ${!learner.attendance ? "selected" : ""}>Unmarked</option><option value="present" ${learner.attendance === "present" ? "selected" : ""}>Present</option><option value="absent" ${learner.attendance === "absent" ? "selected" : ""}>Absent</option><option value="excused" ${learner.attendance === "excused" ? "selected" : ""}>Excused</option></select></label>
        <label class="mock-field"><span>Note</span><input name="note" maxlength="500" value="${escapeHtml(learner.attendanceNote || "")}" placeholder="Optional"></label>
        <button class="secondary-button" type="submit">Save attendance</button>
      </form>`).join("")
    : '<p class="empty-state">No learners are assigned to this event.</p>';
  const conflict = event.hasConflict
    ? `<div class="inline-notice" role="status"><strong>Google Calendar conflict.</strong> ${escapeHtml(event.googleConflict?.title || event.syncError || "Resolve which version to keep.")}<div class="spec-record-actions"><button class="secondary-button" type="button" data-hs-action="resolve-conflict" data-event-id="${escapeHtml(event.id)}" data-keep="homeschool">Keep Home School version</button><button class="secondary-button" type="button" data-hs-action="resolve-conflict" data-event-id="${escapeHtml(event.id)}" data-keep="google">Keep Google version</button></div></div>`
    : "";
  return `<article class="panel home-school-event">
    <div class="home-school-event-heading"><div><p class="eyebrow">${escapeHtml(new Date(event.startsAt).toLocaleString())} · ${escapeHtml(event.timezone)}</p><h3>${escapeHtml(event.title)}</h3><p>${escapeHtml(event.description || "No description")}</p>${event.location ? `<small>${escapeHtml(event.location)}</small>` : ""}</div><span class="status-chip ${syncStatus === "synced" ? "status-complete" : "status-progress"}">${escapeHtml(syncStatus.replaceAll("_", " "))}</span></div>
    ${event.syncError && !event.hasConflict ? `<p class="inline-notice" role="alert">${escapeHtml(event.syncError)}</p>` : ""}
    ${conflict}
    <details class="home-school-attendance"><summary>Attendance · ${event.learners.length} learner${event.learners.length === 1 ? "" : "s"}</summary><div class="home-school-attendance-list">${attendanceRows}</div></details>
    <div class="spec-record-actions"><button class="secondary-button" type="button" data-hs-action="edit-event" data-event-id="${escapeHtml(event.id)}">Edit</button><button class="secondary-button" type="button" data-hs-action="delete-event" data-event-id="${escapeHtml(event.id)}">Delete</button></div>
  </article>`;
}

function renderHomeSchoolAdminContent() {
  const state = homeSchoolAdminState;
  const activeLearners = state.learners.filter((learner) => learner.active);
  const tabs = [
    ["calendar", "Calendar and attendance"],
    ["learners", "Learner roster"],
    ["activity", "Activity history"],
  ];
  const tabBar = `<nav class="home-school-admin-tabs" aria-label="Home School administration">${tabs.map(([id, label]) => `<button class="${state.activeTab === id ? "button button-primary" : "secondary-button"}" type="button" data-hs-action="tab" data-tab="${id}" aria-current="${state.activeTab === id ? "page" : "false"}">${label}</button>`).join("")}</nav>`;
  const google = state.google || {};
  const googlePanel = `<section class="panel home-school-google">${cardHeader("Google Calendar sync", `<span class="status-chip ${google.connected ? "status-complete" : "status-progress"}">${google.connected ? "Connected" : google.configured ? "Not connected" : "Not configured"}</span>`)}
    <p>${google.connected ? `Connected account: ${escapeHtml(google.email)}${google.calendarId ? ` · calendar ${escapeHtml(google.calendarId)}` : ""}` : google.configured ? "Connect a Google account to synchronize calendar events." : "Calendar and attendance work without Google credentials. An operator must configure OAuth settings before connecting."}</p>
    ${google.lastSyncAt ? `<small>Last sync: ${escapeHtml(new Date(google.lastSyncAt).toLocaleString())}</small>` : ""}
    ${google.lastSyncError ? `<p class="inline-notice" role="alert">${escapeHtml(google.lastSyncError)}</p>` : ""}
    <div class="spec-record-actions">${google.connected
      ? `<button class="button button-primary" type="button" data-hs-action="google-sync">Sync now</button><button class="secondary-button" type="button" data-hs-action="google-disconnect">Disconnect Google Calendar</button>`
      : `<a class="button button-primary ${google.configured ? "" : "is-disabled"}" ${google.configured ? 'href="/api/homeschool-admin/google/connect"' : 'aria-disabled="true"'}>Connect Google Calendar</a>`}</div>
  </section>`;
  if (state.activeTab === "learners") {
    const rows = state.learners.map((learner) => `<div class="home-school-learner-row"><div><strong>${escapeHtml(learner.displayName)}</strong><small>${escapeHtml(learner.grade || "Grade not set")} · Added ${escapeHtml(new Date(learner.createdAt).toLocaleDateString())}</small></div><span class="status-chip ${learner.active ? "status-complete" : "status-progress"}">${learner.active ? "Active" : "Inactive"}</span><button class="secondary-button" type="button" data-hs-action="toggle-learner" data-learner-id="${escapeHtml(learner.id)}" data-active="${String(!learner.active)}">${learner.active ? "Deactivate" : "Activate"}</button></div>`).join("");
    return `${tabBar}<div class="sample-banner">${icon("shield")}<span>These actions use the existing Home School database. Existing learners and attendance records are retained; only a Super Admin can access this workspace.</span></div>
      <section class="panel">${cardHeader("Add a learner")}<form class="mock-form" data-form="home-school-learner"><div class="mock-fields"><label class="mock-field"><span>Learner name</span><input name="displayName" maxlength="120" required></label><label class="mock-field"><span>Grade</span><input name="grade" maxlength="80" placeholder="Optional"></label></div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Add learner</button></div></form></section>
      <section class="panel">${cardHeader("Learner roster", `<span class="status-chip status-complete">${activeLearners.length} active</span>`)}<div class="home-school-learner-list">${rows || '<p class="empty-state">No learners have been added yet.</p>'}</div></section>`;
  }
  if (state.activeTab === "activity") {
    const activityRows = state.audit.map((item) => `<article class="home-school-audit-row"><div><strong>${escapeHtml(item.action.replaceAll(".", " "))}</strong><small>${escapeHtml(item.adminName || "Super Admin")} · ${escapeHtml(item.targetType)} · ${escapeHtml(item.targetId)}</small></div><time datetime="${escapeHtml(item.createdAt)}">${escapeHtml(new Date(item.createdAt).toLocaleString())}</time>${item.details && Object.keys(item.details).length ? `<details><summary>Details</summary><pre>${escapeHtml(JSON.stringify(item.details, null, 2))}</pre></details>` : ""}</article>`).join("");
    return `${tabBar}<section class="panel">${cardHeader("Home School activity history", '<span class="subtle-label">LATEST 100 EVENTS</span>')}<div class="home-school-audit-list">${activityRows || '<p class="empty-state">No activity has been recorded yet.</p>'}</div></section>`;
  }
  const monthLabel = state.month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const monthControls = `<div class="home-school-month"><button class="secondary-button" type="button" data-hs-action="month" data-direction="-1" aria-label="Previous month">‹</button><h2>${escapeHtml(monthLabel)}</h2><button class="secondary-button" type="button" data-hs-action="month" data-direction="1" aria-label="Next month">›</button></div>`;
  const events = state.events.map(renderHomeSchoolCalendarEvent).join("");
  return `${tabBar}<div class="sample-banner">${icon("shield")}<span>Events, learner roster, attendance and audit history are stored in the dedicated Home School database. Google Calendar sync is optional; attendance is always recorded by an administrator.</span></div>
    ${googlePanel}
    ${renderHomeSchoolEventForm(state.events.find((event) => event.id === state.editingEventId) || null)}
    <section class="panel">${cardHeader("Scheduled events", `<span class="status-chip status-complete">${state.events.length} event${state.events.length === 1 ? "" : "s"}</span>`)}${monthControls}<div class="home-school-event-list">${events || '<p class="empty-state">No events scheduled for this month.</p>'}</div></section>`;
}

async function renderHomeSchoolAdminPage() {
  const app = document.querySelector("#app");
  const route = window.location.hash.slice(1);
  const title = "Home School administration";
  const subtitle = "SUPER ADMIN · SHARED HOME SCHOOL RECORDS";
  if (currentApiUser()?.role !== "system") {
    app.innerHTML = renderShell(`<section class="panel home-gate">${icon("lock")}<h2>Super Admin access required</h2><p>Sign in with a Super Admin account to manage the Home School learner roster, calendar and attendance.</p><a class="button button-primary" href="#admin-login">Admin sign in ${icon("arrow")}</a></section>`, title, "RESTRICTED SYSTEM OPERATIONS");
    return;
  }
  app.innerHTML = renderShell(renderLoadingPanel("Loading Home School records…"), title, subtitle);
  try {
    const monthStart = new Date(homeSchoolAdminState.month.getFullYear(), homeSchoolAdminState.month.getMonth(), 1);
    const monthEnd = new Date(homeSchoolAdminState.month.getFullYear(), homeSchoolAdminState.month.getMonth() + 1, 1);
    const query = new URLSearchParams({ from: monthStart.toISOString(), to: monthEnd.toISOString() });
    const [status, learners, calendar, audit] = await Promise.all([
      edupilotApi.request("/api/homeschool-admin/status"),
      edupilotApi.request("/api/homeschool-admin/learners"),
      edupilotApi.request(`/api/homeschool-admin/calendar?${query}`),
      edupilotApi.request("/api/homeschool-admin/audit"),
    ]);
    if (window.location.hash.slice(1) !== route) return;
    homeSchoolAdminState.google = status.google;
    homeSchoolAdminState.learners = learners.learners;
    homeSchoolAdminState.events = calendar.events;
    homeSchoolAdminState.audit = audit.events;
    const callbackResult = new URLSearchParams(window.location.search).get("homeschool_google");
    const callbackMessages = {
      connected: "Google Calendar connected.",
      "not-configured": "Google Calendar OAuth is not configured.",
      cancelled: "Google Calendar connection was cancelled.",
      error: "Google Calendar could not be connected; check the server logs.",
    };
    if (callbackResult) {
      window.history.replaceState(null, "", `${window.location.pathname}#homeschool-admin`);
      showDemoToast(callbackMessages[callbackResult] || "Google Calendar connection returned.");
    }
    app.innerHTML = renderShell(renderHomeSchoolAdminContent(), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Home School workspace unavailable</h2><p role="alert">${escapeHtml(error.message)}</p><p>Check that HOMESCHOOL_DATABASE_URL is configured and the existing Home School schema has been initialized.</p><button class="secondary-button" type="button" data-action="reload-workspace">Try again</button></section>`, title, subtitle);
  }
}

async function handleHomeSchoolAdminAction(button) {
  const action = button.dataset.hsAction;
  if (action === "tab") {
    homeSchoolAdminState.activeTab = button.dataset.tab || "calendar";
    await renderHomeSchoolAdminPage();
    return;
  }
  if (action === "month") {
    homeSchoolAdminState.month = new Date(
      homeSchoolAdminState.month.getFullYear(),
      homeSchoolAdminState.month.getMonth() + Number(button.dataset.direction || 0),
      1,
    );
    await renderHomeSchoolAdminPage();
    return;
  }
  if (action === "edit-event") {
    homeSchoolAdminState.editingEventId = button.dataset.eventId;
    await renderHomeSchoolAdminPage();
    return;
  }
  if (action === "cancel-edit") {
    homeSchoolAdminState.editingEventId = null;
    await renderHomeSchoolAdminPage();
    return;
  }
  if (action === "delete-event" && !window.confirm("Delete this calendar event? Recorded attendance will be retained in the audit history.")) return;
  if (action === "google-disconnect" && !window.confirm("Disconnect Google Calendar? Existing Home School events and attendance will be kept.")) return;
  button.disabled = true;
  try {
    if (action === "toggle-learner") {
      await edupilotApi.request(`/api/homeschool-admin/learners/${encodeURIComponent(button.dataset.learnerId)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: button.dataset.active === "true" }),
      });
    } else if (action === "delete-event") {
      await edupilotApi.request(`/api/homeschool-admin/calendar/${encodeURIComponent(button.dataset.eventId)}`, { method: "DELETE" });
    } else if (action === "google-sync") {
      await edupilotApi.request("/api/homeschool-admin/google/sync", { method: "POST", body: "{}" });
    } else if (action === "google-disconnect") {
      await edupilotApi.request("/api/homeschool-admin/google/disconnect", { method: "POST", body: "{}" });
    } else if (action === "resolve-conflict") {
      await edupilotApi.request(`/api/homeschool-admin/calendar/${encodeURIComponent(button.dataset.eventId)}/resolve-conflict`, {
        method: "POST",
        body: JSON.stringify({ keep: button.dataset.keep }),
      });
    } else {
      return;
    }
    homeSchoolAdminState.editingEventId = null;
    await renderHomeSchoolAdminPage();
    showDemoToast("Home School records updated.");
  } catch (error) {
    showDemoToast(`Unable to update Home School records: ${error.message}`);
    button.disabled = false;
  }
}

async function handleHomeSchoolAdminForm(form) {
  const type = form.dataset.form;
  if (!["home-school-event", "home-school-learner", "home-school-attendance"].includes(type)) return false;
  const values = new FormData(form);
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    if (type === "home-school-event") {
      const eventId = form.dataset.eventId;
      const body = {
        title: String(values.get("title") || "").trim(),
        description: String(values.get("description") || "").trim(),
        location: String(values.get("location") || "").trim(),
        startsAt: new Date(String(values.get("startsAt") || "")).toISOString(),
        endsAt: new Date(String(values.get("endsAt") || "")).toISOString(),
        timezone: String(values.get("timezone") || "UTC").trim(),
        learnerIds: values.getAll("learnerIds").map(String),
      };
      if (eventId) body.expectedUpdatedAt = form.dataset.updatedAt;
      await edupilotApi.request(`/api/homeschool-admin/calendar${eventId ? `/${encodeURIComponent(eventId)}` : ""}`, {
        method: eventId ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      homeSchoolAdminState.editingEventId = null;
    } else if (type === "home-school-learner") {
      await edupilotApi.request("/api/homeschool-admin/learners", {
        method: "POST",
        body: JSON.stringify({
          displayName: String(values.get("displayName") || "").trim(),
          grade: String(values.get("grade") || "").trim(),
        }),
      });
    } else {
      await edupilotApi.request(`/api/homeschool-admin/calendar/${encodeURIComponent(form.dataset.eventId)}/attendance/${encodeURIComponent(form.dataset.learnerId)}`, {
        method: "PUT",
        body: JSON.stringify({
          status: String(values.get("status") || "unmarked"),
          note: String(values.get("note") || "").trim(),
        }),
      });
    }
    await renderHomeSchoolAdminPage();
    showDemoToast("Home School records saved.");
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
  return true;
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
  if (/(approved|active|reviewed|attended|covered|complete)/.test(value)) return "status-complete";
  if (/(pending|needs|uncovered|review|submitted|saved|recorded|requested|received|provisional|decision|declined|triage)/.test(value)) return "status-progress";
  return "status-locked";
}

async function renderAccountServicePage(route) {
  const app = document.querySelector("#app");
  const routeAtStart = window.location.hash.slice(1);
  const pageInfo = {
    "family-setup": ["Child access and family linking", "LINKED LEARNERS AND CONSENT"],
    "account-profile": ["Account profile and security", "YOUR DETAILS, PASSWORD AND PREFERENCES"],
    notifications: ["Notifications", "ALERTS FOR YOUR ACCOUNT"],
    support: ["Academic support", "REQUESTS AND REPLIES"],
  };
  const [title, subtitle] = pageInfo[route];
  app.innerHTML = renderShell(renderLoadingPanel("Loading your account data…"), title, subtitle);
  try {
    let content = "";
    if (route === "family-setup") {
      const [{ learners }] = await Promise.all([
        edupilotApi.request("/api/family/learners"),
        loadCurriculumOptions().catch(() => null),
      ]);
      const academicSetupFields = curriculumPicker(pickerStateFrom(null));
      const rows = learners.map((learner) => {
        const statusLabels = {
          approved: "Approved",
          pending_verification: "Verify email",
          profile_incomplete: "Complete profile",
          pending_phone_verification: "Verify phone",
          pending_review: "Awaiting approval",
          rejected: "Not approved",
        };
        const status = learner.account_approval_status || "approved";
        const studentProfile = learner.profile;
        const academicProfile = studentProfile?.academicProfile;
        const academicSubjects = Array.isArray(academicProfile?.subjects)
          ? academicProfile.subjects.join(", ")
          : String(academicProfile?.subjects || "Not provided");
        const certificates = Array.isArray(learner.certificates) ? learner.certificates : [];
        // The same details the learner sees and edits in My profile.
        const personal = learner.personal || {};
        const shown = (value) => escapeHtml(value || "Not provided");
        const selectedCurriculum = learner.selected_curriculum;
        const currentClass = selectedCurriculum || academicProfile;
        const curriculumEditor = `<details class="ep-disclosure family-class-editor">
          <summary>Class, board and subjects</summary>
          <p class="ep-caption">Shared with this learner and with any teacher who has an accepted connection. Changing the class keeps older study-plan entries.</p>
          ${currentClass ? `<p class="family-class-current"><strong>Now:</strong> ${escapeHtml(currentClass.board)} · ${escapeHtml(classLabel(currentClass.grade))}${academicProfile?.medium ? ` · ${escapeHtml(academicProfile.medium)} medium` : ""}${academicProfile?.group ? ` · ${escapeHtml(academicProfile.group)}` : ""} · ${escapeHtml((currentClass.subjects || []).join(", "))}${selectedCurriculum?.syllabusName ? ` · <a href="/api/family/curriculum-selections/${encodeURIComponent(selectedCurriculum.id)}/syllabus">${escapeHtml(selectedCurriculum.syllabusName)}</a>` : ""}</p>` : '<p class="ep-empty-line">No board or class is chosen yet.</p>'}
          ${selectedCurriculum ? `<div class="ep-actions"><button class="ep-button ep-button-secondary" type="button" data-action="open-family-study-plan" data-learner-id="${escapeHtml(learner.learner_id)}">Open learner study plan</button>
            <button class="ep-button ep-button-secondary" type="button" data-action="archive-family-curriculum" data-selection-id="${escapeHtml(selectedCurriculum.id)}">Archive current selection</button></div>` : ""}
          <form class="ep-form" data-form="family-curriculum-selection" data-learner-id="${escapeHtml(learner.learner_id)}">
            ${curriculumPicker(pickerStateFrom(academicProfile))}
            <label class="ep-field"><span>Syllabus PDF <em class="ep-optional">Optional</em></span><input name="syllabusPdf" type="file" accept="application/pdf,.pdf"></label>
            <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p>
              <button class="ep-button ep-button-secondary" type="button" data-action="family-next-class">${icon("arrow")}Move to next class</button>
              <button class="ep-button ep-button-primary" type="submit">Save and share</button></div>
          </form>
        </details>`;
        return `<article class="family-learner-card">
          <header class="family-learner-card-header">
            <div class="family-learner-identity">
              ${epAvatar(learner.learner_name)}
              <span class="ep-record-copy"><strong>${escapeHtml(learner.learner_name)}</strong><small>${escapeHtml(learner.learner_email)} · ${escapeHtml(learner.relationship)} · Linked ${new Date(learner.created_at).toLocaleString()}</small></span>
            </div>
            <div class="family-learner-status">
              <span class="ep-badge ${status === "approved" ? "ep-tone-green" : status === "rejected" || !learner.is_active ? "ep-tone-slate" : "ep-tone-orange"}">${statusLabels[status] || "Setup required"}</span>
              <span class="ep-badge ${learner.is_active === false ? "ep-tone-slate" : status === "approved" ? "ep-tone-green" : "ep-tone-orange"}">${learner.is_active === false ? "Account inactive" : status === "approved" ? "Account active" : "Not active yet"}</span>
            </div>
          </header>
          <div class="family-learner-actions">
            <div class="ep-actions">
            ${learner.is_active === false
              ? `<button class="ep-button ep-button-secondary" type="button" data-action="set-family-learner-status" data-learner-id="${escapeHtml(learner.learner_id)}" data-active="true">Reactivate account</button>`
              : `<button class="ep-button ep-button-secondary" type="button" data-action="set-family-learner-status" data-learner-id="${escapeHtml(learner.learner_id)}" data-active="false">Deactivate account</button>`}
            ${status !== "approved" && learner.application_id ? `<button class="ep-button ep-button-secondary" type="button" data-action="cancel-family-learner-application" data-application-id="${escapeHtml(learner.application_id)}">Cancel pending account</button>` : ""}
            <button class="ep-button ep-button-secondary" type="button" data-action="unlink-family-learner" data-learner-id="${escapeHtml(learner.learner_id)}">Unlink</button>
            </div>
          </div>
          <div class="family-learner-content">
            <section class="family-learner-profile">
              <h3>Learner profile</h3>
              <div class="learner-private-profile">
                ${learner.has_profile_photo ? `<img src="/api/family/learners/${encodeURIComponent(learner.learner_id)}/profile-photo" alt="${escapeHtml(learner.learner_name)} profile photo">` : ""}
                <dl class="ep-detail-grid">
                  <div class="ep-detail-wide"><dt>Email</dt><dd>${shown(learner.learner_email)}</dd></div>
                  <div><dt>Date of birth</dt><dd>${shown(personal.dateOfBirth)}</dd></div>
                  <div><dt>Age</dt><dd>${studentProfile?.age == null ? "Not provided" : escapeHtml(String(studentProfile.age))}</dd></div>
                  <div><dt>Gender</dt><dd>${shown(learnerGenderLabels[personal.gender])}</dd></div>
                  <div><dt>Phone</dt><dd>${shown(personal.phone)}</dd></div>
                  <div><dt>City</dt><dd>${shown(personal.city)}</dd></div>
                  <div><dt>Country</dt><dd>${shown(personal.country)}</dd></div>
                  <div><dt>Timezone</dt><dd>${shown(personal.timezone)}</dd></div>
                  <div><dt>Preferred language</dt><dd>${shown(personal.preferredLanguage)}</dd></div>
                  <div class="ep-detail-wide"><dt>Address</dt><dd>${shown(personal.address)}</dd></div>
                  <div class="ep-detail-wide"><dt>About</dt><dd>${shown(personal.bio)}</dd></div>
                  <div class="ep-detail-wide"><dt>Board and class</dt><dd>${academicProfile ? `${escapeHtml(academicProfile.board)} · ${escapeHtml(academicProfile.curriculum)} · ${escapeHtml(classLabel(academicProfile.grade))}` : "Not provided"}</dd></div>
                  <div class="ep-detail-wide"><dt>Subjects</dt><dd>${escapeHtml(academicProfile ? academicSubjects : "Not provided")}</dd></div>
                  <div class="ep-detail-wide"><dt>Certificate files</dt><dd>${certificates.map((certificate) => `<a href="${escapeHtml(certificate.downloadUrl)}">${escapeHtml(certificate.title)}</a> · ${escapeHtml(certificate.issuingOrganization || "Issuer not listed")} · ${escapeHtml(certificate.issueDate || "Issue date not listed")}`).join("<br>") || "None"}</dd></div>
                </dl>
              </div>
            </section>
            <div class="family-learner-management">
              ${curriculumEditor}
              <details class="ep-disclosure">
                <summary>Edit learner details and sign-in</summary>
                <div class="family-learner-editors">
          <form class="ep-form" data-form="family-learner-edit" data-learner-id="${escapeHtml(learner.learner_id)}">
            <div class="ep-fields">
              <label class="ep-field"><span>Learner name</span><input name="name" maxlength="100" value="${escapeHtml(learner.learner_name)}" required></label>
              <label class="ep-field"><span>Sign-in email</span><input name="email" type="email" maxlength="254" autocomplete="off" value="${escapeHtml(learner.learner_email || "")}" required><small>Changes straight away. No code is sent to your child.</small></label>
              <label class="ep-field"><span>Your relationship</span><select name="relationship" required>${["Parent", "Legal guardian", "Caregiver"].map((item) => `<option ${learner.relationship === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
              <label class="ep-field"><span>Date of birth</span><input name="dateOfBirth" type="date" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHtml(personal.dateOfBirth || "")}" required></label>
              <label class="ep-field"><span>Gender</span><select name="gender"><option value="">Not provided</option>${Object.entries(learnerGenderLabels).map(([value, label]) => `<option value="${value}" ${personal.gender === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
              <label class="ep-field"><span>Phone (optional)</span><input name="phone" type="tel" maxlength="30" value="${escapeHtml(personal.phone || "")}"></label>
              <label class="ep-field"><span>City (optional)</span><input name="city" maxlength="120" value="${escapeHtml(personal.city || "")}"></label>
              <label class="ep-field"><span>Country (optional)</span><input name="country" maxlength="80" value="${escapeHtml(personal.country || "")}"></label>
              <label class="ep-field"><span>Timezone (optional)</span><input name="timezone" maxlength="80" value="${escapeHtml(personal.timezone || "")}"></label>
              <label class="ep-field"><span>Preferred language (optional)</span><select name="preferredLanguage"><option value="">Not provided</option>${["English", "Urdu"].map((language) => `<option ${personal.preferredLanguage === language ? "selected" : ""}>${language}</option>`).join("")}</select></label>
              <label class="ep-field"><span>Address (optional)</span><input name="address" maxlength="240" value="${escapeHtml(personal.address || "")}"></label>
              <label class="ep-field"><span>About (optional)</span><textarea name="bio" maxlength="1500" rows="2">${escapeHtml(personal.bio || "")}</textarea></label>
            </div>
            <p class="ep-caption">Your child sees and can edit these same details in their My profile. Change the class, board and subjects under <strong>Class, board and subjects</strong>.</p>
            <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-ghost" type="button" data-action="clear-family-learner-details" data-learner-id="${escapeHtml(learner.learner_id)}">Clear optional details</button><button class="ep-button ep-button-secondary" type="submit">Save learner details</button></div>
          </form>
          <form class="ep-form" data-form="family-learner-password" data-learner-id="${escapeHtml(learner.learner_id)}">
            <div class="ep-fields">
              <label class="ep-field"><span>New learner password</span><input name="newPassword" type="password" minlength="8" maxlength="72" autocomplete="new-password" required></label>
              <label class="ep-field"><span>Confirm new password</span><input name="confirmPassword" type="password" minlength="8" maxlength="72" autocomplete="new-password" required></label>
            </div>
            <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Reset learner password</button></div>
          </form>
                </div>
              </details>
            </div>
          </div>
        </article>`;
      }).join("");
      content = `<div class="ep-portal family-setup-page">
        <div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>Student accounts are active as soon as you create them. The learner signs in with the email and password you set here. Guardian consent is recorded, but legal identity or guardianship is not independently verified.</span></div>
        ${learners.length ? `<div class="ep-grid ep-stats">${epStat({ value: String(learners.length), label: learners.length === 1 ? "Linked learner" : "Linked learners", iconName: "users", tone: "blue" })}${epStat({ value: String(learners.filter((learner) => learner.is_active !== false && (learner.account_approval_status || "approved") === "approved").length), label: "Accounts active", iconName: "circle-check", tone: "green" })}${epStat({ value: String(learners.filter((learner) => (learner.account_approval_status || "approved") !== "approved").length), label: "Still setting up", iconName: "clock", tone: "orange" })}</div>` : ""}
        <section class="ep-panel">${panelHeader(`Linked learner accounts · ${learners.length}`)}<div class="ep-card ep-panel-body"><div class="ep-record-list family-learner-list">${rows || '<p class="ep-empty-line">No learner accounts are linked to your family yet.</p>'}</div></div></section>
        <section class="ep-panel family-create-panel">${panelHeader("Create and link a learner account")}<div class="ep-card ep-panel-body">${learnerImportStrip()}<p class="ep-caption">Set the learner's email and initial password. They can sign in straight away; no email code is needed. Age is calculated from date of birth. School name is not collected.</p>
        <p class="ep-caption">Choose the learner's board and class; their subjects are ticked for you. If the board isn't listed, choose Other.</p>
        <form class="ep-form" data-form="family-link"><div class="family-link-grid">
          <section class="family-link-section"><h3>Account and learner details</h3><div class="ep-fields">
          <label class="ep-field"><span>Learner name</span><input name="name" maxlength="100" autocomplete="name" required></label>
          <label class="ep-field"><span>Learner email / sign-in</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>
          <label class="ep-field"><span>Initial password</span><span class="password-input-wrap"><input name="password" type="password" data-password-input minlength="8" autocomplete="new-password" required><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Show password" aria-pressed="false">${icon("eye")}</button></span></label>
          <label class="ep-field"><span>Your relationship</span><select name="relationship" required><option value="">Choose relationship</option><option>Parent</option><option>Legal guardian</option><option>Caregiver</option></select></label>
          <label class="ep-field"><span>Gender</span><select name="gender" required><option value="">Choose</option>${Object.entries(learnerGenderLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Date of birth</span><input name="dateOfBirth" type="date" max="${new Date().toISOString().slice(0, 10)}" required><small>Age is calculated automatically and is never manually entered.</small></label>
          </div></section>
          <section class="family-link-section"><h3>Learning pathway</h3><div class="ep-fields">${academicSetupFields}</div></section>
          <section class="family-link-section family-link-consent"><h3>Privacy and consent</h3><div class="ep-fields">
          <label class="ep-field"><span>Leaderboard display name (required only if sharing)</span><input name="leaderboardDisplayName" maxlength="40" placeholder="A chosen name, not the student's email"></label>
          <label class="ep-check"><input type="checkbox" name="leaderboardOptIn"><span>I consent to show this display name, XP and rank to all signed-in EduPilot users. I can withdraw this consent at any time.</span></label>
          <label class="ep-check"><input type="checkbox" name="guardianConsent" required><span>I confirm I am authorized to create and manage this learner account.</span></label>
          </div></section>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Create learner and link account</button></div></form></div></section>
        </div>`;
    } else if (route === "account-profile") {
      const { user, profile } = await edupilotApi.request("/api/auth/profile");
      const educator = ["teacher", "tutor"].includes(user.primary_role);
      const familyProfileData = ["parent", "student"].includes(user.primary_role)
        ? await edupilotApi.request("/api/auth/family-profile")
        : null;
      const educatorProfileData = educator
        ? await edupilotApi.request("/api/auth/educator-profile")
        : null;
      const studentProfileData = user.primary_role === "student"
        ? await edupilotApi.request("/api/student/profile")
        : null;
      content = `<section class="ep-panel">${panelHeader("Personal account")}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="account-profile"><div class="ep-fields">
        <label class="ep-field"><span>Display name</span><input name="name" maxlength="100" value="${escapeHtml(user.name)}" required></label>
        <label class="ep-field"><span>Account ID</span><input value="${escapeHtml(String(user.id))}" readonly><small>This unique ID belongs to your account.</small></label>
        <label class="ep-field"><span>Account email</span><input type="email" value="${escapeHtml(user.email)}" readonly><small>Email changes require a verified address and aren’t available here.</small></label>
        <label class="ep-field"><span>Preferred language</span><select name="preferredLanguage">${["English", "Urdu"].map((item) => `<option ${profile.preferredLanguage === item ? "selected" : ""}>${item}</option>`).join("")}</select><small>Preference is saved; translation/localization is not enabled.</small></label>
        <label class="ep-field"><span>Text size</span><select name="textSize">${["Default", "Large", "Extra large"].map((item) => `<option ${profile.textSize === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label class="ep-check"><input type="checkbox" name="reduceMotion" ${profile.reduceMotion ? "checked" : ""}><span>Reduce motion</span></label>
        <label class="ep-check"><input type="checkbox" name="captions" ${profile.captions ? "checked" : ""}><span>Prefer captions when available</span></label>
        <label class="ep-field"><span>Weekly summary preference</span><select name="weeklySummary">${["In-app", "Email", "Off"].map((item) => `<option ${profile.weeklySummary === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        ${educator ? `<label class="ep-check educator-role-toggle"><input type="checkbox" name="dualEducator" ${user.secondary_role ? "checked" : ""}><span>Enable both Teacher and Tutor workspaces</span></label><p class="ep-caption">When enabled, a workspace switch appears beside Log out. Disable it here to remove access to the other educator workspace.</p>` : ""}
      </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Save account settings</button></div></form></div></section>
      <section class="ep-panel">${panelHeader("Password and sign-in")}<div class="ep-card ep-panel-body">
        <div class="ep-actions"><a class="ep-button ep-button-secondary" href="#${user.primary_role === "student" ? "student-forgot" : user.primary_role === "parent" ? "parent-forgot" : ["teacher", "tutor"].includes(user.primary_role) ? `${user.role}-forgot` : "admin-forgot"}">Reset password</a></div>
        <form class="ep-form" data-form="change-password"><div class="ep-fields">
          <label class="ep-field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password" required></label>
          <label class="ep-field"><span>New password</span><input type="password" name="newPassword" minlength="8" autocomplete="new-password" required></label>
          <label class="ep-field"><span>Confirm new password</span><input type="password" name="confirmPassword" minlength="8" autocomplete="new-password" required></label>
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Change password</button></div></form></div></section>`;
      if (familyProfileData?.application) {
        const familyProfile = familyProfileData.profile || {};
        content += `<section class="ep-panel">${panelHeader(user.primary_role === "student" ? "Learner profile details" : "Parent / guardian profile")}<div class="ep-card ep-panel-body">
          <form class="ep-form" data-form="family-profile-update" data-application-id="${escapeHtml(familyProfileData.application.id)}"><div class="ep-fields">
            <label class="ep-field"><span>Display name</span><input name="displayName" maxlength="100" value="${escapeHtml(familyProfile.displayName || user.name)}" required></label>
            <label class="ep-field"><span>City / region</span><input name="city" maxlength="120" value="${escapeHtml(familyProfile.city || "")}" required></label>
            <label class="ep-field"><span>Timezone</span><input name="timezone" maxlength="80" value="${escapeHtml(familyProfile.timezone || "")}" required></label>
            <label class="ep-field"><span>Preferred language</span><select name="preferredLanguage" required>${["English", "Urdu"].map((language) => `<option ${familyProfile.preferredLanguage === language ? "selected" : ""}>${language}</option>`).join("")}</select></label>
            ${user.primary_role === "student" ? `<label class="ep-field"><span>Grade / year level</span><input name="gradeLevel" maxlength="40" value="${escapeHtml(familyProfile.gradeLevel || "")}" required></label>` : ""}
          </div><label class="ep-check"><input type="checkbox" name="profileConfirmed" required><span>I confirm these updated profile details are accurate.</span></label>
          <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Update learner profile</button></div></form></div></section>`;
      }
      if (user.primary_role === "student" && studentProfileData) {
        const academic = studentProfileData.profile.academicProfile || {};
        content += `<section class="ep-panel">${panelHeader("Academic and learner details")}<div class="ep-card ep-panel-body">
          <form class="ep-form" data-form="student-academic-profile"><div class="ep-fields">
            <label class="ep-field"><span>Date of birth</span><input name="dateOfBirth" type="date" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHtml(studentProfileData.profile.dateOfBirth || "")}" required></label>
            <label class="ep-field"><span>Gender (optional)</span><select name="gender"><option value="">Not provided</option><option value="female" ${studentProfileData.profile.gender === "female" ? "selected" : ""}>Female</option><option value="male" ${studentProfileData.profile.gender === "male" ? "selected" : ""}>Male</option></select></label>
            <label class="ep-field"><span>Board / pathway</span><input name="board" maxlength="120" value="${escapeHtml(academic.board || "")}" required></label>
            <label class="ep-field"><span>Curriculum / stream</span><input name="curriculum" maxlength="120" value="${escapeHtml(academic.curriculum || "")}" required></label>
            <label class="ep-field"><span>Grade / class</span><input name="grade" maxlength="40" value="${escapeHtml(academic.grade || "")}" required></label>
            <label class="ep-field"><span>Academic year (optional)</span><input name="academicYear" maxlength="20" value="${escapeHtml(academic.academicYear || "")}"></label>
            <label class="ep-field"><span>Subjects (comma-separated)</span><textarea name="subjects" maxlength="1600" rows="3" required>${escapeHtml(Array.isArray(academic.subjects) ? academic.subjects.join(", ") : "")}</textarea></label>
          </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Update learner details</button></div></form></div></section>`;
      }
      if (educatorProfileData?.application?.status === "approved") {
        const application = educatorProfileData.application;
        const professional = application.professional_profile || {};
        content += `<section class="ep-panel">${panelHeader("Educator professional profile")}<div class="ep-card ep-panel-body">
          <form class="ep-form" data-form="educator-profile-update" data-application-id="${escapeHtml(application.id)}"><div class="ep-fields">
            <label class="ep-field"><span>Display name</span><input name="displayName" maxlength="100" value="${escapeHtml(professional.displayName || user.name)}" required></label>
            <label class="ep-field"><span>Professional title</span><input name="professionalTitle" maxlength="120" value="${escapeHtml(professional.professionalTitle || "")}"></label>
            <label class="ep-field"><span>City / region</span><input name="city" maxlength="120" value="${escapeHtml(professional.city || "")}"></label>
            <label class="ep-field"><span>Timezone</span><input name="timezone" maxlength="80" value="${escapeHtml(professional.timezone || "")}"></label>
            <label class="ep-field"><span>Qualification</span><input name="qualification" maxlength="120" value="${escapeHtml(application.qualification || "")}"></label>
            <label class="ep-field"><span>Institution</span><input name="institution" maxlength="160" value="${escapeHtml(application.institution || "")}"></label>
            <label class="ep-field"><span>Subject specialization</span><input name="subject" maxlength="120" value="${escapeHtml(application.subject_specialization || "")}"></label>
            <label class="ep-field"><span>Years of experience</span><input name="experienceYears" type="number" min="0" max="60" value="${escapeHtml(application.experience_years ?? "")}"></label>
            <label class="ep-field"><span>Professional bio</span><textarea name="bio" maxlength="1500" rows="4">${escapeHtml(professional.bio || "")}</textarea></label>
          </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Update educator profile</button></div></form></div></section>`;
      }
      content += `<section class="ep-panel account-deactivation-panel">${panelHeader("Delete / deactivate account")}<div class="ep-card ep-panel-body">
        <p>Deactivating ends all sessions and blocks sign-in. Account records are retained; contact an administrator if you need reactivation.</p>
        <button class="ep-button ep-button-secondary" type="button" data-action="deactivate-account">Deactivate my account</button></div></section>`;
      if (studentProfileData) {
        content += renderPrivateStudentProfile(studentProfileData.profile, studentProfileData.certificates);
      }
    } else if (route === "notifications") {
      const { notifications } = await edupilotApi.request("/api/notifications");
      const unread = notifications.filter((item) => !item.read_at).length;
      const role = currentApiUser()?.role;
      const notificationRow = (item) => {
        const target = notificationTarget(item, role);
        const id = escapeHtml(item.id);
        return epRecord({
          title: item.title, detail: `${item.body} · ${new Date(item.created_at).toLocaleString()}`,
          iconName: "bell", tone: item.read_at ? "slate" : "blue", badge: item.read_at ? "Read" : "New", badgeTone: item.read_at ? "slate" : "orange",
          actions: `${target ? `<button class="ep-button ep-button-primary" type="button" data-action="open-notification" data-notification-id="${id}" data-target-route="${escapeHtml(target)}" data-unread="${item.read_at ? "false" : "true"}">Open ${icon("arrow")}</button>` : ""}${item.read_at ? "" : `<button class="ep-button ep-button-secondary" type="button" data-action="mark-notification-read" data-notification-id="${id}">Mark as read</button>`}<button class="ep-button ep-button-secondary ep-button-quiet" type="button" data-action="delete-notification" data-notification-id="${id}" aria-label="Delete notification: ${escapeHtml(item.title)}">Delete</button>`,
        });
      };
      const newRows = notifications.filter((item) => !item.read_at).map(notificationRow).join("");
      const earlierRows = notifications.filter((item) => item.read_at).map(notificationRow).join("");
      const group = (label, count, rows) => `<section class="ep-notification-group"><h3 class="ep-thread-title">${escapeHtml(label)}<span class="ep-badge ep-tone-slate">${count}</span></h3><div class="ep-record-list">${rows}</div></section>`;
      const headerActions = unread
        ? `<span class="ep-panel-head-actions">${epBadge(`${unread} unread`, "orange")}<button class="ep-button ep-button-secondary" type="button" data-action="mark-all-notifications-read">${icon("check")} Mark all as read</button></span>`
        : notifications.length ? epBadge("All read", "green") : "";
      content = `<section class="ep-panel">${panelHeader("Your notifications", headerActions)}<div class="ep-card ep-panel-body"><p class="ep-caption">New alerts appear here as soon as they arrive. Use Open to go to the screen an alert is about.</p>
        ${notifications.length
          ? `${newRows ? group("New", unread, newRows) : ""}${earlierRows ? group("Earlier", notifications.length - unread, earlierRows) : ""}`
          : '<p class="ep-empty-line">You have no notifications.</p>'}</div></section>`;
    } else {
      const { requests, canReview } = await edupilotApi.request("/api/support/requests");
      const supportTones = { open: "blue", in_progress: "orange", resolved: "green" };
      const supportStatusLabel = (status) => (status === "in_progress" ? "In progress" : status[0].toUpperCase() + status.slice(1));
      const ownRole = canReview ? "staff" : "requester";
      const rows = requests.map((item) => {
        const tone = supportTones[item.status] || "blue";
        const requestId = escapeHtml(item.id);
        const thread = (item.messages || []).map((entry) => {
          const name = entry.authorRole === "staff" && !canReview ? "Support team" : entry.authorName;
          return `<article class="family-thread-message ${entry.authorRole === ownRole ? "is-current-user" : ""}">
            <div class="ep-row-head"><span class="ep-thread-author">${epAvatar(name)}<strong>${escapeHtml(name)}</strong></span><small>${entry.authorRole === "staff" ? "Support team" : "Requester"} · ${escapeHtml(new Date(entry.createdAt).toLocaleString())}</small></div>
            <p>${escapeHtml(entry.message)}</p>
          </article>`;
        }).join("");
        const files = (item.files || []).map((file) => `<a class="ep-button ep-button-secondary" href="/api/support/requests/${encodeURIComponent(item.id)}/files/${encodeURIComponent(file.id)}">${icon("download")} ${escapeHtml(file.name)}</a>`).join("");
        const canAttach = (item.files || []).length < 5;
        const replyForm = canReview
          ? `<form class="ep-form" data-form="support-response" data-request-id="${requestId}" data-file-count="${(item.files || []).length}"><div class="ep-fields"><label class="ep-field"><span>Reply</span><textarea name="response" maxlength="2000" rows="2" placeholder="Reply to the requester"></textarea></label><label class="ep-field"><span>Status</span><select name="status"><option value="open" ${item.status === "open" ? "selected" : ""}>Open</option><option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>In progress</option><option value="resolved" ${item.status === "resolved" ? "selected" : ""}>Resolved</option></select></label>${canAttach ? attachmentField("Attach files (optional)", supportAttachmentLimitMb) : ""}</div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Update request</button></div></form>`
          : `<form class="ep-form family-reply-form" data-form="support-reply" data-request-id="${requestId}" data-file-count="${(item.files || []).length}"><div class="ep-fields"><label class="ep-field"><span>${item.status === "resolved" ? "Still need help? Your reply reopens this request" : "Reply to the support team"}</span><textarea name="message" rows="2" maxlength="2000" placeholder="Add more detail or answer the support team"></textarea></label>${canAttach ? attachmentField("Attach screenshots or files (optional)", supportAttachmentLimitMb) : ""}</div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">${item.status === "resolved" ? "Reopen and reply" : "Send reply"}</button></div></form>`;
        return `<article class="ep-item-card ep-support-card">
        <div class="ep-family-record-head"><span class="ep-record-mark ep-tone-${tone}">${icon("headset")}</span><span class="ep-record-copy"><strong>${escapeHtml(item.category)}</strong><small>Request #${requestId}${canReview && item.requester_name ? ` · ${escapeHtml(item.requester_name)}` : ""}</small></span>${epBadge(supportStatusLabel(item.status), tone)}</div>
        <p class="ep-support-message">${escapeHtml(item.message)}</p>
        ${epMetaChips([["clock", `Submitted ${new Date(item.created_at).toLocaleString()}`], ...((item.files || []).length ? [["file", `${item.files.length} ${item.files.length === 1 ? "attachment" : "attachments"}`]] : [])])}
        ${files ? `<div class="ep-actions ep-attachment-list">${files}</div>` : ""}
        <section class="family-thread"><h3 class="ep-thread-title">${icon("message")}<span>Conversation</span></h3>${thread || `<p class="ep-empty-line">${canReview ? "No replies yet." : "The support team hasn't replied yet."}</p>`}${replyForm}</section>
      </article>`;
      }).join("");
      content = `${canReview ? `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>Staff queue for this tenant. Each reply is added to the request's conversation and notifies the requester.</span></div>` : `${epNotice("How can we help?", "Send a request to the EduPilot support team. If someone is in immediate danger, contact a trusted adult or your local emergency services.", { iconName: "headset" })}
        <div class="ep-split ep-panel-grid ep-home-split"><section class="ep-panel">${panelHeader("Request help")}<div class="ep-card ep-panel-body"><form class="ep-form" data-form="support-request"><div class="ep-fields">
          <label class="ep-field"><span>Topic</span><select name="category" required><option value="">Choose a topic</option>${["Understanding a lesson", "Study plan or workload", "Assessment review", "Account or access", "Other academic support"].map((item) => `<option>${item}</option>`).join("")}</select></label>
          <label class="ep-field"><span>Message</span><textarea name="message" rows="4" maxlength="1000" required placeholder="Describe what you need help with. Avoid passwords or sensitive personal information."></textarea></label>
          ${attachmentField("Attach screenshots or files (optional)", supportAttachmentLimitMb)}
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Submit support request ${icon("arrow")}</button></div></form></div></section><aside class="ep-panel">${panelHeader("Before you send")}<div class="ep-card ep-panel-body"><ol class="ep-step-list"><li><span class="ep-home-step-mark">1</span><span class="ep-home-step-copy"><strong>Pick the closest topic</strong><small>It helps the right person pick up your request.</small></span></li><li><span class="ep-home-step-mark">2</span><span class="ep-home-step-copy"><strong>Describe what you need</strong><small>Add a screenshot if it helps. Leave out passwords and sensitive personal details.</small></span></li><li><span class="ep-home-step-mark">3</span><span class="ep-home-step-copy"><strong>Keep the conversation going</strong><small>Replies appear on your request below, and you get a notification. You can answer back, or reopen a resolved request.</small></span></li></ol></div></aside></div>`}
        <section class="ep-panel">${panelHeader(canReview ? "Support queue" : "Your support requests")}<div class="ep-card ep-panel-body"><div class="ep-record-list">${rows || '<p class="ep-empty-line">No support requests yet.</p>'}</div></div></section>`;
    }
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(route === "family-setup" ? content : epPage(content), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(learningServiceError(error.message), title, subtitle);
  }
}

async function handleAccountServiceForm(form) {
  const formType = form.dataset.form;
  if (!["family-link", "family-curriculum-selection", "family-learner-edit", "family-learner-password", "account-profile", "family-profile-update", "student-academic-profile", "educator-profile-update",
    "change-password", "support-request", "support-reply", "support-response"].includes(formType)) return false;
  const values = new FormData(form);
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    if (formType === "family-curriculum-selection") {
      const payload = { curriculumChoice: readCurriculumChoice(form) };
      const saved = await edupilotApi.request(
        `/api/family/learners/${encodeURIComponent(form.dataset.learnerId)}/curriculum-selection`,
        { method: "PUT", body: JSON.stringify(payload) },
      );
      const syllabus = values.get("syllabusPdf");
      if (syllabus instanceof File && syllabus.size > 0) {
        if (feedback) feedback.textContent = "Curriculum saved. Uploading syllabus PDF…";
        await edupilotApi.request(`/api/family/curriculum-selections/${encodeURIComponent(saved.selection.id)}/syllabus`, {
          method: "POST",
          headers: {
            "Content-Type": "application/pdf",
            "X-Original-Name": encodeURIComponent(syllabus.name),
          },
          body: syllabus,
        });
      }
      showDemoToast("Curriculum selection shared with the learner and connected educators.");
      await renderAccountServicePage("family-setup");
      return true;
    } else if (formType === "family-link") {
      if (values.has("leaderboardOptIn") && String(values.get("leaderboardDisplayName") || "").trim().length < 2) {
        throw new Error("Choose a leaderboard display name before enabling sharing.");
      }
      values.set("name", String(values.get("name") || "").trim());
      values.set("email", String(values.get("email") || "").trim());
      values.set("relationship", String(values.get("relationship") || ""));
      const curriculumChoice = readCurriculumChoice(form);
      values.set("leaderboardDisplayName", String(values.get("leaderboardDisplayName") || "").trim());
      values.set("leaderboardOptIn", values.has("leaderboardOptIn") ? "true" : "false");
      values.set("guardianConsent", values.has("guardianConsent") ? "true" : "false");
      const payload = { ...Object.fromEntries(values.entries()), curriculumChoice };
      const data = await edupilotApi.request("/api/family/learners", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (data.status === "pending_verification") {
        renderFamilyAccountEmailVerificationStep(form, data);
        return true;
      }
      showDemoToast(data.message || "Learner account created and linked.");
      render();
      return true;
    } else if (formType === "family-learner-edit") {
      const learnerId = form.dataset.learnerId;
      await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: String(values.get("name") || "").trim(),
          email: String(values.get("email") || "").trim(),
          relationship: String(values.get("relationship") || ""),
          dateOfBirth: String(values.get("dateOfBirth") || ""),
          gender: String(values.get("gender") || ""),
          personal: Object.fromEntries(["phone", "city", "country", "timezone", "address", "bio", "preferredLanguage"]
            .map((key) => [key, String(values.get(key) || "").trim()])),
        }),
      });
      if (feedback) feedback.textContent = "Learner details updated.";
      render();
      showDemoToast("Learner details updated.");
      return true;
    } else if (formType === "family-learner-password") {
      const learnerId = form.dataset.learnerId;
      const newPassword = String(values.get("newPassword") || "");
      if (newPassword !== String(values.get("confirmPassword") || "")) {
        throw new Error("New password and confirmation do not match.");
      }
      await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}/password`, {
        method: "POST",
        body: JSON.stringify({ newPassword }),
      });
      if (feedback) feedback.textContent = "Learner password reset.";
      showDemoToast("Learner password reset; existing learner sessions were signed out.");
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
    } else if (formType === "family-profile-update") {
      const { message } = await edupilotApi.request(`/api/auth/family-applications/${encodeURIComponent(form.dataset.applicationId)}/profile`, {
        method: "POST",
        body: JSON.stringify({
          displayName: String(values.get("displayName") || "").trim(),
          city: String(values.get("city") || "").trim(),
          timezone: String(values.get("timezone") || "").trim(),
          preferredLanguage: String(values.get("preferredLanguage") || ""),
          gradeLevel: String(values.get("gradeLevel") || "").trim(),
          profileConfirmed: values.has("profileConfirmed"),
        }),
      });
      const user = currentApiUser();
      edupilotApi.setSession({ ...user, name: String(values.get("displayName") || "").trim() });
      showDemoToast(message);
      render();
      return true;
    } else if (formType === "student-academic-profile") {
      const profileEndpoint = form.dataset.learnerId
        ? `/api/family/learners/${encodeURIComponent(form.dataset.learnerId)}/profile`
        : "/api/student/profile";
      const { message } = await edupilotApi.request(profileEndpoint, {
        method: "PUT",
        body: JSON.stringify({
          dateOfBirth: String(values.get("dateOfBirth") || ""),
          gender: String(values.get("gender") || ""),
          board: String(values.get("board") || "").trim(),
          curriculum: String(values.get("curriculum") || "").trim(),
          grade: String(values.get("grade") || "").trim(),
          academicYear: String(values.get("academicYear") || "").trim(),
          subjects: String(values.get("subjects") || "").trim(),
        }),
      });
      showDemoToast(message);
      render();
      return true;
    } else if (formType === "educator-profile-update") {
      const { user, message } = await edupilotApi.request("/api/auth/educator-profile", {
        method: "PUT",
        body: JSON.stringify({
          applicationId: form.dataset.applicationId,
          displayName: String(values.get("displayName") || "").trim(),
          professionalTitle: String(values.get("professionalTitle") || "").trim(),
          city: String(values.get("city") || "").trim(),
          timezone: String(values.get("timezone") || "").trim(),
          qualification: String(values.get("qualification") || "").trim(),
          institution: String(values.get("institution") || "").trim(),
          subject: String(values.get("subject") || "").trim(),
          experienceYears: String(values.get("experienceYears") || "").trim(),
          bio: String(values.get("bio") || "").trim(),
        }),
      });
      edupilotApi.setSession({ ...currentApiUser(), ...user });
      showDemoToast(message);
      render();
      return true;
    } else if (formType === "change-password") {
      const newPassword = String(values.get("newPassword") || "");
      if (newPassword !== String(values.get("confirmPassword") || "")) {
        throw new Error("New password and confirmation do not match.");
      }
      const { message } = await edupilotApi.request("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: String(values.get("currentPassword") || ""),
          newPassword,
        }),
      });
      const role = sessionStorage.getItem("edupilotRole");
      edupilotApi.setSession(null);
      sessionStorage.removeItem("edupilotRole");
      sessionStorage.removeItem("edupilotWorkspace");
      window.location.hash = loginRouteForRole(role);
      showDemoToast(message);
      render();
      return true;
    } else if (formType === "support-request") {
      const files = checkAttachmentChoice(form, supportAttachmentLimitMb);
      const { request } = await edupilotApi.request("/api/support/requests", {
        method: "POST",
        body: JSON.stringify({
          category: String(values.get("category") || ""),
          message: String(values.get("message") || "").trim(),
        }),
      });
      const failures = await uploadAttachments(`/api/support/requests/${encodeURIComponent(request.id)}/files`, files);
      showDemoToast(failures.length ? attachmentFailureMessage("Support request submitted.", failures) : "Support request submitted.");
    } else if (formType === "support-reply") {
      const files = checkAttachmentChoice(form, supportAttachmentLimitMb, Number(form.dataset.fileCount || 0));
      const message = String(values.get("message") || "").trim();
      if (!message && !files.length) throw new Error("Write a reply or attach a file.");
      const requestPath = `/api/support/requests/${encodeURIComponent(form.dataset.requestId)}`;
      let reopened = false;
      if (message) {
        ({ reopened } = await edupilotApi.request(`${requestPath}/messages`, {
          method: "POST",
          body: JSON.stringify({ message }),
        }));
      }
      const failures = await uploadAttachments(`${requestPath}/files`, files);
      const done = reopened ? "Request reopened and your reply was sent." : message ? "Reply sent." : "Files attached.";
      if (!message && failures.length === files.length) throw new Error(failures.join("; "));
      showDemoToast(failures.length ? attachmentFailureMessage(done, failures) : done);
    } else {
      const files = checkAttachmentChoice(form, supportAttachmentLimitMb, Number(form.dataset.fileCount || 0));
      const requestPath = `/api/support/requests/${encodeURIComponent(form.dataset.requestId)}`;
      await edupilotApi.request(requestPath, {
        method: "PATCH",
        body: JSON.stringify({
          status: String(values.get("status") || ""),
          response: String(values.get("response") || "").trim(),
        }),
      });
      const failures = await uploadAttachments(`${requestPath}/files`, files);
      showDemoToast(failures.length ? attachmentFailureMessage("Support request updated.", failures) : "Support request updated.");
    }
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
  return true;
}

async function renderAdminApplicationsPage() {
  const app = document.querySelector("#app");
  const routeAtStart = window.location.hash.slice(1);
  const title = "Admin access requests";
  const isSystemAdmin = currentApiUser()?.role === "system";
  const subtitle = "SUPER ADMIN REVIEW";
  if (!isSystemAdmin) {
    window.location.hash = currentApiUser()?.role === "admin" ? "academy-overview" : "dashboard";
    return;
  }
  app.innerHTML = renderShell(renderLoadingPanel("Loading applications…"), title, subtitle);
  try {
    const adminData = await edupilotApi.request("/api/admin-applications");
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
          ${application.identity_document_name ? `<a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/identity-document">Review government ID · ${escapeHtml(application.identity_document_name)}</a>` : ""}
          ${application.authorization_document_name ? `<a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/authorization-document">Review organization authorization · ${escapeHtml(application.authorization_document_name)}</a>` : ""}
          ${application.profile_photo_name ? `<a class="secondary-button" href="/api/admin-applications/${encodeURIComponent(application.id)}/profile-photo">Review profile photo · ${escapeHtml(application.profile_photo_name)}</a>` : ""}
          <p class="field-hint">File uploads are disabled; review the submitted account and organization details.</p>
        </div>${actions}
      </article>`;
    }).join("");
    if (window.location.hash.slice(1) !== routeAtStart) return;
    app.innerHTML = renderShell(`<section class="panel">${cardHeader(`Admin access requests · ${adminData.applications.length}`)}<p class="report-copy">Only the Super Admin can approve a tenant-admin request. Approval assigns the selected organization; rejected or pending applicants do not receive admin privileges.</p><div class="educator-application-list">${adminRows || '<p class="empty-state">No admin access requests have been submitted.</p>'}</div></section>`, title, subtitle);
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
    ? `<section class="ep-panel ep-onboarding-panel">${panelHeader("Complete your educator profile")}<div class="ep-card ep-panel-body">
        <p>Complete your profile to activate your educator account. Profile fields are optional.</p>
        <form class="ep-form educator-profile-form" data-form="educator-profile" data-application-id="${escapeHtml(applicationId || "")}">
          <fieldset class="educator-profile-section"><legend>Profile and contact</legend><div class="ep-fields">
            <label class="ep-field"><span>Display name</span><input name="displayName" maxlength="100"></label>
            <label class="ep-field"><span>Professional title</span><input name="professionalTitle" maxlength="120" placeholder="e.g. Mathematics Teacher"></label>
            <label class="ep-field"><span>City / region</span><input name="city" maxlength="120"></label>
            <label class="ep-field"><span>Timezone</span><input name="timezone" maxlength="80" placeholder="e.g. Asia/Karachi"></label>
            <label class="ep-field"><span>Professional bio / teaching philosophy</span><textarea name="bio" rows="4" maxlength="1500"></textarea></label>
          </div></fieldset>
          <fieldset class="educator-profile-section"><legend>Qualifications and teaching experience</legend><div class="ep-fields">
            <label class="ep-field"><span>Educator registration ID</span><input name="registrationId" maxlength="64"></label>
            <label class="ep-field"><span>Highest relevant qualification</span><input name="qualification" maxlength="120" placeholder="e.g. B.Ed, M.Ed, subject degree"></label>
            <label class="ep-field"><span>Institution or awarding body</span><input name="institution" maxlength="160"></label>
            <label class="ep-field"><span>Teaching subject / specialization</span><input name="subject" maxlength="120"></label>
            <label class="ep-field"><span>Years of teaching experience</span><input name="experienceYears" type="number" min="0" max="60" step="1"></label>
            <label class="ep-field"><span>Previous roles / teaching experience</span><textarea name="previousRoles" rows="3" maxlength="2000"></textarea></label>
            <label class="ep-field"><span>Previous schools / institutions</span><textarea name="previousInstitutions" rows="3" maxlength="2000"></textarea></label>
            <label class="ep-field"><span>Certifications and licenses</span><textarea name="certifications" rows="3" maxlength="2000"></textarea></label>
            <label class="ep-field"><span>Relevant certificate expiry date (optional)</span><input name="certificateExpiry" type="date"></label>
            <label class="ep-field"><span>Subjects / grade levels taught</span><input name="gradeLevels" maxlength="300" placeholder="e.g. Mathematics, Grades 6-10"></label>
            <label class="ep-field"><span>Curriculum / board experience</span><textarea name="curriculumExperience" rows="3" maxlength="1200"></textarea></label>
            <label class="ep-field"><span>Teaching languages</span><input name="teachingLanguages" maxlength="500" placeholder="e.g. English, Urdu"></label>
            <label class="ep-field"><span>Awards / publications (optional)</span><textarea name="awardsPublications" rows="3" maxlength="1500"></textarea></label>
            <label class="ep-field"><span>Portfolio URL (optional, HTTPS)</span><input name="portfolioUrl" type="url" maxlength="500" placeholder="https://"></label>
          </div></fieldset>
          <fieldset class="educator-profile-section"><legend>Teaching preferences</legend><div class="ep-fields">
            <label class="ep-field"><span>Teaching mode</span><select name="teachingMode"><option value="">Choose mode</option><option value="online">Online</option><option value="in_person">In person</option><option value="both">Both</option></select></label>
            <label class="ep-field"><span>Availability / working hours</span><textarea name="availability" rows="3" maxlength="1200" placeholder="Include days and times in your timezone"></textarea></label>
            <label class="ep-field"><span>Preferred maximum class size (optional)</span><input name="classSizePreference" type="number" min="1" max="100" step="1"></label>
            <label class="ep-field"><span>Optional hourly rate</span><input name="hourlyRate" type="number" min="0" max="100000" step="0.01"></label>
            <label class="ep-field"><span>Rate currency</span><select name="rateCurrency"><option value="">Choose currency</option><option>PKR</option><option>USD</option><option>GBP</option><option>EUR</option><option>AED</option><option>CAD</option><option>AUD</option></select></label>
            <label class="ep-field"><span>Professional references (optional)</span><textarea name="references" rows="3" maxlength="2000" placeholder="Names and work contact details; get their permission first."></textarea></label>
          </div>
          <label class="ep-check educator-confirmation"><input type="checkbox" name="referencesConsent" value="true"><span>I have permission to share the reference contact details entered above.</span></label></fieldset>
          <fieldset class="educator-profile-section"><legend>Identity verification</legend><div class="ep-fields">
            <label class="ep-field"><span>National ID / NIC number</span><input name="nationalId" maxlength="32" autocomplete="off"></label>
            <p class="ep-caption">Document uploads are not available. Enter relevant qualification and identity details above.</p>
          </div></fieldset>
          <label class="ep-check educator-confirmation"><input type="checkbox" name="detailsConfirmed" value="true" required><span>I confirm that the information above is accurate and belongs to me.</span></label>
          <p class="ep-caption">Identity details are stored encrypted.</p>
          <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Complete profile</button></div>
        </form></div></section>`
    : status === "pending_phone_verification"
      ? `<section class="ep-panel ep-onboarding-panel">${panelHeader("Verify your phone number")}<div class="ep-card ep-panel-body">
          <p>Enter the 6-digit code sent to ${escapeHtml(account.phone_e164 || account.masked_phone || "your phone")}.</p>${localCodeNote("phone")}
          <form class="ep-form" data-form="educator-phone-verify" data-application-id="${escapeHtml(applicationId || "")}">
            <label class="ep-field"><span>Phone verification code</span><input name="phoneCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
            <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="button" data-action="resend-educator-code" data-channel="phone">Resend phone code</button><button class="ep-button ep-button-primary" type="submit">Verify phone</button></div>
          </form></div></section>`
      : `<section class="ep-panel ep-onboarding-panel">${panelHeader(status === "approved" ? "Profile approved" : status === "rejected" ? "Profile not approved" : "Profile under review")}<div class="ep-card ep-panel-body">
          <p class="ep-caption" role="status">${status === "pending_review"
            ? "Your profile is complete and is waiting for an administrator decision. Educator access becomes active after approval."
            : status === "rejected"
              ? "Your educator profile was not approved. Contact your academy administrator for the review outcome."
              : "Educator application status could not be determined. Please contact an administrator."}</p>
          ${account?.educator_application_status === "rejected" && account.educator_review_note ? `<p>${escapeHtml(account.educator_review_note)}</p>` : ""}
          <div class="ep-actions">${status === "rejected" ? `<button class="ep-button ep-button-primary" type="button" data-action="resubmit-educator-profile" data-application-id="${escapeHtml(applicationId || "")}">Resubmit profile for review</button>` : ""}
          <button class="ep-button ep-button-secondary" type="button" data-action="logout">Log out</button></div></div></section>`;
  const title = status === "profile_incomplete" ? "Complete educator profile"
    : status === "pending_phone_verification" ? "Phone verification"
      : "Application status";
  document.querySelector("#app").innerHTML = renderShell(epPage(`<div class="ep-onboarding">${content}</div>`), title, "EDUCATOR APPLICATION");
}

function renderFamilyAccountOnboardingPage() {
  const account = currentApiUser();
  const role = account?.primary_role || account?.role;
  const status = account?.account_approval_status;
  const applicationId = account?.family_application_id;
  const isStudent = role === "student";
  const profile = account?.profile || {};
  const content = status === "profile_incomplete"
    ? `<section class="ep-panel ep-onboarding-panel">${panelHeader(isStudent ? "Complete learner profile" : "Complete parent/guardian profile")}<div class="ep-card ep-panel-body">
        <p>Complete your profile to activate your account.${isStudent ? " A parent or guardian may help complete this form." : ""}</p>
        <form class="ep-form" data-form="family-account-profile" data-application-id="${escapeHtml(applicationId || "")}">
          <div class="ep-fields">
            <label class="ep-field"><span>Display name</span><input name="displayName" maxlength="100" value="${escapeHtml(profile.displayName || account.name || "")}" required></label>
            <label class="ep-field"><span>City / region</span><input name="city" maxlength="120" value="${escapeHtml(profile.city || "")}" required></label>
            <label class="ep-field"><span>Timezone</span><input name="timezone" maxlength="80" placeholder="e.g. Asia/Karachi" value="${escapeHtml(profile.timezone || "")}" required></label>
            <label class="ep-field"><span>Preferred language</span><select name="preferredLanguage" required>${["English", "Urdu"].map((language) => `<option ${profile.preferredLanguage === language ? "selected" : ""}>${language}</option>`).join("")}</select></label>
            ${isStudent ? `<label class="ep-field"><span>Grade / year level</span><input name="gradeLevel" maxlength="40" value="${escapeHtml(profile.gradeLevel || "")}" required></label>` : ""}
            <label class="ep-check"><input type="checkbox" name="profileConfirmed" required><span>I confirm these account profile details are accurate.</span></label>
          </div>
          <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Complete profile</button></div>
        </form></div></section>`
    : status === "pending_phone_verification"
      ? `<section class="ep-panel ep-onboarding-panel">${panelHeader("Verify phone number")}<div class="ep-card ep-panel-body">
          <p>Enter the 6-digit code sent to ${escapeHtml(account.family_contact_phone || "your phone")}.</p>${localCodeNote("phone")}
          <form class="ep-form" data-form="family-account-phone-verify" data-application-id="${escapeHtml(applicationId || "")}">
            <label class="ep-field"><span>Phone verification code</span><input name="phoneCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
            <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Verify phone</button>
              <button class="ep-button ep-button-secondary" type="button" data-action="resend-family-code" data-channel="phone">Resend phone code</button></div>
          </form></div></section>`
      : `<section class="ep-panel ep-onboarding-panel">${panelHeader(status === "rejected" ? "Account not approved" : "Account under review")}<div class="ep-card ep-panel-body">
          <p class="ep-caption" role="status">${status === "pending_review"
            ? "Your profile is complete and your account is active."
            : status === "rejected"
              ? "Your account application was not approved. Review the note below or contact your administrator."
              : "Account application status could not be determined. Please contact an administrator."}</p>
          ${account?.family_review_note ? `<p>${escapeHtml(account.family_review_note)}</p>` : ""}
          <div class="ep-actions"><button class="ep-button ep-button-secondary" type="button" data-action="logout">Log out</button></div></div></section>`;
  const title = status === "profile_incomplete" ? "Complete account profile"
    : status === "pending_phone_verification" ? "Phone verification"
      : "Account application status";
  document.querySelector("#app").innerHTML = renderShell(epPage(`<div class="ep-onboarding">${content}</div>`), title, "PARENT & STUDENT ACCOUNT REVIEW");
}

/* Screens a notification can open, matched on its title and the reader's role. */
const notificationTargets = [
  [/support/i, { any: "support" }],
  [/^new exam scheduled/i, { student: "exams-reports", parent: "exams-reports", educator: "exams-reports", staff: "exams-reports" }],
  [/schoolwork|^new assignment published/i, { student: "assignments-hub", parent: "assignments-hub", educator: "assignments-hub", staff: "assignments-hub" }],
  [/live class|class follow-up/i, { student: "live-classes", parent: "live-classes", educator: "tutor-scheduling" }],
  [/family submission|family reply|replied to a family/i, { parent: "family-records", educator: "family-records", staff: "family-records" }],
  [/^student account/i, { parent: "family-setup" }],
  [/reward/i, { student: "rewards", parent: "parent-monitoring" }],
  [/^new learning assessment|recheck updated/i, { student: "assessments" }],
  [/recheck requested/i, { educator: "marking-queue" }],
  [/^safety report/i, { staff: "safety-review" }],
  [/^admin access request/i, { staff: "admin-applications" }],
  [/^educator profile needs changes/i, { educator: "my-profile" }],
  [/refund/i, { staff: "refund-admin" }],
];

function notificationTarget(item, role) {
  const audience = role === "student" ? "student"
    : role === "parent" ? "parent"
      : ["teacher", "tutor"].includes(role) ? "educator"
        : ["admin", "system"].includes(role) ? "staff" : null;
  const title = String(item?.title || "");
  for (const [pattern, routes] of notificationTargets) {
    if (pattern.test(title)) return routes.any || routes[audience] || null;
  }
  return null;
}

/* File attachments: PDF, PNG, JPG and WebP, checked again by the server. */
const attachmentAccept = ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";
const attachmentMaxFiles = 5;
const supportAttachmentLimitMb = 5;
const schoolworkAttachmentLimitMb = 10;
const familyRecordAttachmentLimitMb = 5;

function attachmentField(label, limitMb) {
  return `<label class="ep-field ep-file-field"><span>${escapeHtml(label)}</span><input type="file" name="attachments" multiple accept="${attachmentAccept}"><small>PDF, PNG, JPG or WebP · up to ${limitMb} MB each · at most ${attachmentMaxFiles} files</small></label>`;
}

/* File field for family records (client/pages/family.js). */
function familyRecordFileField(alreadyAttached = 0) {
  return attachmentField(alreadyAttached ? "Add more files" : "Attach files (optional)", familyRecordAttachmentLimitMb);
}

/* Checks the chosen files before anything is sent; throws a readable error. */
function checkAttachmentChoice(form, limitMb, alreadyAttached = 0) {
  const files = [...(form.querySelector('input[name="attachments"]')?.files || [])];
  if (files.length + alreadyAttached > attachmentMaxFiles) {
    throw new Error(`You can attach at most ${attachmentMaxFiles} files${alreadyAttached ? ` (${alreadyAttached} already attached)` : ""}.`);
  }
  for (const file of files) {
    if (!/\.(pdf|png|jpe?g|webp)$/i.test(file.name)) throw new Error(`${file.name} is not a PDF, PNG, JPG or WebP file.`);
    if (file.size > limitMb * 1024 * 1024) throw new Error(`${file.name} is larger than ${limitMb} MB.`);
    if (!file.size) throw new Error(`${file.name} is empty.`);
  }
  return files;
}

/* Uploads files one at a time; returns "name: reason" for each one that failed. */
async function uploadAttachments(url, files) {
  const failures = [];
  for (const file of files) {
    try {
      await edupilotApi.request(url, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Original-Name": encodeURIComponent(file.name) },
        body: file,
      });
    } catch (error) {
      failures.push(`${file.name}: ${error.message}`);
    }
  }
  return failures;
}

/* "7" -> "Class 7"; "Grade 7" or "Class 7" stay as they are. */
function classLabel(grade) {
  return classText(grade);
}

function formatSchoolworkDate(value) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Invalid date" : date.toLocaleString();
}

function renderSchoolworkFiles(files, submissionId) {
  if (!Array.isArray(files) || !files.length || !submissionId) return "";
  return `<div class="ep-work-block ep-work-files"><span>${icon("file")} Attached files</span><div class="ep-actions ep-attachment-list">${files.map((file) => `<a class="ep-button ep-button-secondary" href="/api/schoolwork/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(file.id)}">${icon("download")} ${escapeHtml(file.name)}</a>`).join("")}</div></div>`;
}

function attachmentFailureMessage(done, failures) {
  return `${done} ${failures.length === 1 ? "One file" : `${failures.length} files`} could not be attached: ${failures.join("; ")}`;
}

function renderSchoolworkItem(item, role) {
  const submitted = Boolean(item.submission_id);
  const status = item.submission_status === "graded"
    ? `Reviewed · ${item.score}/${item.max_score}`
    : item.submission_status === "needs_revision" ? "Revision requested"
      : item.submission_status === "submitted" ? "Awaiting educator review" : "Not submitted";
  const statusClass = item.submission_status === "graded" ? "ep-tone-green"
    : item.submission_status ? "ep-tone-orange" : "ep-tone-slate";
  const schedule = item.kind === "exam"
    ? `Opens ${formatSchoolworkDate(item.starts_at)} · closes ${formatSchoolworkDate(item.due_at)}`
    : `Due ${formatSchoolworkDate(item.due_at)}`;
  const isManager = ["teacher", "tutor", "admin", "system"].includes(role);
  const canSubmit = role === "student" && (!submitted || item.submission_status === "needs_revision");
  const examOpen = item.kind !== "exam"
    || (Date.now() >= new Date(item.starts_at).getTime() && Date.now() <= new Date(item.due_at).getTime());
  const learnerAction = canSubmit && examOpen
    ? `<form class="ep-form" data-form="schoolwork-submit" data-item-id="${escapeHtml(item.id)}">
        <label class="ep-field"><span>Written response</span><textarea name="responseText" rows="3" maxlength="20000" placeholder="Write your response"></textarea></label>
        ${attachmentField("Attach files (optional)", schoolworkAttachmentLimitMb)}
        <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">${submitted ? "Resubmit revised work" : "Submit work"}</button></div>
      </form>`
    : canSubmit && !examOpen
      ? `<p class="ep-caption">Exam submissions are available only during the scheduled window.</p>`
      : "";
  const fileCount = Array.isArray(item.submission_files) ? item.submission_files.length : 0;
  const addFilesForm = role === "student" && item.submission_status === "submitted" && fileCount < attachmentMaxFiles
    ? `<form class="ep-form ep-attach-form" data-form="schoolwork-files" data-submission-id="${escapeHtml(item.submission_id)}" data-file-count="${fileCount}">
        ${attachmentField(fileCount ? "Add more files to this submission" : "Add files to this submission", schoolworkAttachmentLimitMb)}
        <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">${icon("upload")} Upload files</button></div>
      </form>`
    : "";
  const reviewForm = isManager && item.submission_status === "submitted"
    ? (() => {
      const criteria = Array.isArray(item.rubric_criteria) && item.rubric_criteria.length
        ? item.rubric_criteria
        : [{ criterion: "Overall quality", maxPoints: Number(item.max_score) }];
      return `<form class="ep-form" data-form="schoolwork-review" data-submission-id="${escapeHtml(item.submission_id)}" data-max-score="${escapeHtml(item.max_score)}">
        <div class="ep-fields">
          <label class="ep-field"><span>Review decision</span><select name="decision" required><option value="graded">Grade and release mark</option><option value="needs_revision">Request revision</option></select></label>
          ${criteria.map((criterion, index) => `<label class="ep-field"><span>${escapeHtml(criterion.criterion)} · out of ${escapeHtml(criterion.maxPoints)}</span><input name="rubricScores" data-rubric-score type="number" min="0" max="${escapeHtml(criterion.maxPoints)}" value="0" required aria-label="${escapeHtml(criterion.criterion)} score"></label>`).join("")}
          <label class="ep-field"><span>Feedback</span><textarea name="feedback" rows="2" maxlength="2000" required></textarea></label>
        </div>
        <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Save review</button></div>
      </form>`;
    })()
    : "";
  const rubricFeedback = item.rubric_scores?.length
    ? `<p class="ep-caption">Rubric: ${item.rubric_scores.map((score, index) => {
      const criterion = item.rubric_criteria?.[index];
      return `${escapeHtml(criterion?.criterion || `Criterion ${index + 1}`)} ${escapeHtml(score)}/${escapeHtml(criterion?.maxPoints ?? "")}`;
    }).join(" · ")}</p>`
    : "";
  const response = submitted && item.response_text
    ? `<div class="ep-work-block"><span>Submission</span><p>${escapeHtml(item.response_text)}</p></div>`
    : "";
  const feedback = item.feedback
    ? `<div class="ep-work-block ep-work-feedback"><span>${icon("message")} Educator feedback</span><p>${escapeHtml(item.feedback)}</p></div>`
    : "";
  const markTone = item.submission_status === "graded" ? "green" : item.submission_status ? "orange" : "blue";
  return `<article class="ep-card ep-work-card">
    <div class="ep-family-record-head"><span class="ep-record-mark ep-tone-${markTone}">${icon(item.kind === "exam" ? "file" : "clipboard-check")}</span><span class="ep-record-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.subject)} · Grade ${escapeHtml(item.grade)} · ${escapeHtml(item.kind)}</small></span><span class="ep-badge ${statusClass}">${escapeHtml(status)}</span></div>
    ${epMetaChips([["book-open", item.course_title], ["user-round", item.learner_name], ["calendar", schedule], ["target", `Maximum ${item.max_score} points`], ...(item.is_late ? [["clock", "Submitted late"]] : [])])}
    ${item.description ? `<p class="ep-work-description">${escapeHtml(item.description)}</p>` : ""}
    ${response}
    ${rubricFeedback}
    ${item.submitted_at ? `<p class="ep-caption">Submitted ${formatSchoolworkDate(item.submitted_at)}${item.reviewed_at ? ` · reviewed ${formatSchoolworkDate(item.reviewed_at)}` : ""}</p>` : ""}
    ${feedback}
    ${renderSchoolworkFiles(item.submission_files, item.submission_id)}
    ${learnerAction}${addFilesForm}${reviewForm}
  </article>`;
}

/* Status counts for the loaded schoolwork; shown only when there is at least one item. */
function renderSchoolworkSummary(items) {
  if (!items.length) return "";
  const count = (status) => items.filter((item) => (item.submission_status || null) === status).length;
  return `<div class="ep-grid ep-stats">${epStat({ value: String(count(null)), label: "Not submitted", iconName: "file", tone: "slate" })}${epStat({ value: String(count("submitted")), label: "Awaiting educator review", iconName: "clock", tone: "orange" })}${epStat({ value: String(count("needs_revision")), label: "Revision requested", iconName: "refresh", tone: "purple" })}${epStat({ value: String(count("graded")), label: "Reviewed", iconName: "circle-check", tone: "green" })}</div>`;
}

/* Parent report summary: counts of saved, educator-reviewed marks only (no averages). */
function renderParentReportSummary(rows, learnerCount) {
  const subjects = new Set(rows.map((row) => row.subject).filter(Boolean));
  const latest = rows.reduce((max, row) => Math.max(max, new Date(row.reviewed_at).getTime() || 0), 0);
  return `<div class="ep-grid ep-stats">
      ${epStat({ value: `${learnerCount}`, label: learnerCount === 1 ? "Learner with reviewed marks" : "Learners with reviewed marks", iconName: "people", tone: "teal" })}
      ${epStat({ value: `${rows.length}`, label: rows.length === 1 ? "Reviewed mark" : "Reviewed marks", iconName: "clipboard-check", tone: "purple" })}
      ${epStat({ value: `${subjects.size}`, label: subjects.size === 1 ? "Subject covered" : "Subjects covered", iconName: "book-open", tone: "blue" })}
      ${epStat({ value: latest ? new Date(latest).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—", label: "Latest educator review", iconName: "calendar-check", tone: "orange" })}
    </div>`;
}

registerDownload("schoolwork-report", () => ({
  title: "Unofficial report card",
  subtitle: "Educator-reviewed marks",
  fileName: "EduPilot unofficial report card",
  meta: [["Prepared", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })]],
  blocks: [block.table(["Learner", "Course", "Subject", "Schoolwork", "Type", "Score", "Out of", "Reviewed", "Educator feedback"], schoolworkReportRows.map((row) => [
    row.learner_name, row.course_title, row.subject, row.title, row.kind, Number(row.score), Number(row.max_score), formatSchoolworkDate(row.reviewed_at), row.feedback || ""]), { primary: true })],
  footer: "Reviewed marks are shown individually; no weighted average or official grade is calculated. This is not a certified transcript or an official school record.",
}));

function renderSchoolworkReport(rows, role) {
  schoolworkReportRows = rows;
  const grouped = new Map();
  for (const row of rows) {
    const key = String(row.learner_id);
    if (!grouped.has(key)) grouped.set(key, { name: row.learner_name, records: [] });
    grouped.get(key).records.push(row);
  }
  const learnerReports = [...grouped.values()].map(({ name, records }) => `
    <section class="ep-panel">
      ${panelHeader(`${escapeHtml(name)} · Unofficial report`, epBadge(`${records.length} reviewed mark${records.length === 1 ? "" : "s"}`, "green"))}
      <div class="ep-card ep-panel-body">
      <div class="ep-record-list">${records.map((row) => `<article class="ep-record">
        <span class="ep-record-mark ep-tone-purple">${icon("clipboard-check")}</span>
        <span class="ep-record-copy"><strong>${escapeHtml(row.course_title)} · ${escapeHtml(row.title)}</strong>
        <small>${escapeHtml(row.subject)} · ${escapeHtml(row.kind)} · Reviewed ${formatSchoolworkDate(row.reviewed_at)}</small>
        ${row.feedback ? `<small>Feedback: ${escapeHtml(row.feedback)}</small>` : ""}</span>
        <span class="ep-score-chip" aria-label="Score ${Number(row.score)} out of ${Number(row.max_score)}"><strong>${Number(row.score)}</strong>/${Number(row.max_score)}</span>
      </article>`).join("")}</div>
      <p class="ep-caption">Reviewed marks are shown individually; no weighted average or official grade is calculated.</p>
    </div></section>`).join("");
  return epPage(`<div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>Unofficial report cards contain only educator-reviewed marks for learners you are authorized to view. They are not certified transcripts or official school records.</span></div>
    ${role === "parent" && rows.length ? renderParentReportSummary(rows, grouped.size) : ""}
    ${learnerReports || `<section class="ep-card ep-message"><h2>No reviewed marks yet</h2><p>${role === "parent" ? "Reviewed records for actively linked learners will appear here." : "Educator-reviewed marks will appear here. Unsubmitted and provisional work is excluded."}</p></section>`}
    <div class="ep-actions">${downloadButton("schoolwork-report", { label: "Download report", disabled: !rows.length })}</div>`);
}

async function renderContentIntakePage(route) {
  const app = document.querySelector("#app");
  const title = route === "content-ingestion" ? "Content intake" : "Content review queue";
  const subtitle = "HISTORICAL CONTENT RECORDS · HUMAN REVIEW · NO NEW FILE SUBMISSIONS";
  app.innerHTML = renderShell(renderLoadingPanel("Loading content review records…"), title, subtitle);
  try {
    const data = await edupilotApi.request("/api/content-intake");
    const items = data.items || [];
    const rows = items.map((item) => {
      const details = `${item.board} · ${item.grade} · ${item.subject} · ${item.chapter_edition} · License: ${item.license_reference} · ${item.original_name} (${item.size_bytes} bytes)`;
      const controls = route === "content-approval" && item.status === "pending_review"
        ? `<label class="mock-field"><span>Reviewer note</span><input id="content-review-note-${escapeHtml(item.id)}" maxlength="1000" placeholder="Rights, quality, and alignment notes"></label>
          <div class="spec-record-actions"><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="approve">Approve for internal use</button><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="revision">Request revision</button><button class="secondary-button" type="button" data-action="review-content-intake" data-item-id="${escapeHtml(item.id)}" data-decision="reject">Reject</button></div>`
        : "";
      return `<article class="panel"><div class="section-heading"><h3>${escapeHtml(item.chapter_edition)}</h3><span class="status-chip ${demoStatusClass(item.status)}">${escapeHtml(item.status.replaceAll("_", " "))}</span></div><p>${escapeHtml(details)}</p><p class="report-copy">Submitted by ${escapeHtml(item.creator_name)} · ${new Date(item.created_at).toLocaleString()}${item.reviewer_name ? ` · Reviewed by ${escapeHtml(item.reviewer_name)}` : ""}${item.reviewer_note ? ` · Note: ${escapeHtml(item.reviewer_note)}` : ""}</p><a class="secondary-button" href="/api/content-intake/${encodeURIComponent(item.id)}/file">View previously stored file</a>${controls}</article>`;
    }).join("");
    const intakeForm = "";
    const content = `<div class="sample-banner">${icon("shield")}<span>New file submissions are disabled. Existing records and their review/download history remain available.</span></div>
      ${intakeForm}<section class="panel"><h2>${route === "content-ingestion" ? "Submitted content" : "Review content"}</h2><div class="spec-record-list">${rows || '<p class="empty-state">No content has been submitted in this tenant.</p>'}</div></section>`;
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Content service unavailable</h2><p>${escapeHtml(error.message)}</p></section>`, title, subtitle);
  }
}

async function renderAdminOperationsPage(route) {
  const app = document.querySelector("#app");
  const account = currentApiUser();
  const titles = {
    invoices: "Invoices",
    "refund-admin": "Refund administration",
    "access-admin": "Access administration",
    "safety-review": "Safety report and review",
    "plan-admin": "Plans",
    applicants: "Applicants",
    ...Object.fromEntries(Object.entries(peopleRoutes).map(([key, config]) => [key, config.title])),
  };
  const title = titles[route];
  if (!account) {
    app.innerHTML = renderShell('<section class="panel"><h2>Sign in to continue</h2><p>These operational records require an authorized account.</p><a class="button button-primary" href="#login">Sign in</a></section>', title, "RESTRICTED OPERATIONAL RECORDS");
    return;
  }
  const allowed = route === "safety-review"
    || (route === "access-admin" && ["admin", "system"].includes(account.role))
    || (["invoices", "refund-admin"].includes(route) && ["finance", "admin", "system"].includes(account.role))
    || (route === "plan-admin" && account.role === "system")
    || ((route === "applicants" || peopleRoutes[route]) && ["admin", "system"].includes(account.role));
  if (!allowed) {
    app.innerHTML = renderShell('<section class="panel"><h2>Authorized access required</h2><p>Your account does not have permission to view this operational workspace.</p></section>', title, "RESTRICTED OPERATIONAL RECORDS");
    return;
  }
  app.innerHTML = renderShell(renderLoadingPanel("Loading current records…"), title, "LIVE POSTGRESQL RECORDS · AUTHORIZED ACCESS");
  try {
    let content = "";
    if (route === "invoices") {
      const data = await edupilotApi.request("/api/invoices");
      const invoices = data.invoices.map((invoice) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(invoice.invoice_ref)} · ${escapeHtml(invoice.plan)}</span><h2>${escapeHtml(invoice.name)}</h2></div><span class="status-chip ${invoiceStatusClass(invoice.status)}">${escapeHtml(formatInvoiceStatus(invoice.status))}</span></div>
        <p>${escapeHtml(formatPublicPlanPrice(invoice.amount_paisa, invoice.currency))} · Created ${new Date(invoice.created_at).toLocaleString()}</p>
      </article>`).join("");
      content = `<div class="sample-banner">${icon("shield")}<span>This is a read-only history of invoices in this organization. No new plan invoices are being issued.</span></div>
        <section class="learning-review-list">${invoices || '<section class="panel"><h2>No invoices</h2><p>No invoices are recorded for this organization.</p></section>'}</section>`;
    } else if (route === "refund-admin") {
      const data = await edupilotApi.request("/api/refunds");
      const refunds = data.refunds.map((refund) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(refund.request_ref)} · ${escapeHtml(refund.invoice_ref)}</span><h2>${escapeHtml(refund.requester_name)} · ${escapeHtml(refund.plan)}</h2></div><span class="status-chip ${demoStatusClass(refund.status)}">${escapeHtml(refund.status)}</span></div>
        <p>${escapeHtml(formatPublicPlanPrice(refund.amount_paisa, refund.currency))} · Requested ${new Date(refund.created_at).toLocaleString()}</p>
        <p><strong>Customer reason:</strong> ${escapeHtml(refund.reason)}</p>
        ${refund.finance_note ? `<p><strong>Finance decision note:</strong> ${escapeHtml(refund.finance_note)}</p>` : ""}
        ${refund.status === "pending" ? `<form class="mock-form" data-form="operations-refund-decision" data-refund-id="${escapeHtml(refund.id)}"><div class="mock-fields">
          <label class="mock-field"><span>Decision</span><select name="status"><option value="approved">Approve request</option><option value="declined">Decline request</option></select></label>
          <label class="mock-field"><span>Finance decision note</span><textarea name="financeNote" rows="2" maxlength="1000" required></textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Save decision</button></div></form>` : ""}
      </article>`).join("");
      content = `<div class="sample-banner">${icon("shield")}<span>These are real customer refund requests and recorded finance decisions. Approving or declining records a decision only; no payment provider is connected to issue or settle a refund.</span></div>
        <section class="learning-review-list">${refunds || '<section class="panel"><h2>No refund requests</h2><p>Customer requests in this organization will appear here.</p></section>'}</section>`;
    } else if (route === "access-admin") {
      const data = await edupilotApi.request("/api/access/users");
      const users = data.users.map((user) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(user.email)}</span><h2>${escapeHtml(user.name)}</h2></div><span class="status-chip status-complete">${escapeHtml(user.account_approval_status.replaceAll("_", " "))}</span></div>
        <p>Current access: ${escapeHtml(user.role)}${user.secondary_role ? ` + ${escapeHtml(user.secondary_role)}` : ""} · Account: ${user.is_active ? "Active" : "Deactivated"}</p>
        ${user.id === account.id ? "" : `<button class="secondary-button" type="button" data-action="toggle-user-active" data-user-id="${escapeHtml(user.id)}" data-next-active="${String(!user.is_active)}">${user.is_active ? "Deactivate account" : "Reactivate account"}</button>`}
        ${account.role === "system" ? `<form class="mock-form" data-form="operations-access-role" data-user-id="${escapeHtml(user.id)}"><div class="mock-fields">
          <label class="mock-field"><span>Primary role</span><select name="role" required>${["student", "parent", "teacher", "tutor"].map((role) => `<option value="${role}" ${role === user.role ? "selected" : ""}>${role}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Additional educator workspace</span><select name="secondaryRole"><option value="">None</option>${["teacher", "tutor"].map((role) => `<option value="${role}" ${role === user.secondary_role ? "selected" : ""}>${role}</option>`).join("")}</select></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Update access</button></div></form>` : ""}
      </article>`).join("");
      const canCreateStudents = ["admin", "system"].includes(account.role);
      content = `<div class="sample-banner">${icon("shield")}<span>Approved accounts in your authorized organization are listed below. Administrator role management is limited to the real Super Admin. Account activation is audited; deactivation revokes all active sessions.</span></div>
        ${canCreateStudents ? `<section class="panel">${cardHeader("Create a student account")}<p class="report-copy">Create an account for a student. Access becomes active once the learner verifies their email. Do not enter a password on behalf of someone without authorization.</p>
          <form class="mock-form" data-form="admin-create-student"><div class="mock-fields">
            <label class="mock-field"><span>Student name</span><input name="name" maxlength="100" required></label>
            <label class="mock-field"><span>Student email</span><input name="email" type="email" maxlength="254" required></label>
            <label class="mock-field"><span>Temporary password</span><input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
            ${account.role === "system" ? '<label class="mock-field"><span>Organization ID</span><input name="tenantId" type="number" min="1" value="1" required></label>' : ""}
            <label class="mock-check"><input type="checkbox" name="authorizationConfirmed" required><span>I confirm I am authorized to create this student account.</span></label>
          </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Create student</button></div></form></section>` : ""}
        <section class="learning-review-list">${users || '<section class="panel"><h2>No eligible accounts</h2><p>Non-demo accounts in this organization will appear here.</p></section>'}</section>`;
    } else if (route === "plan-admin") {
      const data = await edupilotApi.request("/api/admin/plans");
      const planRows = data.plans.map((plan) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(plan.code)}</span><h2>${escapeHtml(plan.name)}</h2></div><span class="status-chip ${plan.isActive ? "status-complete" : "status-locked"}">${plan.isActive ? "Active" : "Inactive"}</span></div>
        <form class="mock-form" data-form="admin-plan-update" data-plan-id="${escapeHtml(plan.id)}"><div class="mock-fields">
          <label class="mock-field"><span>Name</span><input name="name" maxlength="80" value="${escapeHtml(plan.name)}" required></label>
          <label class="mock-field"><span>Description</span><input name="description" maxlength="500" value="${escapeHtml(plan.description)}"></label>
          <label class="mock-field mock-field-wide"><span>Features (one per line)</span><textarea name="features" rows="3">${escapeHtml(plan.features.join("\n"))}</textarea></label>
          <label class="mock-field"><span>Price (PKR)</span><input name="amount" type="number" min="0" step="0.01" value="${escapeHtml(String(plan.amountPaisa / 100))}" required></label>
          <label class="mock-field"><span>Sale price (PKR, optional)</span><input name="saleAmount" type="number" min="0" step="0.01" value="${plan.saleAmountPaisa != null ? escapeHtml(String(plan.saleAmountPaisa / 100)) : ""}"></label>
          <label class="mock-field"><span>Sale ends (optional)</span><input name="saleEndsAt" type="date" value="${plan.saleEndsAt ? escapeHtml(new Date(plan.saleEndsAt).toISOString().slice(0, 10)) : ""}"></label>
          <label class="mock-field"><span>Sort order</span><input name="sortOrder" type="number" value="${escapeHtml(String(plan.sortOrder ?? 0))}"></label>
          <label class="mock-check"><input type="checkbox" name="isActive" ${plan.isActive ? "checked" : ""}><span>Active (visible to parents)</span></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save plan</button> <button class="secondary-button" type="button" data-action="delete-plan" data-plan-id="${escapeHtml(plan.id)}">Delete</button></div></form>
      </article>`).join("");
      const createForm = `<section class="panel">${cardHeader("Create a new plan")}<form class="mock-form" data-form="admin-plan-create"><div class="mock-fields">
        <label class="mock-field"><span>Name</span><input name="name" maxlength="80" required></label>
        <label class="mock-field"><span>Description</span><input name="description" maxlength="500"></label>
        <label class="mock-field mock-field-wide"><span>Features (one per line)</span><textarea name="features" rows="3"></textarea></label>
        <label class="mock-field"><span>Price (PKR)</span><input name="amount" type="number" min="0" step="0.01" required></label>
        <label class="mock-field"><span>Sale price (PKR, optional)</span><input name="saleAmount" type="number" min="0" step="0.01"></label>
        <label class="mock-field"><span>Sale ends (optional)</span><input name="saleEndsAt" type="date"></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Create plan</button></div></form></section>`;
      content = `<div class="sample-banner">${icon("shield")}<span>Changes take effect immediately on the public pricing page and the parent Plans page. Editing a plan's price does not change invoices already on record.</span></div>${createForm}<section class="learning-review-list">${planRows || '<p class="empty-state">No plans yet.</p>'}</section>`;
    } else if ((route === "applicants" || peopleRoutes[route]) && applicantsProfileId) {
      const profile = await edupilotApi.request(`/api/admin/applicants/${encodeURIComponent(applicantsProfileId)}`);
      content = renderApplicantProfile(profile, account.id, route === "applicants" ? "All applicants" : `All ${peopleRoutes[route].title.toLowerCase()}`);
    } else if (peopleRoutes[route]) {
      const data = await edupilotApi.request(peopleQuery(route));
      content = renderPeoplePage(route, data, { selfId: account.id, messageTargetId: applicantsMessageTargetId });
    } else if (route === "applicants") {
      const data = await edupilotApi.request("/api/admin/applicants");
      const filter = applicantsFilterState;
      const filterTabs = [
        ["all", "All"], ["parent", "Parents"], ["student", "Students"],
        ["teacher", "Teachers"], ["tutor", "Tutors"],
      ].map(([value, label]) => `<button class="secondary-button${filter === value ? " active-filter" : ""}" type="button" data-action="filter-applicants" data-filter="${value}" aria-pressed="${filter === value}">${escapeHtml(label)}</button>`).join(" ");
      const openName = (user) => `<button class="applicant-open-name" type="button" data-action="open-applicant-profile" data-user-id="${escapeHtml(user.id)}">${escapeHtml(user.name)}</button>`;
      const actionButtons = (user) => `<div class="spec-record-actions">
        <button class="button button-primary" type="button" data-action="open-applicant-profile" data-user-id="${escapeHtml(user.id)}">${icon("user-round")} View profile</button>
        <button class="secondary-button" type="button" data-action="message-applicant" data-user-id="${escapeHtml(user.id)}">${icon("mail")} Message</button>
        ${user.id === account.id ? "" : `<button class="secondary-button" type="button" data-action="toggle-user-active" data-user-id="${escapeHtml(user.id)}" data-next-active="${String(!user.isActive)}">${user.isActive ? "Suspend account" : "Reactivate account"}</button>`}
      </div>`;
      const parentCards = data.parents.map((parent) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(parent.email)}</span><h2>${openName(parent)}</h2></div><span class="status-chip ${demoStatusClass(parent.status)}">${escapeHtml(parent.status.replaceAll("_", " "))}</span></div>
        <p>${parent.isActive ? "Active" : "Suspended"} · Joined ${new Date(parent.createdAt).toLocaleDateString()}</p>
        ${parent.children.length ? `<p><strong>Children:</strong> ${parent.children.map((child) => `${openName(child)} (${escapeHtml(child.status.replaceAll("_", " "))})`).join(", ")}</p>` : '<p class="field-hint">No linked children.</p>'}
        ${actionButtons(parent)}</article>`).join("");
      const studentCards = data.students.map((student) => {
        const guardian = data.parents.find((parent) => parent.id === student.guardianId);
        return `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(student.email)}</span><h2>${openName(student)}</h2></div><span class="status-chip ${demoStatusClass(student.status)}">${escapeHtml(student.status.replaceAll("_", " "))}</span></div>
        <p>Guardian: ${guardian ? escapeHtml(guardian.name) : "Not linked"} · ${student.isActive ? "Active" : "Suspended"} · Joined ${new Date(student.createdAt).toLocaleDateString()}</p>
        ${actionButtons(student)}</article>`;
      }).join("");
      const educatorCards = (role) => data.educators.filter((educator) => educator.role === role).map((educator) => `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">${escapeHtml(educator.role)} · ${escapeHtml(educator.email)}</span><h2>${openName(educator)}</h2></div><span class="status-chip ${demoStatusClass(educator.status)}">${escapeHtml(educator.status.replaceAll("_", " "))}</span></div>
        <p>${escapeHtml(educator.subjectSpecialization || "Subject not provided")} · ${escapeHtml(educator.qualification || "Qualification not provided")} · ${escapeHtml(educator.institution || "Institution not provided")}</p>
        <p>${educator.isActive ? "Active" : "Suspended"} · Joined ${new Date(educator.createdAt).toLocaleDateString()}</p>
        ${actionButtons(educator)}</article>`).join("");
      const messageForm = applicantsMessageTargetId ? `<section class="panel">${cardHeader("Send a message to this applicant")}<form class="mock-form" data-form="applicant-message" data-user-id="${escapeHtml(applicantsMessageTargetId)}"><div class="mock-fields">
        <label class="mock-field"><span>Title</span><input name="title" maxlength="120" required></label>
        <label class="mock-field mock-field-wide"><span>Message</span><textarea name="body" rows="3" maxlength="2000" required></textarea></label>
      </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Send message</button> <button class="secondary-button" type="button" data-action="cancel-applicant-message">Cancel</button></div></form></section>` : "";
      const sections = [];
      if (["all", "parent"].includes(filter)) sections.push(`<section class="panel">${cardHeader(`Parents · ${data.parents.length}`)}<div class="learning-review-list">${parentCards || '<p class="empty-state">No parent applicants yet.</p>'}</div></section>`);
      if (["all", "student"].includes(filter)) sections.push(`<section class="panel">${cardHeader(`Students · ${data.students.length}`)}<div class="learning-review-list">${studentCards || '<p class="empty-state">No student applicants yet.</p>'}</div></section>`);
      if (["all", "teacher"].includes(filter)) sections.push(`<section class="panel">${cardHeader(`Teachers · ${data.educators.filter((educator) => educator.role === "teacher").length}`)}<div class="learning-review-list">${educatorCards("teacher") || '<p class="empty-state">No teacher applicants yet.</p>'}</div></section>`);
      if (["all", "tutor"].includes(filter)) sections.push(`<section class="panel">${cardHeader(`Tutors · ${data.educators.filter((educator) => educator.role === "tutor").length}`)}<div class="learning-review-list">${educatorCards("tutor") || '<p class="empty-state">No tutor applicants yet.</p>'}</div></section>`);
      content = `<div class="sample-banner">${icon("shield")}<span>Every applicant is listed here, with children nested under their parent. Accounts activate automatically on signup; there is no manual one-by-one approval step.</span></div>
        <section class="panel">${cardHeader(`Total applicants · ${Number(data.totals?.total || 0).toLocaleString()}`)}<p class="report-copy">${Number(data.totals?.parents || 0).toLocaleString()} parents · ${Number(data.totals?.students || 0).toLocaleString()} students · ${Number(data.totals?.teachers || 0).toLocaleString()} teachers · ${Number(data.totals?.tutors || 0).toLocaleString()} tutors. Growth and how each applicant joined are on <a href="#analytics-overview">Learning analytics</a>.</p></section>
        <div class="spec-record-actions">${filterTabs}</div>${messageForm}${sections.join("")}`;
    } else {
      const data = await edupilotApi.request("/api/safety/cases");
      const cases = data.cases.map((item) => {
        const history = data.canReview && item.history.length
          ? `<details><summary>Review history (${item.history.length})</summary><div class="spec-record-list">${item.history.map((entry) => renderHomeOperationsRecord(
            entry.status.replaceAll("_", " "),
            `${entry.note} · ${entry.reviewerName} · ${new Date(entry.createdAt).toLocaleString()}`,
            "Recorded",
          )).join("")}</div></details>`
          : "";
        const reviewForm = data.canReview ? `<form class="mock-form" data-form="operations-safety-review" data-case-id="${escapeHtml(item.id)}"><div class="mock-fields">
          <label class="mock-field"><span>Case status</span><select name="status">${[["open", "Open"], ["in_review", "In review"], ["referred", "Referred to designated lead"], ["resolved", "Resolved"], ["closed", "Closed"]].map(([value, label]) => `<option value="${value}" ${item.status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Private reviewer note</span><textarea name="reviewerNote" rows="3" maxlength="2000" required>${escapeHtml(item.reviewer_note || "")}</textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="secondary-button" type="submit">Save triage update</button></div></form>` : "";
        return `<article class="panel"><div class="section-heading"><div><span class="tag tag-blue">Case ${escapeHtml(item.id)} · ${escapeHtml(item.category)}</span><h2>${data.canReview ? escapeHtml(item.reporter_name) : "Your report"}</h2></div><span class="status-chip ${item.priority === "urgent" ? "status-progress" : "status-locked"}">${escapeHtml(item.priority)} · ${escapeHtml(item.status.replaceAll("_", " "))}</span></div>
          <p style="white-space:pre-wrap">${escapeHtml(item.details)}</p>${item.people_involved ? `<p><strong>People involved:</strong> ${escapeHtml(item.people_involved)}</p>` : ""}
          ${data.canReview && item.reported_user_id ? `<div class="sc-reported">${icon("user-round")}<span><strong>Reported:</strong> ${escapeHtml(item.reported_user_name || "Deleted account")} (${escapeHtml(item.reported_user_role || "")}${item.reported_user_active === false ? ", suspended" : ""}) · reported by ${Number(item.reported_open_reporters || 0)} ${Number(item.reported_open_reporters) === 1 ? "person" : "people"} in open cases (30 days)</span>${item.reported_user_limited ? `<span class="status-chip status-progress">Limited · can't start new conversations until cases are resolved</span>` : ""}${item.organization_name ? `<span class="tag tag-blue">${escapeHtml(item.organization_name)}</span>` : ""}</div>` : ""}
          ${data.canReview && item.messages?.length ? `<details class="sc-context" open><summary>Reported messages (${item.messages.length}) · only these were shared</summary><ol class="sc-messages">${item.messages.map((message) => `<li><div><strong>${escapeHtml(message.senderName || "Unknown")}</strong><time>${new Date(message.sentAt).toLocaleString()}</time></div>${message.body ? `<p>${escapeHtml(message.body)}</p>` : ""}${message.kind !== "text" && message.kind !== "call" ? `<p class="sc-file">${escapeHtml({ image: "Photo", video: "Video", document: "Document", voice: "Voice message" }[message.kind] || message.kind)}${message.fileName ? ` · ${escapeHtml(message.fileName)}` : ""}${message.hasMedia ? ` · <a href="/api/safety/cases/${encodeURIComponent(item.id)}/media/${encodeURIComponent(message.id)}" target="_blank" rel="noopener">Open</a>` : " · file removed"}</p>` : ""}${message.kind === "call" ? '<p class="sc-file">Call</p>' : ""}</li>`).join("")}</ol></details>` : ""}
          <small>Submitted ${new Date(item.created_at).toLocaleString()}${item.reviewer_name && data.canReview ? ` · Last reviewer ${escapeHtml(item.reviewer_name)}` : ""}</small>
          ${data.canReview && item.reviewer_note ? `<p><strong>Latest private note:</strong> ${escapeHtml(item.reviewer_note)}</p>` : ""}${history}${reviewForm}
        </article>`;
      }).join("");
      const reportForm = `<section class="panel"><h2>Submit a safety or content concern</h2><p>Reports are visible to you and authorized Super Admin reviewers. Do not include unnecessary sensitive details. This is not an emergency service; for immediate danger, contact a trusted adult and local emergency services.</p>
        <form class="mock-form" data-form="operations-safety-report"><div class="mock-fields">
          <label class="mock-field"><span>Concern type</span><select name="category" required>${["Safety concern", "Harassment or bullying", "Unsafe learning content", "Privacy concern", "Other safeguarding concern"].map((value) => `<option>${value}</option>`).join("")}</select></label>
          <label class="mock-field"><span>Review priority</span><select name="priority"><option value="standard">Standard</option><option value="urgent">Urgent · prioritize human review</option></select></label>
          <label class="mock-field"><span>People involved (optional)</span><input name="peopleInvolved" maxlength="180"></label>
          <label class="mock-field"><span>What happened?</span><textarea name="details" rows="4" maxlength="2000" required></textarea></label>
        </div><div class="mock-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="button button-primary" type="submit">Submit private report</button></div></form></section>`;
      content = `${reportForm}<div class="sample-banner">${icon("shield")}<span>Case records are private, persisted in PostgreSQL, and available only to the reporter and the real Super Admin. Urgent prioritization notifies reviewers; it does not contact an emergency or external safeguarding service.</span></div>
        <section class="learning-review-list">${cases || `<section class="panel"><h2>${data.canReview ? "No cases awaiting review" : "No reports submitted"}</h2><p>${data.canReview ? "Submitted safety reports will appear here for human review." : "Reports you submit will be listed here."}</p></section>`}</section>`;
    }
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(content, title, "LIVE CASES · HUMAN REVIEW · NO EXTERNAL PAYMENT OR ESCALATION");
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = renderShell(`<section class="panel"><h2>Unable to load operational records</h2><p role="alert">${escapeHtml(error.message)}</p><button class="secondary-button" type="button" data-action="reload-workspace">Try again</button></section>`, title, "LIVE POSTGRESQL RECORDS");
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
  app.innerHTML = renderShell(renderLoadingPanel("Loading Home School records…"), title, subtitle);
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
    const content = `<div class="sample-banner">${icon("shield")}<span>Saved to your account. These records are kept separate from school assignments and exams, and they don't create official grades, school enrollment or a verified learner identity.</span></div>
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
  app.innerHTML = renderShell(renderLoadingPanel("Loading shared schoolwork…"), title, subtitle);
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
      createForm = courses.length ? `<section class="ep-panel">${panelHeader(kind === "assignment" ? "Publish an assignment" : "Schedule an exam")}<div class="ep-card ep-panel-body">
        <p>Published work is assigned to all approved learners actively enrolled in the selected course. Their linked parents can view progress and reviewed marks.</p>
        <form class="ep-form" data-form="schoolwork-create" data-kind="${kind}">
          <div class="ep-fields">
            <label class="ep-field"><span>Course</span><select name="courseId" required>${courseOptions}</select></label>
            <label class="ep-field"><span>Title</span><input name="title" maxlength="180" required></label>
            <label class="ep-field"><span>Description / instructions</span><textarea name="description" rows="3" maxlength="4000"></textarea></label>
            ${kind === "exam" ? '<label class="ep-field"><span>Exam opens</span><input name="startsAt" type="datetime-local" required></label>' : ""}
            <label class="ep-field"><span>${kind === "exam" ? "Exam closes" : "Due date and time"}</span><input name="dueAt" type="datetime-local" required></label>
            <label class="ep-field"><span>Maximum points</span><input name="maxScore" type="number" min="1" max="1000" value="100" required></label>
            <label class="ep-field"><span>Rubric criteria · one per line as criterion | points</span><textarea name="rubricCriteria" rows="3" placeholder="Accuracy | 60&#10;Explanation | 40"></textarea><small class="ep-caption">Point values must total the maximum score. Leave blank for one overall-quality criterion.</small></label>
          </div>
          <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">${kind === "exam" ? "Publish exam" : "Publish assignment"}</button></div>
        </form></div></section>` : `<section class="ep-card ep-message"><h2>No available course roster</h2><p>Only published courses assigned to your educator account with approved, enrolled learners can receive schoolwork.</p></section>`;
    }
    const records = itemData.items.map((item) => renderSchoolworkItem(item, role)).join("");
    const report = route === "exams-reports" ? renderSchoolworkReport(reportsData.rows, role) : "";
    const content = epPage(`<div class="ep-notice ep-notice-line ep-tone-blue">${icon("shield")}<span>Work, feedback and marks are shared between the learner, linked parents and course educators. Marks are learning records, not official grades or certificates.</span></div>
      ${createForm}
      ${renderSchoolworkSummary(itemData.items)}
      <section class="ep-stack">${records || `${epEmptyState({ title: `No ${kind === "assignment" ? "assignments" : "exams"} yet`, text: role === "parent" ? "Work assigned to your actively linked learners will appear here." : role === "student" ? "Work assigned to your enrolled courses will appear here." : "Published schoolwork and learner submissions for your assigned courses will appear here." })}`}</section>
      ${report}`);
    app.innerHTML = renderShell(content, title, subtitle);
  } catch (error) {
    app.innerHTML = renderShell(epPage(`<section class="ep-card ep-message"><h2>Unable to load schoolwork</h2><p role="alert">${escapeHtml(error.message)}</p><button class="ep-button ep-button-secondary" type="button" data-action="reload-workspace">Try again</button></section>`), title, subtitle);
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
      if (!value("responseText")) throw new Error("Enter a response before submitting your work.");
      const files = checkAttachmentChoice(form, schoolworkAttachmentLimitMb);
      const { submission } = await edupilotApi.request(`/api/schoolwork/${encodeURIComponent(form.dataset.itemId)}/submissions`, {
        method: "POST",
        body: JSON.stringify({ responseText: value("responseText") }),
      });
      const failures = await uploadAttachments(`/api/schoolwork/submissions/${encodeURIComponent(submission.id)}/files`, files);
      showDemoToast(failures.length
        ? `${attachmentFailureMessage("Your work was submitted.", failures)} You can add them again on the same item.`
        : "Your work was submitted to the assigned educator.");
    } else if (form.dataset.form === "schoolwork-files") {
      const files = checkAttachmentChoice(form, schoolworkAttachmentLimitMb, Number(form.dataset.fileCount || 0));
      if (!files.length) throw new Error("Choose at least one file to upload.");
      const failures = await uploadAttachments(`/api/schoolwork/submissions/${encodeURIComponent(form.dataset.submissionId)}/files`, files);
      if (failures.length === files.length) throw new Error(failures.join("; "));
      const done = files.length === 1 ? "File attached to your submission." : "Files attached to your submission.";
      showDemoToast(failures.length ? attachmentFailureMessage(done, failures) : done);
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
        showDemoToast("Complete your educator profile before using dashboard features.");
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
    enhancePublicPage(route);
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
  // The old demo Home School screens open their real Teach screen.
  if (legacyTeachRoutes[route]) {
    window.location.replace(`#${legacyTeachRoutes[route]}`);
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
  if (["splash", "login", "home-login", "student-login", "student-verify", "parent-login", "educator-login", "admin-login", "student-forgot", "parent-forgot", "educator-forgot", "admin-forgot", "signup", "admin-signup", "forgot"].includes(route)) {
    document.body.classList.remove("menu-open");
    app.innerHTML = route === "splash" ? renderPublicHome() : renderAuth(route);
    enhancePublicPage(route);
    if (route === "signup") sessionStorage.removeItem("edupilotPendingEducatorApplication");
    if (route === "admin-signup") void loadAdminOnboardingMode();
    if (route === "splash") {
      void loadPublicHomeCatalog();
      void loadPublicPageContent("splash");
    }
    return;
  }
  if (route === "my-profile" || (route === "account-profile" && myProfileRoles.has(account?.role))) {
    if (route !== "my-profile") {
      window.location.hash = "my-profile";
      return;
    }
    void renderMyProfilePage();
    return;
  }
  if (["family-setup", "account-profile", "notifications", "support"].includes(route)) {
    void renderAccountServicePage(route);
    return;
  }
  if (route === "study-plan" && ["parent", "student", "teacher", "tutor"].includes(account?.role)) {
    void renderFamilyStudyPlanService();
    return;
  }
  if (route === "leaderboard" && account && account.role !== "student") {
    void renderSignedInStudentLeaderboard();
    return;
  }
  if (route === "homeschool-admin") {
    void renderHomeSchoolAdminPage();
    return;
  }
  if (route === "timetable-attendance" && account?.role === "system") {
    window.location.hash = "homeschool-admin";
    return;
  }
  if (route === "admin-applications") {
    void renderAdminApplicationsPage();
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
    "home-portfolio": "Family learning portfolio",
    "home-reports": "Weekly family report",
    "home-mentor": "Request mentor support",
    "home-exams": "External exam pathways",
    "family-records": "Family and learner records",
    "academic-year": "Curriculum and academic year",
    "learning-materials": "Teaching materials",
    "timetable-attendance": "Timetable and attendance",
    "homeschool-admin": "Home School administration",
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
  if (account?.role === "student" && studentAiRoutes.has(route) && studentPermissions()?.aiTutor === false) {
    app.innerHTML = renderShell(epPage(`<section class="ep-card ep-message"><h2>AI tutor is turned off</h2><p>Your parent turned off the AI tutor for your account. Ask them if you need it.</p><a class="ep-button ep-button-primary" href="#dashboard">Go to Overview</a></section>`), "AI tutor", "TURNED OFF BY YOUR PARENT");
    return;
  }
  if (aiChatRoutes.has(route)) {
    void renderAiChatPage(route);
    return;
  }
  if (teacherProfileRoutes.has(route)) {
    void renderTeacherProfilePage(route);
    return;
  }
  if (findTeacherRoutes.has(route)) {
    void renderFindTeachersPage(route);
    return;
  }
  if (teacherRequestRoutes.has(route)) {
    void renderTeacherRequestsPage(route);
    return;
  }
  if (messagesRoutes.has(route)) {
    void renderMessagesPage(route);
    return;
  }
  if (curriculumRoutes.has(route)) {
    void renderCurriculumPage(route);
    return;
  }
  if (mySubjectsRoutes.has(route)) {
    void renderMySubjectsPage();
    return;
  }
  if (learningRoutes.has(route)) {
    void renderCurriculumLearningPage(route);
    return;
  }
  if (lessonPlanRoutes.has(route)) {
    void renderLessonPlansPage(route);
    return;
  }
  if (curriculumContentRoutes.has(route)) {
    void renderCurriculumContentPage(route);
    return;
  }
  if (curriculumInsightRoutes.has(route)) {
    void renderCurriculumInsightsPage(route);
    return;
  }
  if (materialRoutes.has(route)) {
    void renderMaterialsPage();
    return;
  }
  if (teachRoutes.has(route)) {
    void renderTeachPage(route);
    return;
  }
  // A68 for parents: real timetable and attendance register (teachers still see the notice page).
  if (attendanceRoutes.has(route) && account?.role === "parent") {
    void renderAttendancePage();
    return;
  }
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
  if (["parent-dashboard", "home-parent-dashboard"].includes(route)) {
    void renderParentDashboardPage(route);
    return;
  }
  if (["family-planner", "home-calendar", "parent-monitoring"].includes(route)) {
    if (account?.role !== "parent") {
      const title = route === "home-calendar" ? "Home learning calendar" : "Family planner";
      app.innerHTML = renderShell(
        epPage(`<section class="ep-card ep-gate">${epIconBadge("lock")}<h2>Parent account required</h2><p>Sign in with an approved parent account to manage family planner records.</p><a class="ep-button ep-button-primary" href="#parent-login">Parent sign in ${icon("arrow")}</a></section>`),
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
  if (["refund-admin", "access-admin", "safety-review", "plan-admin", "applicants"].includes(route) || peopleRoutes[route]
      || (route === "invoices" && ["finance", "admin", "system"].includes(account?.role))) {
    void renderAdminOperationsPage(route);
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
  if (route === "gamification-admin") {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderGamificationPolicyPage(), screen?.title ?? "Reward policy", "TENANT REWARD POLICY · VERIFIED ACTIVITY");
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
    "learning-systems": renderLearningSystemsHub,
  };
  if (advancedPages[route]) {
    const screen = specScreenByRoute[route];
    app.innerHTML = renderShell(renderLoadingPanel("Loading live workspace records…"), screen?.title ?? pageTitles[route], "PRACTICE AND PROJECTS · SAVED TO YOUR ACCOUNT");
    void hydrateAdvancedFeatureRecords(route).finally(() => {
      if (window.location.hash.slice(1) !== route) return;
      app.innerHTML = renderShell(advancedPages[route](), screen?.title ?? pageTitles[route], "PRACTICE AND PROJECTS · SAVED TO YOUR ACCOUNT");
    });
    return;
  }
  if (route === "screen-index") {
    app.innerHTML = renderShell(renderScreenIndex(), "EduPilot screen directory", `${screenCatalog.length} APP SCREENS · UI-ONLY DEMO`);
    return;
  }
  const page = renderParentPortalPage(route) ?? renderLiveLearningPage(route) ?? renderLearningPage(route);
  const specPage = page ? null : renderSpecPage(route);
  app.innerHTML = renderShell(
    page?.content ?? specPage ?? epPage(`<section class="ep-card ep-gate">${epIconBadge("grid")}<h2>Screen not found</h2><p>Use the screen index to open a documented Academy view.</p><a class="ep-button ep-button-primary" href="#screen-index">Open screen index ${icon("arrow")}</a></section>`),
    pageTitles[route] ?? specScreenByRoute[route]?.title ?? "Overview",
    page?.subtitle,
  );
  if (!page && specPageData[route]?.fields?.length) void loadOperationsRecords(route);
  if (account?.role === "parent" && ["parent-dashboard", "plan-subscription", "invoices"].includes(route)) {
    void loadParentBillingData(route);
  }
  // Old demo saves kept in this browser are not shown to teachers and tutors; their screens use real records.
  const savedRouteAction = ["teacher", "tutor"].includes(account?.role) ? null : readAcademyDemoActions()[route];
  if (savedRouteAction && page && !route.startsWith("home-")) {
    const pageContent = app.querySelector(".page-content");
    if (pageContent) {
      pageContent.insertAdjacentHTML(
        "afterbegin",
        `<div class="ep-portal"><div class="ep-notice ep-notice-line ep-tone-green">${icon("check")}<span>${escapeHtml(savedRouteAction.status)} · ${escapeHtml(savedRouteAction.summary)}</span></div></div>`,
      );
    }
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

document.addEventListener("input", (event) => {
  const curriculumSearch = event.target.closest('[data-action="filter-family-curricula"]');
  if (curriculumSearch) {
    const query = curriculumSearch.value.trim().toLocaleLowerCase();
    curriculumSearch.form?.querySelectorAll('select[name="catalogEntryId"] option').forEach((option) => {
      option.hidden = Boolean(query) && !option.textContent.toLocaleLowerCase().includes(query);
    });
    return;
  }
  const search = event.target.closest("[data-live-student-search]");
  if (!search) return;
  const query = search.value.trim().toLocaleLowerCase();
  search.closest("form")?.querySelectorAll("[data-live-student-name]").forEach((option) => {
    option.hidden = !option.dataset.liveStudentName.includes(query);
  });
});

document.addEventListener("change", (event) => {
  if (event.target.matches?.("[data-people-filter]")) event.target.form?.requestSubmit();
});

document.addEventListener("change", (event) => {
  const curriculumSelect = event.target.closest('form[data-form="family-curriculum-selection"] select[name="catalogEntryId"]');
  if (curriculumSelect) {
    const selectedId = curriculumSelect.value;
    for (const group of curriculumSelect.form.querySelectorAll("[data-family-curriculum-subjects]")) {
      const active = group.dataset.familyCurriculumSubjects === selectedId;
      group.hidden = !active;
      group.disabled = !active;
      if (!active) group.querySelectorAll('input[name="selectedSubjects"]').forEach((checkbox) => { checkbox.checked = false; });
    }
    const customFields = curriculumSelect.form.querySelector("[data-family-custom-curriculum]");
    if (customFields) {
      customFields.hidden = Boolean(selectedId);
      customFields.disabled = Boolean(selectedId);
    }
    return;
  }
  const studyPlanLearner = event.target.closest('[data-action="choose-study-plan-learner"]');
  if (studyPlanLearner) {
    sessionStorage.setItem("edupilotStudyPlanLearnerId", studyPlanLearner.value);
    void renderFamilyStudyPlanService();
    return;
  }
  const batchSelect = event.target.closest("[data-live-batch-select]");
  if (!batchSelect) return;
  const batch = liveBatchesCache.find((item) => item.id === batchSelect.value);
  const learnerIds = new Set((batch?.students || []).map((student) => Number(student.id)));
  batchSelect.closest("form")?.querySelectorAll('input[name="studentIds"]').forEach((checkbox) => {
    checkbox.checked = learnerIds.has(Number(checkbox.value));
  });
});

document.addEventListener("change", (event) => {
  const learnerSelect = event.target.closest('form[data-form="educator-guardian-message"] select[name="learnerId"]');
  if (!learnerSelect) return;
  const courseSelect = learnerSelect.form.querySelector("[data-educator-guardian-course]");
  const courseId = learnerSelect.selectedOptions[0]?.dataset.courseId;
  if (courseSelect && courseId && [...courseSelect.options].some((option) => option.value === courseId)) {
    courseSelect.value = courseId;
  }
});

document.addEventListener("click", async (event) => {
  const openFamilyStudyPlan = event.target.closest('[data-action="open-family-study-plan"]');
  if (openFamilyStudyPlan) {
    sessionStorage.setItem("edupilotStudyPlanLearnerId", openFamilyStudyPlan.dataset.learnerId);
    window.location.hash = "study-plan";
    return;
  }
  // Year end: fills in the next class; the parent checks and saves.
  const nextClass = event.target.closest('[data-action="family-next-class"]');
  if (nextClass) {
    const form = nextClass.closest("form");
    const feedback = form.querySelector(".mock-feedback");
    try {
      const label = moveToNextClass(form);
      feedback.textContent = `Moved to ${label} with all its subjects ticked. Check them, then press Save and share.`;
    } catch (error) {
      feedback.textContent = error.message;
    }
    return;
  }
  const archiveCurriculum = event.target.closest('[data-action="archive-family-curriculum"]');
  if (archiveCurriculum) {
    if (!window.confirm("Archive this selected curriculum? Existing study plans and syllabus records will be retained.")) return;
    archiveCurriculum.disabled = true;
    try {
      await edupilotApi.request(`/api/family/curriculum-selections/${encodeURIComponent(archiveCurriculum.dataset.selectionId)}`, {
        method: "DELETE",
      });
      await renderAccountServicePage("family-setup");
      showDemoToast("Curriculum archived; linked study-plan history is retained.");
    } catch (error) {
      archiveCurriculum.disabled = false;
      showDemoToast(error.message);
    }
    return;
  }
  const deleteStudyPlan = event.target.closest('[data-action="delete-study-plan"]');
  if (deleteStudyPlan) {
    if (!window.confirm("Delete this study-plan item?")) return;
    deleteStudyPlan.disabled = true;
    try {
      await edupilotApi.request(`/api/learning/study-plans/${encodeURIComponent(deleteStudyPlan.dataset.planId)}`, {
        method: "DELETE",
      });
      sessionStorage.setItem("edupilotStudyPlanLearnerId", deleteStudyPlan.dataset.learnerId);
      await renderFamilyStudyPlanService();
      showDemoToast("Study-plan item deleted.");
    } catch (error) {
      deleteStudyPlan.disabled = false;
      showDemoToast(error.message);
    }
    return;
  }
  const deleteAllStudyPlans = event.target.closest('[data-action="delete-all-study-plans"]');
  if (deleteAllStudyPlans) {
    if (!window.confirm("Delete every archived study-plan item for this child? This can't be undone.")) return;
    deleteAllStudyPlans.disabled = true;
    try {
      const result = await edupilotApi.request(`/api/learning/study-plans?learnerId=${encodeURIComponent(deleteAllStudyPlans.dataset.learnerId)}`, { method: "DELETE" });
      sessionStorage.setItem("edupilotStudyPlanLearnerId", deleteAllStudyPlans.dataset.learnerId);
      await renderFamilyStudyPlanService();
      showDemoToast(result.message);
    } catch (error) {
      deleteAllStudyPlans.disabled = false;
      showDemoToast(error.message);
    }
    return;
  }
  const passwordToggle = event.target.closest('[data-action="toggle-password"]');
  if (passwordToggle) {
    const input = passwordToggle.closest(".password-input-wrap")?.querySelector("[data-password-input]");
    if (!input) return;
    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    passwordToggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    passwordToggle.setAttribute("aria-pressed", String(showPassword));
    passwordToggle.innerHTML = icon(showPassword ? "eyeOff" : "eye");
    return;
  }
  const homeSchoolAction = event.target.closest("[data-hs-action]");
  if (homeSchoolAction) {
    await handleHomeSchoolAdminAction(homeSchoolAction);
    return;
  }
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
  if (action === "review-educator-connection") {
    try {
      await edupilotApi.request(`/api/educator-connections/${encodeURIComponent(actionButton.dataset.connectionId)}`, {
        method: "PUT",
        body: JSON.stringify({ status: actionButton.dataset.connectionStatus }),
      });
      await refreshLiveClasses();
      render();
      showDemoToast(actionButton.dataset.connectionStatus === "accepted" ? "Learner connected to your educator roster." : "Connection request declined.");
    } catch (error) {
      showDemoToast(`Unable to review connection request: ${error.message}`);
    }
    return;
  }
  if (action === "load-admin-onboarding") {
    await loadAdminOnboardingMode();
    return;
  }
  if (action === "resend-super-admin-bootstrap-code") {
    const form = actionButton.closest('form[data-form="super-admin-bootstrap-verify"]');
    if (!form) return;
    actionButton.disabled = true;
    try {
      const data = await edupilotApi.request(
        `/api/auth/super-admin-bootstrap/${encodeURIComponent(form.dataset.applicationId)}/resend`,
        { method: "POST", body: "{}" },
      );
      showDemoToast(data.message);
    } catch (error) {
      showDemoToast(error.message);
    } finally {
      actionButton.disabled = false;
    }
    return;
  }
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
    if (["parent-dashboard", "plan-subscription", "invoices"].includes(route)) {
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
  if (action === "review-curriculum-catalog") {
    const itemId = actionButton?.dataset.itemId;
    const decision = actionButton?.dataset.decision;
    if (!itemId || !["approve", "request_changes", "reject"].includes(decision)) return;
    const note = document.getElementById(`curriculum-review-note-${itemId}`);
    const feedback = actionButton.closest(".panel")?.querySelector(".mock-feedback");
    const reviewerNote = String(note?.value || "").trim();
    if (!reviewerNote) {
      if (note) note.focus();
      return;
    }
    if (decision === "approve" && !window.confirm("Approve this source-checked curriculum entry for family planning use? This is not official board endorsement.")) return;
    actionButton.disabled = true;
    try {
      await edupilotApi.request(`/api/academy/curricula/${encodeURIComponent(itemId)}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewerNote }),
      });
      await renderAcademyOperationsPage("curriculum-catalog");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      else showDemoToast(`Unable to review curriculum entry: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "sync-stbb-catalog") {
    if (!window.confirm("Fetch current STBB class and book metadata from its official portal and save it as private review drafts? Nothing will be published automatically.")) return;
    const feedback = document.getElementById("stbb-sync-feedback");
    actionButton.disabled = true;
    if (feedback) feedback.textContent = "Fetching official STBB class pages…";
    try {
      const result = await edupilotApi.request("/api/academy/curricula/sync-stbb", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (feedback) feedback.textContent = result.message;
      await renderAcademyOperationsPage("curriculum-catalog");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      actionButton.disabled = false;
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
      markPublicPageContentFresh();
      render();
      showDemoToast("Public page restored to its default copy.");
    } catch (error) {
      showDemoToast(`Unable to restore page defaults: ${error.message}`);
    }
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
  if (action === "export-platform-architecture") {
    downloadDemoJson("edupilot-platform-architecture.json", {
      generatedAt: new Date().toISOString(),
      notice: "Deployment-independent local architecture snapshot; infrastructure is not provisioned.",
      route: "platform-architecture",
      application: "Node.js, Express, browser UI and PostgreSQL",
      status: "Preview",
    });
    showDemoToast("Architecture snapshot downloaded.");
    return;
  }
  if (action === "export-development-roadmap") {
    downloadDemoJson("edupilot-development-roadmap.json", {
      generatedAt: new Date().toISOString(),
      notice: "Implementation status snapshot; not a funded or scheduled roadmap.",
      route: "development-roadmap",
      phases: 12,
      status: "Local repository phases",
    });
    showDemoToast("Roadmap snapshot downloaded.");
    return;
  }
  if (action === "export-screen-directory") {
    downloadDemoJson("edupilot-screen-directory.json", {
      generatedAt: new Date().toISOString(),
      notice: "UI navigation manifest; routes marked demo or local service may require account access.",
      count: screenCatalog.length,
      screens: screenCatalog.map(([id, area, title, route, audience]) => ({ id, area, title, route, audience })),
    });
    showDemoToast("Screen directory downloaded.");
    return;
  }
  // Super Admin "Homeschool administration" screen: backup download.
  if (homeOpsAction === "download-demo-backup") {
    const state = readHomeOperationsState();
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
  }
  if (action === "use-demo-login") {
    const form = actionButton.closest(".auth-form-wrap")?.querySelector('form[data-form="login"]');
    if (form) {
      form.elements.account.value = actionButton.dataset.account ?? "";
      form.elements.password.value = actionButton.dataset.password ?? "";
      form.querySelector(".form-feedback").textContent = "Sample credentials filled in. Select Sign in to continue.";
    }
  }
  if (action === "resend-login-otp") {
    const form = actionButton.closest('form[data-form="login"]');
    if (!form?.dataset.challengeId) return;
    actionButton.disabled = true;
    try {
      const data = await edupilotApi.request("/api/auth/login/resend-otp", {
        method: "POST",
        body: JSON.stringify({ challengeId: form.dataset.challengeId }),
      });
      showDemoToast(data.message);
    } catch (error) {
      showDemoToast(error.message);
    } finally {
      actionButton.disabled = false;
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
  if (action === "toggle-sidebar") {
    if (window.matchMedia("(max-width: 760px)").matches) {
      const open = document.body.classList.toggle("menu-open");
      actionButton.setAttribute("aria-expanded", String(open));
      actionButton.setAttribute("aria-label", "Toggle navigation");
    } else {
      const collapsed = document.body.classList.toggle("sidebar-collapsed");
      actionButton.setAttribute("aria-expanded", String(!collapsed));
      actionButton.setAttribute("aria-label", "Toggle navigation");
    }
  }
  if (action === "open-menu") document.body.classList.add("menu-open");
  if (action === "close-menu") {
    document.body.classList.remove("menu-open");
    const menuButton = document.querySelector('[data-action="toggle-sidebar"]');
    menuButton?.setAttribute("aria-expanded", "false");
    menuButton?.setAttribute("aria-label", "Toggle navigation");
  }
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
  if (action === "open-notification") {
    if (actionButton.dataset.unread === "true") {
      try {
        await edupilotApi.request(`/api/notifications/${encodeURIComponent(actionButton.dataset.notificationId)}/read`, { method: "PATCH" });
      } catch {}
    }
    window.location.hash = actionButton.dataset.targetRoute;
  }
  if (action === "mark-all-notifications-read") {
    try {
      await edupilotApi.request("/api/notifications/read-all", { method: "POST" });
      render();
    } catch (error) {
      showDemoToast(`Notification update failed: ${error.message}`);
    }
  }
  if (action === "delete-notification") {
    try {
      await edupilotApi.request(`/api/notifications/${encodeURIComponent(actionButton.dataset.notificationId)}`, { method: "DELETE" });
      render();
    } catch (error) {
      showDemoToast(`Notification could not be deleted: ${error.message}`);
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
  if (action === "toggle-user-active") {
    const userId = String(actionButton.dataset.userId || "");
    const isActive = actionButton.dataset.nextActive === "true";
    const actionLabel = isActive ? "reactivate" : "suspend";
    if (!userId || !window.confirm(`Confirm you want to ${actionLabel} this account?`)) return;
    actionButton.disabled = true;
    try {
      const result = await edupilotApi.request(`/api/access/users/${encodeURIComponent(userId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      showDemoToast(result.message);
      const currentRoute = window.location.hash.slice(1);
      if (["access-admin", "applicants"].includes(currentRoute) || peopleRoutes[currentRoute]) await renderAdminOperationsPage(currentRoute);
      else render();
    } catch (error) {
      showDemoToast(`Account status could not be changed: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "delete-plan") {
    const planId = String(actionButton.dataset.planId || "");
    if (!planId || !window.confirm("Delete this plan? This only works if it has no invoices or subscriptions on record.")) return;
    actionButton.disabled = true;
    try {
      await edupilotApi.request(`/api/admin/plans/${encodeURIComponent(planId)}`, { method: "DELETE" });
      showDemoToast("Plan deleted.");
      await renderAdminOperationsPage("plan-admin");
    } catch (error) {
      showDemoToast(`Plan could not be deleted: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "growth-filter") {
    const key = String(actionButton.dataset.key || "");
    if (key in growthFilters) {
      growthFilters[key] = key === "months" ? Number(actionButton.dataset.value) : String(actionButton.dataset.value || "all");
      await renderOperationsAnalyticsPage("analytics-overview");
    }
    return;
  }
  if (action === "open-applicant-profile") {
    applicantsProfileId = String(actionButton.dataset.userId || "") || null;
    applicantsMessageTargetId = null;
    await renderAdminOperationsPage(window.location.hash.slice(1));
    window.scrollTo({ top: 0 });
    return;
  }
  if (action === "close-applicant-profile") {
    applicantsProfileId = null;
    await renderAdminOperationsPage(window.location.hash.slice(1));
    return;
  }
  if (action === "people-page" || action === "people-reset") {
    const route = window.location.hash.slice(1);
    if (!peopleRoutes[route]) return;
    if (action === "people-reset") setPeopleFilters(route, { q: "", status: "all", source: "all", page: 1 });
    else setPeopleFilters(route, { page: Math.max(1, Number(actionButton.dataset.page) || 1) });
    applicantsMessageTargetId = null;
    await renderAdminOperationsPage(route);
    return;
  }
  if (action === "filter-applicants") {
    applicantsFilterState = String(actionButton.dataset.filter || "all");
    applicantsMessageTargetId = null;
    await renderAdminOperationsPage("applicants");
    return;
  }
  if (action === "message-applicant") {
    applicantsMessageTargetId = String(actionButton.dataset.userId || "");
    await renderAdminOperationsPage(window.location.hash.slice(1));
    document.querySelector('[data-form="applicant-message"] input[name="title"]')?.focus();
    return;
  }
  if (action === "cancel-applicant-message") {
    applicantsMessageTargetId = null;
    await renderAdminOperationsPage(window.location.hash.slice(1));
    return;
  }
  if (action === "set-family-learner-status") {
    const learnerId = String(actionButton.dataset.learnerId || "");
    const active = actionButton.dataset.active === "true";
    if (!learnerId) return;
    const confirmation = active
      ? "Reactivate this learner account?"
      : "Deactivate this learner account? It will be signed out and cannot log in until reactivated.";
    if (!window.confirm(confirmation)) return;
    try {
      await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: active }),
      });
      render();
      showDemoToast(active ? "Learner account reactivated." : "Learner account deactivated.");
    } catch (error) {
      showDemoToast(error.message);
    }
    return;
  }
  if (action === "cancel-family-learner-application") {
    const applicationId = String(actionButton.dataset.applicationId || "");
    if (!applicationId || !window.confirm("Cancel this pending learner account application and remove the linked account?")) return;
    try {
      await edupilotApi.request(`/api/family/learner-applications/${encodeURIComponent(applicationId)}`, { method: "DELETE" });
      render();
      showDemoToast("Pending learner account cancelled.");
    } catch (error) {
      showDemoToast(error.message);
    }
    return;
  }
  if (action === "clear-family-learner-details") {
    const learnerId = String(actionButton.dataset.learnerId || "");
    if (!learnerId || !window.confirm("Clear your child's phone, city, country, timezone, language, address and about? Name, date of birth, gender and school details are kept.")) return;
    try {
      const { message } = await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}/personal-details`, { method: "DELETE" });
      showDemoToast(message);
      render();
    } catch (error) {
      showDemoToast(`Details could not be cleared: ${error.message}`);
    }
    return;
  }
  if (action === "unlink-family-learner") {
    const learnerId = String(actionButton.dataset.learnerId || "");
    if (!learnerId || !window.confirm("Unlink this learner from your family account? The learner login will remain active.")) return;
    try {
      await edupilotApi.request(`/api/family/learners/${encodeURIComponent(learnerId)}`, { method: "DELETE" });
      showDemoToast("Learner unlinked from your family. Their login still works.");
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
    sessionStorage.removeItem("edupilotRole");
    sessionStorage.removeItem("edupilotWorkspace");
    lastWorkspaceArea = "Student learning";
    window.location.hash = loginRouteForRole(role);
  }
  if (action === "deactivate-account") {
    if (!window.confirm("Deactivate your account? You will be signed out immediately. Your account records will be retained.")) return;
    try {
      const { message } = await edupilotApi.request("/api/auth/account", { method: "DELETE" });
      const role = sessionStorage.getItem("edupilotRole");
      edupilotApi.setSession(null);
      sessionStorage.removeItem("edupilotRole");
      sessionStorage.removeItem("edupilotWorkspace");
      window.location.hash = loginRouteForRole(role);
      showDemoToast(message);
      render();
    } catch (error) {
      showDemoToast(`Account could not be deactivated: ${error.message}`);
    }
    return;
  }
  if (action === "resubmit-educator-profile") {
    const applicationId = String(actionButton.dataset.applicationId || "");
    actionButton.disabled = true;
    try {
      const { message, status } = await edupilotApi.request(
        `/api/auth/educator-applications/${encodeURIComponent(applicationId)}/resubmit`,
        { method: "POST", body: "{}" },
      );
      edupilotApi.setSession({
        ...currentApiUser(),
        educator_approval_status: status,
        educator_application_status: status,
      });
      showDemoToast(message);
      render();
    } catch (error) {
      showDemoToast(`Profile could not be resubmitted: ${error.message}`);
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "resend-student-verification") {
    const form = actionButton.closest("form");
    const applicationId = String(form?.elements.applicationId?.value || "").trim();
    const feedback = form?.querySelector(".form-feedback");
    if (!applicationId) {
      if (feedback) feedback.textContent = "Enter the application reference before requesting another code.";
      return;
    }
    actionButton.disabled = true;
    try {
      const { message } = await edupilotApi.request(
        `/api/auth/account-applications/${encodeURIComponent(applicationId)}/resend`,
        { method: "POST", body: JSON.stringify({ channel: "email" }) },
      );
      if (feedback) feedback.textContent = message;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    } finally {
      actionButton.disabled = false;
    }
    return;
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
    const evidenceRecord = state.learningEvidence[state.learningEvidence.length - 1];
    void persistAdvancedFeatureRecord("adaptive-profile", `Sample evidence: ${topic}`, {
      kind: "learning-evidence",
      ...evidenceRecord,
    });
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
      const result = await edupilotApi.request(
        redeemed ? "/api/student-rewards/active-unlock" : "/api/student-rewards/redemptions",
        {
          method: redeemed ? "PUT" : "POST",
          body: JSON.stringify({ rewardId: reward.id }),
        },
      );
      applyStudentRewardSnapshot(redeemed ? result : result.snapshot);
      render();
      showDemoToast(redeemed
        ? `${reward.title} activated.`
        : result.redemption?.status === "pending_parent"
          ? `${reward.title} request sent to your parent or guardian.`
          : `${reward.title} unlocked.`);
    } catch (error) {
      showDemoToast(`Unable to update in-app reward: ${error.message}`);
    }
  }
  if (action === "select-live-class") {
    if (joinedLiveClassId && joinedLiveClassId !== actionButton.dataset.classId) await leaveLiveClassRoom();
    setActiveLiveClass(actionButton.dataset.classId);
    await refreshLiveClassDetail(actionButton.dataset.classId);
    window.location.hash = "class-details";
    render();
    return;
  }
  if (action === "preview-live-devices") {
    try {
      await startLiveDevicePreview();
    } catch (error) {
      console.error("Unable to start classroom device preview.", error);
      showDemoToast(`Device preview failed: ${error.message}`);
    }
    return;
  }
  if (action === "stop-live-device-preview") {
    await stopLiveDevicePreview();
    return;
  }
  if (action === "whiteboard-page") {
    moveWhiteboardPage(Number(actionButton.dataset.direction));
    return;
  }
  if (action === "toggle-live-hand") {
    if (!joinedLiveClassId || realtimeSocket?.readyState !== WebSocket.OPEN) {
      showDemoToast("Join the live class before raising your hand.");
      return;
    }
    const userId = Number(currentApiUserId());
    const raised = !liveRaisedHands.has(userId);
    if (raised) liveRaisedHands.set(userId, currentApiUser()?.name || "You");
    else liveRaisedHands.delete(userId);
    realtimeSocket.send(JSON.stringify({ type: "live-class-hand", classId: joinedLiveClassId, raised }));
    renderLiveRoomSignals();
    actionButton.textContent = raised ? "Lower hand" : "Raise hand";
    return;
  }
  if (action === "send-live-reaction") {
    if (!joinedLiveClassId || realtimeSocket?.readyState !== WebSocket.OPEN) {
      showDemoToast("Join the live class before sending a reaction.");
      return;
    }
    realtimeSocket.send(JSON.stringify({
      type: "live-class-reaction", classId: joinedLiveClassId, reaction: actionButton.dataset.reaction,
    }));
    return;
  }
  if (action === "control-live-room" || action === "control-live-participant") {
    try {
      const control = actionButton.dataset.control;
      if (control === "whiteboard-permissions") {
        await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}/whiteboard-permissions`, {
          method: "PUT",
          body: JSON.stringify({ userIds: [] }),
        });
      } else {
        await edupilotApi.request(`/api/live/classes/${encodeURIComponent(activeLiveClassId)}/room-control`, {
          method: "POST",
          body: JSON.stringify({ action: control, userId: Number(actionButton.dataset.userId) || undefined }),
        });
      }
      await refreshLiveClassDetail();
      render();
      showDemoToast(control === "mute" ? "Participant audio muted." : `Classroom ${control.replaceAll("-", " ")} complete.`);
    } catch (error) {
      console.error("Unable to apply classroom control.", error);
      showDemoToast(`Classroom control failed: ${error.message}`);
    }
    return;
  }
  if (action === "admit-live-participant") {
    try {
      await edupilotApi.request(
        `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/participants/${encodeURIComponent(actionButton.dataset.userId)}/admission`,
        { method: "POST", body: JSON.stringify({ status: actionButton.dataset.decision }) },
      );
      await refreshLiveClassDetail();
      render();
    } catch (error) {
      showDemoToast(`Unable to update admission: ${error.message}`);
    }
    return;
  }
  if (action === "cancel-live-class") {
    if (!window.confirm("Cancel this scheduled class and notify invited learners and linked guardians?")) return;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(actionButton.dataset.classId)}/status`, {
        method: "POST", body: JSON.stringify({ status: "cancelled" }),
      });
      await refreshLiveClasses();
      render();
      showDemoToast("Class cancelled and notifications sent.");
    } catch (error) {
      showDemoToast(`Unable to cancel class: ${error.message}`);
    }
    return;
  }
  if (action === "start-live-recording") {
    if (!window.confirm("Request recording consent from every participant and linked guardian? Recording will start only if everyone agrees. Browser camera/microphone permissions remain required.")) return;
    try {
      const result = await edupilotApi.request(
        `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/recordings`,
        { method: "POST", body: JSON.stringify({}) },
      );
      liveRecordingRequestId = result.recording.id;
      if (result.recording.status === "recording") await startLiveClassRecording(result.recording.id);
      else showDemoToast("Recording consent requested. Recording will start only after every required person agrees.");
      render();
    } catch (error) {
      console.error("Unable to request recording consent.", error);
      showDemoToast(`Recording could not be requested: ${error.message}`);
    }
    return;
  }
  if (action === "stop-live-recording") {
    if (!liveRecorder) {
      showDemoToast("No active browser recording is running.");
      return;
    }
    stopLiveClassRecording();
    return;
  }
  if (action === "delete-live-followup") {
    try {
      await edupilotApi.request(
        `/api/live/classes/${encodeURIComponent(activeLiveClassId)}/followups/${encodeURIComponent(actionButton.dataset.followupId)}`,
        { method: "DELETE" },
      );
      await refreshLiveClassDetail();
      render();
    } catch (error) {
      showDemoToast(`Unable to delete follow-up: ${error.message}`);
    }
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
    if (!liveKitRoom) return showDemoToast("Join the live room before changing media settings.");
    const camera = action === "toggle-live-camera";
    const enable = camera
      ? actionButton.textContent.trim() === "Turn camera on"
      : actionButton.textContent.trim() === "Unmute microphone";
    try {
      if (camera) await liveKitRoom.localParticipant.setCameraEnabled(enable);
      else await liveKitRoom.localParticipant.setMicrophoneEnabled(enable);
      actionButton.textContent = camera
        ? enable ? "Turn camera off" : "Turn camera on"
        : enable ? "Mute microphone" : "Unmute microphone";
    } catch (error) {
      console.error("Unable to update live media settings.", error);
      showDemoToast(`Media setting failed: ${error.message}`);
    }
    return;
  }
  if (action === "share-live-screen") {
    try {
      if (!liveKitRoom) throw new Error("Join the live room before sharing your screen.");
      const enabled = actionButton.textContent.trim() === "Share screen";
      await liveKitRoom.localParticipant.setScreenShareEnabled(enabled);
      actionButton.textContent = enabled ? "Stop sharing" : "Share screen";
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
  if (action === "export-live-whiteboard") {
    const canvas = document.querySelector('[data-live-canvas="whiteboard"]');
    if (!canvas) return;
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const context = exportCanvas.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    drawSavedLiveStrokes("whiteboard");
    context.drawImage(canvas, 0, 0);
    const link = document.createElement("a");
    link.download = `edupilot-whiteboard-page-${liveWhiteboardPage}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
    showDemoToast("Whiteboard page exported as PNG.");
    return;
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
    if (homeAction === "complete-block" || homeAction === "reschedule-block") {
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
  const noun = form.closest(".ep-site") ? "course" : "demo course";
  if (feedback) feedback.textContent = visible ? `${visible} ${noun}${visible === 1 ? " matches" : "s match"} these filters.` : `No ${noun}s match. Try changing or clearing a filter.`;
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
  if (input.matches("[data-signup-role]")) {
    const form = input.closest("form");
    const dualRole = form?.querySelector(".dual-educator-signup");
    const applicationFields = form?.querySelector(".educator-application-fields");
    const educatorSelected = ["teacher", "tutor"].includes(input.value);
    const cvHint = form?.querySelector(".educator-cv-hint");
    if (cvHint) cvHint.hidden = !educatorSelected;
    if (dualRole) {
      dualRole.hidden = !educatorSelected;
      if (dualRole.hidden) dualRole.querySelector('input[name="dualEducator"]').checked = false;
    }
    if (applicationFields) {
      applicationFields.hidden = !educatorSelected;
      applicationFields.disabled = !educatorSelected;
    }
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
    const entry = {
      id: `competition-${Date.now()}`,
      title: value("title"), category: value("category"), group: value("group"),
      accessibility: value("accessibility"), safety: value("safety"),
      status: value("safety") === "Guardian approved · demo" ? "Entered · demo" : "Awaiting guardian approval",
      createdAt: new Date().toISOString(),
    };
    state.competitions.unshift(entry);
    void persistAdvancedFeatureRecord("competition-center", `Competition entry: ${entry.title}`, {
      kind: "competition-entry",
      ...entry,
    });
    return save(state, "Competition entry saved and synced live.");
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
      "Ask a follow-up": "What part have you already tried? Don't share personal details such as your full name, address or phone number.",
    };
    state.tutorSessions.unshift({
      id: `tutor-preview-${Date.now()}`, agent: value("agent"), subject: value("subject"),
      prompt: prompt.slice(0, 500), response: responseByStyle[value("style")] ?? "Review the sample lesson and ask a trusted adult for help.",
      createdAt: new Date().toLocaleString(),
    });
    const tutorSession = state.tutorSessions[0];
    void persistAdvancedFeatureRecord("tutor-agent-hub", `Scripted tutor session: ${tutorSession.agent}`, {
      kind: "tutor-session",
      ...tutorSession,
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
    const project = {
      id: `project-${Date.now()}`, title: value("title").slice(0, 100), category: value("category"),
      goal: value("goal").slice(0, 240), skills: value("skills").slice(0, 160), rubric: value("rubric"),
      mentor: value("mentor").slice(0, 80),
      feedback: "", status: "Draft · adult review needed",
    };
    state.projects.unshift(project);
    void persistAdvancedFeatureRecord("experiential-studio", `Experiential project: ${project.title}`, {
      kind: "experiential-project",
      ...project,
    });
    return save(state, "Project draft saved and synced live.");
  }
  if (formType === "advanced-project-feedback") {
    const project = state.projects.find((item) => item.id === form.dataset.projectId);
    if (!project || !value("feedback") || !value("reviewer")) return invalid("Enter feedback and the reviewer label.");
    project.feedback = value("feedback").slice(0, 400);
    project.reviewer = value("reviewer").slice(0, 80);
    project.status = "Feedback saved · adult review";
    void persistAdvancedFeatureRecord("experiential-studio", `Project feedback: ${project.title}`, {
      kind: "experiential-project-feedback",
      projectId: project.id,
      feedback: project.feedback,
      reviewer: project.reviewer,
      status: project.status,
    });
    return save(state, "Mentor feedback saved and synced live.");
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
    const run = {
      id: `scenario-${Date.now()}`,
      minutes,
      weeks,
      baseline,
      scenario,
      createdAt: new Date().toISOString(),
    };
    state.digitalTwinRuns.unshift(run);
    void persistAdvancedFeatureRecord("learning-systems", `Schedule scenario: ${minutes} minutes/week for ${weeks} weeks`, {
      kind: "digital-twin-scenario",
      ...run,
    });
    return save(state, "Schedule scenario saved and synced live.");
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
    markPublicPageContentFresh();
    if (feedback) feedback.textContent = "Page content published.";
    showDemoToast("Public page content published.");
    render();
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener("change", (event) => {
  const familyCurriculumSelector = event.target.closest('select[name="curriculumEntryId"]');
  if (familyCurriculumSelector) {
    const form = familyCurriculumSelector.closest("form");
    const entryId = familyCurriculumSelector.value;
    const customFields = form.querySelector(".custom-academic-fields");
    if (customFields) {
      customFields.hidden = entryId !== "custom";
      customFields.disabled = entryId !== "custom";
    }
    for (const group of form.querySelectorAll(".catalog-subject-group")) {
      group.hidden = group.dataset.curriculumEntryId !== entryId;
      for (const checkbox of group.querySelectorAll('input[name="selectedSubjects"]')) checkbox.checked = false;
    }
    return;
  }
  const selector = event.target.closest('select[name="catalogEntry"]');
  const form = selector?.closest("form");
  const option = selector?.selectedOptions?.[0];
  if (!form || !option?.value) return;
  for (const [field, attribute] of [
    ["board", "board"],
    ["curriculum", "curriculum"],
    ["grade", "grade"],
    ["subjects", "subjects"],
    ["books", "books"],
    ["syllabusUrl", "syllabusUrl"],
    ["sourceLabel", "sourceLabel"],
  ]) {
    const input = form.querySelector(`[name="${field}"]`);
    const value = option.dataset[attribute] || "";
    if (input && value) input.value = value;
  }
});

async function handleOperationalOperationsForm(form) {
  const feedback = form.querySelector(".mock-feedback");
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const value = (name) => String(values.get(name) || "").trim();
  const formType = form.dataset.form;
  const id = encodeURIComponent(form.dataset.refundId || form.dataset.userId
    || form.dataset.caseId || form.dataset.planId || "");
  let path;
  let body;
  let method;
  if (formType === "admin-plan-create" || formType === "admin-plan-update") {
    path = formType === "admin-plan-create" ? "/api/admin/plans" : `/api/admin/plans/${id}`;
    method = formType === "admin-plan-create" ? "POST" : "PATCH";
    body = {
      name: value("name"),
      description: value("description"),
      features: value("features").split("\n").map((line) => line.trim()).filter(Boolean),
      amountPaisa: Math.round(Number(value("amount")) * 100),
      saleAmountPaisa: value("saleAmount") ? Math.round(Number(value("saleAmount")) * 100) : null,
      saleEndsAt: value("saleEndsAt") || null,
      sortOrder: Number(value("sortOrder")) || 0,
      isActive: formType === "admin-plan-create" ? true : values.has("isActive"),
    };
  } else if (formType === "operations-refund-decision") {
    path = `/api/refunds/${id}/decision`;
    body = { status: value("status"), financeNote: value("financeNote") };
  } else if (formType === "operations-access-role") {
    path = `/api/access/users/${id}/role`;
    body = { role: value("role"), secondaryRole: value("secondaryRole") || null };
  } else if (formType === "operations-safety-report") {
    path = "/api/safety/cases";
    body = {
      category: value("category"),
      priority: value("priority"),
      peopleInvolved: value("peopleInvolved"),
      details: value("details"),
    };
  } else if (formType === "operations-safety-review") {
    path = `/api/safety/cases/${id}`;
    body = { status: value("status"), reviewerNote: value("reviewerNote") };
  } else if (formType === "applicant-message") {
    path = `/api/admin/users/${id}/message`;
    method = "POST";
    body = { title: value("title"), body: value("body") };
  } else {
    return false;
  }
  if (button) button.disabled = true;
  if (feedback) feedback.textContent = "Saving…";
  try {
    await edupilotApi.request(path, {
      method: method || (formType === "operations-safety-report" ? "POST" : "PATCH"),
      body: JSON.stringify(body),
    });
    if (formType === "applicant-message") {
      applicantsMessageTargetId = null;
      showDemoToast("Message sent.");
    } else {
      showDemoToast("Operational record saved.");
    }
    await renderAdminOperationsPage(window.location.hash.slice(1));
  } catch (error) {
    if (feedback) feedback.textContent = error.message;
    if (button) button.disabled = false;
  }
  return true;
}

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "people-filter") {
    const values = new FormData(form);
    setPeopleFilters(form.dataset.route, {
      q: String(values.get("q") || "").trim(),
      status: String(values.get("status") || "all"),
      source: String(values.get("source") || "all"),
      sort: String(values.get("sort") || "newest"),
      page: 1,
    });
    applicantsMessageTargetId = null;
    await renderAdminOperationsPage(form.dataset.route);
    return;
  }
  if (await handleHomeSchoolAdminForm(form)) return;
  const submitter = event.submitter;
  if (await handleOperationalOperationsForm(form)) return;
  if (["public-contact", "public-content-editor"].includes(form.dataset.form)) {
    await handlePublicSiteForm(form);
    return;
  }
  if (form.dataset.form === "leaderboard-consent") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving guardian consent…";
    try {
      await edupilotApi.request(
        `/api/family/leaderboard-consent/${encodeURIComponent(form.dataset.learnerId)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            optIn: values.has("optIn"),
            displayName: String(values.get("displayName") || "").trim(),
          }),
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
  if (form.dataset.form === "family-reward-redemption-review") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = submitter;
    const decision = button?.value;
    if (!["approved", "rejected"].includes(decision)) return;
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = decision === "approved" ? "Approving request and deducting coins…" : "Declining request and releasing reserved coins…";
    try {
      await edupilotApi.request(
        `/api/family/student-reward-redemptions/${encodeURIComponent(form.dataset.redemptionId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision, note: String(values.get("note") || "").trim() }),
        },
      );
      familyPlannerState.loadedAt = 0;
      await loadFamilyPlannerPage("parent-monitoring", true);
      showDemoToast(decision === "approved" ? "In-app reward approved." : "Reward request declined; reserved coins released.");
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
    const intent = submitter?.value === "draft" ? "draft" : "submit";
    const title = familyRecordTitleFromForm(form.dataset.route, values);
    if (!title) {
      if (feedback) feedback.textContent = "Enter a title for this family record.";
      return;
    }
    const body = JSON.stringify({
      kind: form.dataset.kind,
      learnerId: String(values.get("learnerId") || ""),
      assignedTo: String(values.get("assignedTo") || ""),
      title,
      details: familyRecordDetailsFromForm(form.dataset.route, values),
      status: intent,
      intent,
    });
    let url = "/api/home-school/family-records";
    if (form.dataset.form === "family-record-update") {
      url += `/${encodeURIComponent(form.dataset.recordId)}`;
    }
    let files;
    try {
      files = form.dataset.form === "family-record-submit" ? checkAttachmentChoice(form, familyRecordAttachmentLimitMb) : [];
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      return;
    }
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = intent === "draft" ? "Saving draft…" : "Submitting for review…";
    try {
      const result = await edupilotApi.request(url, { method: form.dataset.form === "family-record-update" ? "PATCH" : "POST", body });
      const done = intent === "draft" ? "Draft saved." : "Record submitted for review.";
      const failures = files.length && result?.record?.id
        ? await uploadAttachments(`/api/home-school/family-records/${encodeURIComponent(result.record.id)}/files`, files)
        : [];
      showDemoToast(failures.length ? `${attachmentFailureMessage(done, failures)} You can add them again on the record.` : done);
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
  if (form.dataset.form === "family-record-files") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    try {
      const files = checkAttachmentChoice(form, familyRecordAttachmentLimitMb, Number(form.dataset.fileCount || 0));
      if (!files.length) throw new Error("Choose at least one file.");
      if (button) button.disabled = true;
      if (feedback) feedback.textContent = "Uploading…";
      const failures = await uploadAttachments(`/api/home-school/family-records/${encodeURIComponent(form.dataset.recordId)}/files`, files);
      const added = files.length - failures.length;
      const done = added ? `${added} file${added === 1 ? "" : "s"} added.` : "No files were added.";
      showDemoToast(failures.length ? attachmentFailureMessage(done, failures) : done);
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
  if (form.dataset.form === "invoice-refund-request") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const values = new FormData(form);
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Submitting refund request…";
    try {
      const result = await edupilotApi.request("/api/refunds", {
        method: "POST",
        body: JSON.stringify({
          invoiceId: Number(form.dataset.invoiceId),
          reason: String(values.get("reason") || "").trim(),
        }),
      });
      if (feedback) feedback.textContent = `Request ${result.refund.request_ref} submitted for Finance review. No funds have been transferred.`;
      parentBillingState.loadedAt = 0;
      await loadParentBillingData(window.location.hash.slice(1), true);
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (["schoolwork-create", "schoolwork-submit", "schoolwork-files", "schoolwork-review"].includes(form.dataset.form)) {
    await handleSchoolworkForm(form);
    return;
  }
  if (form.dataset.form === "educator-guardian-message") {
    await handleEducatorGuardianMessage(form);
    return;
  }
  if (form.dataset.form === "academy-ops") {
    await handleAcademyOperationsForm(form);
    return;
  }
  if (form.dataset.form === "educator-connection-request") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending connection request…";
    try {
      await edupilotApi.request("/api/educator-connections", {
        method: "POST",
        body: JSON.stringify({
          teacherId: Number(values.get("teacherId")),
          learnerId: Number(values.get("learnerId")),
          message: String(values.get("message") || "").trim(),
        }),
      });
      await refreshLiveClasses();
      showDemoToast("Connection request sent to the educator.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-connection-message") {
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const message = String(new FormData(form).get("message") || "").trim();
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending message…";
    try {
      await edupilotApi.request(`/api/educator-connections/${encodeURIComponent(form.dataset.connectionId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      await refreshLiveClasses();
      render();
      showDemoToast("Message sent to the connected family and educator.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-demo-class-request") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending introductory class request…";
    try {
      const localTime = String(values.get("preferredAt") || "");
      const preferredAt = new Date(localTime);
      if (Number.isNaN(preferredAt.getTime())) throw new Error("Choose a valid preferred date and time.");
      await edupilotApi.request(`/api/educator-connections/${encodeURIComponent(form.dataset.connectionId)}/demo-classes`, {
        method: "POST",
        body: JSON.stringify({
          subject: String(values.get("subject") || "").trim(),
          preferredAt: preferredAt.toISOString(),
          note: String(values.get("note") || "").trim(),
        }),
      });
      await refreshLiveClasses();
      render();
      showDemoToast("Introductory class request sent. No charge is created.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-demo-class-response") {
    const values = new FormData(form);
    const decision = submitter?.value;
    const feedback = form.querySelector(".mock-feedback");
    if (!["accepted", "declined"].includes(decision)) return;
    const scheduledAt = decision === "accepted" ? new Date(String(values.get("scheduledAt") || "")) : null;
    if (decision === "accepted" && (!scheduledAt || Number.isNaN(scheduledAt.getTime()))) {
      if (feedback) feedback.textContent = "Choose a valid class date and time.";
      return;
    }
    if (submitter) submitter.disabled = true;
    if (feedback) feedback.textContent = decision === "accepted" ? "Scheduling introductory class…" : "Declining request…";
    try {
      await edupilotApi.request(`/api/educator-demo-classes/${encodeURIComponent(form.dataset.requestId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: decision,
          scheduledAt: scheduledAt?.toISOString(),
          durationMinutes: Number(values.get("durationMinutes") || 30),
          teacherNote: String(values.get("teacherNote") || "").trim(),
        }),
      });
      await refreshLiveClasses();
      render();
      showDemoToast(decision === "accepted" ? "Introductory class scheduled without a charge." : "Introductory class request declined.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (submitter) submitter.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "educator-batch-save") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const batchId = form.dataset.batchId;
    const learnerIds = values.getAll("learnerIds").map(Number);
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving batch…";
    try {
      await edupilotApi.request(batchId
        ? `/api/educator-batches/${encodeURIComponent(batchId)}`
        : "/api/educator-batches", {
        method: batchId ? "PUT" : "POST",
        body: JSON.stringify({ name: String(values.get("name") || "").trim(), learnerIds }),
      });
      await refreshLiveClasses();
      showDemoToast(batchId ? "Batch updated." : "Batch created.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "live-class-create") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const scheduledDate = new Date(String(values.get("scheduledAt") || ""));
    const studentIds = values.getAll("studentIds").map(Number);
    if (Number.isNaN(scheduledDate.getTime())) {
      if (feedback) feedback.textContent = "Choose a valid class date and time.";
      return;
    }
    if (studentIds.length > 99) {
      if (feedback) feedback.textContent = "A live class supports up to 99 learners plus the teacher (100 participants total).";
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
          description: String(values.get("description") || "").trim(),
          agenda: String(values.get("agenda") || "").trim(),
          scheduledAt: scheduledDate.toISOString(),
          durationMinutes: Number(values.get("durationMinutes")),
          batchId: String(values.get("batchId") || "") || null,
          studentIds,
          recurrence: {
            frequency: String(values.get("recurrenceFrequency") || "none"),
            count: Number(values.get("recurrenceCount") || 1),
          },
          attachments: String(values.get("attachmentTitle") || "").trim()
            && String(values.get("attachmentUrl") || "").trim()
            ? [{ title: String(values.get("attachmentTitle")).trim(), url: String(values.get("attachmentUrl")).trim() }]
            : [],
        }),
      });
      setActiveLiveClass(result.classes[0].id);
      await refreshLiveClasses();
      form.reset();
      showDemoToast(result.classes.length > 1
        ? `${result.classes.length} recurring classes scheduled. Invited families were notified.`
        : "Class scheduled. Invited learners and linked parents were notified.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "live-class-edit") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const scheduledDate = new Date(String(values.get("scheduledAt") || ""));
    if (Number.isNaN(scheduledDate.getTime())) {
      if (feedback) feedback.textContent = "Choose a valid class date and time.";
      return;
    }
    if (button) button.disabled = true;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(form.dataset.classId)}`, {
        method: "PUT",
        body: JSON.stringify({
          title: String(values.get("title") || "").trim(),
          subject: String(values.get("subject") || "").trim(),
          description: String(values.get("description") || "").trim(),
          agenda: String(values.get("agenda") || "").trim(),
          scheduledAt: scheduledDate.toISOString(),
          durationMinutes: Number(values.get("durationMinutes")),
          studentIds: values.getAll("studentIds").map(Number),
          attachments: String(values.get("attachmentTitle") || "").trim()
            && String(values.get("attachmentUrl") || "").trim()
            ? [{ title: String(values.get("attachmentTitle")).trim(), url: String(values.get("attachmentUrl")).trim() }]
            : [],
        }),
      });
      await refreshLiveClasses();
      await refreshLiveClassDetail(form.dataset.classId);
      render();
      showDemoToast("Class updated and affected learners and guardians notified.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "live-class-chat") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(form.dataset.classId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ message: String(values.get("message") || "").trim() }),
      });
      form.reset();
      if (feedback) feedback.textContent = "";
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    } finally {
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "live-whiteboard-permissions") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(form.dataset.classId)}/whiteboard-permissions`, {
        method: "PUT",
        body: JSON.stringify({ userIds: values.getAll("userIds").map(Number) }),
      });
      await refreshLiveClassDetail(form.dataset.classId);
      render();
      showDemoToast("Whiteboard editor permissions saved.");
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "live-class-followup") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    const dueValue = String(values.get("dueAt") || "");
    const dueAt = dueValue ? new Date(dueValue) : null;
    if (dueValue && Number.isNaN(dueAt.getTime())) {
      if (feedback) feedback.textContent = "Choose a valid due date.";
      if (button) button.disabled = false;
      return;
    }
    try {
      await edupilotApi.request(`/api/live/classes/${encodeURIComponent(form.dataset.classId)}/followups`, {
        method: "POST",
        body: JSON.stringify({
          title: String(values.get("title") || "").trim(),
          description: String(values.get("description") || "").trim(),
          resourceUrl: String(values.get("resourceUrl") || "").trim(),
          dueAt: dueAt?.toISOString() || null,
        }),
      });
      await refreshLiveClassDetail(form.dataset.classId);
      render();
      showDemoToast("Follow-up shared with class participants and linked guardians.");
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
  if (form.dataset.form === "super-admin-bootstrap-verify") {
    const values = new FormData(form);
    const feedback = form.querySelector(".form-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying email and creating the global Super Admin account…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/super-admin-bootstrap/${encodeURIComponent(form.dataset.applicationId)}/verify`,
        { method: "POST", body: JSON.stringify({ emailCode: String(values.get("emailCode") || "").trim() }) },
      );
      await refreshAccountProfile(result.user);
      await hydratePersistentState();
      sessionStorage.setItem("edupilotRole", "system");
      sessionStorage.setItem("edupilotWorkspace", "System operations");
      lastWorkspaceArea = "System operations";
      window.location.hash = "audit-integrations";
      render();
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
    if (feedback) feedback.textContent = "Saving your profile…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/family-applications/${encodeURIComponent(form.dataset.applicationId)}/profile`,
        {
          method: "POST",
          body: JSON.stringify({
            displayName: String(values.get("displayName") || "").trim(),
            city: String(values.get("city") || "").trim(),
            timezone: String(values.get("timezone") || "").trim(),
            preferredLanguage: String(values.get("preferredLanguage") || ""),
            gradeLevel: String(values.get("gradeLevel") || "").trim(),
            profileConfirmed: values.has("profileConfirmed"),
          }),
        },
      );
      const user = currentApiUser();
      edupilotApi.setSession({
        ...user,
        account_approval_status: result.status,
        family_application_status: result.status,
      });
      showDemoToast(result.message);
      window.location.hash = user.role === "student" ? "dashboard" : "plan-subscription";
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
      const user = currentApiUser();
      edupilotApi.setSession({
        ...user,
        account_approval_status: result.status,
        family_application_status: result.status,
      });
      showDemoToast(result.message);
      window.location.hash = user.role === "student" ? "dashboard" : "plan-subscription";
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
    if (feedback) feedback.textContent = "Saving your profile…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/educator-applications/${encodeURIComponent(form.dataset.applicationId)}/profile`,
        { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form).entries())) },
      );
      const user = currentApiUser();
      edupilotApi.setSession({
        ...user,
        educator_approval_status: result.status,
        educator_application_status: result.status,
      });
      sessionStorage.setItem("edupilotRole", user.role);
      showDemoToast(result.message);
      window.location.hash = "tutor-dashboard";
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
      sessionStorage.setItem("edupilotRole", user.role);
      showDemoToast(result.message);
      window.location.hash = "tutor-dashboard";
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "admin-create-student") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Creating student account…";
    try {
      const payload = {
        name: String(values.get("name") || "").trim(),
        email: String(values.get("email") || "").trim(),
        password: String(values.get("password") || ""),
        authorizationConfirmed: values.has("authorizationConfirmed"),
      };
      if (values.has("tenantId")) payload.tenantId = Number(values.get("tenantId"));
      const result = await edupilotApi.request("/api/admin/students", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (feedback) feedback.innerHTML = `${escapeHtml(result.message)} Application reference: <strong>${escapeHtml(result.applicationId)}</strong>. Share this reference with the learner. <a href="#student-verify">Open student verification</a>.`;
      form.reset();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "student-email-verify") {
    const values = new FormData(form);
    const applicationId = String(values.get("applicationId") || "").trim();
    const feedback = form.querySelector(".form-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Verifying student email…";
    try {
      const result = await edupilotApi.request(
        `/api/auth/account-applications/${encodeURIComponent(applicationId)}/verify`,
        { method: "POST", body: JSON.stringify({ emailCode: String(values.get("emailCode") || "").trim() }) },
      );
      if (feedback) feedback.textContent = `${result.message} Continue to student sign in.`;
      form.reset();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "admin-review") {
    const values = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving decision…";
    try {
      const reviewBody = {
        status: String(values.get("status") || ""),
        reviewNote: String(values.get("reviewNote") || "").trim(),
      };
      reviewBody.tenantId = String(values.get("tenantId") || "");
      await edupilotApi.request(`/api/admin-applications/${encodeURIComponent(form.dataset.applicationId)}`, {
        method: "PATCH",
        body: JSON.stringify(reviewBody),
      });
      await renderAdminApplicationsPage();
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
    const catalog = (adminGamificationPolicy?.catalog ?? []).map((item) => {
      const cost = Number(formData.get(`catalog-${item.id}-cost`));
      return { id: item.id, cost, active: formData.has(`catalog-${item.id}-active`) };
    });
    if (catalog.length !== 2 || catalog.some((item) => !Number.isInteger(item.cost) || item.cost < 1 || item.cost > 5000)) {
      if (feedback) feedback.textContent = "Enter a whole-number catalog cost between 1 and 5,000 coins.";
      return;
    }
    const policy = {
      rules: nextRules,
      parentApprovalRequired: true,
      redemptionApprovalRequired: formData.has("redemptionApprovalRequired"),
      certificatePreviews: formData.has("certificatePreviews"),
      catalog,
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
      ? "Tenant reward rules, approvals, and catalog saved."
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
    void persistAdvancedFeatureRecord("adaptive-profile", "Learner preferences updated", {
      kind: "learning-preferences",
      focusSubject: subject,
      pace,
      interest,
      weeklyMinutes,
    });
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
      if (feedback) feedback.textContent = `Saved for this session, but the record couldn't be stored: ${error.message}`;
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
      || !["Online", "Text-first", "Project-based"].includes(learningMode)) {
      if (feedback) feedback.textContent = "Choose one of the listed language and learning mode options.";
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
    } else if (kind === "flashcard") {
      data = { front: String(values.get("front") || "").trim(), back: String(values.get("back") || "").trim() };
      summary = "Flashcard updated in your account deck";
    } else if (kind === "discussion-post") {
      data = { topic: String(values.get("topic") || ""), message: String(values.get("message") || "").trim() };
      summary = "Tenant discussion post updated";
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
    void persistAdvancedFeatureRecord("ai-assistant-lab", `Scripted assistant preview: ${subject}`, {
      kind: "assistant-preview",
      subject,
      helpStyle,
      question,
      source,
      response: state.aiAssistantPreviews[0].response,
      createdAt: state.aiAssistantPreviews[0].createdAt,
    });
    render();
    showDemoToast("Scripted preview saved locally; no AI request was made.");
    return;
  }
  // Super Admin "Homeschool administration" screen: admin settings and role labels.
  if (form.dataset.form === "home-ops") {
    const formData = new FormData(form);
    const values = homeOperationsFormValues(form);
    const value = (key) => String(formData.get(key) ?? "").trim();
    const state = readHomeOperationsState();
    const flow = form.dataset.homeFlow;
    const feedback = form.querySelector(".mock-feedback");
    const save = (action, summary, message) => {
      homeOperationsAudit(state, action, summary, values);
      writeHomeOperationsState(state);
      if (feedback) feedback.textContent = message;
      render();
      showDemoToast(message);
    };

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
    if (feedback) feedback.textContent = "This demo workflow is not available.";
    return;
  }
  if (form.dataset.form === "home-workflow") {
    const state = readHomeschoolState();
    const formData = new FormData(form);
    const feedback = form.querySelector(".mock-feedback");
    // The other Home School demo flows were replaced by Teach (client/pages/teach*.js).
    if (form.dataset.homeFlow === "exam-pathway") {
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
  if (form.dataset.form === "mock-screen") {
    const route = window.location.hash.slice(1);
    const feedback = form.querySelector(".mock-feedback");
    const button = form.querySelector('button[type="submit"]');
    const values = {};
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Saving…";
    try {
      for (const [key, value] of new FormData(form).entries()) {
        if (String(value).trim()) {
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
      if (feedback) feedback.textContent = "Record saved. You and your organization's staff can see it.";
      showDemoToast("Operations record saved.");
      render();
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.dataset.form === "super-admin-bootstrap") {
    const button = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".form-feedback");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Sending the email verification code…";
    try {
      const application = await edupilotApi.request("/api/auth/super-admin-bootstrap", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(form).entries())),
      });
      renderSuperAdminBootstrapVerificationStep(form, application);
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
    if (feedback) feedback.textContent = "Submitting your admin application…";
    try {
      const application = await edupilotApi.request("/api/auth/admin-applications", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(form).entries())),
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
    const feedback = form.querySelector(".form-feedback");
    const password = String(values.get("password") || "");
    if (password !== String(values.get("confirmPassword") || "")) {
      if (feedback) feedback.textContent = "The passwords do not match.";
      form.elements.confirmPassword?.focus();
      return;
    }
    // Sign-up asks only for name, email and password; the form states the
    // Terms agreement, so it is sent as accepted.
    const account = {
      name: String(values.get("name") || "").trim(),
      email: String(values.get("email") || "").trim(),
      password,
      role,
      termsAccepted: true,
      joinSource: String(values.get("joinSource") || ""),
      joinDetail: String(values.get("joinDetail") || "").trim().slice(0, 80),
    };
    try {
      if (["teacher", "tutor"].includes(role)) {
        const application = await edupilotApi.request("/api/auth/educator-applications", {
          method: "POST",
          body: JSON.stringify({ ...account, dualEducator: values.has("dualEducator") }),
        });
        form.dataset.educatorRole = role;
        renderEducatorVerificationStep(form, application.applicationId, application);
        return;
      }
      if (role === "parent") {
        const application = await edupilotApi.request("/api/auth/account-applications", {
          method: "POST",
          body: JSON.stringify(account),
        });
        renderFamilyAccountEmailVerificationStep(form, application);
        return;
      }
      if (feedback) feedback.textContent = "Choose whether you are a parent, teacher or tutor.";
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
    }
    return;
  }
  if (form.dataset.form === "login") {
    const portal = form.dataset.role;
    const loginData = new FormData(form);
    const accountValue = String(loginData.get("account") ?? "").trim().toLowerCase();
    const passwordValue = String(loginData.get("password") ?? "");
    const otpChannel = String(loginData.get("otpChannel") ?? "email");
    const challengeId = form.dataset.challengeId || "";
    const loginOtpCode = String(loginData.get("loginOtpCode") ?? "").trim();
    const feedback = form.querySelector(".form-feedback");
    // The code step replaces the checkbox, so the first step's choice is kept on the form.
    if (!challengeId) form.dataset.remember = String(loginData.has("remember"));
    try {
      const data = await edupilotApi.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          account: accountValue,
          email: accountValue,
          password: passwordValue,
          otpChannel,
          challengeId,
          loginOtpCode,
          requestedRole: portal,
          remember: form.dataset.remember === "true",
        }),
      });
      if (data.otpRequired) {
        form.dataset.challengeId = data.challengeId;
        form.innerHTML = `<h2 class="ep-section-label">${icon("mail")}<span>Enter Sign-in Code</span></h2>
          <p class="ep-caption">We sent a 6-digit code by ${escapeHtml(data.channel === "phone" ? "text message" : "email")} to <strong>${escapeHtml(data.maskedDestination)}</strong>. It expires in 10 minutes.</p>
          <label><span>Sign-in code</span><input type="text" name="loginOtpCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6-digit code" required></label>
          <p class="form-feedback auth-feedback" role="status" aria-live="polite"></p>
          <button class="ep-button ep-button-primary ep-button-full" type="submit">Verify and sign in ${icon("arrow")}</button>
          <button class="ep-button ep-button-secondary ep-button-full" type="button" data-action="resend-login-otp">Resend code</button>`;
        form.querySelector('input[name="loginOtpCode"]')?.focus();
        return;
      }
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
        finance: ["Finance operations", "invoices"],
        system: ["System operations", "audit-integrations"],
      };
      const [workspace, roleHome] = roleRoute[data.user.role] || roleRoute.student;
      // A new teacher or tutor (email verified, no profile saved yet) starts at
      // Complete your profile, with the option to import it from their CV.
      const route = await shouldOfferCvImport(data.user) ? "teacher-profile-setup" : roleHome;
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
    document.querySelectorAll(".screen-index-card, .spec-record, .ep-record, .subject-row, .assessment-row").forEach((item) => {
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
});

document.addEventListener("change", async (event) => {
  const target = event.target;
  if (!["live-camera-device", "live-microphone-device", "live-speaker-device"].includes(target.id)) return;
  try {
    if (target.id === "live-speaker-device" && liveKitRoom && target.value
        && typeof liveKitRoom.switchActiveDevice === "function") {
      await liveKitRoom.switchActiveDevice("audiooutput", target.value);
    } else if (target.id === "live-camera-device" && liveKitRoom) {
      await liveKitRoom.switchActiveDevice("videoinput", target.value);
    } else if (target.id === "live-microphone-device" && liveKitRoom) {
      await liveKitRoom.switchActiveDevice("audioinput", target.value);
    } else if (document.querySelector("#live-device-preview") && liveDevicePreviewStream) {
      await startLiveDevicePreview();
    }
  } catch (error) {
    console.error("Unable to switch classroom device.", error);
    showDemoToast(`Device could not be changed: ${error.message}`);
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
  const liveClass = liveClassDetailCache?.class;
  const userId = Number(currentApiUserId());
  if (kind === "whiteboard" && (liveClass?.whiteboard_locked
      || (Array.isArray(liveClass?.whiteboard_editors) && liveClass.whiteboard_editors.length
        && !liveClass.whiteboard_editors.includes(userId)
        && Number(liveClass.teacher_id) !== userId))) {
    showDemoToast("The teacher has restricted whiteboard editing.");
    return;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  const bounds = canvas.getBoundingClientRect();
  const point = [
    Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
    Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)),
  ];
  const tool = kind === "whiteboard" ? document.querySelector("[data-live-whiteboard-tool]")?.value || "pen" : "pen";
  if (tool === "text") {
    const text = window.prompt("Enter text for the whiteboard:");
    if (!text || text.trim().length > 200) {
      if (text && text.trim().length > 200) showDemoToast("Whiteboard text is limited to 200 characters.");
      return;
    }
    const textStroke = {
      color: document.querySelector(`[data-live-color="${kind}"]`)?.value || "#1f5f9f",
      width: document.querySelector(`[data-live-whiteboard-width]`)?.value || 4,
      tool: "text",
      text: text.trim(),
      page: liveWhiteboardPage,
      points: [point],
    };
    const current = liveClassResources[kind];
    const strokes = Array.isArray(current?.strokes) ? current.strokes.slice(-999) : [];
    strokes.push(textStroke);
    liveClassResources[kind] = { strokes };
    drawSavedLiveStrokes(kind);
    if (realtimeSocket?.readyState === WebSocket.OPEN) {
      realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: joinedLiveClassId, kind, payload: { stroke: textStroke } }));
    }
    return;
  }
  activeLiveStroke = {
    canvas,
    kind,
    pointerId: event.pointerId,
    stroke: {
      color: document.querySelector(`[data-live-color="${kind}"]`)?.value || "#1f5f9f",
      width: document.querySelector(`[data-live-whiteboard-width]`)?.value || 4,
      tool,
      page: kind === "whiteboard" ? liveWhiteboardPage : 1,
      points: [point],
    },
  };
  canvas.setPointerCapture(event.pointerId);
  if (activeLiveStroke.stroke.tool === "pen" || activeLiveStroke.stroke.tool === "eraser") {
    context.fillStyle = activeLiveStroke.stroke.tool === "eraser" ? "#fff" : activeLiveStroke.stroke.color;
    context.beginPath();
    context.arc(point[0], point[1], Number(activeLiveStroke.stroke.width) / 2, 0, Math.PI * 2);
    context.fill();
  }
});

document.addEventListener("pointermove", (event) => {
  if (!activeLiveStroke || activeLiveStroke.pointerId !== event.pointerId) return;
  const { canvas, stroke } = activeLiveStroke;
  const bounds = canvas.getBoundingClientRect();
  const point = [
    Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
    Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)),
  ];
  if (stroke.points.length < 400) stroke.points.push(point);
  const context = canvas.getContext("2d");
  if (context && (stroke.tool === "pen" || stroke.tool === "eraser")) {
    const previous = stroke.points[stroke.points.length - 2];
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(previous[0], previous[1]);
    context.lineTo(point[0], point[1]);
    context.stroke();
    context.globalCompositeOperation = "source-over";
  }
});

document.addEventListener("pointerup", (event) => {
  if (!activeLiveStroke || activeLiveStroke.pointerId !== event.pointerId) return;
  const { kind, stroke } = activeLiveStroke;
  activeLiveStroke = null;
  if (stroke.tool === "rectangle" && stroke.points.length < 2) return;
  const current = liveClassResources[kind];
  const strokes = Array.isArray(current?.strokes) ? current.strokes.slice(-999) : [];
  strokes.push(stroke);
  const content = { strokes };
  liveClassResources[kind] = content;
  if (kind === "whiteboard") {
    drawSavedLiveStrokes(kind);
    if (realtimeSocket?.readyState === WebSocket.OPEN) {
      realtimeSocket.send(JSON.stringify({ type: "live-class-operation", classId: joinedLiveClassId, kind, payload: { stroke } }));
    }
    return;
  }
  scheduleLiveResourceSave(kind, "private", content);
});

window.addEventListener("hashchange", () => {
  const route = window.location.hash.slice(1);
  applicantsProfileId = null;
  applicantsMessageTargetId = null;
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
  if (publicPageLinks.some(([, target]) => target === (route || "splash"))) window.scrollTo(0, 0);
});
window.addEventListener("resize", () => {
  const menuButton = document.querySelector('[data-action="toggle-sidebar"]');
  if (!menuButton) return;
  const expanded = window.matchMedia("(max-width: 760px)").matches
    ? document.body.classList.contains("menu-open")
    : !document.body.classList.contains("sidebar-collapsed");
  menuButton.setAttribute("aria-expanded", String(expanded));
});
window.appShared = {
  cardHeader, panelHeader, renderSchoolworkReport, renderShell, renderLoadingPanel, renderHomeOperationsRecord, demoStatusClass,
  readAdvancedFeatureState, writeAdvancedFeatureState, persistAdvancedFeatureRecord,
  hydrateAdvancedFeatureRecords, isServerStudentRewardsEnabled, applyStudentRewardSnapshot,
  refreshStudentRewardState, writePersistentSessionState, readAcademyDemoActions,
  readAcademyWorkflowEvents, writeAcademyWorkflowEvent, saveAcademyDemoAction,
  readLiveLearningState, renderLoadingState, downloadDemoCsv, downloadDemoJson,
  showDemoToast, renderLiveLearningPage, formatSchoolworkDate, renderSchoolworkItem,
  familyRecordFileField, attachmentMaxFiles,
  specScreenByRoute, learningDemoDefaults, readHomeOperationsState,
  getStudentRewardSnapshot: () => studentRewardSnapshot,
  setStudentRewardSnapshot: (snapshot) => { studentRewardSnapshot = snapshot; },
  refreshLiveClasses,
  workspaceHomeRoute: () => workspaceHomeRoutes[workspaceForRole(currentApiUser()?.role)] ?? "dashboard",
  getPublicSiteAdminState: () => publicSiteAdminState,
};
window.render = render;
void initializeApp();
