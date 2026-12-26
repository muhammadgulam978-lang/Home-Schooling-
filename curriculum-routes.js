// Curriculum library (Phase 1): tables, starting data and the Super Admin /
// Admin routes. One library for every organization; each item is a draft
// until a Super Admin approves it.
const crypto = require("crypto");
const express = require("express");
const {
  curriculumGrades, curriculumMediums, gradeLabel, seedBoards, seedSubjects, stbbLibraryItems,
  normalizeSpreadsheetRows, spreadsheetColumns, spreadsheetExample, safeHttpsUrl, cleanText,
  parseAiChapters, parseAiObjectives, normalizeMedium,
  boardCurricula, teacherExtraGrades, teacherExtraBoards, resolveLearnerCurriculum,
  standardizeAcademicProfile, standardGradeLabel, standardBoardName, linkAcademicSubjects, subjectKey,
} = require("./curriculum-library");
const { parseCsvRows } = require("./curriculum-catalog-validation");
const { courseMatch } = require("./academy-courses");
const { buildLibraryExport, checkLibraryFile, applyLibrary } = require("./curriculum-transfer");

const SEED_VERSION = "2026-12-22-library-v1";

const curriculumSchemaSql = `
  CREATE TABLE IF NOT EXISTS curriculum_boards (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    region TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    official_url TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS curriculum_board_grades (
    board_id INTEGER NOT NULL REFERENCES curriculum_boards(id) ON DELETE CASCADE,
    grade_code TEXT NOT NULL,
    groups TEXT[] NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (board_id, grade_code)
  );
  CREATE TABLE IF NOT EXISTS curriculum_subjects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    board_id INTEGER NOT NULL,
    grade_code TEXT NOT NULL,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    groups TEXT[] NOT NULL DEFAULT '{}',
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (board_id, grade_code, name),
    FOREIGN KEY (board_id, grade_code) REFERENCES curriculum_board_grades(board_id, grade_code) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS curriculum_books (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_id UUID NOT NULL REFERENCES curriculum_subjects(id) ON DELETE CASCADE,
    medium TEXT NOT NULL DEFAULT '' CHECK (medium IN ('','English','Urdu','Sindhi')),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
    edition TEXT NOT NULL DEFAULT '',
    official_url TEXT NOT NULL DEFAULT '' CHECK (official_url='' OR official_url LIKE 'https://%'),
    source_label TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (subject_id, medium, title)
  );
  CREATE TABLE IF NOT EXISTS curriculum_chapters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id UUID NOT NULL REFERENCES curriculum_books(id) ON DELETE CASCADE,
    number INTEGER NOT NULL CHECK (number BETWEEN 1 AND 200),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_curriculum_chapters_book ON curriculum_chapters(book_id, number);
  CREATE TABLE IF NOT EXISTS curriculum_topics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id UUID NOT NULL REFERENCES curriculum_chapters(id) ON DELETE CASCADE,
    number INTEGER NOT NULL CHECK (number BETWEEN 1 AND 200),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_curriculum_topics_chapter ON curriculum_topics(chapter_id, number);
  CREATE TABLE IF NOT EXISTS curriculum_objectives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id UUID NOT NULL REFERENCES curriculum_chapters(id) ON DELETE CASCADE,
    topic_id UUID REFERENCES curriculum_topics(id) ON DELETE SET NULL,
    code TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_curriculum_objectives_chapter ON curriculum_objectives(chapter_id);
  CREATE TABLE IF NOT EXISTS tenant_curriculum_settings (
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    board_id INTEGER NOT NULL REFERENCES curriculum_boards(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT true,
    grade_codes TEXT[],
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, board_id)
  );
  CREATE TABLE IF NOT EXISTS curriculum_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    learner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    board TEXT NOT NULL CHECK (length(board) BETWEEN 1 AND 120),
    grade TEXT NOT NULL DEFAULT '' CHECK (length(grade) <= 40),
    subjects TEXT[] NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','added','dismissed')),
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_curriculum_requests_open ON curriculum_requests(status, created_at DESC);
  CREATE TABLE IF NOT EXISTS curriculum_seed_runs (
    version TEXT PRIMARY KEY,
    ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`;

// Boards and their grades are kept up to date on every start; starting
// subjects are added once, so a reviewer's deletions stay deleted.
async function seedCurriculumLibrary(pool) {
  await pool.query(curriculumSchemaSql);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [index, board] of seedBoards.entries()) {
      const saved = await client.query(
        `INSERT INTO curriculum_boards(slug,name,short_name,region,description,official_url,sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO UPDATE SET sort_order=EXCLUDED.sort_order
         RETURNING id`,
        [board.slug, board.name, board.shortName, board.region, board.description, board.officialUrl, index + 1],
      );
      for (const gradeCode of board.grades) {
        await client.query(
          `INSERT INTO curriculum_board_grades(board_id,grade_code,groups) VALUES ($1,$2,$3)
           ON CONFLICT (board_id,grade_code) DO NOTHING`,
          [saved.rows[0].id, gradeCode, board.groups[gradeCode] || []],
        );
      }
    }
    const ran = await client.query("INSERT INTO curriculum_seed_runs(version) VALUES ($1) ON CONFLICT DO NOTHING RETURNING version", [SEED_VERSION]);
    if (ran.rowCount) {
      for (const [slug, grades] of Object.entries(seedSubjects)) {
        for (const [gradeCode, subjects] of Object.entries(grades)) {
          for (const [index, [name, groups = []]] of subjects.entries()) {
            await client.query(
              `INSERT INTO curriculum_subjects(board_id,grade_code,name,groups,sort_order,source)
               SELECT id,$2,$3,$4,$5,'seed' FROM curriculum_boards WHERE slug=$1
               ON CONFLICT (board_id,grade_code,name) DO NOTHING`,
              [slug, gradeCode, name, groups, index + 1],
            );
          }
        }
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Older typed grades and boards ("Grade 7", "5", "BSEK (Karachi Board)",
// "Kindergarten") become the standard names. Safe to run on every start:
// rows already in the standard form are left alone.
async function convertLegacyCurriculumValues(pool) {
  const learners = await pool.query(
    `SELECT id,profile FROM family_account_applications
     WHERE role='student' AND jsonb_typeof(profile->'academicProfile')='object'`,
  );
  for (const row of learners.rows) {
    const academic = standardizeAcademicProfile(row.profile.academicProfile, row.profile.gradeLevel);
    const gradeLevel = row.profile.gradeLevel ? standardGradeLabel(row.profile.gradeLevel) : row.profile.gradeLevel;
    if (!academic && gradeLevel === row.profile.gradeLevel) continue;
    const profile = { ...row.profile, ...(academic ? { academicProfile: academic } : {}), ...(gradeLevel ? { gradeLevel } : {}) };
    await pool.query("UPDATE family_account_applications SET profile=$1::jsonb WHERE id=$2", [JSON.stringify(profile), row.id]);
  }
  const selections = await pool.query("SELECT id,grade FROM family_curriculum_selections");
  for (const row of selections.rows) {
    const grade = standardGradeLabel(row.grade);
    if (grade !== row.grade) await pool.query("UPDATE family_curriculum_selections SET grade=$1 WHERE id=$2", [grade, row.id]);
  }
  const teachers = await pool.query("SELECT user_id,profile FROM teacher_public_profiles");
  for (const row of teachers.rows) {
    const profile = row.profile || {};
    const grades = [...new Set((profile.grades || []).map(standardGradeLabel))];
    const boards = [...new Set((profile.boards || []).map(standardBoardName))];
    if (JSON.stringify(grades) === JSON.stringify(profile.grades || []) && JSON.stringify(boards) === JSON.stringify(profile.boards || [])) continue;
    await pool.query("UPDATE teacher_public_profiles SET profile=$1::jsonb WHERE user_id=$2", [JSON.stringify({ ...profile, grades, boards }), row.user_id]);
  }
}

// One time: children saved with typed subject names get them linked to the
// library subjects of their class, so the syllabus map, plans and practice
// work. Names with no match stay for the parent to link in Child access.
const SUBJECT_LINK_RUN = "subject-links-v1";
async function linkLearnerLibrarySubjects(pool) {
  const ran = await pool.query("INSERT INTO curriculum_seed_runs(version) VALUES ($1) ON CONFLICT DO NOTHING RETURNING version", [SUBJECT_LINK_RUN]);
  if (!ran.rowCount) return 0;
  const learners = await pool.query(
    `SELECT id,tenant_id,profile FROM family_account_applications
     WHERE role='student' AND jsonb_typeof(profile->'academicProfile')='object'
       AND profile->'academicProfile'->>'boardSlug' IS NOT NULL AND profile->'academicProfile'->>'gradeCode' IS NOT NULL`,
  );
  const libraries = new Map();
  let changed = 0;
  for (const row of learners.rows) {
    if (!libraries.has(row.tenant_id)) libraries.set(row.tenant_id, await offeredLibrary(pool, row.tenant_id));
    const academic = row.profile.academicProfile;
    const grade = libraries.get(row.tenant_id).find((board) => board.slug === academic.boardSlug)?.grades.find((item) => item.code === academic.gradeCode);
    const linked = grade && linkAcademicSubjects(academic, grade.subjects);
    if (!linked) continue;
    await pool.query(
      "UPDATE family_account_applications SET profile=jsonb_set(profile,'{academicProfile}',$1::jsonb,true),updated_at=NOW() WHERE id=$2",
      [JSON.stringify(linked), row.id],
    );
    changed += 1;
  }
  return changed;
}

// The boards and classes this organization offers, with approved subjects.
async function offeredLibrary(db, tenantId) {
  const [boards, grades, settings, subjects] = await Promise.all([
    db.query("SELECT id,slug,name,short_name FROM curriculum_boards ORDER BY sort_order,name"),
    db.query("SELECT board_id,grade_code,groups FROM curriculum_board_grades"),
    db.query("SELECT board_id,enabled,grade_codes FROM tenant_curriculum_settings WHERE tenant_id=$1", [tenantId]),
    db.query("SELECT id,board_id,grade_code,name,groups FROM curriculum_subjects WHERE status='approved' ORDER BY sort_order,name"),
  ]);
  const order = new Map(curriculumGrades.map((grade) => [grade.code, grade.sortOrder]));
  return boards.rows.map((board) => {
    const setting = settings.rows.find((row) => row.board_id === board.id);
    if (setting && !setting.enabled) return null;
    return {
      slug: board.slug, name: board.name, shortName: board.short_name, curriculum: boardCurricula[board.slug] || board.name,
      grades: grades.rows
        .filter((row) => row.board_id === board.id && (!setting?.grade_codes || setting.grade_codes.includes(row.grade_code)))
        .sort((a, b) => order.get(a.grade_code) - order.get(b.grade_code))
        .map((row) => ({
          code: row.grade_code, label: gradeLabel(row.grade_code), groups: row.groups,
          subjects: subjects.rows.filter((subject) => subject.board_id === board.id && subject.grade_code === row.grade_code)
            .map((subject) => ({ id: subject.id, name: subject.name, groups: subject.groups })),
        })),
    };
  }).filter(Boolean);
}

// Grade, board and subject names for teacher profiles, from the full library.
async function teacherOptionLists(db) {
  const [allBoards, subjectNames] = await Promise.all([
    db.query("SELECT name FROM curriculum_boards ORDER BY sort_order,name"),
    db.query("SELECT name,COUNT(*)::int uses FROM curriculum_subjects WHERE status='approved' GROUP BY name ORDER BY uses DESC,name"),
  ]);
  return {
    grades: [...curriculumGrades.map((grade) => grade.label), ...teacherExtraGrades],
    boards: [...allBoards.rows.map((row) => row.name), ...teacherExtraBoards],
    subjects: subjectNames.rows.map((row) => row.name),
  };
}

// Checks a learner's curriculum choice against what the organization offers.
// Returns { academicProfile, request } or { error }.
async function checkLearnerCurriculum(db, tenantId, input) {
  const choice = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  if (choice.board === "other") return resolveLearnerCurriculum(choice, null);
  const boards = await offeredLibrary(db, tenantId);
  const board = boards.find((item) => item.slug === String(choice.board || ""));
  const grade = board?.grades.find((item) => item.code === String(choice.grade || ""));
  return resolveLearnerCurriculum(choice, board ? { board, grade, subjects: grade?.subjects || [] } : null);
}

// What a family typed that isn't in the library goes to the Super Admin.
async function recordCurriculumRequest(db, { tenantId, userId, learnerId, request }) {
  if (!request) return;
  await db.query(
    "INSERT INTO curriculum_requests(tenant_id,requested_by,learner_id,board,grade,subjects) VALUES ($1,$2,$3,$4,$5,$6)",
    [tenantId, userId, learnerId || null, request.board.slice(0, 120), String(request.grade || "").slice(0, 40), request.subjects.slice(0, 20)],
  );
}

const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
const badRequest = (res, message) => res.status(400).json({ error: message });

// What each library item has, who its parent is, and how to read and check its fields.
const kinds = {
  subjects: {
    table: "curriculum_subjects", label: "Subject",
    parent: null,
    fields: {
      name: (value) => cleanText(value, 120) || null,
      groups: (value) => (Array.isArray(value) && value.length <= 10 ? value.map((item) => cleanText(item, 80)).filter(Boolean) : null),
      sort_order: (value) => (Number.isInteger(Number(value)) ? Number(value) : null),
    },
    required: ["name"],
  },
  books: {
    table: "curriculum_books", label: "Book",
    parent: { column: "subject_id", table: "curriculum_subjects" },
    fields: {
      title: (value) => cleanText(value, 180) || null,
      medium: (value) => (value === "" ? "" : normalizeMedium(value) || null),
      edition: (value) => cleanText(value, 80),
      official_url: (value) => safeHttpsUrl(value),
    },
    required: ["title"],
  },
  chapters: {
    table: "curriculum_chapters", label: "Chapter",
    parent: { column: "book_id", table: "curriculum_books" },
    fields: {
      number: (value) => (Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 200 ? Number(value) : null),
      title: (value) => cleanText(value, 200) || null,
    },
    required: ["number", "title"],
  },
  topics: {
    table: "curriculum_topics", label: "Topic",
    parent: { column: "chapter_id", table: "curriculum_chapters" },
    fields: {
      number: (value) => (Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 200 ? Number(value) : null),
      title: (value) => cleanText(value, 200) || null,
    },
    required: ["number", "title"],
  },
  objectives: {
    table: "curriculum_objectives", label: "Objective",
    parent: { column: "chapter_id", table: "curriculum_chapters" },
    fields: {
      text: (value) => cleanText(value, 500) || null,
      code: (value) => cleanText(value, 40),
      topic_id: (value) => (value === null || value === "" ? null : isUuid(value) ? value : undefined),
    },
    required: ["text"],
  },
};

const bodyKeys = { sort_order: "sortOrder", official_url: "officialUrl", topic_id: "topicId" };

function registerCurriculumRoutes(app, deps) {
  const { pool, authenticate, requireRole, audit, broadcast, requestAiCompletion, storeAiInteraction, fetchStbbCurriculumDrafts, rateLimit } = deps;

  // Only the real Super Admin edits the shared library.
  const libraryEditor = [authenticate, requireRole("system"), (req, res, next) => {
    if (req.user.role !== "system" || req.user.is_demo) return res.status(403).json({ error: "Only the Super Admin can change the curriculum library." });
    next();
  }];
  const aiLimit = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "You've used the AI reader many times this hour. Try again later." },
  });

  const changed = () => broadcast({ type: "curriculum-library-updated", systemAdminsOnly: true });

  // One more try when the connection to the AI service drops.
  async function askAi(system, conversation, options) {
    try {
      return await requestAiCompletion(system, conversation, options);
    } catch (error) {
      if (!/could not be reached/.test(error.message)) throw error;
      return requestAiCompletion(system, conversation, options);
    }
  }

  async function boardBySlug(slug) {
    const result = await pool.query("SELECT * FROM curriculum_boards WHERE slug=$1", [String(slug || "")]);
    return result.rows[0] || null;
  }

  app.get("/api/curriculum/overview", ...libraryEditor, async (req, res) => {
    const [boards, grades, drafts] = await Promise.all([
      pool.query("SELECT id,slug,name,short_name,region,description,official_url FROM curriculum_boards ORDER BY sort_order,name"),
      pool.query(
        `SELECT g.board_id,g.grade_code,g.groups,
                (SELECT COUNT(*)::int FROM curriculum_subjects s WHERE s.board_id=g.board_id AND s.grade_code=g.grade_code) subjects,
                (SELECT COUNT(*)::int FROM curriculum_books b JOIN curriculum_subjects s ON s.id=b.subject_id WHERE s.board_id=g.board_id AND s.grade_code=g.grade_code) books,
                (SELECT COUNT(*)::int FROM curriculum_chapters c JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id WHERE s.board_id=g.board_id AND s.grade_code=g.grade_code) chapters
         FROM curriculum_board_grades g`,
      ),
      draftCounts(),
    ]);
    const order = new Map(curriculumGrades.map((grade) => [grade.code, grade.sortOrder]));
    res.set("Cache-Control", "no-store");
    res.json({
      grades: curriculumGrades,
      mediums: curriculumMediums,
      boards: boards.rows.map((board) => ({
        id: board.id, slug: board.slug, name: board.name, shortName: board.short_name, region: board.region,
        description: board.description, officialUrl: board.official_url,
        grades: grades.rows.filter((row) => row.board_id === board.id)
          .sort((a, b) => order.get(a.grade_code) - order.get(b.grade_code))
          .map((row) => {
            const draft = drafts.find((item) => item.board_id === board.id && item.grade_code === row.grade_code);
            return { code: row.grade_code, label: gradeLabel(row.grade_code), groups: row.groups, subjects: row.subjects, books: row.books, chapters: row.chapters, drafts: draft?.total || 0 };
          }),
      })),
      drafts: drafts.reduce((total, item) => total + item.total, 0),
    });
  });

  // Draft counts per board and grade, across every level of the library.
  async function draftCounts() {
    const result = await pool.query(
      `SELECT s.board_id,s.grade_code,
              COUNT(*) FILTER (WHERE x.kind='subject')::int subjects,
              COUNT(*) FILTER (WHERE x.kind='book')::int books,
              COUNT(*) FILTER (WHERE x.kind='chapter')::int chapters,
              COUNT(*) FILTER (WHERE x.kind='topic')::int topics,
              COUNT(*) FILTER (WHERE x.kind='objective')::int objectives,
              COUNT(*)::int total
       FROM (
         SELECT 'subject' kind,id subject_id FROM curriculum_subjects WHERE status='draft'
         UNION ALL SELECT 'book',subject_id FROM curriculum_books WHERE status='draft'
         UNION ALL SELECT 'chapter',b.subject_id FROM curriculum_chapters c JOIN curriculum_books b ON b.id=c.book_id WHERE c.status='draft'
         UNION ALL SELECT 'topic',b.subject_id FROM curriculum_topics t JOIN curriculum_chapters c ON c.id=t.chapter_id JOIN curriculum_books b ON b.id=c.book_id WHERE t.status='draft'
         UNION ALL SELECT 'objective',b.subject_id FROM curriculum_objectives o JOIN curriculum_chapters c ON c.id=o.chapter_id JOIN curriculum_books b ON b.id=c.book_id WHERE o.status='draft'
       ) x JOIN curriculum_subjects s ON s.id=x.subject_id
       GROUP BY s.board_id,s.grade_code`,
    );
    return result.rows;
  }

  app.get("/api/curriculum/library", ...libraryEditor, async (req, res) => {
    const board = await boardBySlug(req.query.board);
    if (!board) return res.status(404).json({ error: "Board not found." });
    const gradeCode = String(req.query.grade || "");
    const grade = await pool.query("SELECT groups FROM curriculum_board_grades WHERE board_id=$1 AND grade_code=$2", [board.id, gradeCode]);
    if (!grade.rowCount) return res.status(404).json({ error: `${board.short_name} doesn't offer this grade.` });
    const subjects = await pool.query(
      `SELECT id,name,groups,status,source,sort_order FROM curriculum_subjects WHERE board_id=$1 AND grade_code=$2 ORDER BY sort_order,name`,
      [board.id, gradeCode],
    );
    const ids = subjects.rows.map((row) => row.id);
    const books = await pool.query(
      `SELECT id,subject_id,medium,title,edition,official_url,source_label,status,source FROM curriculum_books
       WHERE subject_id=ANY($1::uuid[]) ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],medium),title`,
      [ids],
    );
    const chapters = await pool.query(
      "SELECT id,book_id,number,title,status,source FROM curriculum_chapters WHERE book_id=ANY($1::uuid[]) ORDER BY number,title",
      [books.rows.map((row) => row.id)],
    );
    const chapterIds = chapters.rows.map((row) => row.id);
    const [topics, objectives] = await Promise.all([
      pool.query("SELECT id,chapter_id,number,title,status,source FROM curriculum_topics WHERE chapter_id=ANY($1::uuid[]) ORDER BY number,title", [chapterIds]),
      pool.query("SELECT id,chapter_id,topic_id,code,text,status,source FROM curriculum_objectives WHERE chapter_id=ANY($1::uuid[]) ORDER BY created_at,id", [chapterIds]),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({
      board: { slug: board.slug, name: board.name, shortName: board.short_name, officialUrl: board.official_url },
      grade: { code: gradeCode, label: gradeLabel(gradeCode), groups: grade.rows[0].groups },
      mediums: curriculumMediums,
      subjects: subjects.rows.map((subject) => ({
        id: subject.id, name: subject.name, groups: subject.groups, status: subject.status, source: subject.source, sortOrder: subject.sort_order,
        books: books.rows.filter((book) => book.subject_id === subject.id).map((book) => ({
          id: book.id, medium: book.medium, title: book.title, edition: book.edition, officialUrl: book.official_url,
          sourceLabel: book.source_label, status: book.status, source: book.source,
          chapters: chapters.rows.filter((chapter) => chapter.book_id === book.id).map((chapter) => ({
            id: chapter.id, number: chapter.number, title: chapter.title, status: chapter.status, source: chapter.source,
            topics: topics.rows.filter((topic) => topic.chapter_id === chapter.id)
              .map(({ id, number, title, status, source }) => ({ id, number, title, status, source })),
            objectives: objectives.rows.filter((objective) => objective.chapter_id === chapter.id)
              .map(({ id, topic_id: topicId, code, text, status, source }) => ({ id, topicId, code, text, status, source })),
          })),
        })),
      })),
    });
  });

  app.patch("/api/curriculum/boards/:slug/grades/:code", ...libraryEditor, async (req, res) => {
    const board = await boardBySlug(req.params.slug);
    if (!board) return res.status(404).json({ error: "Board not found." });
    const groups = Array.isArray(req.body?.groups) ? req.body.groups.map((group) => cleanText(group, 80)).filter(Boolean) : null;
    if (!groups || groups.length > 10 || new Set(groups).size !== groups.length) return badRequest(res, "Add up to 10 different group names (80 characters each).");
    const updated = await pool.query(
      "UPDATE curriculum_board_grades SET groups=$3,updated_at=NOW() WHERE board_id=$1 AND grade_code=$2 RETURNING groups",
      [board.id, req.params.code, groups],
    );
    if (!updated.rowCount) return res.status(404).json({ error: "Grade not found for this board." });
    // A removed group is also removed from that grade's subjects.
    await pool.query(
      `UPDATE curriculum_subjects SET groups=ARRAY(SELECT unnest(groups) INTERSECT SELECT unnest($3::text[])),updated_at=NOW()
       WHERE board_id=$1 AND grade_code=$2 AND NOT (groups <@ $3::text[])`,
      [board.id, req.params.code, groups],
    );
    await audit(req, "curriculum.groups.update", "curriculum_board_grade", `${board.slug}:${req.params.code}`, { groups });
    changed();
    res.json({ groups: updated.rows[0].groups, message: "Groups saved." });
  });

  // Reads and checks the fields of one item. Returns {values} or {error}.
  function readFields(kind, body, { partial }) {
    const spec = kinds[kind];
    const values = {};
    for (const [column, read] of Object.entries(spec.fields)) {
      const key = bodyKeys[column] || column;
      if (body?.[key] === undefined) continue;
      const value = read(body[key]);
      if (value === null && !(column === "topic_id" && (body[key] === null || body[key] === ""))) {
        return { error: `${spec.label}: check the ${key.replace(/([A-Z])/g, " $1").toLowerCase()}.` };
      }
      if (value === undefined) return { error: `${spec.label}: check the ${key}.` };
      values[column] = value;
    }
    if (!partial) {
      for (const column of spec.required) if (values[column] === undefined) return { error: `${spec.label}: ${column.replace("_", " ")} is required.` };
    }
    if (body?.status !== undefined) {
      if (!["draft", "approved"].includes(body.status)) return { error: "Status must be draft or approved." };
      values.status = body.status;
    }
    return { values };
  }

  // The board and grade an item sits in, for group checks and audit.
  async function itemPlace(kind, id) {
    const joins = {
      subjects: "FROM curriculum_subjects s WHERE s.id=$1",
      books: "FROM curriculum_books b JOIN curriculum_subjects s ON s.id=b.subject_id WHERE b.id=$1",
      chapters: "FROM curriculum_chapters c JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id WHERE c.id=$1",
      topics: "FROM curriculum_topics t JOIN curriculum_chapters c ON c.id=t.chapter_id JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id WHERE t.id=$1",
      objectives: "FROM curriculum_objectives o JOIN curriculum_chapters c ON c.id=o.chapter_id JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id WHERE o.id=$1",
    };
    const result = await pool.query(`SELECT s.board_id,s.grade_code ${joins[kind]}`, [id]);
    return result.rows[0] || null;
  }

  async function checkGroups(boardId, gradeCode, groups) {
    if (!groups?.length) return null;
    const grade = await pool.query("SELECT groups FROM curriculum_board_grades WHERE board_id=$1 AND grade_code=$2", [boardId, gradeCode]);
    const unknown = groups.filter((group) => !grade.rows[0]?.groups.includes(group));
    return unknown.length ? `Unknown group: ${unknown.join(", ")}. Add it to the grade's groups first.` : null;
  }

  async function checkTopic(chapterId, topicId) {
    if (!topicId) return null;
    const topic = await pool.query("SELECT 1 FROM curriculum_topics WHERE id=$1 AND chapter_id=$2", [topicId, chapterId]);
    return topic.rowCount ? null : "That topic is not in this chapter.";
  }

  app.post("/api/curriculum/:kind", ...libraryEditor, async (req, res, next) => {
    const spec = kinds[req.params.kind];
    if (!spec) return next();
    const { values, error } = readFields(req.params.kind, req.body, { partial: false });
    if (error) return badRequest(res, error);
    let place;
    if (spec.parent) {
      const parentId = req.body?.[spec.parent.column.replace("_id", "Id")];
      if (!isUuid(parentId)) return badRequest(res, `${spec.label}: choose where to add it.`);
      const parentKind = Object.keys(kinds).find((name) => kinds[name].table === spec.parent.table);
      place = await itemPlace(parentKind, parentId);
      if (!place) return res.status(404).json({ error: "The item you're adding to no longer exists." });
      values[spec.parent.column] = parentId;
      if (req.params.kind === "objectives") {
        const topicError = await checkTopic(parentId, values.topic_id);
        if (topicError) return badRequest(res, topicError);
      }
    } else {
      const board = await boardBySlug(req.body?.board);
      const grade = board && await pool.query("SELECT 1 FROM curriculum_board_grades WHERE board_id=$1 AND grade_code=$2", [board.id, String(req.body?.grade || "")]);
      if (!grade?.rowCount) return badRequest(res, "Choose a board and one of its grades.");
      place = { board_id: board.id, grade_code: String(req.body.grade) };
      values.board_id = board.id;
      values.grade_code = place.grade_code;
      const groupError = await checkGroups(board.id, place.grade_code, values.groups);
      if (groupError) return badRequest(res, groupError);
    }
    values.created_by = req.user.id;
    values.updated_by = req.user.id;
    const columns = Object.keys(values);
    try {
      const saved = await pool.query(
        `INSERT INTO ${spec.table}(${columns.join(",")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(",")}) RETURNING id,status`,
        columns.map((column) => values[column]),
      );
      await audit(req, `curriculum.${req.params.kind}.create`, spec.table, saved.rows[0].id, { board: place.board_id, grade: place.grade_code });
      changed();
      res.status(201).json({ id: saved.rows[0].id, status: saved.rows[0].status, message: `${spec.label} added.` });
    } catch (dbError) {
      if (dbError.code === "23505") return res.status(409).json({ error: `This ${spec.label.toLowerCase()} is already in the library.` });
      throw dbError;
    }
  });

  app.patch("/api/curriculum/:kind/:id", ...libraryEditor, async (req, res, next) => {
    const spec = kinds[req.params.kind];
    if (!spec) return next();
    if (!isUuid(req.params.id)) return badRequest(res, "Invalid item.");
    const { values, error } = readFields(req.params.kind, req.body, { partial: true });
    if (error) return badRequest(res, error);
    if (!Object.keys(values).length) return badRequest(res, "Nothing to change.");
    const place = await itemPlace(req.params.kind, req.params.id);
    if (!place) return res.status(404).json({ error: `${spec.label} not found.` });
    if (values.groups) {
      const groupError = await checkGroups(place.board_id, place.grade_code, values.groups);
      if (groupError) return badRequest(res, groupError);
    }
    if (req.params.kind === "objectives" && values.topic_id) {
      const objective = await pool.query("SELECT chapter_id FROM curriculum_objectives WHERE id=$1", [req.params.id]);
      const topicError = await checkTopic(objective.rows[0].chapter_id, values.topic_id);
      if (topicError) return badRequest(res, topicError);
    }
    values.updated_by = req.user.id;
    const columns = Object.keys(values);
    try {
      await pool.query(
        `UPDATE ${spec.table} SET ${columns.map((column, index) => `${column}=$${index + 2}`).join(",")},updated_at=NOW() WHERE id=$1`,
        [req.params.id, ...columns.map((column) => values[column])],
      );
    } catch (dbError) {
      if (dbError.code === "23505") return res.status(409).json({ error: `This ${spec.label.toLowerCase()} is already in the library.` });
      throw dbError;
    }
    await audit(req, `curriculum.${req.params.kind}.update`, spec.table, req.params.id, { fields: columns.filter((column) => column !== "updated_by") });
    changed();
    res.json({ message: values.status === "approved" && columns.length === 2 ? `${spec.label} approved.` : `${spec.label} saved.` });
  });

  app.delete("/api/curriculum/:kind/:id", ...libraryEditor, async (req, res, next) => {
    const spec = kinds[req.params.kind];
    if (!spec) return next();
    if (!isUuid(req.params.id)) return badRequest(res, "Invalid item.");
    const removed = await pool.query(`DELETE FROM ${spec.table} WHERE id=$1 RETURNING id`, [req.params.id]);
    if (!removed.rowCount) return res.status(404).json({ error: `${spec.label} not found.` });
    await audit(req, `curriculum.${req.params.kind}.delete`, spec.table, req.params.id);
    changed();
    res.json({ message: `${spec.label} deleted.` });
  });

  /* ---------- Imports ---------- */

  // Adds subjects, books, chapters, topics and objectives as drafts. Existing
  // items are kept as they are. Returns counts and per-line problems.
  async function applyItems(req, items, source) {
    const created = { subjects: 0, books: 0, chapters: 0, topics: 0, objectives: 0 };
    const problems = [];
    const boards = new Map((await pool.query("SELECT id,slug,short_name FROM curriculum_boards")).rows.map((row) => [row.slug, row]));
    const gradeRows = (await pool.query("SELECT board_id,grade_code,groups FROM curriculum_board_grades")).rows;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const item of items) {
        const board = boards.get(item.board);
        const grade = gradeRows.find((row) => row.board_id === board?.id && row.grade_code === item.gradeCode);
        if (!grade) {
          problems.push({ line: item.line, message: `${board?.short_name || item.board} doesn't offer ${gradeLabel(item.gradeCode)}.` });
          continue;
        }
        const groups = (item.groups || []).filter((group) => grade.groups.includes(group));
        if (source === "spreadsheet" && groups.length !== (item.groups || []).length) {
          problems.push({ line: item.line, message: `Unknown group for ${gradeLabel(item.gradeCode)}. Groups: ${grade.groups.join(", ") || "none"}.` });
          continue;
        }
        let subject = await client.query(
          `INSERT INTO curriculum_subjects(board_id,grade_code,name,groups,source,created_by,updated_by,sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$6,100) ON CONFLICT (board_id,grade_code,name) DO NOTHING RETURNING id`,
          [board.id, item.gradeCode, item.subject, groups, source, req.user.id],
        );
        if (subject.rowCount) created.subjects += 1;
        else subject = await client.query("SELECT id FROM curriculum_subjects WHERE board_id=$1 AND grade_code=$2 AND name=$3", [board.id, item.gradeCode, item.subject]);
        if (!item.bookTitle) continue;
        let book = await client.query(
          `INSERT INTO curriculum_books(subject_id,medium,title,edition,official_url,source_label,source,created_by,updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) ON CONFLICT (subject_id,medium,title) DO NOTHING RETURNING id`,
          [subject.rows[0].id, item.medium || "", item.bookTitle, item.edition || "", item.bookUrl || "", item.sourceLabel || "", source, req.user.id],
        );
        if (book.rowCount) created.books += 1;
        else book = await client.query("SELECT id FROM curriculum_books WHERE subject_id=$1 AND medium=$2 AND title=$3", [subject.rows[0].id, item.medium || "", item.bookTitle]);
        if (!item.chapterTitle) continue;
        let chapter = await client.query("SELECT id FROM curriculum_chapters WHERE book_id=$1 AND lower(title)=lower($2)", [book.rows[0].id, item.chapterTitle]);
        if (!chapter.rowCount) {
          chapter = await client.query(
            `INSERT INTO curriculum_chapters(book_id,number,title,source,created_by,updated_by)
             VALUES ($1,COALESCE($2,(SELECT COALESCE(MAX(number),0)+1 FROM curriculum_chapters WHERE book_id=$1)),$3,$4,$5,$5) RETURNING id`,
            [book.rows[0].id, item.chapterNumber, item.chapterTitle, source, req.user.id],
          );
          created.chapters += 1;
        }
        let topicId = null;
        if (item.topic) {
          let topic = await client.query("SELECT id FROM curriculum_topics WHERE chapter_id=$1 AND lower(title)=lower($2)", [chapter.rows[0].id, item.topic]);
          if (!topic.rowCount) {
            topic = await client.query(
              `INSERT INTO curriculum_topics(chapter_id,number,title,source,created_by,updated_by)
               VALUES ($1,(SELECT COALESCE(MAX(number),0)+1 FROM curriculum_topics WHERE chapter_id=$1),$2,$3,$4,$4) RETURNING id`,
              [chapter.rows[0].id, item.topic, source, req.user.id],
            );
            created.topics += 1;
          }
          topicId = topic.rows[0].id;
        }
        if (item.objective) {
          const existing = await client.query("SELECT 1 FROM curriculum_objectives WHERE chapter_id=$1 AND lower(text)=lower($2)", [chapter.rows[0].id, item.objective]);
          if (!existing.rowCount) {
            await client.query(
              `INSERT INTO curriculum_objectives(chapter_id,topic_id,code,text,source,created_by,updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
              [chapter.rows[0].id, topicId, item.objectiveCode || "", item.objective, source, req.user.id],
            );
            created.objectives += 1;
          }
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { created, problems };
  }

  function importMessage(created) {
    const parts = Object.entries(created).filter(([, count]) => count).map(([kind, count]) => `${count} ${count === 1 ? kind.slice(0, -1) : kind}`);
    return parts.length ? `Added ${parts.join(", ")} as drafts for review.` : "Nothing new to add: everything is already in the library.";
  }

  app.post("/api/curriculum/import/stbb", ...libraryEditor, rateLimit({
    windowMs: 15 * 60 * 1000, limit: 3, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "The Sindh Textbook Board sync can run 3 times every 15 minutes." },
  }), async (req, res) => {
    let curricula;
    try {
      curricula = await fetchStbbCurriculumDrafts();
    } catch (error) {
      console.error("STBB library sync failed.", error.message);
      return res.status(502).json({ error: "The Sindh Textbook Board site couldn't be read just now. Nothing was changed; try again later." });
    }
    const { items, unmatched } = stbbLibraryItems(curricula);
    const { created, problems } = await applyItems(req, items, "stbb");
    await audit(req, "curriculum.import.stbb", "curriculum_library", null, { created, unmatched: unmatched.length });
    changed();
    res.status(201).json({ created, unmatched, problems, books: items.length, message: importMessage(created) });
  });

  app.get("/api/curriculum/import/template.csv", ...libraryEditor, (req, res) => {
    const csv = [spreadsheetColumns, ...spreadsheetExample]
      .map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(",")).join("\r\n");
    res.set("Cache-Control", "no-store");
    res.attachment("edupilot-curriculum-template.csv");
    res.type("text/csv").send(`\uFEFF${csv}\r\n`);
  });

  app.post("/api/curriculum/import/spreadsheet", ...libraryEditor, async (req, res) => {
    const csv = typeof req.body?.csv === "string" ? req.body.csv.replace(/^\uFEFF/, "") : "";
    if (!csv.trim() || Buffer.byteLength(csv, "utf8") > 1.5 * 1024 * 1024) return badRequest(res, "Choose a CSV file up to 1.5 MB.");
    const rows = parseCsvRows(csv);
    if (!rows) return badRequest(res, "The file couldn't be read. Save it as CSV (comma separated) and try again.");
    const boards = (await pool.query("SELECT slug,name,short_name \"shortName\" FROM curriculum_boards")).rows;
    const { items, errors } = normalizeSpreadsheetRows(rows, boards);
    if (!items.length) return res.status(400).json({ error: "No rows could be added.", problems: errors.slice(0, 50) });
    const { created, problems } = await applyItems(req, items, "spreadsheet");
    const allProblems = [...errors, ...problems].sort((a, b) => a.line - b.line);
    await audit(req, "curriculum.import.spreadsheet", "curriculum_library", null, { rows: items.length, created, problems: allProblems.length });
    changed();
    res.status(201).json({ created, problems: allProblems.slice(0, 50), problemCount: allProblems.length, message: importMessage(created) });
  });

  /* ---------- Library file: moves the whole library between servers ---------- */

  app.get("/api/curriculum/library/export", ...libraryEditor, async (req, res) => {
    const file = await buildLibraryExport(pool);
    await audit(req, "curriculum.library.export", "curriculum_library", null, file.counts);
    res.set("Cache-Control", "no-store");
    res.attachment(`edupilot-curriculum-library-${file.exportedAt.slice(0, 10)}.json`);
    res.type("application/json").send(JSON.stringify(file));
  });

  const libraryFileMaxMb = 30;
  const readLibraryFile = express.raw({ type: "application/octet-stream", limit: `${libraryFileMaxMb}mb` });
  const libraryFileBody = (req, res, next) => readLibraryFile(req, res, (error) => {
    if (!error) return next();
    res.status(error.status === 413 ? 413 : 400).json({ error: error.status === 413 ? `The file is larger than ${libraryFileMaxMb} MB.` : "The file couldn't be read. Choose it again." });
  });

  // ?preview=1 checks the file and counts what would change, then rolls back.
  app.post("/api/curriculum/library/import", ...libraryEditor, rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "Too many library imports. Try again in 15 minutes." },
  }), libraryFileBody, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return badRequest(res, "Choose the library file exported from EduPilot.");
    let data;
    try {
      data = JSON.parse(req.body.toString("utf8").replace(/^\uFEFF/, ""));
    } catch {
      return badRequest(res, "This isn't a curriculum library file exported from EduPilot.");
    }
    const { library, problems, problemCount } = checkLibraryFile(data);
    if (!library) return res.status(400).json({ error: `The file has ${problemCount === 1 ? "a problem" : `${problemCount} problems`}, so nothing was imported.`, problems, problemCount });
    const preview = req.query.preview === "1";
    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      result = await applyLibrary(client, library, { userId: req.user.id });
      await client.query(preview || result.error ? "ROLLBACK" : "COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (result.error) return res.status(409).json({ error: result.error });
    const added = Object.values(result.counts).reduce((total, count) => total + count.added, 0);
    const updated = Object.values(result.counts).reduce((total, count) => total + count.updated, 0);
    if (!preview) {
      await audit(req, "curriculum.library.import", "curriculum_library", null, { counts: result.counts, exportedAt: String(data.exportedAt || "").slice(0, 40) });
      if (added || updated) changed();
    }
    const summary = added || updated ? `${added} new and ${updated} updated` : "";
    res.json({
      preview, counts: result.counts, notInFile: result.notInFile, exportedAt: data.exportedAt || null,
      message: preview
        ? (summary ? `Ready to import: ${summary}. Nothing has changed yet.` : "Everything in this file is already on this server.")
        : (summary ? `Imported: ${summary}.` : "Nothing to import: everything in this file is already on this server."),
    });
  });

  /* ---------- AI readers (preview only; saving is a separate step) ---------- */

  async function bookContext(bookId) {
    const result = await pool.query(
      `SELECT b.id,b.title,b.medium,s.name subject,s.grade_code,cb.short_name board
       FROM curriculum_books b JOIN curriculum_subjects s ON s.id=b.subject_id JOIN curriculum_boards cb ON cb.id=s.board_id WHERE b.id=$1`,
      [bookId],
    );
    return result.rows[0] || null;
  }

  // Accepts up to 3 photos as data URLs; checks the bytes are JPEG, PNG or WebP.
  function readImages(value) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 3) return null;
    const images = [];
    for (const item of value) {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(item || ""));
      if (!match) return null;
      const bytes = Buffer.from(match[2], "base64");
      if (bytes.length > 1.5 * 1024 * 1024) return null;
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const webp = bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
      if (!jpeg && !png && !webp) return null;
      images.push(`data:${jpeg ? "image/jpeg" : png ? "image/png" : "image/webp"};base64,${match[2]}`);
    }
    return images;
  }

  app.post("/api/curriculum/ai/chapters", ...libraryEditor, aiLimit, async (req, res) => {
    if (!isUuid(req.body?.bookId)) return badRequest(res, "Choose a book.");
    const book = await bookContext(req.body.bookId);
    if (!book) return res.status(404).json({ error: "Book not found." });
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 12000) : "";
    const images = readImages(req.body?.images);
    if (images === null) return badRequest(res, "Add up to 3 photos (JPEG, PNG or WebP), each under 1.5 MB.");
    if (!text && !images.length) return badRequest(res, "Paste the contents page or add a photo of it.");
    const system = [
      "You read the contents page of a school textbook and list its chapters.",
      'Reply with JSON only, in this shape: {"chapters":[{"number":1,"title":"Chapter title","topics":["Sub-heading"]}]}.',
      "Copy chapter titles exactly as printed, in the book's own language and script. Put the unit or chapter number in \"number\", not in the title, and leave out page numbers.",
      "Add topics only when the contents page lists sub-headings under a chapter.",
      "Never invent chapters. If this is not a contents page, reply {\"chapters\":[]}.",
    ].join(" ");
    const intro = `Book: ${book.title} (${book.board}, ${gradeLabel(book.grade_code)}, ${book.subject}${book.medium ? `, ${book.medium} medium` : ""}).`;
    const content = [{ type: "text", text: `${intro}\n${text ? `Contents page text:\n${text}` : "Contents page photos:"}` },
      ...images.map((url) => ({ type: "image_url", image_url: { url } }))];
    const reply = await askAi(system, [{ role: "user", content }], { maxTokens: 4000, maxChars: 30000, temperature: 0 });
    const chapters = parseAiChapters(reply);
    await storeAiInteraction(req, "agent", "curriculum_reader", book.subject,
      `${intro} ${text ? `Pasted text (${text.length} characters)` : `${images.length} contents photo(s)`}`, reply.slice(0, 4000));
    if (!chapters) return res.status(422).json({ error: "The AI reply couldn't be read. Try a clearer photo or paste the text instead." });
    if (!chapters.length) return res.status(422).json({ error: "No chapters were found. Check that the photo or text is the book's contents page." });
    res.json({ chapters, message: `Found ${chapters.length} chapter${chapters.length === 1 ? "" : "s"}. Check them against the book before saving.` });
  });

  app.post("/api/curriculum/ai/objectives", ...libraryEditor, aiLimit, async (req, res) => {
    if (!isUuid(req.body?.chapterId)) return badRequest(res, "Choose a chapter.");
    const chapter = await pool.query(
      `SELECT c.title,b.title book,s.name subject,s.grade_code,cb.short_name board FROM curriculum_chapters c
       JOIN curriculum_books b ON b.id=c.book_id JOIN curriculum_subjects s ON s.id=b.subject_id JOIN curriculum_boards cb ON cb.id=s.board_id WHERE c.id=$1`,
      [req.body.chapterId],
    );
    if (!chapter.rowCount) return res.status(404).json({ error: "Chapter not found." });
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 15000) : "";
    if (text.length < 20) return badRequest(res, "Paste the learning objectives (SLOs) from the official curriculum document.");
    const place = chapter.rows[0];
    const system = [
      "You copy student learning objectives (SLOs) from an official curriculum document.",
      'Reply with JSON only: {"objectives":[{"code":"SLO code if printed, else empty","text":"Objective as written"}]}.',
      "Keep the wording of each objective. Only include objectives that belong to the chapter named by the user.",
      "Never write new objectives. If none match, reply {\"objectives\":[]}.",
    ].join(" ");
    const intro = `Chapter: ${place.title} — ${place.book} (${place.board}, ${gradeLabel(place.grade_code)}, ${place.subject}).`;
    const reply = await askAi(system, [{ role: "user", content: `${intro}\nCurriculum text:\n${text}` }], { maxTokens: 3000, maxChars: 20000, temperature: 0 });
    const objectives = parseAiObjectives(reply);
    await storeAiInteraction(req, "agent", "curriculum_reader", place.subject, `${intro} Pasted text (${text.length} characters)`, reply.slice(0, 4000));
    if (!objectives) return res.status(422).json({ error: "The AI reply couldn't be read. Try pasting a shorter part of the document." });
    if (!objectives.length) return res.status(422).json({ error: "No objectives for this chapter were found in the pasted text." });
    res.json({ objectives, message: `Found ${objectives.length} objective${objectives.length === 1 ? "" : "s"}. Check them before saving.` });
  });

  // Saves the checked AI preview as drafts.
  app.post("/api/curriculum/books/:id/chapters/bulk", ...libraryEditor, async (req, res) => {
    if (!isUuid(req.params.id)) return badRequest(res, "Invalid book.");
    const book = await bookContext(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found." });
    const list = Array.isArray(req.body?.chapters) ? req.body.chapters.slice(0, 80) : [];
    const chapters = list.map((item, index) => ({
      number: Number.isInteger(Number(item?.number)) && Number(item.number) >= 1 && Number(item.number) <= 200 ? Number(item.number) : index + 1,
      title: cleanText(item?.title, 200),
      topics: Array.isArray(item?.topics) ? item.topics.map((topic) => cleanText(topic, 200)).filter(Boolean).slice(0, 30) : [],
    })).filter((item) => item.title);
    if (!chapters.length) return badRequest(res, "Add at least one chapter title.");
    const source = req.body?.source === "ai" ? "ai" : "manual";
    const created = { chapters: 0, topics: 0 };
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const chapter of chapters) {
        const exists = await client.query("SELECT id FROM curriculum_chapters WHERE book_id=$1 AND lower(title)=lower($2)", [book.id, chapter.title]);
        const saved = exists.rowCount ? exists : await client.query(
          "INSERT INTO curriculum_chapters(book_id,number,title,source,created_by,updated_by) VALUES ($1,$2,$3,$4,$5,$5) RETURNING id",
          [book.id, chapter.number, chapter.title, source, req.user.id],
        );
        if (!exists.rowCount) created.chapters += 1;
        for (const [index, topic] of chapter.topics.entries()) {
          const topicExists = await client.query("SELECT 1 FROM curriculum_topics WHERE chapter_id=$1 AND lower(title)=lower($2)", [saved.rows[0].id, topic]);
          if (topicExists.rowCount) continue;
          await client.query(
            "INSERT INTO curriculum_topics(chapter_id,number,title,source,created_by,updated_by) VALUES ($1,$2,$3,$4,$5,$5)",
            [saved.rows[0].id, index + 1, topic, source, req.user.id],
          );
          created.topics += 1;
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(req, "curriculum.chapters.bulk", "curriculum_books", book.id, { created, source });
    changed();
    res.status(201).json({ created, message: importMessage(created) });
  });

  app.post("/api/curriculum/chapters/:id/objectives/bulk", ...libraryEditor, async (req, res) => {
    if (!isUuid(req.params.id)) return badRequest(res, "Invalid chapter.");
    const chapter = await pool.query("SELECT id FROM curriculum_chapters WHERE id=$1", [req.params.id]);
    if (!chapter.rowCount) return res.status(404).json({ error: "Chapter not found." });
    const objectives = (Array.isArray(req.body?.objectives) ? req.body.objectives.slice(0, 100) : [])
      .map((item) => ({ code: cleanText(item?.code, 40) || "", text: cleanText(item?.text, 500) }))
      .filter((item) => item.text);
    if (!objectives.length) return badRequest(res, "Add at least one objective.");
    const source = req.body?.source === "ai" ? "ai" : "manual";
    let added = 0;
    for (const objective of objectives) {
      const saved = await pool.query(
        `INSERT INTO curriculum_objectives(chapter_id,code,text,source,created_by,updated_by)
         SELECT $1,$2,$3,$4,$5,$5 WHERE NOT EXISTS (SELECT 1 FROM curriculum_objectives WHERE chapter_id=$1 AND lower(text)=lower($3))`,
        [req.params.id, objective.code, objective.text, source, req.user.id],
      );
      added += saved.rowCount;
    }
    await audit(req, "curriculum.objectives.bulk", "curriculum_chapters", req.params.id, { added, source });
    changed();
    res.status(201).json({ created: { objectives: added }, message: importMessage({ objectives: added }) });
  });

  /* ---------- Review ---------- */

  app.get("/api/curriculum/review", ...libraryEditor, async (req, res) => {
    const [counts, boards] = await Promise.all([draftCounts(), pool.query("SELECT id,slug,short_name,sort_order FROM curriculum_boards")]);
    const order = new Map(curriculumGrades.map((grade) => [grade.code, grade.sortOrder]));
    const boardById = new Map(boards.rows.map((row) => [row.id, row]));
    res.set("Cache-Control", "no-store");
    res.json({
      groups: counts
        .map((row) => ({
          board: boardById.get(row.board_id)?.slug, boardName: boardById.get(row.board_id)?.short_name,
          grade: row.grade_code, gradeLabel: gradeLabel(row.grade_code),
          counts: { subjects: row.subjects, books: row.books, chapters: row.chapters, topics: row.topics, objectives: row.objectives },
          total: row.total, sort: [boardById.get(row.board_id)?.sort_order || 0, order.get(row.grade_code) || 0],
        }))
        .sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1])
        .map(({ sort, ...row }) => row),
    });
  });

  // Approves every draft in one board and grade, or in one book.
  app.post("/api/curriculum/review/approve", ...libraryEditor, async (req, res) => {
    const board = await boardBySlug(req.body?.board);
    const gradeCode = String(req.body?.grade || "");
    if (!board) return badRequest(res, "Choose a board and grade.");
    const bookId = req.body?.bookId;
    if (bookId !== undefined && !isUuid(bookId)) return badRequest(res, "Invalid book.");
    const scope = bookId
      ? { books: "b.id=$3", where: "b.id=$3" }
      : { books: "true", where: "true" };
    const params = [board.id, gradeCode, ...(bookId ? [bookId] : [])];
    const client = await pool.connect();
    const approved = {};
    try {
      await client.query("BEGIN");
      const subjectsIn = "SELECT id FROM curriculum_subjects WHERE board_id=$1 AND grade_code=$2";
      const booksIn = `SELECT b.id FROM curriculum_books b WHERE b.subject_id IN (${subjectsIn}) AND ${scope.books}`;
      const chaptersIn = `SELECT id FROM curriculum_chapters WHERE book_id IN (${booksIn})`;
      if (!bookId) approved.subjects = (await client.query(`UPDATE curriculum_subjects SET status='approved',updated_by=$${params.length + 1},updated_at=NOW() WHERE id IN (${subjectsIn}) AND status='draft'`, [...params, req.user.id])).rowCount;
      approved.books = (await client.query(`UPDATE curriculum_books SET status='approved',updated_by=$${params.length + 1},updated_at=NOW() WHERE id IN (${booksIn}) AND status='draft'`, [...params, req.user.id])).rowCount;
      approved.chapters = (await client.query(`UPDATE curriculum_chapters SET status='approved',updated_by=$${params.length + 1},updated_at=NOW() WHERE id IN (${chaptersIn}) AND status='draft'`, [...params, req.user.id])).rowCount;
      approved.topics = (await client.query(`UPDATE curriculum_topics SET status='approved',updated_by=$${params.length + 1},updated_at=NOW() WHERE chapter_id IN (${chaptersIn}) AND status='draft'`, [...params, req.user.id])).rowCount;
      approved.objectives = (await client.query(`UPDATE curriculum_objectives SET status='approved',updated_by=$${params.length + 1},updated_at=NOW() WHERE chapter_id IN (${chaptersIn}) AND status='draft'`, [...params, req.user.id])).rowCount;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const total = Object.values(approved).reduce((sum, count) => sum + count, 0);
    await audit(req, "curriculum.review.approve", "curriculum_library", `${board.slug}:${gradeCode}${bookId ? `:${bookId}` : ""}`, approved);
    changed();
    res.json({ approved, message: total ? `Approved ${total} item${total === 1 ? "" : "s"}.` : "There were no drafts to approve." });
  });

  /* ---------- Phase 2: lists for every portal ---------- */

  // Board, class, medium, group and subject lists for dropdowns. Families see
  // only what their organization offers; teachers get the full lists.
  app.get("/api/curriculum/options", authenticate, async (req, res) => {
    const [boards, teacher] = await Promise.all([
      offeredLibrary(pool, req.user.tenant_id),
      teacherOptionLists(pool),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({
      grades: curriculumGrades.map(({ code, label }) => ({ code, label })),
      mediums: curriculumMediums,
      boards,
      teacher,
    });
  });

  // A learner's subjects with their books and chapter counts (student: self;
  // parent: a linked learner).
  app.get("/api/curriculum/my-subjects", authenticate, requireRole("student", "parent"), async (req, res) => {
    let learnerId = req.user.id;
    if (req.user.role === "parent") {
      learnerId = Number(req.query.learnerId);
      const linked = Number.isSafeInteger(learnerId) && await pool.query(
        "SELECT 1 FROM family_links WHERE tenant_id=$1 AND guardian_id=$2 AND learner_id=$3 AND revoked_at IS NULL",
        [req.user.tenant_id, req.user.id, learnerId],
      );
      if (!linked?.rowCount) return res.status(404).json({ error: "Linked learner not found." });
    } else if (req.user.role !== "student") {
      return res.status(403).json({ error: "Only students and parents can open My subjects." });
    }
    const found = await pool.query(
      `SELECT u.name,fa.profile->'academicProfile' academic FROM users u
       LEFT JOIN family_account_applications fa ON fa.user_id=u.id AND fa.role='student'
       WHERE u.id=$1 AND u.tenant_id=$2`,
      [learnerId, req.user.tenant_id],
    );
    if (!found.rowCount) return res.status(404).json({ error: "Learner not found." });
    const academic = found.rows[0].academic || null;
    const board = academic?.boardSlug ? await boardBySlug(academic.boardSlug) : null;
    const libraryIds = Array.isArray(academic?.subjectIds) ? academic.subjectIds.filter(isUuid) : [];
    const subjects = libraryIds.length
      ? (await pool.query("SELECT id,name FROM curriculum_subjects WHERE id=ANY($1::uuid[]) AND status='approved' ORDER BY sort_order,name", [libraryIds])).rows
      : [];
    const books = subjects.length
      ? (await pool.query(
        `SELECT b.id,b.subject_id,b.medium,b.title,b.official_url,
                (SELECT COUNT(*)::int FROM curriculum_chapters c WHERE c.book_id=b.id AND c.status='approved') chapters
         FROM curriculum_books b WHERE b.subject_id=ANY($1::uuid[]) AND b.status='approved'
         ORDER BY array_position(ARRAY['English','Urdu','Sindhi',''],b.medium),b.title`,
        [subjects.map((row) => row.id)],
      )).rows
      : [];
    const medium = academic?.medium || "";
    const listed = new Set(subjects.map((row) => subjectKey(row.name)));
    // A published Academy course for a subject of this class (Phase 5), with the learner's enrolment.
    const courses = academic ? (await pool.query(
      `SELECT c.id,c.title,c.subject,c.grade,c.board_slug,c.grade_code,c.library_subject_id,e.status enrollment_status
       FROM learning_courses c LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.learner_id=$2 AND e.tenant_id=c.tenant_id
       WHERE c.tenant_id=$1 AND c.status='published' ORDER BY c.updated_at DESC`,
      [req.user.tenant_id, learnerId],
    ).catch(() => ({ rows: [] }))).rows.filter((course) => courseMatch(course, academic).forClass) : [];
    const courseFor = (id, name) => {
      const course = courses.find((item) => (id && item.library_subject_id === id) || subjectKey(item.subject) === subjectKey(name));
      return course ? { id: course.id, title: course.title, enrolled: course.enrollment_status === "active" } : null;
    };
    const typed = academic?.source === "library" ? academic.extraSubjects : academic?.subjects;
    res.set("Cache-Control", "no-store");
    res.json({
      learner: { id: learnerId, name: found.rows[0].name },
      academic: academic && {
        board: academic.board || "", boardShortName: board?.short_name || "", grade: academic.grade || "",
        medium, group: academic.group || "", academicYear: academic.academicYear || "",
        fromLibrary: academic.source === "library", officialUrl: board?.official_url || "",
      },
      subjects: [
        ...subjects.map((subject) => {
          const own = books.filter((book) => book.subject_id === subject.id);
          const inMedium = own.filter((book) => !medium || book.medium === medium || book.medium === "");
          return {
            id: subject.id, name: subject.name, inLibrary: true, course: courseFor(subject.id, subject.name),
            books: (inMedium.length ? inMedium : own).map((book) => ({
              id: book.id, title: book.title, medium: book.medium, officialUrl: book.official_url, chapters: book.chapters,
            })),
          };
        }),
        ...(Array.isArray(typed) ? typed : [])
          .filter((name) => !listed.has(subjectKey(name)))
          .map((name) => ({ id: null, name: String(name), inLibrary: false, books: [], course: courseFor(null, name) })),
      ],
    });
  });

  // Boards, classes and subjects families typed because they weren't listed.
  app.get("/api/curriculum/requests", ...libraryEditor, async (req, res) => {
    const result = await pool.query(
      `SELECT r.id,r.board,r.grade,r.subjects,r.status,r.created_at,t.name tenant_name,u.name requested_by_name
       FROM curriculum_requests r
       LEFT JOIN tenants t ON t.id=r.tenant_id
       LEFT JOIN users u ON u.id=r.requested_by
       WHERE r.status='open' ORDER BY r.created_at DESC LIMIT 200`,
    );
    res.set("Cache-Control", "no-store");
    res.json({
      requests: result.rows.map((row) => ({
        id: row.id, board: row.board, grade: row.grade, subjects: row.subjects, createdAt: row.created_at,
        organization: row.tenant_name || "", requestedBy: row.requested_by_name || "",
      })),
    });
  });

  app.patch("/api/curriculum/requests/:id", ...libraryEditor, async (req, res) => {
    const status = String(req.body?.status || "");
    if (!isUuid(req.params.id) || !["added", "dismissed"].includes(status)) return badRequest(res, "Choose Added or Dismiss.");
    const result = await pool.query(
      "UPDATE curriculum_requests SET status=$1,resolved_by=$2,resolved_at=NOW() WHERE id=$3 AND status='open' RETURNING id",
      [status, req.user.id, req.params.id],
    );
    if (!result.rowCount) return res.status(404).json({ error: "That request was already handled." });
    await audit(req, `curriculum.request.${status}`, "curriculum_request", req.params.id);
    changed();
    res.json({ message: status === "added" ? "Marked as added to the library." : "Request dismissed." });
  });

  /* ---------- Admin: which boards and grades the organization offers ---------- */

  app.get("/api/curriculum/settings", authenticate, requireRole("admin"), async (req, res) => {
    const [boards, grades, settings] = await Promise.all([
      pool.query("SELECT id,slug,name,short_name,region,description FROM curriculum_boards ORDER BY sort_order,name"),
      pool.query("SELECT board_id,grade_code FROM curriculum_board_grades"),
      pool.query("SELECT board_id,enabled,grade_codes FROM tenant_curriculum_settings WHERE tenant_id=$1", [req.user.tenant_id]),
    ]);
    const order = new Map(curriculumGrades.map((grade) => [grade.code, grade.sortOrder]));
    res.set("Cache-Control", "no-store");
    res.json({
      boards: boards.rows.map((board) => {
        const setting = settings.rows.find((row) => row.board_id === board.id);
        const offered = grades.rows.filter((row) => row.board_id === board.id).map((row) => row.grade_code)
          .sort((a, b) => order.get(a) - order.get(b));
        return {
          slug: board.slug, name: board.name, shortName: board.short_name, region: board.region, description: board.description,
          enabled: setting ? setting.enabled : true,
          grades: offered.map((code) => ({ code, label: gradeLabel(code), enabled: !setting?.grade_codes || setting.grade_codes.includes(code) })),
        };
      }),
    });
  });

  app.put("/api/curriculum/settings", authenticate, requireRole("admin"), async (req, res) => {
    const list = Array.isArray(req.body?.boards) ? req.body.boards : null;
    if (!list || list.length > 50) return badRequest(res, "Send the boards to save.");
    const boards = (await pool.query("SELECT id,slug FROM curriculum_boards")).rows;
    const grades = (await pool.query("SELECT board_id,grade_code FROM curriculum_board_grades")).rows;
    const rows = [];
    for (const item of list) {
      const board = boards.find((row) => row.slug === item?.slug);
      if (!board || typeof item.enabled !== "boolean" || !Array.isArray(item.grades)) return badRequest(res, "Check the boards and grades.");
      const offered = grades.filter((row) => row.board_id === board.id).map((row) => row.grade_code);
      const chosen = [...new Set(item.grades.map(String))];
      if (chosen.some((code) => !offered.includes(code))) return badRequest(res, "One of the grades isn't offered by that board.");
      if (item.enabled && !chosen.length) return badRequest(res, "Choose at least one grade for each board you offer.");
      rows.push([board.id, item.enabled, chosen.length === offered.length ? null : chosen]);
    }
    const enabledCount = rows.filter((row) => row[1]).length + boards.filter((board) => !rows.some((row) => row[0] === board.id)).length;
    if (!enabledCount) return badRequest(res, "Offer at least one board.");
    for (const [boardId, enabled, gradeCodes] of rows) {
      await pool.query(
        `INSERT INTO tenant_curriculum_settings(tenant_id,board_id,enabled,grade_codes,updated_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id,board_id) DO UPDATE SET enabled=EXCLUDED.enabled,grade_codes=EXCLUDED.grade_codes,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
        [req.user.tenant_id, boardId, enabled, gradeCodes, req.user.id],
      );
    }
    await audit(req, "curriculum.settings.update", "tenant", String(req.user.tenant_id), { boards: rows.length });
    res.json({ message: "Curriculum settings saved." });
  });
}

module.exports = {
  registerCurriculumRoutes, seedCurriculumLibrary, curriculumSchemaSql,
  convertLegacyCurriculumValues, linkLearnerLibrarySubjects, checkLearnerCurriculum, recordCurriculumRequest, offeredLibrary, teacherOptionLists,
};
