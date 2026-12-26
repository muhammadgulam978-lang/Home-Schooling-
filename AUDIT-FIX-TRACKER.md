# Portal audit fixes: tracker

Planned 2026-12-26 from the full audit of the Parent (33 screens), Teacher (31) and Student (51) portals. The audit opened every sidebar screen as a real parent, teacher and student.

Rules for every phase:
- Real data only: no demo records, no browser-only storage.
- Use the ep- design, the same look as the redesigned portals.
- A screen that is removed from a menu keeps its old route, which redirects to the screen that replaces it. Old bookmarks and notification links still work.
- Old records kept by the generic "family submission" screens stay readable and deletable. They are archived, not lost (same approach as the old Study plan).
- The AI never receives children's names.
- Each phase ends with npm test, a screenshot check of the changed screens, and a re-run of the audit crawler for the changed screens.

## Every issue and the phase that fixes it

| # | Portal | Screen | Problem found | Phase |
|---|---|---|---|---|
| 1 | Parent | Monitoring | Repeats the 4 Family planning forms | 1 |
| 2 | Teacher | Live class calendar (A23) | Same screen as Classes | 1 |
| 3 | Student | AI tutor, AI assistant, Tutor agents, AI learning assistant (A75) | One AI chat listed 4 times | 1 |
| 4 | Student | Learning profile, Learning intelligence, Recommendations | One recommendations screen listed 3 times | 1 |
| 5 | Student | Profile & accessibility (A05) | Duplicate of My profile in the extra menu | 1 |
| 6 | Parent | Exam pathways | One untyped note per account in the general account-state record (`app_state` key `edupilotHomeschool`), not per child, no dates or reminders (the audit first said "browser only"; it was in fact synced to that record) | 2 |
| 7 | Teacher | My learners | Empty: counts only course enrollments, not connected learners | 3 |
| 8 | Teacher | Tutoring requests (A74) | "No learners yet" (course-based list) | 3, then 6 |
| 9 | Teacher | Project studio (A85) | "No learners yet" (course-based list) | 3, then 6 |
| 10 | Parent | Syllabus map | Empty when the child's subjects aren't linked to the curriculum library | 4 |
| 11 | Student | My syllabus | Same as #10 | 4 |
| 12 | Student | Course catalog | Empty: 0 published Academy courses | 5 |
| 13 | Student | My courses | Empty: 0 published courses | 5 |
| 14 | Student | Assessments | Blocked: "This page cannot be shown yet" | 5 |
| 15 | Student | Course detail & enrollment (A08) | Blocked | 5 |
| 16 | Student | Diagnostic introduction (A09) | Blocked | 5 |
| 17 | Student | Diagnostic attempt (A10) | Blocked | 5 |
| 18 | Student | Diagnostic results (A11) | Blocked | 5 |
| 19 | Student | Lesson workspace (A13) | Blocked | 5 |
| 20 | Student | Source evidence viewer (A15) | Blocked | 5 |
| 21 | Student | Guided practice (A16) | Blocked | 5 |
| 22 | Student | Exam attempt (A21) | Blocked | 5 |
| 23 | Student | Progress, Exam readiness (A20), Result recheck (A22), Exams & report cards (A70) | Always empty without courses | 5 |
| 24 | Teacher | Teaching studio | "No course is ready" | 5 |
| 25 | Teacher | Assessment design | Needs courses and questions | 5 |
| 26 | Teacher | Assignments & homework (A69) | Needs a course roster | 5 |
| 27 | Teacher | Exams & report cards (A70) | Needs a course roster | 5 |
| 28 | Teacher | Marking queue, Rubric review | Always empty without courses | 5 |
| 29 | Parent | Academic year (A66) | Generic submission form, not connected to Teach | 6 |
| 30 | Parent | Rewards & milestones (A72) | Generic submission form; gives no rewards | 6 |
| 31 | Student | Rewards & competitions (A81) | Generic "competition entry" form | 6 |
| 32 | Student | Project studio (A85) | Generic submission form | 6 |
| 33 | Student | Digital library (A73) | Generic submission form | 6 |
| 34 | Teacher | Tutoring requests (A74) | Generic note form, not real requests | 6 |
| 35 | Teacher | Project studio (A85) | Generic form | 6 |
| 36 | Parent | Plans | View only: no subscribe, change or cancel | 7 |
| 37 | Parent | Invoices | View only: no payment or receipt | 7 |
| 38 | All | Every screen above | Confirm nothing was missed | 8 |

## Decisions (defaults chosen; say if you want a different one)
- **Courses:** teachers draft courses for the subjects they teach, and an admin approves before publishing (same review loop as My materials). Admins can also build a course straight from the curriculum library.
- **Payments:** start with manual payment. The parent pays by bank transfer, JazzCash or Easypaisa and uploads the receipt, and finance confirms it. An online payment gateway is a later add-on.
- **Plans and features:** a plan does not lock features yet. Billing works, and the "Every feature is available" notice stays until you decide on feature limits.
- **Competitions:** admins and teachers create them. Students enter only if their parent has allowed the leaderboard.
- **Tutoring requests:** move into the teacher's **Requests** screen as per-subject requests. A74 redirects there.

## Phase 1: Remove duplicates and clean the menus (issues 1-5) — built 2026-12-26
Built in `app.js` (`mergedExtraRoutes`, `mergedRoute()` redirect in `render()`) and `client/pages/family.js` (Monitoring). Student menu went from 51 to 45 items, teacher menu from 31 to 30; the parent menu is unchanged.
- [x] Parent → Monitoring: remove the routine, goal, activity and expense forms. Keep leaderboard privacy and student reward requests, and add a "Open Family planning" link
- [x] Teacher: remove "Live class calendar" (A23) from the extra menu; `#live-classes` for teachers opens Classes
- [x] Student: keep one **AI tutor** in the menu. Remove AI assistant, Tutor agents and A75; their routes redirect to `#tutor` for students. The parent's "AI parent assistant" (`#tutor-agent-hub`) is unchanged
- [x] Student: keep one **Recommendations** in the menu. Remove Learning profile and Learning intelligence; their routes redirect to `#recommendation-center`
- [x] Student: hide A05 from the extra menu (as already done for teachers); the route still opens My profile
- [x] Check that nothing else links to the removed menu items (dashboard cards, notifications, plan card in the sidebar): none found; old links redirect anyway

## Phase 2: Exam pathways saved on the server (issue 6) — built 2026-12-26
Built in `exam-pathways.js` (checks, checklist, reminder timing; tests in `tests/exam-pathways.test.js`), `exam-pathway-routes.js` (table, API, hourly reminder job started from `server.js`), `client/pages/exam-pathways.js` (parent page through the Teach router, and the child's panel), `client/pages/my-subjects.js`, and `xp-*` styles in `client/styles/teach.css`. Only one account had an old note and it was empty, so nothing needed moving.
- [x] Table `home_exam_pathways`: child, exam board or provider, exam or qualification, subjects, jurisdiction, eligibility status (not checked / contacted provider / provider confirmed), official source or contact, last checked, registration deadline, exam date, notes
- [x] API `/api/teach/exam-pathways`: list, create, edit, delete. Parent only, own linked children only
- [x] Screen: child picker, a list of pathways per child, add/edit form, and a checklist per pathway (board recorded, eligibility, source and date, registration done)
- [x] Reminder notification to the parent 14 days and 3 days before a registration deadline
- [x] The child sees their pathways read-only (Student → My subjects, "Exams I'm preparing for")
- [x] Remove the last use of the `edupilotHomeschool` browser state (`readHomeschoolState` / `writeHomeschoolState` and the `home-workflow` form handler). Old browser notes are not moved over; they were never saved on the server

## Phase 3: Teachers see their connected learners everywhere (issues 7-9) — built 2026-12-26
- [x] Server helper `teacherLearners(teacherId)`: connected learners (accepted connection) plus course-enrolled learners, each tagged with how they are linked and which subjects the teacher teaches them (Home-school setup "Who teaches it")
- [x] My learners: list both kinds with a "Connected" / "Course" badge, the subjects you teach, and links to Learner plans, Messages and Learner progress
- [x] Teacher dashboard "Your learners" and Teaching studio "Assigned learners" use the same helper, so the counts match
- [x] Tutoring requests and Project studio learner pickers (`/api/home-school/family-workspace/candidates`) include connected learners
- [x] A teacher only sees a connected learner while the connection is accepted (removed or blocked connections disappear)
- [x] Also: parents and students can assign family records to a connected teacher, the teacher is notified and can reply; "Learner plans" shows on a card only when the family gave the teacher a subject

## Phase 4: Link the child's subjects to the curriculum library (issues 10-11) — built 2026-12-26
Built in `curriculum-library.js` (`subjectKey`, `matchLibrarySubjects`, `linkAcademicSubjects`, `linkSubjectByHand`; tests in `tests/subject-links.test.js`), `curriculum-routes.js` (`linkLearnerLibrarySubjects`, run once from `server.js`), `POST /api/family/learners/:id/subject-links` in `server.js`, the syllabus map in `curriculum-learning-routes.js` and `client/pages/learning.js`, and Child access (`subjectLibraryStatus` in `client/components/curriculum-picker.js`). A linked subject keeps the family's own name; `subjects[i]` belongs to `subjectIds[i]`, and the plan finds a subject's teacher under either name.
- [x] When a child's subjects are free text (for example "General Science"), match them to library subjects for the same board, grade and medium (name match plus common aliases)
- [x] Child access → Learning pathway: show each subject as "Linked to library" or "Not in library", with a picker to link it by hand
- [x] One-time backfill for existing children: link what matches automatically and leave the rest for the parent
- [x] Syllabus map and My syllabus: show linked subjects with chapters. A subject that isn't linked shows "Link this subject in Child access" instead of an empty page
- [x] Learning plan "Suggest weekly pace" now works for these children (it needs library subjects). Note: the library has textbooks but no chapters yet (0 chapters for every board), so suggestions and the syllabus map stay empty until chapters are added

## Phase 5: Academy courses working end to end (issues 12-28) — built 2026-12-26
Built in `academy-courses.js` (pure logic, tests in `tests/academy-courses.test.js`), `academy-course-routes.js` (library build, send for review, review queue, catalog, parent enrolment; `setupAcademyCourses` adds the review and board/class columns), `server.js` (bank questions in checks, reviewer access, schoolwork for connected learners), `client/pages/course-authoring.js` (the Course authoring screen), and the course strips in `client/pages/my-subjects.js` and `client/pages/learning.js`. The review queue sits at the top of Course authoring, and Content review shows a count with a link to it. Super Admin counts as a reviewer: this organization has no admin or content accounts. "Build from the library" stays disabled until the library has chapters (today it has 0 for every board).
- [x] **Create from library** (admin Course authoring): pick board, grade and subject; the chapters become lessons, chapter objectives become lesson objectives; saved as a draft
- [x] **Teacher drafts** (Teaching studio → "New course"): for a subject they teach; add lessons, materials and assessments; "Send for publishing"
- [x] Admin review of course drafts in Content review: approve and publish, or send back with a comment. The author is told either way. The authoring teacher is added as course staff automatically
- [x] Question bank items can be added to a course assessment; a diagnostic (starting check) can be added per course
- [x] Course catalog shows courses for the child's grade and board first. A student can enrol; a parent can enrol their child from the child's page
- [x] My subjects: "A course is available for this subject" link when a published course matches
- [x] Replace the "This page cannot be shown yet" error on A08, A09, A10, A11, A13, A15, A16, A21 and Assessments with proper empty states that say what to do next ("No course yet → Open the course catalog", "Pick a lesson from My courses")
- [x] Check the full student path on a real published course: catalog → enrol → diagnostic → results → lesson → source evidence → practice → assessment attempt → result → recheck request → progress → exams & report cards → exam readiness
- [x] Check the full teacher path: course staff → Teaching studio → assignments & homework → marking queue → rubric review → exams & report cards → assessment design (blueprint and publish)
- [x] Assignments & homework and Exams & report cards also accept **connected learners** for a subject the teacher teaches, without needing a course

## Phase 6: Replace the generic submission forms with real features (issues 29-35)
Old submissions on these screens stay readable and deletable in an "Archived submissions" panel.
- [ ] **Academic year (Parent, A66):** per child: year start and end, terms with dates, holidays and breaks, school days per week. It feeds Learning plan term dates, the Timetable (no lessons on holidays) and Attendance (holidays aren't counted as absent)
- [ ] **Rewards & milestones (Parent, A72):** the parent sets milestones linked to real progress (goals achieved, attendance streak, work checked, lessons done) and a family reward for each. The child sees progress in Student → Rewards; the parent marks the reward as given. The student reward requests already in Monitoring move here
- [ ] **Competitions (Student, A81):** admins and teachers create a competition (subject, grade, dates, rules, how it's judged). A student enters if their parent allows the leaderboard and submits work; the teacher judges; results and badges appear on the leaderboard and in Rewards. Admin and teacher screens to create and judge are added
- [ ] **Project studio (Student and Teacher, A85):** a project has a subject, steps with due dates, evidence uploads per step, teacher or parent feedback, and a final review. Finished projects go to the child's Teach portfolio automatically
- [ ] **Digital library (Student, A73):** books from the child's curriculum library subjects, materials shared with them (My materials), and a reading log (book, pages or minutes, notes). The parent sees the reading log in Child report
- [ ] **Tutoring requests (Teacher, A74 → Requests):** after connecting, a family can ask a teacher to teach a subject (hours per week, preferred times, start date). When the teacher accepts, they become that subject's teacher in Home-school setup and can schedule live classes. The parent can end it at any time
- [ ] Remove the generic `family-records` form from these screens once each replacement is live; keep the archive panel

## Phase 7: Plans and invoices with real payments (issues 36-37)
- [ ] Parent → Plans: choose a plan, monthly or yearly. This creates a subscription waiting for payment and an invoice
- [ ] Parent → Invoices: each invoice shows amount, due date and status (due / proof sent / paid / overdue / cancelled), with **Pay** (bank, JazzCash or Easypaisa details and a receipt upload) and a downloadable PDF receipt once paid
- [ ] Finance (and Super Admin) → Invoices: see uploaded receipts, confirm or reject with a reason. Confirming activates the subscription; the parent is notified either way
- [ ] Renew: the next invoice is created 7 days before the period ends; reminders at 7 days and 1 day; overdue after the due date
- [ ] Change plan (takes effect from the next period) and cancel (stays active until the end of the paid period)
- [ ] Refund requests (already built) link to the paid invoice
- [ ] Payment account details are set by Super Admin in Plans, not hard-coded

## Phase 8: Full re-audit (issue 38)
- [ ] Re-run the audit crawler on all three portals as a real parent, teacher and student (on a throwaway database copy with one published course)
- [ ] Every screen loads real data with no page errors; no duplicate menu entries; no "This page cannot be shown yet"
- [ ] Spot-check each screen's main form by saving a real record
- [ ] npm test passes
- [ ] Update this tracker with what was built and any gaps left
