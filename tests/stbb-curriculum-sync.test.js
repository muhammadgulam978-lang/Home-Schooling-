const test = require("node:test");
const assert = require("node:assert/strict");
const {
  fetchStbbCurriculumDrafts,
  parseClassPages,
  parseBooks,
  parseClassLinks,
  safePortalUrl,
} = require("../stbb-curriculum-sync");

const homePage = `
  <a href="https://portal.stbb.edu.pk/ebooks/class.php?id=10">Class IX 2 books</a>
  <a href="/ebooks/class.php?id=11">Class X 1 book</a>
  <a href="https://attacker.example/ebooks/class.php?id=12">Class XI 1 book</a>`;
const classPage = `
  <a class="book-card" href="/ebooks/book.php?id=212">
    <span class="book-medium-badge">English</span>
    <span class="book-title">Biology IX</span>
  </a>`;

test("parses only approved STBB class and textbook URLs", () => {
  assert.deepEqual(parseClassLinks(homePage), [
    { id: "10", grade: "IX", bookCount: 2, url: "https://portal.stbb.edu.pk/ebooks/class.php?id=10" },
    { id: "11", grade: "X", bookCount: 1, url: "https://portal.stbb.edu.pk/ebooks/class.php?id=11" },
  ]);
  assert.deepEqual(parseBooks(classPage, "https://portal.stbb.edu.pk/ebooks/class.php?id=10"), [
    {
      title: "Biology IX",
      medium: "English",
      sourceUrl: "https://portal.stbb.edu.pk/ebooks/book.php?id=212",
    },
  ]);
  assert.equal(safePortalUrl("https://portal.stbb.edu.pk.evil.example/ebooks/index.php", "https://portal.stbb.edu.pk/"), null);
});

test("discovers bounded pagination for the same official STBB class only", () => {
  const html = `
    <a href="?id=10&page=1">1</a>
    <a href="?id=10&page=2">2</a>
    <a href="?id=11&page=3">Other class</a>`;
  assert.deepEqual(
    parseClassPages(html, "https://portal.stbb.edu.pk/ebooks/class.php?id=10"),
    [1, 2],
  );
  assert.throws(
    () => parseClassPages('<a href="?id=10&page=6">6</a>', "https://portal.stbb.edu.pk/ebooks/class.php?id=10"),
    /pagination outside the supported page limit/,
  );
});

test("sync builds review-only entries from the full fetched class list", async () => {
  const secondClassPage = `
    <a class="book-card" href="/ebooks/book.php?id=213">
      <span class="book-medium-badge">Urdu</span>
      <span class="book-title">Urdu Biology IX</span>
    </a>`;
  const pages = new Map([
    ["https://portal.stbb.edu.pk/ebooks/index.php", homePage],
    ["https://portal.stbb.edu.pk/ebooks/class.php?id=10", `${classPage}<a href="?id=10&page=2">2</a>`],
    ["https://portal.stbb.edu.pk/ebooks/class.php?id=10&page=2", secondClassPage],
    ["https://portal.stbb.edu.pk/ebooks/class.php?id=11", classPage],
  ]);
  const result = await fetchStbbCurriculumDrafts({
    fetchPage: async (url) => pages.get(url),
    fetchedOn: "2026-04-04",
  });
  assert.equal(result.length, 2);
  assert.equal(result[0].grade, "IX");
  assert.equal(result[0].academicYear, "Unspecified");
  assert.match(result[0].sourceLabel, /2026-04-04/);
  assert.deepEqual(result[0].subjects[0].books[0], {
    title: "Biology IX",
    publisher: "",
    edition: "",
    isbn: "",
    medium: "English",
    sourceUrl: "https://portal.stbb.edu.pk/ebooks/book.php?id=212",
  });
});
