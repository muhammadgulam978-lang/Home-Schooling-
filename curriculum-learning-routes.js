// Curriculum Phases 3–6: chapter pages (Book, Learn, Practice, From my
// teacher), Learn/Practice content and its review, lesson plans, the
// learner's week, missed lessons, the syllabus map, reports and analytics.
const crypto = require("crypto");
const { gradeLabel, curriculumGrades, subjectKey } = require("./curriculum-library");
const { courseMatch } = require("./academy-courses");
const {
  isUuid, normalizeLearnContent, normalizePracticeContent, normalizeTeacherNote, markPractice, practiceForLearner,
  objectiveStatuses, objectiveStatusFromScore, chapterStatus, chapterContext, learnSystemPrompt, practiceSystemPrompt,
  parseAiLearn, parseAiPractice, lessonTypes, defaultSteps, normalizeLessonPlan, lessonPlanSystemPrompt,
  lessonPlanContext, parseAiLessonPlan, planForFamily, reportPeriod,
} = require("./curriculum-learning");

const learningSchemaSql = `
  CREATE TABLE IF NOT EXISTS chapter_content (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id UUID NOT NULL REFERENCES curriculum_chapters(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('learn','practice','note')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','rejected')),
    content JSONB NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('ai','teacher','manual')),
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_chapter_content_chapter ON chapter_content(chapter_id, kind, status, updated_at DESC);
  CREATE TABLE IF NOT EXISTS practice_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chapter_id UUID NOT NULL REFERENCES curriculum_chapters(id) ON DELETE CASCADE,
    content_id UUID REFERENCES chapter_content(id) ON DELETE SET NULL,
    answers JSONB NOT NULL,
    results JSONB NOT NULL,
    score INTEGER NOT NULL,
    total INTEGER NOT NULL,
    percent INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_practice_attempts_learner ON practice_attempts(learner_id, chapter_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS chapter_progress (
    learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chapter_id UUID NOT NULL REFERENCES curriculum_chapters(id) ON DELETE CASCADE,
    tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
    opened_at TIMESTAMPTZ,
    taught_at TIMESTAMPTZ,
    best_percent INTEGER,
    practice_count INTEGER NOT NULL DEFAULT 0,
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (learner_id, chapter_id)
  );
  CREATE TABLE IF NOT EXISTS lesson_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    author_role TEXT NOT NULL,
    is_sample BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','taught','missed','cancelled')),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    lesson_type TEXT NOT NULL CHECK (lesson_type IN ('live','self_study','home_activity','revision','test')),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 240),
    scheduled_at TIMESTAMPTZ,
    chapter_id UUID REFERENCES curriculum_chapters(id) ON DELETE SET NULL,
    topic_id UUID REFERENCES curriculum_topics(id) ON DELETE SET NULL,
    subject_name TEXT NOT NULL DEFAULT '',
    objective_ids UUID[] NOT NULL DEFAULT '{}',
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    private_notes TEXT NOT NULL DEFAULT '',
    check_content_id UUID REFERENCES chapter_content(id) ON DELETE SET NULL,
    batch_id UUID REFERENCES educator_batches(id) ON DELETE SET NULL,
    live_class_id UUID REFERENCES live_classes(id) ON DELETE SET NULL,
    schoolwork_item_id UUID REFERENCES schoolwork_items(id) ON DELETE SET NULL,
    ai_drafted BOOLEAN NOT NULL DEFAULT false,
    outcome JSONB,
    copied_from UUID,
    missed_notified_at TIMESTAMPTZ,
    reminded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;
  CREATE INDEX IF NOT EXISTS idx_lesson_plans_author ON lesson_plans(author_id, scheduled_at);
  CREATE INDEX IF NOT EXISTS idx_lesson_plans_status ON lesson_plans(status, scheduled_at);
  CREATE INDEX IF NOT EXISTS idx_lesson_plans_chapter ON lesson_plans(chapter_id);
  CREATE TABLE IF NOT EXISTS lesson_plan_learners (
    plan_id UUID NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attendance TEXT CHECK (attendance IN ('present','absent')),
    results JSONB NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (plan_id, learner_id)
  );
  ALTER TABLE lesson_plan_learners ADD COLUMN IF NOT EXISTS results JSONB NOT NULL DEFAULT '{}'::jsonb;
  CREATE INDEX IF NOT EXISTS idx_lesson_plan_learners_learner ON lesson_plan_learners(learner_id, plan_id);
  CREATE TABLE IF NOT EXISTS learner_objective_results (
    learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    objective_id UUID NOT NULL REFERENCES curriculum_objectives(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('met','partly','not_yet')),
    source TEXT NOT NULL CHECK (source IN ('lesson','practice')),
    plan_id UUID REFERENCES lesson_plans(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (learner_id, objective_id)
  );
`;

async function setupLearning(pool) {
  await pool.query(learningSchemaSql);
}

const CHAPTER_SQL = `
  SELECT c.id,c.number,c.title,c.status,c.book_id,
         b.title book_title,b.medium,b.official_url book_url,b.status book_status,
         s.id subject_id,s.name subject_name,s.grade_code,s.status subject_status,
         bd.slug board_slug,bd.name board_name,bd.short_name board_short,bd.official_url board_url
  FROM curriculum_chapters c
  JOIN curriculum_books b ON b.id=c.book_id
  JOIN curriculum_subjects s ON s.id=b.subject_id
  JOIN curriculum_boards bd ON bd.id=s.board_id`;

const languageFor = (medium) => (medium === "Urdu" ? "Urdu" : medium === "Sindhi" ? "Sindhi" : "English");

function registerLearningRoutes(app, deps) {
  const { pool, authenticate, requireRole, audit, broadcast, requestAiCompletion, storeAiInteraction, rateLimit, canAccessFamilyLearner } = deps;

  const superAdmin = [authenticate, requireRole("system"), (req, res, next) => {
    if (req.user.role !== "system" || req.user.is_demo) return res.status(403).json({ error: "Only the Super Admin can do this." });
    next();
  }];
  const aiLimit = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "You've used AI drafting many times this hour. Try again later." },
  });
  const bad = (res, message) => res.status(400).json({ error: message });
  const noStore = (res) => res.set("Cache-Control", "no-store");
  const libraryChanged = () => broadcast({ type: "curriculum-library-updated", systemAdminsOnly: true });

  // Asks for a JSON reply and parses it; one more try if the provider is busy or the reply can't be read.
  // Every call made is logged. The prompt never holds a child's name or details.
  async function askJson(req, { system, prompt, agent, subject, options, parse }) {
    let last = { error: "The AI reply couldn't be read. Try again." };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let reply;
      try {
        reply = await requestAiCompletion(system, [{ role: "user", content: prompt }], { ...options, json: true });
      } catch (error) {
        if (attempt === 1 || !/could not be reached|returned an error|busy|empty response/.test(error.message)) throw error;
        await new Promise((resolve) => { setTimeout(resolve, 1500); });
        continue;
      }
      await storeAiInteraction(req, "agent", agent, subject, prompt, String(reply).slice(0, 4000));
      const parsed = parse(reply);
      if (!parsed.error) return parsed;
      last = parsed;
    }
    return last;
  }

  async function notify(db, userId, title, body) {
    const result = await db.query(
      "INSERT INTO notifications(user_id,title,body) VALUES ($1,$2,$3) RETURNING id,user_id,title,body,read_at,created_at",
      [userId, title.slice(0, 160), body.slice(0, 1000)],
    );
    broadcast({ type: "notification", userId, notification: result.rows[0] });
  }

  /* ---------- who can see which learner ---------- */

  async function canSeeLearner(req, learnerId) {
    if (["student", "parent", "teacher", "tutor"].includes(req.user.role)) return canAccessFamilyLearner(req, learnerId);
    if (req.user.role === "admin") {
      return (await pool.query("SELECT 1 FROM users WHERE id=$1 AND tenant_id=$2 AND role='student'", [learnerId, req.user.tenant_id])).rowCount > 0;
    }
    if (req.user.role === "system") return (await pool.query("SELECT 1 FROM users WHERE id=$1 AND role='student'", [learnerId])).rowCount > 0;
    return false;
  }

  // { id } (null when no learner was asked for) or { status, error }.
  async function learnerFrom(req, raw, { required = false } = {}) {
    if (req.user.role === "student") return { id: req.user.id };
    if (raw === undefined || raw === null || raw === "") return required ? { status: 400, error: "Choose a learner." } : { id: null };
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id < 1) return { status: 400, error: "Choose a valid learner." };
    if (!await canSeeLearner(req, id)) return { status: 404, error: "That learner isn't linked to your account." };
    return { id };
  }

  async function learnerAcademic(learnerId) {
    if (!learnerId) return null;
    const result = await pool.query(
      `SELECT u.id,u.name,u.tenant_id,fa.profile->'academicProfile' academic FROM users u
       LEFT JOIN family_account_applications fa ON fa.user_id=u.id AND fa.role='student' WHERE u.id=$1`,
      [learnerId],
    );
    return result.rows[0] || null;
  }

  const isEditor = (req) => req.user.role === "system";

  async function chapterRow(chapterId, req) {
    if (!isUuid(chapterId)) return null;
    const row = (await pool.query(`${CHAPTER_SQL} WHERE c.id=$1`, [chapterId])).rows[0];
    if (!row) return null;
    if (!isEditor(req) && [row.status, row.book_status, row.subject_status].some((status) => status !== "approved")) return null;
    return row;
  }

  const chapterSummary = (row) => ({
    id: row.id, number: row.number, title: row.title,
    book: { id: row.book_id, title: row.book_title, medium: row.medium, officialUrl: row.book_url },
    subject: { id: row.subject_id, name: row.subject_name },
    board: { slug: row.board_slug, name: row.board_name, shortName: row.board_short, officialUrl: row.board_url },
    grade: { code: row.grade_code, label: gradeLabel(row.grade_code) },
  });

  async function chapterDetails(chapterIds, { approvedOnly = true } = {}) {
    const filter = approvedOnly ? " AND status='approved'" : "";
    const [topics, objectives] = await Promise.all([
      pool.query(`SELECT id,chapter_id,number,title FROM curriculum_topics WHERE chapter_id=ANY($1::uuid[])${filter} ORDER BY number`, [chapterIds]),
      pool.query(`SELECT id,chapter_id,topic_id,code,text FROM curriculum_objectives WHERE chapter_id=ANY($1::uuid[])${filter} ORDER BY code,created_at`, [chapterIds]),
    ]);
    return { topics: topics.rows, objectives: objectives.rows };
  }

  async function objectiveResults(learnerId, objectiveIds) {
    if (!learnerId || !objectiveIds.length) return new Map();
    const result = await pool.query(
      "SELECT objective_id,status,source,updated_at FROM learner_objective_results WHERE learner_id=$1 AND objective_id=ANY($2::uuid[])",
      [learnerId, objectiveIds],
    );
    return new Map(result.rows.map((row) => [row.objective_id, row]));
  }

  async function progressFor(learnerId, chapterIds) {
    if (!learnerId || !chapterIds.length) return new Map();
    const result = await pool.query(
      `SELECT chapter_id,opened_at "openedAt",taught_at "taughtAt",best_percent "bestPercent",practice_count "practiceCount"
       FROM chapter_progress WHERE learner_id=$1 AND chapter_id=ANY($2::uuid[])`,
      [learnerId, chapterIds],
    );
    return new Map(result.rows.map((row) => [row.chapter_id, row]));
  }

  // Status for each chapter: { [chapterId]: { status, progress, objectives: { total, met } } }
  async function chapterStatuses(learnerId, chapterIds) {
    if (!learnerId || !chapterIds.length) return {};
    const [progress, objectives] = await Promise.all([
      progressFor(learnerId, chapterIds),
      pool.query(
        `SELECT o.chapter_id,r.status FROM curriculum_objectives o
         LEFT JOIN learner_objective_results r ON r.objective_id=o.id AND r.learner_id=$1
         WHERE o.chapter_id=ANY($2::uuid[]) AND o.status='approved'`,
        [learnerId, chapterIds],
      ),
    ]);
    const out = {};
    for (const id of chapterIds) {
      const own = objectives.rows.filter((row) => row.chapter_id === id);
      const row = progress.get(id) || {};
      out[id] = {
        status: chapterStatus(row, own),
        bestPercent: row.bestPercent ?? null,
        objectives: { total: own.length, met: own.filter((item) => item.status === "met").length },
      };
    }
    return out;
  }

  async function contentCounts(chapterIds) {
    if (!chapterIds.length) return new Map();
    const result = await pool.query(
      "SELECT chapter_id,kind,COUNT(*)::int n FROM chapter_content WHERE status='approved' AND chapter_id=ANY($1::uuid[]) GROUP BY 1,2",
      [chapterIds],
    );
    const map = new Map();
    for (const row of result.rows) map.set(row.chapter_id, { ...(map.get(row.chapter_id) || {}), [row.kind]: row.n });
    return map;
  }

  /* ================= Phase 3: subject and chapter pages ================= */

  app.get("/api/learn/subjects/:subjectId", authenticate, async (req, res) => {
    const learner = await learnerFrom(req, req.query.learnerId);
    if (learner.error) return res.status(learner.status).json({ error: learner.error });
    if (!isUuid(req.params.subjectId)) return bad(res, "Choose a subject.");
    const subject = (await pool.query(
      `SELECT s.id,s.name,s.grade_code,s.status,bd.slug board_slug,bd.name board_name,bd.short_name board_short,bd.official_url board_url
       FROM curriculum_subjects s JOIN curriculum_boards bd ON bd.id=s.board_id WHERE s.id=$1`,
      [req.params.subjectId],
    )).rows[0];
    if (!subject || (subject.status !== "approved" && !isEditor(req))) return res.status(404).json({ error: "Subject not found." });
    const academic = (await learnerAcademic(learner.id))?.academic || null;
    const books = (await pool.query(
      `SELECT id,title,medium,official_url FROM curriculum_books WHERE subject_id=$1 AND status='approved'
       ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],medium),title`,
      [subject.id],
    )).rows;
    const chapters = (await pool.query(
      "SELECT id,book_id,number,title FROM curriculum_chapters WHERE book_id=ANY($1::uuid[]) AND status='approved' ORDER BY number,title",
      [books.map((book) => book.id)],
    )).rows;
    const ids = chapters.map((row) => row.id);
    const [statuses, counts] = await Promise.all([chapterStatuses(learner.id, ids), contentCounts(ids)]);
    const medium = academic?.medium || "";
    noStore(res);
    res.json({
      learnerId: learner.id,
      subject: { id: subject.id, name: subject.name, grade: { code: subject.grade_code, label: gradeLabel(subject.grade_code) } },
      board: { slug: subject.board_slug, name: subject.board_name, shortName: subject.board_short, officialUrl: subject.board_url },
      medium,
      preferredBookId: (books.find((book) => book.medium === medium) || books[0])?.id || null,
      books: books.map((book) => ({
        id: book.id, title: book.title, medium: book.medium, officialUrl: book.official_url,
        chapters: chapters.filter((row) => row.book_id === book.id).map((row) => ({
          id: row.id, number: row.number, title: row.title,
          hasLearn: Boolean(counts.get(row.id)?.learn), hasPractice: Boolean(counts.get(row.id)?.practice),
          ...(statuses[row.id] || { status: "not_started", bestPercent: null, objectives: { total: 0, met: 0 } }),
        })),
      })),
    });
  });

  function learnerPlanRows(learnerId, chapterId) {
    return pool.query(
      `SELECT p.*,u.name author_name FROM lesson_plans p
       JOIN lesson_plan_learners l ON l.plan_id=p.id AND l.learner_id=$1
       LEFT JOIN users u ON u.id=p.author_id
       WHERE p.chapter_id=$2 AND p.status IN ('scheduled','taught','missed')
       ORDER BY p.scheduled_at DESC NULLS LAST LIMIT 20`,
      [learnerId, chapterId],
    );
  }

  app.get("/api/learn/chapters/:chapterId", authenticate, async (req, res) => {
    const learner = await learnerFrom(req, req.query.learnerId);
    if (learner.error) return res.status(learner.status).json({ error: learner.error });
    const row = await chapterRow(req.params.chapterId, req);
    if (!row) return res.status(404).json({ error: "Chapter not found." });
    const { topics, objectives } = await chapterDetails([row.id]);
    const content = (await pool.query(
      `SELECT c.id,c.kind,c.status,c.content,c.source,c.author_id,c.updated_at,u.name author_name
       FROM chapter_content c LEFT JOIN users u ON u.id=c.author_id
       WHERE c.chapter_id=$1 AND (c.status='approved' OR c.author_id=$2) ORDER BY c.updated_at DESC`,
      [row.id, req.user.id],
    )).rows;
    const approved = content.filter((item) => item.status === "approved");
    const learn = approved.find((item) => item.kind === "learn");
    const practice = approved.find((item) => item.kind === "practice");
    const results = await objectiveResults(learner.id, objectives.map((item) => item.id));
    let progress = null;
    let lastAttempt = null;
    let fromTeacher = [];
    if (learner.id) {
      if (req.user.role === "student") {
        await pool.query(
          `INSERT INTO chapter_progress(learner_id,chapter_id,tenant_id,opened_at) VALUES ($1,$2,$3,NOW())
           ON CONFLICT (learner_id,chapter_id) DO UPDATE SET opened_at=COALESCE(chapter_progress.opened_at,NOW()),last_activity_at=NOW()`,
          [learner.id, row.id, req.user.tenant_id],
        );
      }
      progress = (await progressFor(learner.id, [row.id])).get(row.id) || null;
      lastAttempt = (await pool.query(
        "SELECT score,total,percent,created_at FROM practice_attempts WHERE learner_id=$1 AND chapter_id=$2 ORDER BY created_at DESC LIMIT 1",
        [learner.id, row.id],
      )).rows[0] || null;
      fromTeacher = (await learnerPlanRows(learner.id, row.id)).rows.map((plan) => planForFamily(planBasics(plan)));
    }
    const objectiveList = objectives.map((item) => ({ id: item.id, code: item.code, text: item.text, topicId: item.topic_id, status: results.get(item.id)?.status || null }));
    noStore(res);
    res.json({
      learnerId: learner.id,
      chapter: chapterSummary(row),
      topics: topics.map((item) => ({ id: item.id, number: item.number, title: item.title })),
      objectives: objectiveList,
      learn: learn ? { id: learn.id, ...learn.content, updatedAt: learn.updated_at } : null,
      notes: approved.filter((item) => item.kind === "note").map((item) => ({ id: item.id, ...item.content, author: item.author_name || "A teacher", updatedAt: item.updated_at })),
      myNotes: content.filter((item) => item.kind === "note" && item.author_id === req.user.id && item.status !== "approved")
        .map((item) => ({ id: item.id, status: item.status, ...item.content })),
      practice: practice ? { id: practice.id, questions: practiceForLearner(practice.content.questions) } : null,
      status: chapterStatus(progress || {}, objectiveList),
      progress, lastAttempt, fromTeacher,
      canPractice: req.user.role === "student",
      canWriteNote: ["teacher", "tutor"].includes(req.user.role),
      canPlan: ["teacher", "tutor", "parent"].includes(req.user.role),
    });
  });

  app.post("/api/learn/chapters/:chapterId/practice", authenticate, requireRole("student"), async (req, res) => {
    if (req.user.role !== "student") return res.status(403).json({ error: "Only learners take Practice quizzes." });
    const row = await chapterRow(req.params.chapterId, req);
    if (!row) return res.status(404).json({ error: "Chapter not found." });
    if (!isUuid(req.body?.contentId)) return bad(res, "Open the quiz again.");
    const quiz = (await pool.query(
      "SELECT id,content FROM chapter_content WHERE id=$1 AND chapter_id=$2 AND kind='practice' AND status='approved'",
      [req.body.contentId, row.id],
    )).rows[0];
    if (!quiz) return res.status(404).json({ error: "This quiz isn't available any more. Reload the page." });
    const answers = req.body.answers && typeof req.body.answers === "object" && !Array.isArray(req.body.answers) ? req.body.answers : {};
    const questions = quiz.content.questions;
    const marked = markPractice(questions, Object.fromEntries(questions.map((question) => [question.id, typeof answers[question.id] === "string" ? answers[question.id].slice(0, 200) : answers[question.id]])));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO practice_attempts(tenant_id,learner_id,chapter_id,content_id,answers,results,score,total,percent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [req.user.tenant_id, req.user.id, row.id, quiz.id, JSON.stringify(answers), JSON.stringify(marked.results), marked.score, marked.total, marked.percent],
      );
      await client.query(
        `INSERT INTO chapter_progress(learner_id,chapter_id,tenant_id,opened_at,best_percent,practice_count) VALUES ($1,$2,$3,NOW(),$4,1)
         ON CONFLICT (learner_id,chapter_id) DO UPDATE SET best_percent=GREATEST(COALESCE(chapter_progress.best_percent,0),$4),
           practice_count=chapter_progress.practice_count+1,opened_at=COALESCE(chapter_progress.opened_at,NOW()),last_activity_at=NOW()`,
        [req.user.id, row.id, req.user.tenant_id, marked.percent],
      );
      for (const [objectiveId, tally] of Object.entries(marked.byObjective)) {
        await client.query(
          `INSERT INTO learner_objective_results(learner_id,objective_id,status,source,updated_by) VALUES ($1,$2,$3,'practice',$1)
           ON CONFLICT (learner_id,objective_id) DO UPDATE SET status=EXCLUDED.status,source='practice',plan_id=NULL,updated_by=$1,updated_at=NOW()`,
          [req.user.id, objectiveId, objectiveStatusFromScore(tally.correct, tally.total)],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    broadcast({ type: "learning-progress-updated", userId: req.user.id });
    res.json({
      score: marked.score, total: marked.total, percent: marked.percent,
      results: marked.results.map((result, index) => {
        const question = questions[index];
        return { ...result, answer: question.type === "choice" ? question.answer : question.answers[0], explanation: question.explanation };
      }),
      message: marked.percent >= 80 ? "Great work!" : marked.percent >= 50 ? "Good try. Read the explanations and try again." : "Keep going. Read the Learn notes, then try again.",
    });
  });

  app.post("/api/learn/chapters/:chapterId/notes", authenticate, requireRole("teacher", "tutor"), async (req, res) => {
    if (!["teacher", "tutor"].includes(req.user.role)) return res.status(403).json({ error: "Only teachers write chapter notes." });
    const row = await chapterRow(req.params.chapterId, req);
    if (!row) return res.status(404).json({ error: "Chapter not found." });
    const note = normalizeTeacherNote(req.body);
    if (note.error) return bad(res, note.error);
    const saved = await pool.query(
      "INSERT INTO chapter_content(chapter_id,kind,content,source,author_id) VALUES ($1,'note',$2,'teacher',$3) RETURNING id",
      [row.id, JSON.stringify(note.content), req.user.id],
    );
    await audit(req, "chapter.note.create", "chapter_content", saved.rows[0].id, { chapterId: row.id });
    libraryChanged();
    res.status(201).json({ id: saved.rows[0].id, message: "Note sent for review. It appears in Learn, with your name, once approved." });
  });

  /* ================= Phase 3: content for the Super Admin ================= */

  async function generateContent(req, chapterId, kind) {
    const row = (await pool.query(`${CHAPTER_SQL} WHERE c.id=$1`, [chapterId])).rows[0];
    if (!row) return { error: "Chapter not found." };
    const { topics, objectives } = await chapterDetails([row.id], { approvedOnly: false });
    const ctx = chapterContext({
      board: row.board_name, grade: gradeLabel(row.grade_code), subject: row.subject_name, book: row.book_title,
      chapterNumber: row.number, chapterTitle: row.title, topics: topics.map((item) => item.title),
      objectives: objectives.map((item) => ({ id: item.id, text: item.text })), language: languageFor(row.medium),
    });
    const parsed = await askJson(req, {
      system: kind === "learn" ? learnSystemPrompt : practiceSystemPrompt, prompt: ctx,
      agent: kind === "learn" ? "learn_writer" : "practice_writer", subject: row.subject_name,
      options: { maxTokens: 4000, maxChars: 30000, temperature: 0.4 },
      parse: (reply) => (kind === "learn" ? parseAiLearn(reply) : parseAiPractice(reply, objectives.map((item) => item.id))),
    });
    if (parsed.error) return parsed;
    const saved = await pool.query(
      "INSERT INTO chapter_content(chapter_id,kind,content,source,author_id) VALUES ($1,$2,$3,'ai',$4) RETURNING id",
      [row.id, kind, JSON.stringify(parsed.content), req.user.id],
    );
    return { id: saved.rows[0].id };
  }

  app.post("/api/curriculum/chapters/:chapterId/content/ai", ...superAdmin, aiLimit, async (req, res) => {
    const kind = req.body?.kind;
    if (!["learn", "practice"].includes(kind) || !isUuid(req.params.chapterId)) return bad(res, "Choose Learn or Practice.");
    const made = await generateContent(req, req.params.chapterId, kind);
    if (made.error) return res.status(made.error === "Chapter not found." ? 404 : 502).json({ error: made.error });
    await audit(req, "chapter.content.ai", "chapter_content", made.id, { kind });
    libraryChanged();
    res.status(201).json({ id: made.id, message: `${kind === "learn" ? "Learn notes" : "Practice quiz"} drafted. Check it before approving.` });
  });

  // Drafts Learn and Practice for approved chapters that have none yet, a few at a time.
  app.post("/api/curriculum/content/ai-batch", ...superAdmin, aiLimit, async (req, res) => {
    const board = String(req.body?.board || "");
    const grades = (Array.isArray(req.body?.grades) ? req.body.grades : [req.body?.grade]).map(String).filter(Boolean);
    const subjects = (Array.isArray(req.body?.subjects) ? req.body.subjects : []).map(String);
    const limit = Math.min(4, Math.max(1, Number(req.body?.limit) || 2));
    if (!board || !grades.length) return bad(res, "Choose the board and classes.");
    const todo = (await pool.query(
      `SELECT c.id,k.kind FROM curriculum_chapters c
       JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id
       JOIN curriculum_boards bd ON bd.id=s.board_id
       CROSS JOIN (VALUES ('learn'),('practice')) k(kind)
       WHERE bd.slug=$1 AND s.grade_code=ANY($2::text[]) AND c.status='approved' AND b.status='approved'
         AND (cardinality($3::text[])=0 OR s.name=ANY($3::text[]))
         AND NOT EXISTS (SELECT 1 FROM chapter_content x WHERE x.chapter_id=c.id AND x.kind=k.kind AND x.status IN ('draft','approved'))
       ORDER BY s.grade_code,s.name,b.medium,c.number,k.kind`,
      [board, grades, subjects],
    )).rows;
    const made = [];
    const failed = [];
    for (const item of todo.slice(0, limit)) {
      const result = await generateContent(req, item.id, item.kind);
      if (result.error) failed.push({ chapterId: item.id, kind: item.kind, error: result.error });
      else made.push(result.id);
    }
    if (made.length) {
      await audit(req, "chapter.content.ai_batch", "curriculum_library", `${board}:${grades.join(",")}`, { made: made.length });
      libraryChanged();
    }
    res.json({ made: made.length, failed, remaining: Math.max(0, todo.length - made.length - failed.length), totalWaiting: todo.length });
  });

  const contentContextSql = `
    SELECT x.id,x.chapter_id,x.kind,x.status,x.content,x.source,x.review_note,x.created_at,x.updated_at,u.name author_name,
           c.number chapter_number,c.title chapter_title,b.title book_title,b.medium,s.name subject_name,s.grade_code,bd.short_name board_short,bd.slug board_slug
    FROM chapter_content x
    JOIN curriculum_chapters c ON c.id=x.chapter_id JOIN curriculum_books b ON b.id=c.book_id
    JOIN curriculum_subjects s ON s.id=b.subject_id JOIN curriculum_boards bd ON bd.id=s.board_id
    LEFT JOIN users u ON u.id=x.author_id`;
  const contentJson = (row) => ({
    id: row.id, chapterId: row.chapter_id, kind: row.kind, status: row.status, content: row.content, source: row.source,
    reviewNote: row.review_note, author: row.author_name || "", createdAt: row.created_at, updatedAt: row.updated_at,
    place: { board: row.board_short, boardSlug: row.board_slug, grade: gradeLabel(row.grade_code), gradeCode: row.grade_code, subject: row.subject_name, book: row.book_title, medium: row.medium, chapter: `${row.chapter_number}. ${row.chapter_title}` },
  });

  app.get("/api/curriculum/content", ...superAdmin, async (req, res) => {
    const status = ["draft", "approved", "rejected"].includes(req.query.status) ? req.query.status : "draft";
    const result = await pool.query(`${contentContextSql} WHERE x.status=$1 ORDER BY x.updated_at DESC LIMIT 200`, [status]);
    noStore(res);
    res.json({ items: result.rows.map(contentJson) });
  });

  app.get("/api/curriculum/chapters/:chapterId/content", ...superAdmin, async (req, res) => {
    if (!isUuid(req.params.chapterId)) return bad(res, "Choose a chapter.");
    const [chapter, result, objectives] = await Promise.all([
      pool.query(`${CHAPTER_SQL} WHERE c.id=$1`, [req.params.chapterId]),
      pool.query(`${contentContextSql} WHERE x.chapter_id=$1 ORDER BY x.kind,x.updated_at DESC`, [req.params.chapterId]),
      pool.query("SELECT id,code,text FROM curriculum_objectives WHERE chapter_id=$1 ORDER BY code,created_at", [req.params.chapterId]),
    ]);
    if (!chapter.rowCount) return res.status(404).json({ error: "Chapter not found." });
    noStore(res);
    res.json({ chapter: chapterSummary(chapter.rows[0]), items: result.rows.map(contentJson), objectives: objectives.rows });
  });

  app.post("/api/curriculum/chapters/:chapterId/content", ...superAdmin, async (req, res) => {
    const kind = req.body?.kind;
    if (!isUuid(req.params.chapterId) || !["learn", "practice"].includes(kind)) return bad(res, "Choose Learn or Practice.");
    const objectiveIds = (await pool.query("SELECT id FROM curriculum_objectives WHERE chapter_id=$1", [req.params.chapterId])).rows.map((row) => row.id);
    const checked = kind === "learn" ? normalizeLearnContent(req.body.content) : normalizePracticeContent(req.body.content, objectiveIds);
    if (checked.error) return bad(res, checked.error);
    const saved = await pool.query(
      "INSERT INTO chapter_content(chapter_id,kind,content,source,author_id) VALUES ($1,$2,$3,'manual',$4) RETURNING id",
      [req.params.chapterId, kind, JSON.stringify(checked.content), req.user.id],
    ).catch((error) => (error.code === "23503" ? null : Promise.reject(error)));
    if (!saved) return res.status(404).json({ error: "Chapter not found." });
    await audit(req, "chapter.content.create", "chapter_content", saved.rows[0].id, { kind });
    libraryChanged();
    res.status(201).json({ id: saved.rows[0].id, message: "Saved as a draft." });
  });

  app.patch("/api/curriculum/content/:id", ...superAdmin, async (req, res) => {
    if (!isUuid(req.params.id)) return bad(res, "Choose an item.");
    const item = (await pool.query("SELECT id,chapter_id,kind,author_id FROM chapter_content WHERE id=$1", [req.params.id])).rows[0];
    if (!item) return res.status(404).json({ error: "Item not found." });
    const sets = [];
    const params = [];
    if (req.body?.content !== undefined) {
      const objectiveIds = (await pool.query("SELECT id FROM curriculum_objectives WHERE chapter_id=$1", [item.chapter_id])).rows.map((row) => row.id);
      const checked = item.kind === "learn" ? normalizeLearnContent(req.body.content)
        : item.kind === "practice" ? normalizePracticeContent(req.body.content, objectiveIds) : normalizeTeacherNote(req.body.content);
      if (checked.error) return bad(res, checked.error);
      params.push(JSON.stringify(checked.content));
      sets.push(`content=$${params.length}`);
    }
    const status = req.body?.status;
    if (status !== undefined) {
      if (!["draft", "approved", "rejected"].includes(status)) return bad(res, "Choose approve or reject.");
      params.push(status, req.user.id);
      sets.push(`status=$${params.length - 1}`, `reviewed_by=$${params.length}`, "reviewed_at=NOW()");
    }
    if (req.body?.reviewNote !== undefined) {
      params.push(String(req.body.reviewNote).slice(0, 500));
      sets.push(`review_note=$${params.length}`);
    }
    if (!sets.length) return bad(res, "Nothing to change.");
    params.push(item.id);
    await pool.query(`UPDATE chapter_content SET ${sets.join(",")},updated_at=NOW() WHERE id=$${params.length}`, params);
    // Only the newest approved Learn and Practice are shown; older ones go back to drafts.
    if (status === "approved" && item.kind !== "note") {
      await pool.query("UPDATE chapter_content SET status='draft',updated_at=NOW() WHERE chapter_id=$1 AND kind=$2 AND status='approved' AND id<>$3", [item.chapter_id, item.kind, item.id]);
    }
    if (status && item.kind === "note" && item.author_id) {
      await notify(pool, item.author_id, status === "approved" ? "Your chapter note is live" : "Your chapter note needs changes",
        status === "approved" ? "Families can now read your note in the chapter's Learn tab." : String(req.body.reviewNote || "The reviewer didn't approve this note."));
    }
    await audit(req, `chapter.content.${status || "edit"}`, "chapter_content", item.id, { kind: item.kind });
    libraryChanged();
    res.json({ message: status === "approved" ? "Approved. Learners can see it now." : status === "rejected" ? "Rejected." : "Saved." });
  });

  app.delete("/api/curriculum/content/:id", ...superAdmin, async (req, res) => {
    if (!isUuid(req.params.id)) return bad(res, "Choose an item.");
    const result = await pool.query("DELETE FROM chapter_content WHERE id=$1 RETURNING kind", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Item not found." });
    await audit(req, "chapter.content.delete", "chapter_content", req.params.id, { kind: result.rows[0].kind });
    libraryChanged();
    res.json({ message: "Deleted." });
  });

  /* ================= Phase 4: lesson plans ================= */

  function planBasics(row) {
    const details = row.details || {};
    return {
      id: row.id, title: row.title, status: row.status, lessonType: row.lesson_type, durationMinutes: row.duration_minutes,
      scheduledAt: row.scheduled_at, chapterId: row.chapter_id, topicId: row.topic_id, subjectName: row.subject_name,
      objectiveIds: row.objective_ids || [], customObjectives: details.customObjectives || [], materials: details.materials || [],
      steps: details.steps || [], support: details.support || { struggle: "", challenge: "" }, homework: details.homework || null,
      parentTip: details.parentTip || "", privateNotes: row.private_notes, checkContentId: row.check_content_id,
      batchId: row.batch_id, liveClassId: row.live_class_id, schoolworkItemId: row.schoolwork_item_id,
      aiDrafted: row.ai_drafted, outcome: row.outcome, isSample: row.is_sample, copiedFrom: row.copied_from,
      author: { id: row.author_id, name: row.author_name || "", role: row.author_role },
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  // Full plans with chapter, objectives, learners and their results.
  async function planViews(rows, req) {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const chapterIds = [...new Set(rows.map((row) => row.chapter_id).filter(Boolean))];
    const objectiveIds = [...new Set(rows.flatMap((row) => row.objective_ids || []))];
    const [learners, chapters, objectives, live] = await Promise.all([
      pool.query(
        `SELECT l.plan_id,l.learner_id,l.attendance,l.results,u.name FROM lesson_plan_learners l JOIN users u ON u.id=l.learner_id
         WHERE l.plan_id=ANY($1::uuid[]) ORDER BY u.name`,
        [ids],
      ),
      chapterIds.length ? pool.query(`${CHAPTER_SQL} WHERE c.id=ANY($1::uuid[])`, [chapterIds]) : { rows: [] },
      objectiveIds.length ? pool.query("SELECT id,code,text FROM curriculum_objectives WHERE id=ANY($1::uuid[])", [objectiveIds]) : { rows: [] },
      pool.query("SELECT id,title,scheduled_at,status FROM live_classes WHERE id=ANY($1::uuid[])", [rows.map((row) => row.live_class_id).filter(Boolean)]),
    ]);
    const joined = (await pool.query(
      "SELECT class_id,user_id FROM live_class_attendance WHERE class_id=ANY($1::uuid[]) AND seconds_attended>0",
      [rows.map((row) => row.live_class_id).filter(Boolean)],
    )).rows;
    const visibleLearners = req.user.role === "student" ? new Set([req.user.id]) : null;
    return rows.map((row) => {
      const plan = planBasics(row);
      const chapter = chapters.rows.find((item) => item.id === row.chapter_id);
      plan.chapter = chapter ? chapterSummary(chapter) : null;
      plan.objectives = (row.objective_ids || []).map((id) => objectives.rows.find((item) => item.id === id)).filter(Boolean);
      plan.learners = learners.rows.filter((item) => item.plan_id === row.id && (!visibleLearners || visibleLearners.has(item.learner_id)))
        .map((item) => ({
          id: item.learner_id, name: item.name, attendance: item.attendance,
          joinedLive: row.live_class_id ? joined.some((entry) => entry.class_id === row.live_class_id && entry.user_id === item.learner_id) : null,
          results: item.results || {},
        }));
      const liveClass = live.rows.find((item) => item.id === row.live_class_id);
      plan.liveClass = liveClass ? { id: liveClass.id, title: liveClass.title, scheduledAt: liveClass.scheduled_at, status: liveClass.status } : null;
      plan.canEdit = row.author_id === req.user.id && !["taught", "cancelled"].includes(row.status);
      return row.author_id === req.user.id ? plan : planForFamily(plan);
    });
  }

  async function planRow(id) {
    if (!isUuid(id)) return null;
    return (await pool.query("SELECT p.*,u.name author_name FROM lesson_plans p LEFT JOIN users u ON u.id=p.author_id WHERE p.id=$1", [id])).rows[0] || null;
  }

  async function canViewPlan(req, row) {
    if (row.author_id === req.user.id || row.is_sample) return true;
    if (req.user.role === "system") return true;
    if (req.user.role === "admin") return row.tenant_id === req.user.tenant_id;
    if (!["scheduled", "taught", "missed"].includes(row.status)) return false;
    const learners = (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [row.id])).rows.map((item) => item.learner_id);
    for (const learnerId of learners) if (await canAccessFamilyLearner(req, learnerId)) return true;
    return false;
  }

  // Missed lessons: scheduled, not marked taught 2 hours after the end.
  async function sweepMissed() {
    const missed = await pool.query(
      `UPDATE lesson_plans SET status='missed',updated_at=NOW()
       WHERE status='scheduled' AND scheduled_at + ((duration_minutes + 120) * INTERVAL '1 minute') < NOW()
       RETURNING id,author_id,title`,
    );
    for (const plan of missed.rows) {
      if (!plan.author_id) continue;
      await notify(pool, plan.author_id, "Lesson needs rescheduling", `"${plan.title}" wasn't marked as taught. Open Lesson plans to reschedule it or mark it as taught.`);
      broadcast({ type: "lesson-plans-updated", userId: plan.author_id });
    }
    if (missed.rowCount) await pool.query("UPDATE lesson_plans SET missed_notified_at=NOW() WHERE id=ANY($1::uuid[])", [missed.rows.map((row) => row.id)]);
    // On the day: remind the learner a few hours before.
    const soon = await pool.query(
      `UPDATE lesson_plans SET reminded_at=NOW()
       WHERE status='scheduled' AND reminded_at IS NULL AND scheduled_at > NOW() AND scheduled_at < NOW() + INTERVAL '3 hours'
       RETURNING id,title,scheduled_at`,
    );
    for (const plan of soon.rows) {
      const learners = (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [plan.id])).rows;
      for (const { learner_id: learnerId } of learners) {
        await notify(pool, learnerId, "Lesson today", `${plan.title} · ${whenText(plan.scheduled_at)}`);
        broadcast({ type: "lesson-plans-updated", userId: learnerId });
      }
    }
  }
  const sweepTimer = setInterval(() => sweepMissed().catch((error) => console.error("Missed-lesson check failed:", error.message)), 10 * 60 * 1000);
  sweepTimer.unref?.();

  // Learners the signed-in person may plan for.
  async function plannableLearners(req) {
    if (req.user.role === "parent") {
      return (await pool.query(
        `SELECT u.id,u.name,fa.profile->'academicProfile' academic FROM family_links f JOIN users u ON u.id=f.learner_id
         LEFT JOIN family_account_applications fa ON fa.user_id=u.id AND fa.role='student'
         WHERE f.guardian_id=$1 AND f.revoked_at IS NULL AND u.role='student' ORDER BY u.name`,
        [req.user.id],
      )).rows;
    }
    if (["teacher", "tutor"].includes(req.user.role)) {
      return (await pool.query(
        `SELECT u.id,u.name,fa.profile->'academicProfile' academic FROM educator_connection_requests e JOIN users u ON u.id=e.learner_id
         LEFT JOIN family_account_applications fa ON fa.user_id=u.id AND fa.role='student'
         WHERE e.teacher_id=$1 AND e.status='accepted' ORDER BY u.name`,
        [req.user.id],
      )).rows;
    }
    return [];
  }

  const learnerOption = (row) => {
    const academic = row.academic || {};
    return {
      id: row.id, name: row.name, board: academic.board || "", boardSlug: academic.boardSlug || null, grade: academic.grade || "",
      gradeCode: academic.gradeCode || null, medium: academic.medium || "", group: academic.group || "",
      subjectIds: Array.isArray(academic.subjectIds) ? academic.subjectIds : [], subjects: Array.isArray(academic.subjects) ? academic.subjects : [],
    };
  };

  app.get("/api/lesson-plans/options", authenticate, requireRole("teacher", "tutor", "parent", "system"), async (req, res) => {
    const learners = (await plannableLearners(req)).map(learnerOption);
    const subjectIds = [...new Set(learners.flatMap((learner) => learner.subjectIds))].filter(isUuid);
    const [subjects, batches, liveClasses] = await Promise.all([
      subjectIds.length ? pool.query(
        `SELECT s.id,s.name,s.grade_code,bd.short_name board FROM curriculum_subjects s JOIN curriculum_boards bd ON bd.id=s.board_id
         WHERE s.id=ANY($1::uuid[]) AND s.status='approved'`,
        [subjectIds],
      ) : { rows: [] },
      ["teacher", "tutor"].includes(req.user.role)
        ? pool.query(
          `SELECT b.id,b.name,COALESCE(array_agg(m.learner_id) FILTER (WHERE m.learner_id IS NOT NULL),'{}') learner_ids
           FROM educator_batches b LEFT JOIN educator_batch_members m ON m.batch_id=b.id WHERE b.teacher_id=$1 GROUP BY b.id ORDER BY b.name`,
          [req.user.id],
        ) : { rows: [] },
      ["teacher", "tutor"].includes(req.user.role)
        ? pool.query(
          "SELECT id,title,subject,scheduled_at FROM live_classes WHERE teacher_id=$1 AND status IN ('scheduled','live') AND scheduled_at > NOW() - INTERVAL '1 day' ORDER BY scheduled_at LIMIT 50",
          [req.user.id],
        ) : { rows: [] },
    ]);
    noStore(res);
    res.json({
      learners,
      subjects: subjects.rows.map((row) => ({ id: row.id, name: row.name, grade: gradeLabel(row.grade_code), board: row.board })),
      batches: batches.rows.map((row) => ({ id: row.id, name: row.name, learnerIds: row.learner_ids })),
      liveClasses: liveClasses.rows.map((row) => ({ id: row.id, title: row.title, subject: row.subject, scheduledAt: row.scheduled_at })),
      lessonTypes,
      canMakeSamples: req.user.role === "system",
    });
  });

  // Chapters of a subject, with objectives and Practice quizzes, for the plan form.
  app.get("/api/lesson-plans/chapters", authenticate, requireRole("teacher", "tutor", "parent", "system"), async (req, res) => {
    if (!isUuid(req.query.subjectId)) return bad(res, "Choose a subject.");
    const books = (await pool.query(
      "SELECT id,title,medium FROM curriculum_books WHERE subject_id=$1 AND status='approved' ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],medium),title",
      [req.query.subjectId],
    )).rows;
    const chapters = (await pool.query(
      "SELECT id,book_id,number,title FROM curriculum_chapters WHERE book_id=ANY($1::uuid[]) AND status='approved' ORDER BY number",
      [books.map((book) => book.id)],
    )).rows;
    const ids = chapters.map((row) => row.id);
    const [{ topics, objectives }, quizzes] = await Promise.all([
      chapterDetails(ids),
      pool.query("SELECT id,chapter_id,jsonb_array_length(content->'questions') questions FROM chapter_content WHERE chapter_id=ANY($1::uuid[]) AND kind='practice' AND status='approved'", [ids]),
    ]);
    noStore(res);
    res.json({
      books: books.map((book) => ({
        id: book.id, title: book.title, medium: book.medium,
        chapters: chapters.filter((row) => row.book_id === book.id).map((row) => ({
          id: row.id, number: row.number, title: row.title,
          topics: topics.filter((item) => item.chapter_id === row.id).map((item) => ({ id: item.id, title: item.title })),
          objectives: objectives.filter((item) => item.chapter_id === row.id).map((item) => ({ id: item.id, code: item.code, text: item.text })),
          quizzes: quizzes.rows.filter((item) => item.chapter_id === row.id).map((item) => ({ id: item.id, questions: item.questions })),
        })),
      })),
    });
  });

  // Checks the learners, chapter, objectives, quiz, batch and live class against what this person may use.
  async function checkPlanLinks(req, plan) {
    let learnerIds = plan.learnerIds;
    if (req.user.role === "system") {
      if (learnerIds.length || plan.batchId || plan.liveClassId) return { error: "Sample plans don't have learners." };
    } else {
      if (plan.batchId) {
        const batch = await pool.query(
          "SELECT COALESCE(array_agg(m.learner_id) FILTER (WHERE m.learner_id IS NOT NULL),'{}') ids FROM educator_batches b LEFT JOIN educator_batch_members m ON m.batch_id=b.id WHERE b.id=$1 AND b.teacher_id=$2 GROUP BY b.id",
          [plan.batchId, req.user.id],
        );
        if (!batch.rowCount) return { error: "That batch isn't yours." };
        learnerIds = [...new Set([...learnerIds, ...batch.rows[0].ids])];
      }
      const allowed = new Set((await plannableLearners(req)).map((row) => row.id));
      if (learnerIds.some((id) => !allowed.has(id))) return { error: "You can only plan for your own children or connected learners." };
    }
    if (plan.chapterId) {
      const row = await chapterRow(plan.chapterId, req);
      if (!row) return { error: "That chapter isn't available." };
      const objectives = new Set((await pool.query("SELECT id FROM curriculum_objectives WHERE chapter_id=$1 AND status='approved'", [plan.chapterId])).rows.map((item) => item.id));
      if (plan.objectiveIds.some((id) => !objectives.has(id))) return { error: "One of the objectives isn't part of this chapter." };
      if (plan.topicId && !(await pool.query("SELECT 1 FROM curriculum_topics WHERE id=$1 AND chapter_id=$2", [plan.topicId, plan.chapterId])).rowCount) return { error: "That topic isn't part of this chapter." };
      if (plan.checkContentId && !(await pool.query("SELECT 1 FROM chapter_content WHERE id=$1 AND chapter_id=$2 AND kind='practice' AND status='approved'", [plan.checkContentId, plan.chapterId])).rowCount) {
        return { error: "That Practice quiz isn't part of this chapter." };
      }
      plan.subjectName = row.subject_name;
    } else if (plan.objectiveIds.length || plan.topicId || plan.checkContentId) {
      return { error: "Choose the chapter first." };
    } else if (!plan.subjectName) {
      return { error: "Choose a chapter, or type the subject." };
    }
    if (plan.liveClassId && !(await pool.query("SELECT 1 FROM live_classes WHERE id=$1 AND teacher_id=$2", [plan.liveClassId, req.user.id])).rowCount) {
      return { error: "That live class isn't yours." };
    }
    return { learnerIds };
  }

  const planDetails = (plan) => JSON.stringify({
    customObjectives: plan.customObjectives, materials: plan.materials, steps: plan.steps, support: plan.support,
    homework: plan.homework, parentTip: plan.parentTip,
  });

  async function saveLearners(db, planId, learnerIds) {
    await db.query("DELETE FROM lesson_plan_learners WHERE plan_id=$1 AND NOT (learner_id=ANY($2::int[]))", [planId, learnerIds]);
    for (const learnerId of learnerIds) {
      await db.query("INSERT INTO lesson_plan_learners(plan_id,learner_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [planId, learnerId]);
    }
  }

  // Parents of the plan's learners (and the learners) for notifications.
  async function familyOf(learnerIds) {
    if (!learnerIds.length) return [];
    return (await pool.query(
      `SELECT u.id learner_id,u.name learner_name,f.guardian_id FROM users u
       LEFT JOIN family_links f ON f.learner_id=u.id AND f.revoked_at IS NULL WHERE u.id=ANY($1::int[])`,
      [learnerIds],
    )).rows;
  }

  const whenText = (iso) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });

  // Homework from a plan goes into Schoolwork, under the author's "Lesson plan homework" course.
  async function syncHomework(db, req, planId, plan, learnerIds, scheduledAt) {
    const row = (await db.query("SELECT schoolwork_item_id FROM lesson_plans WHERE id=$1", [planId])).rows[0];
    if (!plan.homework || !learnerIds.length || !scheduledAt) return;
    const due = plan.homework.dueAt || new Date(new Date(scheduledAt).getTime() + 3 * 86400000).toISOString();
    const description = `${plan.homework.details || ""}\n\nFrom the lesson "${plan.title}".`.trim();
    let itemId = row?.schoolwork_item_id;
    if (itemId) {
      await db.query("UPDATE schoolwork_items SET title=$1,description=$2,due_at=$3 WHERE id=$4", [plan.homework.title, description, due, itemId]);
    } else {
      const code = `LP-HW-${req.user.id}`;
      let course = (await db.query("SELECT id FROM learning_courses WHERE tenant_id=$1 AND course_code=$2", [req.user.tenant_id, code])).rows[0];
      if (!course) {
        course = (await db.query(
          `INSERT INTO learning_courses(id,tenant_id,course_code,title,subject,grade,curriculum,description,created_by,status)
           VALUES ($1,$2,$3,'Lesson plan homework','Homework','Mixed','Lesson plans','Homework set from lesson plans.',$4,'draft') RETURNING id`,
          [crypto.randomUUID(), req.user.tenant_id, code, req.user.id],
        )).rows[0];
        await db.query("INSERT INTO learning_course_staff(course_id,staff_user_id,assigned_by) VALUES ($1,$2,$2) ON CONFLICT DO NOTHING", [course.id, req.user.id]);
      }
      itemId = crypto.randomUUID();
      await db.query(
        `INSERT INTO schoolwork_items(id,tenant_id,course_id,created_by,kind,title,description,due_at,max_score)
         VALUES ($1,$2,$3,$4,'assignment',$5,$6,$7,10)`,
        [itemId, req.user.tenant_id, course.id, req.user.id, plan.homework.title, description, due],
      );
      await db.query("UPDATE lesson_plans SET schoolwork_item_id=$1 WHERE id=$2", [itemId, planId]);
    }
    for (const learnerId of learnerIds) {
      await db.query("INSERT INTO schoolwork_recipients(item_id,tenant_id,learner_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [itemId, req.user.tenant_id, learnerId]);
    }
  }

  app.get("/api/lesson-plans", authenticate, async (req, res) => {
    await sweepMissed().catch(() => {});
    const view = String(req.query.view || "mine");
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) return bad(res, "Choose valid dates.");
    let rows;
    if (view === "samples") {
      rows = (await pool.query("SELECT p.*,u.name author_name FROM lesson_plans p LEFT JOIN users u ON u.id=p.author_id WHERE p.is_sample ORDER BY p.updated_at DESC LIMIT 200")).rows;
    } else if (view === "learner") {
      const learner = await learnerFrom(req, req.query.learnerId, { required: true });
      if (learner.error) return res.status(learner.status).json({ error: learner.error });
      rows = (await pool.query(
        `SELECT p.*,u.name author_name FROM lesson_plans p JOIN lesson_plan_learners l ON l.plan_id=p.id AND l.learner_id=$1
         LEFT JOIN users u ON u.id=p.author_id
         WHERE (p.status IN ('scheduled','taught','missed') OR p.author_id=$2)
           AND ($3::timestamptz IS NULL OR p.scheduled_at>=$3) AND ($4::timestamptz IS NULL OR p.scheduled_at<$4)
         ORDER BY p.scheduled_at DESC NULLS LAST,p.created_at DESC LIMIT 300`,
        [learner.id, req.user.id, from, to],
      )).rows;
    } else if (view === "academy") {
      if (!["admin", "system"].includes(req.user.role)) return res.status(403).json({ error: "Admins only." });
      rows = (await pool.query(
        `SELECT p.*,u.name author_name FROM lesson_plans p LEFT JOIN users u ON u.id=p.author_id
         WHERE NOT p.is_sample AND ($1::int IS NULL OR p.tenant_id=$1) AND p.status<>'draft'
         ORDER BY p.scheduled_at DESC NULLS LAST LIMIT 300`,
        [req.user.role === "system" ? null : req.user.tenant_id],
      )).rows;
    } else {
      rows = (await pool.query(
        `SELECT p.*,u.name author_name FROM lesson_plans p LEFT JOIN users u ON u.id=p.author_id
         WHERE p.author_id=$1 AND ($2::timestamptz IS NULL OR p.scheduled_at IS NULL OR p.scheduled_at>=$2)
           AND ($3::timestamptz IS NULL OR p.scheduled_at IS NULL OR p.scheduled_at<$3)
         ORDER BY p.scheduled_at NULLS FIRST,p.updated_at DESC LIMIT 300`,
        [req.user.id, from, to],
      )).rows;
    }
    noStore(res);
    res.json({ plans: await planViews(rows, req) });
  });

  app.get("/api/lesson-plans/:id", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || !await canViewPlan(req, row)) return res.status(404).json({ error: "Lesson plan not found." });
    const [plan] = await planViews([row], req);
    noStore(res);
    res.json({ plan });
  });

  const planAuthors = ["teacher", "tutor", "parent", "system"];

  app.post("/api/lesson-plans", authenticate, requireRole(...planAuthors), async (req, res) => {
    if (!planAuthors.includes(req.user.role)) return res.status(403).json({ error: "Only teachers, tutors, parents and the Super Admin make lesson plans." });
    const checked = normalizeLessonPlan(req.body);
    if (checked.error) return bad(res, checked.error);
    const plan = checked.plan;
    const links = await checkPlanLinks(req, plan);
    if (links.error) return bad(res, links.error);
    const sample = req.user.role === "system";
    const saved = await pool.query(
      `INSERT INTO lesson_plans(tenant_id,author_id,author_role,is_sample,title,lesson_type,duration_minutes,scheduled_at,chapter_id,topic_id,
         subject_name,objective_ids,details,private_notes,check_content_id,batch_id,live_class_id,ai_drafted,copied_from)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
      [sample ? null : req.user.tenant_id, req.user.id, req.user.role, sample, plan.title, plan.lessonType, plan.durationMinutes,
        plan.scheduledAt, plan.chapterId, plan.topicId, plan.subjectName || "", plan.objectiveIds, planDetails(plan), plan.privateNotes,
        plan.checkContentId, plan.batchId, plan.liveClassId, plan.aiDrafted, isUuid(req.body.copiedFrom) ? req.body.copiedFrom : null],
    );
    await saveLearners(pool, saved.rows[0].id, links.learnerIds);
    await audit(req, "lesson_plan.create", "lesson_plan", saved.rows[0].id, { sample, aiDrafted: plan.aiDrafted });
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.status(201).json({ id: saved.rows[0].id, message: sample ? "Sample plan saved." : "Lesson plan saved as a draft." });
  });

  app.put("/api/lesson-plans/:id", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id) return res.status(404).json({ error: "Lesson plan not found." });
    if (["taught", "cancelled"].includes(row.status)) return res.status(409).json({ error: "This lesson is finished, so it can't be changed. Copy it instead." });
    const checked = normalizeLessonPlan(req.body);
    if (checked.error) return bad(res, checked.error);
    const plan = checked.plan;
    const links = await checkPlanLinks(req, plan);
    if (links.error) return bad(res, links.error);
    if (row.status !== "draft" && (!plan.scheduledAt || !links.learnerIds.length)) return bad(res, "A scheduled lesson needs a date and at least one learner.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE lesson_plans SET title=$1,lesson_type=$2,duration_minutes=$3,scheduled_at=$4,chapter_id=$5,topic_id=$6,subject_name=$7,
           objective_ids=$8,details=$9,private_notes=$10,check_content_id=$11,batch_id=$12,live_class_id=$13,
           ai_drafted=ai_drafted OR $14,reminded_at=CASE WHEN scheduled_at IS DISTINCT FROM $4::timestamptz THEN NULL ELSE reminded_at END,status=CASE WHEN status='missed' AND $4::timestamptz > NOW() THEN 'scheduled' ELSE status END,updated_at=NOW()
         WHERE id=$15`,
        [plan.title, plan.lessonType, plan.durationMinutes, plan.scheduledAt, plan.chapterId, plan.topicId, plan.subjectName || "",
          plan.objectiveIds, planDetails(plan), plan.privateNotes, plan.checkContentId, plan.batchId, plan.liveClassId, plan.aiDrafted, row.id],
      );
      await saveLearners(client, row.id, links.learnerIds);
      if (row.status !== "draft") await syncHomework(client, req, row.id, plan, links.learnerIds, plan.scheduledAt);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(req, "lesson_plan.update", "lesson_plan", row.id);
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.json({ message: "Lesson plan saved." });
  });

  app.post("/api/lesson-plans/:id/schedule", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id || row.is_sample) return res.status(404).json({ error: "Lesson plan not found." });
    if (!["draft", "scheduled", "missed"].includes(row.status)) return res.status(409).json({ error: "This lesson can't be scheduled now." });
    const when = req.body?.scheduledAt ? new Date(req.body.scheduledAt) : row.scheduled_at ? new Date(row.scheduled_at) : null;
    if (!when || Number.isNaN(when.getTime())) return bad(res, "Choose the date and time of the lesson.");
    const learnerIds = (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [row.id])).rows.map((item) => item.learner_id);
    if (!learnerIds.length) return bad(res, "Choose at least one learner before scheduling.");
    const plan = planBasics(row);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE lesson_plans SET status='scheduled',scheduled_at=$1,missed_notified_at=NULL,reminded_at=NULL,updated_at=NOW() WHERE id=$2", [when.toISOString(), row.id]);
      await syncHomework(client, req, row.id, plan, learnerIds, when.toISOString());
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const family = await familyOf(learnerIds);
    const told = new Set();
    for (const member of family) {
      const message = `${row.title} · ${whenText(when)}${req.user.role === "parent" ? "" : ` · with ${req.user.name}`}`;
      if (member.guardian_id && member.guardian_id !== req.user.id && !told.has(member.guardian_id)) {
        told.add(member.guardian_id);
        await notify(pool, member.guardian_id, `New lesson for ${member.learner_name}`, message);
        broadcast({ type: "lesson-plans-updated", userId: member.guardian_id });
      }
      if (!told.has(member.learner_id)) {
        told.add(member.learner_id);
        await notify(pool, member.learner_id, "New lesson planned", message);
        broadcast({ type: "lesson-plans-updated", userId: member.learner_id });
      }
    }
    await audit(req, "lesson_plan.schedule", "lesson_plan", row.id, { scheduledAt: when.toISOString(), learners: learnerIds.length });
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.json({ message: `Scheduled for ${whenText(when)}. Families were told.` });
  });

  app.post("/api/lesson-plans/:id/taught", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id || row.is_sample) return res.status(404).json({ error: "Lesson plan not found." });
    if (!["scheduled", "missed"].includes(row.status)) return res.status(409).json({ error: "Schedule the lesson before marking it as taught." });
    const result = req.body?.result;
    if (!["well", "again"].includes(result)) return bad(res, "Choose how the lesson went.");
    const parentNote = String(req.body?.parentNote || "").trim().slice(0, 1500);
    const learners = (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [row.id])).rows.map((item) => item.learner_id);
    const attendance = req.body?.attendance && typeof req.body.attendance === "object" ? req.body.attendance : {};
    const marks = req.body?.objectiveResults && typeof req.body.objectiveResults === "object" ? req.body.objectiveResults : {};
    for (const learnerId of learners) {
      const value = attendance[learnerId];
      if (value !== undefined && !["present", "absent"].includes(value)) return bad(res, "Mark each learner present or absent.");
      for (const [objectiveId, status] of Object.entries(marks[learnerId] || {})) {
        if (!(row.objective_ids || []).includes(objectiveId) || !objectiveStatuses.includes(status)) return bad(res, "Mark each objective as met, partly or not yet.");
      }
    }
    const client = await pool.connect();
    let summary = {};
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE lesson_plans SET status='taught',outcome=$1,updated_at=NOW() WHERE id=$2",
        [JSON.stringify({ result, parentNote, taughtAt: new Date().toISOString() }), row.id],
      );
      for (const learnerId of learners) {
        const present = attendance[learnerId] !== "absent";
        await client.query("UPDATE lesson_plan_learners SET attendance=$1,results=$2 WHERE plan_id=$3 AND learner_id=$4", [present ? "present" : "absent", JSON.stringify(present ? marks[learnerId] || {} : {}), row.id, learnerId]);
        if (!present) continue;
        if (row.chapter_id) {
          await client.query(
            `INSERT INTO chapter_progress(learner_id,chapter_id,tenant_id,taught_at) VALUES ($1,$2,$3,NOW())
             ON CONFLICT (learner_id,chapter_id) DO UPDATE SET taught_at=NOW(),last_activity_at=NOW()`,
            [learnerId, row.chapter_id, req.user.tenant_id],
          );
        }
        const own = marks[learnerId] || {};
        for (const [objectiveId, status] of Object.entries(own)) {
          await client.query(
            `INSERT INTO learner_objective_results(learner_id,objective_id,status,source,plan_id,updated_by) VALUES ($1,$2,$3,'lesson',$4,$5)
             ON CONFLICT (learner_id,objective_id) DO UPDATE SET status=EXCLUDED.status,source='lesson',plan_id=EXCLUDED.plan_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
            [learnerId, objectiveId, status, row.id, req.user.id],
          );
        }
        summary[learnerId] = { met: Object.values(own).filter((status) => status === "met").length, total: (row.objective_ids || []).length };
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const family = await familyOf(learners);
    const told = new Set();
    for (const member of family) {
      const own = summary[member.learner_id];
      const goals = own?.total ? ` ${member.learner_name} met ${own.met} of ${own.total} goals.` : "";
      if (member.guardian_id && member.guardian_id !== req.user.id && !told.has(`g${member.guardian_id}:${member.learner_id}`)) {
        told.add(`g${member.guardian_id}:${member.learner_id}`);
        await notify(pool, member.guardian_id, `Lesson taught: ${row.title}`, `${own ? "" : `${member.learner_name} was marked absent. `}${goals}${parentNote ? ` Note: ${parentNote}` : ""}`.trim() || "The lesson was taught.");
        broadcast({ type: "lesson-plans-updated", userId: member.guardian_id });
      }
      if (!told.has(`l${member.learner_id}`)) {
        told.add(`l${member.learner_id}`);
        if (own) await notify(pool, member.learner_id, "Well done!", own.total ? `You met ${own.met} of ${own.total} goals in "${row.title}".` : `You finished "${row.title}".`);
        broadcast({ type: "lesson-plans-updated", userId: member.learner_id });
      }
    }
    await audit(req, "lesson_plan.taught", "lesson_plan", row.id, { result });
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    const needsMore = result === "again" || Object.values(marks).some((own) => Object.values(own).some((status) => status !== "met"));
    res.json({ message: "Marked as taught. Families can see the result.", revisionOffered: needsMore });
  });

  async function copyPlan(req, row, overrides = {}) {
    const plan = planBasics(row);
    const copy = {
      ...plan, ...overrides, scheduledAt: overrides.scheduledAt ?? null, aiDrafted: false,
      learnerIds: overrides.learnerIds ?? (row.author_id === req.user.id ? (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [row.id])).rows.map((item) => item.learner_id) : []),
      batchId: row.author_id === req.user.id ? plan.batchId : null, liveClassId: null,
      privateNotes: row.author_id === req.user.id ? plan.privateNotes : "",
      checkContentId: plan.checkContentId,
    };
    const checked = normalizeLessonPlan(copy);
    if (checked.error) return { error: checked.error };
    const links = await checkPlanLinks(req, checked.plan);
    if (links.error) return { error: links.error };
    const sample = req.user.role === "system";
    const saved = await pool.query(
      `INSERT INTO lesson_plans(tenant_id,author_id,author_role,is_sample,title,lesson_type,duration_minutes,scheduled_at,chapter_id,topic_id,
         subject_name,objective_ids,details,private_notes,check_content_id,batch_id,live_class_id,ai_drafted,copied_from)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NULL,false,$17) RETURNING id`,
      [sample ? null : req.user.tenant_id, req.user.id, req.user.role, sample, checked.plan.title, checked.plan.lessonType, checked.plan.durationMinutes,
        checked.plan.scheduledAt, checked.plan.chapterId, checked.plan.topicId, checked.plan.subjectName || "", checked.plan.objectiveIds,
        planDetails(checked.plan), checked.plan.privateNotes, checked.plan.checkContentId, checked.plan.batchId, row.id],
    );
    await saveLearners(pool, saved.rows[0].id, links.learnerIds);
    return { id: saved.rows[0].id };
  }

  app.post("/api/lesson-plans/:id/copy", authenticate, requireRole(...planAuthors), async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || !(row.author_id === req.user.id || row.is_sample)) return res.status(404).json({ error: "Lesson plan not found." });
    const learnerIds = Array.isArray(req.body?.learnerIds) ? req.body.learnerIds.map(Number) : undefined;
    const made = await copyPlan(req, row, { ...(learnerIds ? { learnerIds } : {}), title: row.is_sample ? row.title : `${row.title} (copy)`.slice(0, 160) });
    if (made.error) return bad(res, made.error);
    await audit(req, "lesson_plan.copy", "lesson_plan", made.id, { from: row.id });
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.status(201).json({ id: made.id, message: "Copied as a new draft." });
  });

  // After a lesson that needs another go: a revision draft for the objectives not yet met.
  app.post("/api/lesson-plans/:id/revision", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id || row.status !== "taught") return res.status(404).json({ error: "Lesson plan not found." });
    // An objective needs revision unless every learner who was there met it in this lesson.
    const marked = (await pool.query("SELECT results FROM lesson_plan_learners WHERE plan_id=$1 AND attendance='present'", [row.id])).rows.map((item) => item.results || {});
    const notMet = (row.objective_ids || []).filter((id) => !marked.length || marked.some((results) => results[id] !== "met"));
    const made = await copyPlan(req, row, {
      title: `Revision: ${row.title}`.slice(0, 160), lessonType: "revision", objectiveIds: notMet.length ? notMet : row.objective_ids,
      steps: defaultSteps(row.duration_minutes).map((step, index) => (index === 1 ? { ...step, title: "Re-teach", detail: "Explain the idea again in a new way, with a fresh example." } : step)),
      homework: null,
    });
    if (made.error) return bad(res, made.error);
    await audit(req, "lesson_plan.revision", "lesson_plan", made.id, { from: row.id });
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.status(201).json({ id: made.id, message: "Revision plan drafted. Check it and schedule it." });
  });

  app.post("/api/lesson-plans/:id/cancel", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id || row.is_sample) return res.status(404).json({ error: "Lesson plan not found." });
    if (!["draft", "scheduled", "missed"].includes(row.status)) return res.status(409).json({ error: "This lesson can't be cancelled." });
    await pool.query("UPDATE lesson_plans SET status='cancelled',updated_at=NOW() WHERE id=$1", [row.id]);
    if (row.status !== "draft") {
      const learners = (await pool.query("SELECT learner_id FROM lesson_plan_learners WHERE plan_id=$1", [row.id])).rows.map((item) => item.learner_id);
      const told = new Set();
      for (const member of await familyOf(learners)) {
        for (const userId of [member.guardian_id, member.learner_id]) {
          if (!userId || userId === req.user.id || told.has(userId)) continue;
          told.add(userId);
          await notify(pool, userId, "Lesson cancelled", `${row.title}${row.scheduled_at ? ` · ${whenText(row.scheduled_at)}` : ""}`);
          broadcast({ type: "lesson-plans-updated", userId });
        }
      }
    }
    await audit(req, "lesson_plan.cancel", "lesson_plan", row.id);
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.json({ message: "Lesson cancelled." });
  });

  app.delete("/api/lesson-plans/:id", authenticate, async (req, res) => {
    const row = await planRow(req.params.id);
    if (!row || row.author_id !== req.user.id) return res.status(404).json({ error: "Lesson plan not found." });
    if (!["draft", "cancelled"].includes(row.status) && !row.is_sample) return res.status(409).json({ error: "Only drafts and cancelled lessons can be deleted." });
    await pool.query("DELETE FROM lesson_plans WHERE id=$1", [row.id]);
    await audit(req, "lesson_plan.delete", "lesson_plan", row.id);
    broadcast({ type: "lesson-plans-updated", userId: req.user.id });
    res.json({ message: "Deleted." });
  });

  // AI fills in the plan form. It gets the class, subject, chapter and objectives — never a child's name or details.
  app.post("/api/lesson-plans/ai-draft", authenticate, requireRole(...planAuthors), aiLimit, async (req, res) => {
    const durationMinutes = Number(req.body?.durationMinutes) || 40;
    const lessonType = lessonTypes.includes(req.body?.lessonType) ? req.body.lessonType : "live";
    let ctx = { lessonType, durationMinutes, learnerCount: Math.max(1, Math.min(60, Number(req.body?.learnerCount) || 1)) };
    if (req.body?.chapterId) {
      const row = await chapterRow(req.body.chapterId, req);
      if (!row) return bad(res, "Choose the chapter again.");
      const objectiveIds = (Array.isArray(req.body.objectiveIds) ? req.body.objectiveIds : []).filter(isUuid);
      const objectives = objectiveIds.length ? (await pool.query("SELECT text FROM curriculum_objectives WHERE id=ANY($1::uuid[]) AND chapter_id=$2", [objectiveIds, row.id])).rows.map((item) => item.text) : [];
      const topic = isUuid(req.body.topicId) ? (await pool.query("SELECT title FROM curriculum_topics WHERE id=$1 AND chapter_id=$2", [req.body.topicId, row.id])).rows[0]?.title : "";
      ctx = { ...ctx, board: row.board_name, grade: gradeLabel(row.grade_code), subject: row.subject_name, chapterTitle: `${row.number}. ${row.title}`, topic, objectives };
    } else {
      const subject = String(req.body?.subjectName || "").trim().slice(0, 120);
      if (!subject) return bad(res, "Choose a chapter, or type the subject.");
      ctx = { ...ctx, subject };
    }
    const custom = (Array.isArray(req.body?.customObjectives) ? req.body.customObjectives : []).map((item) => String(item).slice(0, 300)).filter(Boolean).slice(0, 10);
    ctx.objectives = [...(ctx.objectives || []), ...custom];
    const parsed = await askJson(req, {
      system: lessonPlanSystemPrompt, prompt: lessonPlanContext(ctx), agent: "lesson_planner", subject: ctx.subject || "",
      options: { maxTokens: 2500, maxChars: 20000, temperature: 0.5 },
      parse: (reply) => parseAiLessonPlan(reply, durationMinutes),
    });
    if (parsed.error) return res.status(502).json({ error: parsed.error });
    res.json({ draft: parsed.draft, message: "AI draft: check everything before sharing." });
  });

  /* ================= Phase 5: the learner's week ================= */

  app.get("/api/learning/week", authenticate, async (req, res) => {
    await sweepMissed().catch(() => {});
    const learner = await learnerFrom(req, req.query.learnerId, { required: true });
    if (learner.error) return res.status(learner.status).json({ error: learner.error });
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start || "")) ? new Date(`${req.query.start}T00:00:00+05:00`) : null;
    if (!start || Number.isNaN(start.getTime())) return bad(res, "Choose the week.");
    const end = new Date(start.getTime() + 7 * 86400000);
    const startDate = req.query.start;
    const endDate = new Date(end.getTime() + 5 * 3600000).toISOString().slice(0, 10);
    const [lessons, family, own, homework, live] = await Promise.all([
      pool.query(
        `SELECT p.*,u.name author_name FROM lesson_plans p JOIN lesson_plan_learners l ON l.plan_id=p.id AND l.learner_id=$1
         LEFT JOIN users u ON u.id=p.author_id
         WHERE p.status IN ('scheduled','taught','missed') AND p.scheduled_at>=$2 AND p.scheduled_at<$3 ORDER BY p.scheduled_at`,
        [learner.id, start, end],
      ),
      pool.query(
        `SELECT id,title,subject,topic,study_date::text AS day,duration_minutes,status,notes FROM family_study_plans
         WHERE learner_id=$1 AND study_date>=$2::date AND study_date<$3::date ORDER BY study_date`,
        [learner.id, startDate, endDate],
      ),
      pool.query(
        `SELECT id,title,planned_for::text AS day,planned_minutes,status FROM learning_study_plan_items
         WHERE learner_id=$1 AND planned_for>=$2::date AND planned_for<$3::date ORDER BY planned_for`,
        [learner.id, startDate, endDate],
      ),
      pool.query(
        `SELECT i.id,i.title,i.due_at,
                (SELECT s.status FROM schoolwork_submissions s WHERE s.item_id=i.id AND s.learner_id=r.learner_id ORDER BY s.submission_number DESC LIMIT 1) submission
         FROM schoolwork_recipients r JOIN schoolwork_items i ON i.id=r.item_id
         WHERE r.learner_id=$1 AND i.status='published' AND i.due_at>=$2 AND i.due_at<$3 ORDER BY i.due_at`,
        [learner.id, start, end],
      ),
      pool.query(
        `SELECT c.id,c.title,c.subject,c.scheduled_at,c.duration_minutes,c.status FROM live_classes c
         JOIN live_class_participants p ON p.class_id=c.id AND p.user_id=$1
         WHERE c.status<>'cancelled' AND c.scheduled_at>=$2 AND c.scheduled_at<$3 ORDER BY c.scheduled_at`,
        [learner.id, start, end],
      ),
    ]);
    const plans = await planViews(lessons.rows, req);
    const linkedLive = new Set(plans.map((plan) => plan.liveClass?.id).filter(Boolean));
    noStore(res);
    res.json({
      learner: { id: learner.id, name: (await learnerAcademic(learner.id))?.name || "" },
      start: startDate,
      items: [
        ...plans.map((plan) => ({ kind: "lesson", id: plan.id, title: plan.title, at: plan.scheduledAt, minutes: plan.durationMinutes, status: plan.status, detail: [plan.chapter ? `${plan.chapter.subject.name} · Ch ${plan.chapter.number}` : plan.subjectName, plan.author.name].filter(Boolean).join(" · "), plan })),
        ...family.rows.map((row) => ({ kind: "study", id: row.id, title: row.title, day: row.day, minutes: row.duration_minutes, status: row.status, detail: [row.subject, row.topic].filter(Boolean).join(" · ") })),
        ...own.rows.map((row) => ({ kind: "self", id: row.id, title: row.title, day: row.day, minutes: row.planned_minutes, status: row.status, detail: "Self-study" })),
        ...homework.rows.map((row) => ({ kind: "homework", id: row.id, title: row.title, at: row.due_at, status: row.submission || "assigned", detail: "Homework due" })),
        ...live.rows.filter((row) => !linkedLive.has(row.id)).map((row) => ({ kind: "live", id: row.id, title: row.title, at: row.scheduled_at, minutes: row.duration_minutes, status: row.status, detail: row.subject })),
      ],
    });
  });

  /* ================= Phase 6: progress, reports, analytics ================= */

  // Subjects → book in the learner's medium → chapters with status and objectives.
  async function syllabusMap(learnerId) {
    const info = await learnerAcademic(learnerId);
    const academic = info?.academic || {};
    const subjectIds = (Array.isArray(academic.subjectIds) ? academic.subjectIds : []).filter(isUuid);
    // Subjects the family typed that aren't linked to the library yet (linked in Child access).
    const typed = academic.source === "library" ? academic.extraSubjects : academic.subjects;
    const unlinked = (Array.isArray(typed) ? typed : []).map((name) => String(name || "").trim()).filter(Boolean);
    const libraryClass = Boolean(academic.boardSlug && academic.gradeCode);
    const academicView = { board: academic.board || "", grade: academic.grade || "", medium: academic.medium || "", group: academic.group || "", libraryClass };
    if (!subjectIds.length) return { learner: { id: learnerId, name: info?.name || "" }, academic: academicView, subjects: [], unlinked };
    const subjects = (await pool.query("SELECT id,name FROM curriculum_subjects WHERE id=ANY($1::uuid[]) AND status='approved' ORDER BY sort_order,name", [subjectIds])).rows;
    const books = (await pool.query(
      "SELECT id,subject_id,title,medium,official_url FROM curriculum_books WHERE subject_id=ANY($1::uuid[]) AND status='approved' ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],medium),title",
      [subjects.map((row) => row.id)],
    )).rows;
    const chosenBooks = subjects.map((subject) => {
      const own = books.filter((book) => book.subject_id === subject.id);
      return own.find((book) => book.medium === academic.medium) || own.find((book) => book.medium === "") || own[0] || null;
    }).filter(Boolean);
    const chapters = (await pool.query(
      "SELECT id,book_id,number,title FROM curriculum_chapters WHERE book_id=ANY($1::uuid[]) AND status='approved' ORDER BY number",
      [chosenBooks.map((book) => book.id)],
    )).rows;
    const ids = chapters.map((row) => row.id);
    const [statuses, { objectives }] = await Promise.all([chapterStatuses(learnerId, ids), chapterDetails(ids)]);
    const objectiveMap = await objectiveResults(learnerId, objectives.map((item) => item.id));
    // A published Academy course for the subject (Phase 5), with this learner's enrolment.
    const courses = (await pool.query(
      `SELECT c.id,c.title,c.subject,c.grade,c.board_slug,c.grade_code,c.library_subject_id,e.status enrollment_status
       FROM learning_courses c LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.learner_id=$2 AND e.tenant_id=c.tenant_id
       WHERE c.tenant_id=$1 AND c.status='published' ORDER BY c.updated_at DESC`,
      [info?.tenant_id || 0, learnerId],
    ).catch(() => ({ rows: [] }))).rows.filter((course) => courseMatch(course, academic).forClass);
    const courseFor = (subject) => {
      const course = courses.find((item) => item.library_subject_id === subject.id || subjectKey(item.subject) === subjectKey(subject.name));
      return course ? { id: course.id, title: course.title, enrolled: course.enrollment_status === "active" } : null;
    };
    return {
      learner: { id: learnerId, name: info?.name || "" },
      academic: academicView,
      unlinked,
      subjects: subjects.map((subject) => {
        const book = chosenBooks.find((item) => item.subject_id === subject.id);
        const own = chapters.filter((row) => row.book_id === book?.id).map((row) => ({
          id: row.id, number: row.number, title: row.title, ...(statuses[row.id] || {}),
          objectives: objectives.filter((item) => item.chapter_id === row.id).map((item) => ({ id: item.id, code: item.code, text: item.text, status: objectiveMap.get(item.id)?.status || null })),
        }));
        return {
          id: subject.id, name: subject.name, book: book ? { id: book.id, title: book.title, medium: book.medium } : null, chapters: own, course: courseFor(subject),
          counts: Object.fromEntries(["not_started", "in_progress", "taught", "practised", "mastered"].map((status) => [status, own.filter((row) => row.status === status).length])),
        };
      }),
    };
  }

  app.get("/api/progress/syllabus-map", authenticate, async (req, res) => {
    const learner = await learnerFrom(req, req.query.learnerId, { required: true });
    if (learner.error) return res.status(learner.status).json({ error: learner.error });
    noStore(res);
    res.json(await syllabusMap(learner.id));
  });

  app.get("/api/progress/report", authenticate, async (req, res) => {
    const learner = await learnerFrom(req, req.query.learnerId, { required: true });
    if (learner.error) return res.status(learner.status).json({ error: learner.error });
    const period = reportPeriod(req.query.period === "term" ? "term" : "month", req.query.date);
    const params = [learner.id, period.from, period.to];
    const [map, taught, attempts, objectives, lessons] = await Promise.all([
      syllabusMap(learner.id),
      pool.query(
        `SELECT DISTINCT ON (c.id) c.id,c.number,c.title,s.name subject,cp.taught_at FROM chapter_progress cp
         JOIN curriculum_chapters c ON c.id=cp.chapter_id JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id
         WHERE cp.learner_id=$1 AND ((cp.taught_at>=$2 AND cp.taught_at<$3) OR EXISTS (
           SELECT 1 FROM practice_attempts a WHERE a.learner_id=$1 AND a.chapter_id=c.id AND a.created_at>=$2 AND a.created_at<$3))
         ORDER BY c.id`,
        params,
      ),
      pool.query(
        `SELECT a.percent,a.score,a.total,a.created_at,c.number,c.title,s.name subject FROM practice_attempts a
         JOIN curriculum_chapters c ON c.id=a.chapter_id JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id
         WHERE a.learner_id=$1 AND a.created_at>=$2 AND a.created_at<$3 ORDER BY a.created_at`,
        params,
      ),
      pool.query(
        `SELECT r.status,o.text,o.code,s.name subject FROM learner_objective_results r JOIN curriculum_objectives o ON o.id=r.objective_id
         JOIN curriculum_chapters c ON c.id=o.chapter_id JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id
         WHERE r.learner_id=$1 AND r.updated_at>=$2 AND r.updated_at<$3 ORDER BY s.name,o.code`,
        params,
      ),
      pool.query(
        `SELECT p.id,p.title,p.status,p.scheduled_at,p.outcome,p.subject_name,u.name author_name,l.attendance FROM lesson_plans p
         JOIN lesson_plan_learners l ON l.plan_id=p.id AND l.learner_id=$1 LEFT JOIN users u ON u.id=p.author_id
         WHERE p.status IN ('taught','missed','scheduled') AND p.scheduled_at>=$2 AND p.scheduled_at<$3 ORDER BY p.scheduled_at`,
        params,
      ),
    ]);
    const bySubject = {};
    for (const attempt of attempts.rows) {
      bySubject[attempt.subject] ||= { attempts: 0, total: 0 };
      bySubject[attempt.subject].attempts += 1;
      bySubject[attempt.subject].total += attempt.percent;
    }
    noStore(res);
    res.json({
      learner: map.learner, academic: map.academic, period,
      summary: {
        chaptersCovered: taught.rowCount,
        lessonsTaught: lessons.rows.filter((row) => row.status === "taught").length,
        lessonsMissed: lessons.rows.filter((row) => row.status === "missed").length,
        attended: lessons.rows.filter((row) => row.attendance === "present").length,
        objectivesMet: objectives.rows.filter((row) => row.status === "met").length,
        objectivesWorking: objectives.rows.filter((row) => row.status !== "met").length,
        practiceAverage: attempts.rowCount ? Math.round(attempts.rows.reduce((sum, row) => sum + row.percent, 0) / attempts.rowCount) : null,
      },
      chapters: taught.rows.map((row) => ({ number: row.number, title: row.title, subject: row.subject, taughtAt: row.taught_at })),
      practice: Object.entries(bySubject).map(([subject, tally]) => ({ subject, attempts: tally.attempts, average: Math.round(tally.total / tally.attempts) })),
      objectives: objectives.rows.map((row) => ({ subject: row.subject, code: row.code, text: row.text, status: row.status })),
      teacherNotes: lessons.rows.filter((row) => row.outcome?.parentNote).map((row) => ({ title: row.title, author: row.author_name, date: row.scheduled_at, note: row.outcome.parentNote })),
      subjects: map.subjects.map((subject) => ({ name: subject.name, counts: subject.counts, total: subject.chapters.length })),
    });
  });

  app.get("/api/progress/teacher", authenticate, requireRole("teacher", "tutor"), async (req, res) => {
    const learners = await plannableLearners(req);
    const ids = learners.map((row) => row.id);
    const [plans, attempts, weak] = await Promise.all([
      ids.length ? pool.query(
        `SELECT l.learner_id,p.status,COUNT(*)::int n FROM lesson_plans p JOIN lesson_plan_learners l ON l.plan_id=p.id
         WHERE p.author_id=$1 AND l.learner_id=ANY($2::int[]) GROUP BY 1,2`,
        [req.user.id, ids],
      ) : { rows: [] },
      ids.length ? pool.query(
        "SELECT learner_id,ROUND(AVG(percent))::int average,COUNT(*)::int attempts FROM practice_attempts WHERE learner_id=ANY($1::int[]) AND created_at > NOW() - INTERVAL '60 days' GROUP BY 1",
        [ids],
      ) : { rows: [] },
      ids.length ? pool.query(
        `SELECT r.learner_id,r.status,o.text,c.id chapter_id,c.number,c.title chapter,s.name subject FROM learner_objective_results r
         JOIN curriculum_objectives o ON o.id=r.objective_id JOIN curriculum_chapters c ON c.id=o.chapter_id
         JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id
         WHERE r.learner_id=ANY($1::int[]) AND r.status<>'met' ORDER BY r.updated_at DESC`,
        [ids],
      ) : { rows: [] },
    ]);
    noStore(res);
    res.json({
      learners: learners.map((row) => {
        const option = learnerOption(row);
        const count = (status) => plans.rows.find((item) => item.learner_id === row.id && item.status === status)?.n || 0;
        const help = weak.rows.filter((item) => item.learner_id === row.id);
        const chapters = [];
        for (const item of help) {
          let chapter = chapters.find((entry) => entry.id === item.chapter_id);
          if (!chapter) chapters.push(chapter = { id: item.chapter_id, subject: item.subject, number: item.number, title: item.chapter, objectives: [] });
          if (chapter.objectives.length < 4) chapter.objectives.push({ text: item.text, status: item.status });
        }
        return {
          id: row.id, name: row.name, grade: option.grade, board: option.board,
          lessons: { scheduled: count("scheduled"), taught: count("taught"), missed: count("missed"), draft: count("draft") },
          practice: attempts.rows.find((item) => item.learner_id === row.id) || { average: null, attempts: 0 },
          needsHelp: chapters.slice(0, 6),
        };
      }),
    });
  });

  app.get("/api/progress/coverage", authenticate, requireRole("admin", "system"), async (req, res) => {
    const tenantId = req.user.role === "system" && req.query.all === "1" ? null : req.user.tenant_id;
    const [learners, plans] = await Promise.all([
      pool.query(
        `SELECT u.id,fa.profile->'academicProfile' academic FROM users u JOIN family_account_applications fa ON fa.user_id=u.id AND fa.role='student'
         WHERE u.role='student' AND u.is_active AND NOT u.is_demo AND ($1::int IS NULL OR u.tenant_id=$1) AND fa.profile->'academicProfile'->>'source'='library'`,
        [tenantId],
      ),
      pool.query(
        `SELECT p.author_id,u.name,u.role,p.status,COUNT(*)::int n FROM lesson_plans p JOIN users u ON u.id=p.author_id
         WHERE NOT p.is_sample AND ($1::int IS NULL OR p.tenant_id=$1) GROUP BY 1,2,3,4`,
        [tenantId],
      ),
    ]);
    // Per board · class · subject: learners, chapters in the subject's books, chapters taught or practised.
    const groups = new Map();
    const subjectIds = [...new Set(learners.rows.flatMap((row) => row.academic?.subjectIds || []))].filter(isUuid);
    const subjectRows = subjectIds.length ? (await pool.query(
      `SELECT s.id,s.name,s.grade_code,bd.short_name board,
              (SELECT COUNT(*)::int FROM curriculum_chapters c JOIN curriculum_books b ON b.id=c.book_id WHERE b.subject_id=s.id AND c.status='approved' AND b.status='approved'
                 AND b.id=(SELECT b2.id FROM curriculum_books b2 WHERE b2.subject_id=s.id AND b2.status='approved' ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],b2.medium) LIMIT 1)) chapters
       FROM curriculum_subjects s JOIN curriculum_boards bd ON bd.id=s.board_id WHERE s.id=ANY($1::uuid[])`,
      [subjectIds],
    )).rows : [];
    const covered = learners.rowCount ? (await pool.query(
      `SELECT cp.learner_id,b.subject_id,COUNT(*)::int n FROM chapter_progress cp JOIN curriculum_chapters c ON c.id=cp.chapter_id
       JOIN curriculum_books b ON b.id=c.book_id WHERE cp.learner_id=ANY($1::int[]) AND (cp.taught_at IS NOT NULL OR cp.practice_count>0) GROUP BY 1,2`,
      [learners.rows.map((row) => row.id)],
    )).rows : [];
    for (const learner of learners.rows) {
      for (const subjectId of learner.academic?.subjectIds || []) {
        const subject = subjectRows.find((row) => row.id === subjectId);
        if (!subject) continue;
        const key = subject.id;
        const entry = groups.get(key) || { board: subject.board, grade: gradeLabel(subject.grade_code), gradeOrder: curriculumGrades.find((grade) => grade.code === subject.grade_code)?.sortOrder || 0, subject: subject.name, learners: 0, chapters: subject.chapters, coveredSum: 0 };
        entry.learners += 1;
        const done = covered.find((row) => row.learner_id === learner.id && row.subject_id === subjectId)?.n || 0;
        entry.coveredSum += subject.chapters ? Math.min(1, done / subject.chapters) : 0;
        groups.set(key, entry);
      }
    }
    const teachers = new Map();
    for (const row of plans.rows) {
      const entry = teachers.get(row.author_id) || { id: row.author_id, name: row.name, role: row.role, draft: 0, scheduled: 0, taught: 0, missed: 0, cancelled: 0 };
      entry[row.status] = row.n;
      teachers.set(row.author_id, entry);
    }
    noStore(res);
    res.json({
      coverage: [...groups.values()].sort((a, b) => a.board.localeCompare(b.board) || a.gradeOrder - b.gradeOrder || a.subject.localeCompare(b.subject))
        .map(({ coveredSum, gradeOrder, ...entry }) => ({ ...entry, percent: entry.learners ? Math.round((coveredSum / entry.learners) * 100) : 0 })),
      teachers: [...teachers.values()].sort((a, b) => b.taught - a.taught || a.name.localeCompare(b.name)),
      learnersCounted: learners.rowCount,
    });
  });

  app.get("/api/progress/content-gaps", ...superAdmin, async (req, res) => {
    const rows = (await pool.query(
      `SELECT bd.short_name board,bd.slug,s.grade_code,s.name subject,
              COUNT(DISTINCT c.id)::int chapters,
              COUNT(DISTINCT c.id) FILTER (WHERE EXISTS (SELECT 1 FROM chapter_content x WHERE x.chapter_id=c.id AND x.kind='learn' AND x.status='approved'))::int with_learn,
              COUNT(DISTINCT c.id) FILTER (WHERE EXISTS (SELECT 1 FROM chapter_content x WHERE x.chapter_id=c.id AND x.kind='practice' AND x.status='approved'))::int with_practice,
              (SELECT COUNT(*)::int FROM chapter_content x JOIN curriculum_chapters c2 ON c2.id=x.chapter_id JOIN curriculum_books b2 ON b2.id=c2.book_id WHERE b2.subject_id=s.id AND x.status='draft') drafts,
              (SELECT COUNT(*)::int FROM practice_attempts a JOIN curriculum_chapters c3 ON c3.id=a.chapter_id JOIN curriculum_books b3 ON b3.id=c3.book_id WHERE b3.subject_id=s.id) attempts,
              (SELECT COUNT(*)::int FROM chapter_progress p JOIN curriculum_chapters c4 ON c4.id=p.chapter_id JOIN curriculum_books b4 ON b4.id=c4.book_id WHERE b4.subject_id=s.id AND p.opened_at IS NOT NULL) opens,
              (SELECT COUNT(*)::int FROM curriculum_books b5 WHERE b5.subject_id=s.id AND b5.status='approved') books
       FROM curriculum_subjects s JOIN curriculum_boards bd ON bd.id=s.board_id
       LEFT JOIN curriculum_books b ON b.subject_id=s.id AND b.status='approved'
       LEFT JOIN curriculum_chapters c ON c.book_id=b.id AND c.status='approved'
       WHERE s.status='approved'
       GROUP BY bd.short_name,bd.slug,bd.sort_order,s.id,s.grade_code,s.name
       ORDER BY bd.sort_order,s.grade_code,s.name`,
    )).rows;
    const order = new Map(curriculumGrades.map((grade) => [grade.code, grade.sortOrder]));
    rows.sort((a, b) => a.board.localeCompare(b.board) || order.get(a.grade_code) - order.get(b.grade_code) || a.subject.localeCompare(b.subject));
    const totals = rows.reduce((sum, row) => ({
      subjects: sum.subjects + 1, chapters: sum.chapters + row.chapters, learn: sum.learn + row.with_learn, practice: sum.practice + row.with_practice,
      noBooks: sum.noBooks + (row.books ? 0 : 1), noChapters: sum.noChapters + (row.books && !row.chapters ? 1 : 0), attempts: sum.attempts + row.attempts, opens: sum.opens + row.opens,
    }), { subjects: 0, chapters: 0, learn: 0, practice: 0, noBooks: 0, noChapters: 0, attempts: 0, opens: 0 });
    noStore(res);
    res.json({
      totals,
      rows: rows.map((row) => ({
        board: row.board, boardSlug: row.slug, grade: gradeLabel(row.grade_code), gradeCode: row.grade_code, subject: row.subject,
        books: row.books, chapters: row.chapters, withLearn: row.with_learn, withPractice: row.with_practice, drafts: row.drafts,
        attempts: row.attempts, opens: row.opens,
      })),
    });
  });

  return { sweepMissed };
}

module.exports = { registerLearningRoutes, setupLearning, learningSchemaSql };
