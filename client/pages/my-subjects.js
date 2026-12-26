// Child: My subjects (route #my-subjects). The subjects in the learner's
// class, with their textbooks from the curriculum library.
// Server: GET /api/curriculum/my-subjects, and GET /api/teach/my-exam-pathways for the
// "Exams I'm preparing for" list the parent keeps. A subject with a published Academy course
// links to it (Phase 5). Styles: ms-* in client/styles/curriculum.css.
import { icon, escapeHtml, classText } from "../utils.js";
import { currentApiUser } from "../session.js";
import { epBadge, epEmptyState, epLoadingState, epPage, epStat } from "../components/ui-kit.js";
import { myExamPathwaysPanel } from "./exam-pathways.js";

export const mySubjectsRoutes = new Set(["my-subjects"]);

const subjectIcons = [
  [/math|statistic/i, "chart"], [/english|urdu|sindhi|arabic|language/i, "message"],
  [/science|physics|chemistry|biology/i, "sparkles"], [/computer/i, "grid"],
  [/islam|religio|quran|ethics/i, "book-open"], [/social|history|geograph|pakistan|civics/i, "globe"],
];
const tones = ["blue", "teal", "purple", "orange", "green", "pink"];

function shell(content) {
  return window.appShared.renderShell(content, "My subjects", "YOUR CLASS · SUBJECTS · BOOKS");
}

function subjectCard(subject, index) {
  const tone = tones[index % tones.length];
  const iconName = subjectIcons.find(([pattern]) => pattern.test(subject.name))?.[1] || "book";
  const books = subject.books.map((book) => `<li class="ms-book">
      <span class="ms-book-copy"><strong>${escapeHtml(book.title)}</strong><small>${escapeHtml([book.medium && `${book.medium} medium`, book.chapters ? `${book.chapters} chapter${book.chapters === 1 ? "" : "s"}` : "Chapters coming soon"].filter(Boolean).join(" · "))}</small></span>
      ${book.officialUrl ? `<a class="ep-button ep-button-secondary ms-open" href="${escapeHtml(book.officialUrl)}" target="_blank" rel="noopener noreferrer">${icon("external")}Open book</a>` : ""}
    </li>`).join("");
  return `<article class="ep-card ms-subject ep-tone-${tone}">
    <header class="ms-subject-head"><span class="ms-subject-icon">${icon(iconName)}</span><h3>${escapeHtml(subject.name)}</h3>
      ${subject.inLibrary ? "" : epBadge("Not in the library yet", "slate")}</header>
    ${subject.inLibrary && subject.id ? `<button class="ep-button ep-button-primary ms-chapters" type="button" data-ms-subject="${subject.id}">${icon("book-open")}Chapters, notes and practice</button>` : ""}
    ${books ? `<ul class="ms-books">${books}</ul>` : `<p class="ms-empty">${subject.inLibrary ? "No textbook is listed for this subject yet." : "EduPilot will add this subject's books after review."}</p>`}
    ${subject.course ? `<div class="ms-course">${icon("graduation-cap")}<span class="ms-course-copy"><strong>${subject.course.enrolled ? "Your course" : "A course is available"}</strong><small>${escapeHtml(subject.course.title)}</small></span>
      <button class="ep-button ep-button-secondary cl-small" type="button" data-ms-course="${escapeHtml(subject.course.id)}">${subject.course.enrolled ? "Continue" : "Open course"} ${icon("arrow")}</button></div>` : ""}
  </article>`;
}

function renderPage(data, exams = []) {
  const academic = data.academic;
  if (!academic || !data.subjects.length) {
    return epPage(myExamPathwaysPanel(exams) + epEmptyState({
      title: "No subjects yet",
      text: "Your class and subjects appear here once they are chosen. Your parent sets them in Child access, or you can add them in My profile.",
      action: '<a class="ep-button ep-button-primary" href="#my-profile">Open My profile</a>',
    }));
  }
  const totalBooks = data.subjects.reduce((sum, subject) => sum + subject.books.length, 0);
  const totalChapters = data.subjects.reduce((sum, subject) => sum + subject.books.reduce((count, book) => count + book.chapters, 0), 0);
  return epPage(`<section class="ep-card ms-hero">
      <span class="ms-hero-icon">${icon("graduation-cap")}</span>
      <div class="ms-hero-copy"><span class="ms-kicker">${escapeHtml(academic.boardShortName || academic.board)} board</span>
        <h2>${escapeHtml(classText(academic.grade))}${academic.group ? ` · ${escapeHtml(academic.group)}` : ""}</h2>
        <p>${escapeHtml([academic.board, academic.medium && `${academic.medium} medium`, academic.academicYear].filter(Boolean).join(" · "))}</p></div>
      ${academic.officialUrl ? `<a class="ep-button ep-button-secondary" href="${escapeHtml(academic.officialUrl)}" target="_blank" rel="noopener noreferrer">${icon("external")}Board website</a>` : ""}
    </section>
    <div class="ep-grid ep-stats">
      ${epStat({ value: String(data.subjects.length), label: data.subjects.length === 1 ? "Subject" : "Subjects", iconName: "book-open", tone: "blue" })}
      ${epStat({ value: String(totalBooks), label: totalBooks === 1 ? "Textbook" : "Textbooks", iconName: "book", tone: "teal" })}
      ${epStat({ value: String(totalChapters), label: totalChapters === 1 ? "Chapter listed" : "Chapters listed", iconName: "clipboard-check", tone: "purple" })}
    </div>
    ${myExamPathwaysPanel(exams)}
    <div class="ms-grid">${data.subjects.map(subjectCard).join("")}</div>
    <p class="ep-caption">Books open on the board's own website. Each subject's chapters have EduPilot's own notes and Practice quizzes once they are ready.</p>`);
}

document.addEventListener("click", (event) => {
  const course = event.target.closest?.("[data-ms-course]");
  if (course && window.location.hash.slice(1) === "my-subjects") {
    sessionStorage.setItem("edupilotLearningCourseId", course.dataset.msCourse);
    window.location.hash = "course-detail";
    return;
  }
  const button = event.target.closest?.("[data-ms-subject]");
  if (!button || window.location.hash.slice(1) !== "my-subjects") return;
  sessionStorage.setItem("edupilotLearnSubject", button.dataset.msSubject);
  window.location.hash = "learn-subject";
});

export async function renderMySubjectsPage() {
  const app = document.querySelector("#app");
  const user = currentApiUser();
  if (user?.role !== "student") {
    app.innerHTML = shell(epPage('<section class="ep-card ep-message"><h2>Students only</h2><p>Sign in with a student account to see My subjects.</p></section>'));
    return;
  }
  app.innerHTML = shell(epLoadingState("Loading your subjects…"));
  try {
    const [data, exams] = await Promise.all([
      window.edupilotApi.request("/api/curriculum/my-subjects"),
      // The exam list is extra: the page still shows if it can't load.
      window.edupilotApi.request("/api/teach/my-exam-pathways").then((result) => result.pathways).catch(() => []),
    ]);
    if (window.location.hash.slice(1) !== "my-subjects") return;
    app.innerHTML = shell(renderPage(data, exams));
  } catch (error) {
    if (window.location.hash.slice(1) !== "my-subjects") return;
    app.innerHTML = shell(epPage(`<section class="ep-card ep-message"><h2>Subjects unavailable</h2><p>${escapeHtml(error.message)}</p></section>`));
  }
}
