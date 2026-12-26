// Academy courses (portal audit Phase 5): building a draft course from the
// curriculum library, and matching published courses to a learner's class
// and subjects. Routes: academy-course-routes.js.
const { gradeLabel, normalizeGradeCode, subjectKey } = require("./curriculum-library");

const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// "Sindh" "class-5" "General Science" → "SINDH-C5-GENERAL-SCI-4F2A" (unique enough; the
// route retries on a clash).
function courseCodeFor({ boardSlug, gradeCode, subjectName }, suffix) {
  const part = (value, max) => String(value || "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, max);
  const grade = String(gradeCode || "").replace(/^class-/, "C").replace(/^kg$/, "KG");
  return [part(boardSlug, 12), part(grade, 6), part(subjectName, 16), part(suffix, 6)].filter(Boolean).join("-").slice(0, 64);
}

/*
 * One draft lesson per approved chapter. subject: {id,name}, board: {slug,name},
 * gradeCode, book: {title,medium,edition,official_url}, chapters: [{number,title,
 * topics:[title], objectives:[{code,text}]}] in order.
 * Returns { error } or { course, lessons }.
 */
function buildLibraryCourse({ subject, board, gradeCode, book, chapters, title }) {
  if (!subject || !board || !gradeCode) return { error: "Choose a library subject." };
  if (!book) return { error: `${subject.name} has no approved textbook in the library yet.` };
  const usable = (chapters || []).filter((chapter) => chapter && clip(chapter.title, 200));
  if (!usable.length) {
    return { error: `${book.title} has no approved chapters in the curriculum library yet. Add its chapters first, or start a blank course.` };
  }
  const grade = gradeLabel(gradeCode) || gradeCode;
  const lessons = usable.slice(0, 200).map((chapter, index) => {
    const topics = (chapter.topics || []).map((item) => clip(item, 200)).filter(Boolean);
    const objectives = (chapter.objectives || []).map((item) => clip(item.code ? `${item.code} ${item.text}` : item.text, 240)).filter(Boolean).slice(0, 20);
    const content = [
      `This lesson follows chapter ${chapter.number} of ${clip(book.title, 180)}: ${clip(chapter.title, 200)}.`,
      topics.length ? `Topics in this chapter:\n${topics.map((item) => `• ${item}`).join("\n")}` : "",
      objectives.length ? `By the end you should be able to:\n${objectives.map((item) => `• ${item}`).join("\n")}` : "",
      "Read the chapter in the textbook, then use the practice and checks in this course. Your teacher adds explanations and examples to this lesson.",
    ].filter(Boolean).join("\n\n");
    return {
      sequence: index + 1,
      title: clip(`Chapter ${chapter.number}: ${chapter.title}`, 180),
      summary: clip(topics.length ? `Topics: ${topics.join(", ")}` : `Chapter ${chapter.number} of ${book.title}`, 1000),
      content,
      objectives,
      estimatedMinutes: 40,
      sourceLabel: clip(book.title, 180),
      sourceUrl: /^https:\/\//.test(book.official_url || "") ? book.official_url.slice(0, 1000) : "",
      sourceEdition: clip([book.edition, book.medium && `${book.medium} medium`].filter(Boolean).join(" · "), 160),
      sourcePage: clip(`Chapter ${chapter.number}`, 120),
    };
  });
  return {
    course: {
      title: clip(title, 180) || clip(`${subject.name} · ${grade}`, 180),
      subject: clip(subject.name, 100),
      grade: clip(grade, 80),
      curriculum: clip(board.name, 180),
      description: clip(`Lessons follow ${book.title}, chapter by chapter${book.medium ? `, in ${book.medium} medium` : ""}.`, 1200),
      contentOrigin: "Built from the curriculum library",
      boardSlug: board.slug, gradeCode, librarySubjectId: subject.id,
    },
    lessons,
  };
}

/*
 * How a published course relates to a learner. course: {board_slug, grade_code,
 * grade, subject, library_subject_id}; academic: the learner's academic profile.
 * Returns { forClass, forSubject }.
 */
function courseMatch(course, academic) {
  if (!academic || typeof academic !== "object") return { forClass: false, forSubject: false };
  const learnerGrade = academic.gradeCode || normalizeGradeCode(academic.grade || "");
  const courseGrade = course.grade_code || normalizeGradeCode(course.grade || "");
  const sameBoard = !course.board_slug || !academic.boardSlug || course.board_slug === academic.boardSlug;
  const forClass = Boolean(learnerGrade && courseGrade === learnerGrade && sameBoard);
  const ids = Array.isArray(academic.subjectIds) ? academic.subjectIds.map(String) : [];
  const names = (Array.isArray(academic.subjects) ? academic.subjects : []).map(subjectKey);
  const forSubject = forClass && (
    (course.library_subject_id && ids.includes(String(course.library_subject_id)))
    || names.includes(subjectKey(course.subject))
  );
  return { forClass, forSubject: Boolean(forSubject) };
}

// Catalog order: this learner's subjects, then their class, then the rest (newest first within each).
function sortCatalog(courses, academic) {
  return courses
    .map((course) => ({ ...course, ...courseMatch(course, academic) }))
    .sort((a, b) => (Number(b.forSubject) - Number(a.forSubject)) || (Number(b.forClass) - Number(a.forClass))
      || (new Date(b.updated_at || 0) - new Date(a.updated_at || 0)) || String(a.title).localeCompare(String(b.title)));
}

module.exports = { courseCodeFor, buildLibraryCourse, courseMatch, sortCatalog };
