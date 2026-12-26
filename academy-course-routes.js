// Academy courses end to end (portal audit Phase 5):
//   POST /api/learning/courses/from-library        draft course whose lessons are a library book's chapters
//   GET  /api/learning/library-subjects            library subjects with chapter counts (for that picker)
//   POST /api/learning/courses/:id/submit          author (teacher, tutor, content) sends a draft for review
//   GET  /api/learning/course-reviews              drafts waiting for an admin / content reviewer
//   POST /api/learning/courses/:id/review          approve and publish, or send back with a comment
//   GET  /api/learning/catalog?learnerId           published courses, the learner's class and subjects first
//   POST /api/learning/courses/:id/enroll-learner  a parent enrols their linked child
// The author is told either way; an approved teacher author becomes course staff.
const crypto = require("crypto");
const { courseCodeFor, buildLibraryCourse, sortCatalog } = require("./academy-courses");

const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const AUTHORS = ["content", "teacher", "tutor"];
const REVIEWERS = ["admin", "content"];

async function setupAcademyCourses(pool) {
  await pool.query(`
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS review_state TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS board_slug TEXT;
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS grade_code TEXT;
    ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS library_subject_id UUID;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='learning_courses_review_state_check') THEN
        ALTER TABLE learning_courses ADD CONSTRAINT learning_courses_review_state_check
          CHECK (review_state IN ('none','submitted','changes_requested'));
      END IF;
    END $$;
    CREATE INDEX IF NOT EXISTS idx_learning_courses_review ON learning_courses(tenant_id, review_state) WHERE status='draft';
    -- Schoolwork can also be set for connected learners without a course.
    ALTER TABLE schoolwork_items ALTER COLUMN course_id DROP NOT NULL;
    ALTER TABLE schoolwork_items ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT '';
  `);
}

function registerAcademyCourseRoutes(app, { pool, authenticate, requireRole, audit, broadcast }) {
  const notify = async (db, userIds, title, body) => {
    const ids = [...new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
    if (!ids.length) return [];
    return (await db.query(
      `INSERT INTO notifications(user_id,title,body) SELECT id,$2,$3 FROM UNNEST($1::int[]) id
       RETURNING id,user_id,title,body,read_at,created_at`,
      [ids, title, body],
    )).rows;
  };
  const send = (notifications) => {
    for (const notification of notifications) broadcast({ type: "notification", userId: notification.user_id, notification });
  };
  const changed = (tenantId) => {
    broadcast({ type: "learning-course-updated", tenantId });
    broadcast({ type: "academy-operations-updated", tenantId });
  };

  // The learner a request is about: a student themself, or a parent's actively linked child.
  async function learnerFor(req, raw) {
    if (req.user.role === "student") return { id: req.user.id };
    if (req.user.role !== "parent") return null;
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id < 1) return null;
    const linked = await pool.query(
      `SELECT u.id,u.name FROM family_links f JOIN users u ON u.id=f.learner_id AND u.tenant_id=f.tenant_id
       WHERE f.tenant_id=$1 AND f.guardian_id=$2 AND f.learner_id=$3 AND f.revoked_at IS NULL AND u.role='student' AND u.is_demo=false`,
      [req.user.tenant_id, req.user.id, id],
    );
    return linked.rows[0] || null;
  }
  const academicOf = async (learnerId) => (await pool.query(
    "SELECT profile->'academicProfile' academic FROM family_account_applications WHERE user_id=$1 AND role='student'",
    [learnerId],
  )).rows[0]?.academic || null;

  /* ---------- build from the library ---------- */

  app.get("/api/learning/library-subjects", authenticate, requireRole("content", "teacher", "tutor", "admin"), async (req, res) => {
    const rows = (await pool.query(
      `SELECT s.id,s.name,s.grade_code,b.slug board_slug,b.name board_name,
              (SELECT COUNT(*)::int FROM curriculum_books k JOIN curriculum_chapters c ON c.book_id=k.id AND c.status='approved'
               WHERE k.subject_id=s.id AND k.status='approved') chapters
       FROM curriculum_subjects s JOIN curriculum_boards b ON b.id=s.board_id
       LEFT JOIN tenant_curriculum_settings t ON t.board_id=b.id AND t.tenant_id=$1
       WHERE s.status='approved' AND COALESCE(t.enabled,true) AND (t.grade_codes IS NULL OR s.grade_code=ANY(t.grade_codes))
       ORDER BY b.sort_order,b.name,s.grade_code,s.sort_order,s.name`,
      [req.user.tenant_id],
    )).rows;
    res.set("Cache-Control", "no-store");
    res.json({ subjects: rows.map((row) => ({ id: row.id, name: row.name, gradeCode: row.grade_code, boardSlug: row.board_slug, board: row.board_name, chapters: row.chapters })) });
  });

  app.post("/api/learning/courses/from-library", authenticate, requireRole("content", "teacher", "tutor", "admin"), async (req, res) => {
    const subjectId = String(req.body?.subjectId || "");
    if (!isUuid(subjectId)) return res.status(400).json({ error: "Choose a library subject." });
    const subject = (await pool.query(
      `SELECT s.id,s.name,s.grade_code,b.slug,b.name board_name FROM curriculum_subjects s JOIN curriculum_boards b ON b.id=s.board_id
       WHERE s.id=$1 AND s.status='approved'`,
      [subjectId],
    )).rows[0];
    if (!subject) return res.status(404).json({ error: "That library subject wasn't found." });
    const medium = ["English", "Urdu", "Sindhi"].includes(req.body?.medium) ? req.body.medium : "English";
    const books = (await pool.query(
      "SELECT id,title,medium,edition,official_url FROM curriculum_books WHERE subject_id=$1 AND status='approved' ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],medium),title",
      [subject.id],
    )).rows;
    const book = books.find((item) => item.medium === medium) || books.find((item) => item.medium === "") || books[0] || null;
    const chapterRows = book ? (await pool.query(
      "SELECT id,number,title FROM curriculum_chapters WHERE book_id=$1 AND status='approved' ORDER BY number",
      [book.id],
    )).rows : [];
    const ids = chapterRows.map((row) => row.id);
    const [topics, objectives] = ids.length ? await Promise.all([
      pool.query("SELECT chapter_id,title FROM curriculum_topics WHERE chapter_id=ANY($1::uuid[]) AND status='approved' ORDER BY number", [ids]),
      pool.query("SELECT chapter_id,code,text FROM curriculum_objectives WHERE chapter_id=ANY($1::uuid[]) AND status='approved' ORDER BY code,created_at", [ids]),
    ]) : [{ rows: [] }, { rows: [] }];
    const built = buildLibraryCourse({
      subject: { id: subject.id, name: subject.name },
      board: { slug: subject.slug, name: subject.board_name },
      gradeCode: subject.grade_code, book, title: req.body?.title,
      chapters: chapterRows.map((row) => ({
        number: row.number, title: row.title,
        topics: topics.rows.filter((item) => item.chapter_id === row.id).map((item) => item.title),
        objectives: objectives.rows.filter((item) => item.chapter_id === row.id),
      })),
    });
    if (built.error) return res.status(409).json({ error: built.error });
    const client = await pool.connect();
    let courseId;
    try {
      await client.query("BEGIN");
      for (let attempt = 0; attempt < 5 && !courseId; attempt += 1) {
        const code = courseCodeFor({ boardSlug: subject.slug, gradeCode: subject.grade_code, subjectName: subject.name }, crypto.randomBytes(2).toString("hex"));
        const inserted = await client.query(
          `INSERT INTO learning_courses(id,tenant_id,course_code,title,subject,grade,curriculum,description,content_origin,created_by,board_slug,grade_code,library_subject_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (tenant_id,course_code) DO NOTHING RETURNING id`,
          [crypto.randomUUID(), req.user.tenant_id, code, built.course.title, built.course.subject, built.course.grade, built.course.curriculum,
            built.course.description, built.course.contentOrigin, req.user.id, built.course.boardSlug, built.course.gradeCode, built.course.librarySubjectId],
        );
        courseId = inserted.rows[0]?.id;
      }
      if (!courseId) throw new Error("Couldn't choose a course code. Try again.");
      for (const lesson of built.lessons) {
        await client.query(
          `INSERT INTO learning_lessons(id,course_id,tenant_id,sequence_number,title,summary,content,objectives,estimated_minutes,source_label,source_url,source_edition,source_page,provenance_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)`,
          [crypto.randomUUID(), courseId, req.user.tenant_id, lesson.sequence, lesson.title, lesson.summary, lesson.content, JSON.stringify(lesson.objectives),
            lesson.estimatedMinutes, lesson.sourceLabel, lesson.sourceUrl, lesson.sourceEdition, lesson.sourcePage, "Lesson outline built from the EduPilot curriculum library."],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(req, "learning.course.create_from_library", "learning_course", courseId, { subjectId, lessons: built.lessons.length });
    changed(req.user.tenant_id);
    res.status(201).json({ course: { id: courseId, title: built.course.title, lessons: built.lessons.length }, message: `Draft created with ${built.lessons.length} lessons. Add at least one check, then ${req.user.role === "admin" ? "publish it" : "send it for review"}.` });
  });

  /* ---------- review loop ---------- */

  app.post("/api/learning/courses/:id/submit", authenticate, requireRole(...AUTHORS), async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: "A valid course is required." });
    const course = (await pool.query(
      `SELECT c.id,c.title,c.status,c.review_state,
              (SELECT COUNT(*)::int FROM learning_lessons l WHERE l.course_id=c.id AND l.status<>'archived') lessons,
              (SELECT COUNT(*)::int FROM learning_assessments a WHERE a.course_id=c.id AND a.status<>'archived') assessments
       FROM learning_courses c WHERE c.id=$1 AND c.tenant_id=$2 AND c.created_by=$3`,
      [req.params.id, req.user.tenant_id, req.user.id],
    )).rows[0];
    if (!course) return res.status(404).json({ error: "Course not found among your drafts." });
    if (course.status !== "draft") return res.status(409).json({ error: "Only a draft can be sent for review." });
    if (course.review_state === "submitted") return res.status(409).json({ error: "This draft is already waiting for review." });
    if (!course.lessons || !course.assessments) return res.status(409).json({ error: "Add at least one lesson and one check before sending it for review." });
    const client = await pool.connect();
    let notes;
    try {
      await client.query("BEGIN");
      await client.query("UPDATE learning_courses SET review_state='submitted',review_note='',submitted_at=NOW(),updated_at=NOW() WHERE id=$1", [course.id]);
      const reviewers = await client.query(
        "SELECT id FROM users WHERE tenant_id=$1 AND role=ANY($2::text[]) AND is_active AND is_demo=false AND id<>$3",
        [req.user.tenant_id, [...REVIEWERS, "system"], req.user.id],
      );
      notes = await notify(client, reviewers.rows.map((row) => row.id), "Course waiting for review", `${req.user.name || "A teacher"} sent "${course.title}" for publishing.`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(req, "learning.course.submit", "learning_course", course.id);
    send(notes);
    changed(req.user.tenant_id);
    res.json({ message: "Sent for review. You'll be told when it's published or if changes are needed." });
  });

  app.get("/api/learning/course-reviews", authenticate, requireRole(...REVIEWERS), async (req, res) => {
    const rows = (await pool.query(
      `SELECT c.id,c.title,c.subject,c.grade,c.curriculum,c.content_origin,c.submitted_at,u.id author_id,u.name author_name,u.role author_role,
              (SELECT COUNT(*)::int FROM learning_lessons l WHERE l.course_id=c.id AND l.status<>'archived') lessons,
              (SELECT COUNT(*)::int FROM learning_assessments a WHERE a.course_id=c.id AND a.status<>'archived') assessments
       FROM learning_courses c JOIN users u ON u.id=c.created_by
       WHERE c.tenant_id=$1 AND c.status='draft' AND c.review_state='submitted' AND c.created_by<>$2
       ORDER BY c.submitted_at`,
      [req.user.tenant_id, req.user.id],
    )).rows;
    res.set("Cache-Control", "no-store");
    res.json({ courses: rows });
  });

  app.post("/api/learning/courses/:id/review", authenticate, requireRole(...REVIEWERS), async (req, res) => {
    const decision = String(req.body?.decision || "");
    const note = clip(req.body?.note, 1000);
    if (!isUuid(req.params.id) || !["approve", "changes"].includes(decision)) return res.status(400).json({ error: "Choose approve or send back." });
    if (decision === "changes" && note.length < 3) return res.status(400).json({ error: "Say what needs to change." });
    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      const course = (await client.query(
        `SELECT c.id,c.title,c.created_by,c.status,c.review_state,u.role author_role,u.educator_approval_status
         FROM learning_courses c JOIN users u ON u.id=c.created_by WHERE c.id=$1 AND c.tenant_id=$2 FOR UPDATE OF c`,
        [req.params.id, req.user.tenant_id],
      )).rows[0];
      if (!course || course.status !== "draft" || course.review_state !== "submitted") {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "This course isn't waiting for review." });
      }
      if (course.created_by === req.user.id) {
        await client.query("ROLLBACK");
        return res.status(403).json({ error: "Someone other than the author must review this course." });
      }
      let staffAdded = false;
      if (decision === "approve") {
        const counts = (await client.query(
          `SELECT (SELECT COUNT(*)::int FROM learning_lessons WHERE course_id=$1 AND status<>'archived') lessons,
                  (SELECT COUNT(*)::int FROM learning_assessments WHERE course_id=$1 AND status<>'archived') assessments`,
          [course.id],
        )).rows[0];
        if (!counts.lessons || !counts.assessments) {
          await client.query("ROLLBACK");
          return res.status(409).json({ error: "The course needs at least one lesson and one check before it can be published." });
        }
        await client.query("UPDATE learning_lessons SET status='published',updated_at=NOW() WHERE course_id=$1 AND status='draft'", [course.id]);
        await client.query("UPDATE learning_assessments SET status='published',published_at=NOW() WHERE course_id=$1 AND status='draft'", [course.id]);
        await client.query(
          "UPDATE learning_courses SET status='published',review_state='none',review_note=$2,reviewed_by=$3,reviewed_at=NOW(),updated_at=NOW() WHERE id=$1",
          [course.id, note, req.user.id],
        );
        if (["teacher", "tutor"].includes(course.author_role) && course.educator_approval_status === "approved") {
          staffAdded = (await client.query(
            `INSERT INTO learning_course_staff(course_id,staff_user_id,assigned_by) VALUES ($1,$2,$3)
             ON CONFLICT (course_id,staff_user_id) DO NOTHING RETURNING course_id`,
            [course.id, course.created_by, req.user.id],
          )).rowCount > 0;
        }
      } else {
        await client.query(
          "UPDATE learning_courses SET review_state='changes_requested',review_note=$2,reviewed_by=$3,reviewed_at=NOW(),updated_at=NOW() WHERE id=$1",
          [course.id, note, req.user.id],
        );
      }
      const notes = await notify(client, [course.created_by],
        decision === "approve" ? "Course published" : "Course needs changes",
        decision === "approve"
          ? `"${course.title}" is published${staffAdded ? " and you're its teacher" : ""}.${note ? ` Note: ${note}` : ""}`
          : `"${course.title}" was sent back: ${note}`);
      await client.query("COMMIT");
      result = { course, notes, staffAdded };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(req, decision === "approve" ? "learning.course.publish" : "learning.course.changes_requested", "learning_course", req.params.id, { staffAdded: result.staffAdded });
    send(result.notes);
    changed(req.user.tenant_id);
    res.json({ message: decision === "approve" ? `"${result.course.title}" is published.` : "Sent back to the author with your comment." });
  });

  /* ---------- catalog and enrolment ---------- */

  app.get("/api/learning/catalog", authenticate, requireRole("student", "parent"), async (req, res) => {
    const learner = await learnerFor(req, req.query.learnerId);
    if (req.user.role === "parent" && req.query.learnerId && !learner) return res.status(404).json({ error: "Choose one of your linked children." });
    const academic = learner ? await academicOf(learner.id) : null;
    const rows = (await pool.query(
      `SELECT c.id,c.title,c.subject,c.grade,c.curriculum,c.description,c.content_origin,c.updated_at,c.board_slug,c.grade_code,c.library_subject_id,
              (SELECT COUNT(*)::int FROM learning_lessons l WHERE l.course_id=c.id AND l.status='published') lesson_count,
              (SELECT COUNT(*)::int FROM learning_lesson_progress lp JOIN learning_lessons l ON l.id=lp.lesson_id
               WHERE l.course_id=c.id AND lp.learner_id=$2 AND lp.status='completed') completed_lessons,
              e.status enrollment_status
       FROM learning_courses c LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.learner_id=$2 AND e.tenant_id=c.tenant_id
       WHERE c.tenant_id=$1 AND c.status='published'`,
      [req.user.tenant_id, learner?.id || 0],
    )).rows;
    res.set("Cache-Control", "no-store");
    res.json({
      learner: learner ? { id: learner.id, name: learner.name || req.user.name || "", grade: academic?.grade || "", board: academic?.board || "" } : null,
      courses: sortCatalog(rows, academic).map(({ board_slug: _board, grade_code: _grade, library_subject_id: _subject, ...course }) => course),
    });
  });

  app.post("/api/learning/courses/:id/enroll-learner", authenticate, requireRole("parent"), async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: "A valid course is required." });
    const learner = await learnerFor(req, req.body?.learnerId);
    if (!learner) return res.status(404).json({ error: "Choose one of your linked children." });
    const course = (await pool.query("SELECT id,title FROM learning_courses WHERE id=$1 AND tenant_id=$2 AND status='published'", [req.params.id, req.user.tenant_id])).rows[0];
    if (!course) return res.status(404).json({ error: "Published course not found." });
    const enrolled = await pool.query(
      `INSERT INTO learning_enrollments(id,tenant_id,course_id,learner_id,status) VALUES ($1,$2,$3,$4,'active')
       ON CONFLICT (course_id,learner_id) DO UPDATE SET status='active',updated_at=NOW() RETURNING id,status`,
      [crypto.randomUUID(), req.user.tenant_id, course.id, learner.id],
    );
    const notes = await notify(pool, [learner.id], "Enrolled in a course", `Your parent enrolled you in "${course.title}". Open My courses to start.`);
    await audit(req, "learning.course.enroll_learner", "learning_course", course.id, { learnerId: learner.id });
    send(notes);
    broadcast({ type: "learning-progress-updated", userId: learner.id, tenantId: req.user.tenant_id });
    broadcast({ type: "academy-operations-updated", tenantId: req.user.tenant_id });
    res.status(201).json({ enrollment: enrolled.rows[0], message: `${learner.name} is enrolled in ${course.title}.` });
  });
}

module.exports = { setupAcademyCourses, registerAcademyCourseRoutes };
