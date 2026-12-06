const { parse } = require("node-html-parser");
const { normalizeCurriculumRows } = require("./curriculum-catalog-validation");

const portalOrigin = "https://portal.stbb.edu.pk";
const homeUrl = `${portalOrigin}/ebooks/index.php`;
const maximumPageBytes = 3 * 1024 * 1024;
const maximumClassPages = 5;
const curriculumHeaders = [
  "board", "curriculum", "grade", "academicYear", "subject", "bookTitle",
  "publisher", "edition", "isbn", "medium", "bookUrl", "syllabusUrl",
  "sourceLabel", "sourceUrl",
];

function safePortalUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);
    if (url.protocol !== "https:" || url.hostname !== "portal.stbb.edu.pk"
        || url.port || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

async function fetchPortalPage(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "manual" });
    if (!response.ok || response.status >= 300) {
      throw new Error(`STBB portal returned HTTP ${response.status} for ${new URL(url).pathname}.`);
    }
    if (response.url && safePortalUrl(response.url) === null) {
      throw new Error("STBB portal redirected outside the approved host.");
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("text/html")) {
      throw new Error("STBB portal returned a non-HTML curriculum page.");
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("STBB portal response had no readable body.");
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumPageBytes) {
        await reader.cancel();
        throw new Error("STBB portal page exceeded the 3 MB limit.");
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    clearTimeout(timeout);
  }
}

function parseClassLinks(html) {
  const root = parse(html);
  const classes = new Map();
  for (const anchor of root.querySelectorAll("a[href]")) {
    const url = safePortalUrl(anchor.getAttribute("href"), homeUrl);
    if (!url || url.pathname !== "/ebooks/class.php") continue;
    const id = url.searchParams.get("id");
    const label = anchor.textContent.replace(/\s+/g, " ").trim();
    const match = label.match(/class\s+(.+?)\s+(\d+)\s+books?/i);
    const grade = match?.[1]?.trim();
    const bookCount = Number(match?.[2]);
    if (!/^\d{1,3}$/.test(id || "") || !grade || grade.length > 60
        || !Number.isInteger(bookCount) || bookCount < 1 || bookCount > 30) continue;
    classes.set(id, { id, grade, bookCount, url: `${portalOrigin}/ebooks/class.php?id=${id}` });
  }
  if (!classes.size || classes.size > 20) {
    throw new Error("The official STBB portal did not expose a valid, bounded class list.");
  }
  return [...classes.values()];
}

function parseClassPages(html, classUrl) {
  const classPage = safePortalUrl(classUrl);
  if (!classPage || classPage.pathname !== "/ebooks/class.php") {
    throw new Error("The STBB class page URL is invalid.");
  }
  const classId = classPage.searchParams.get("id");
  const pages = new Set([1]);
  const root = parse(html);
  for (const anchor of root.querySelectorAll("a[href]")) {
    const url = safePortalUrl(anchor.getAttribute("href"), classUrl);
    if (!url || url.pathname !== "/ebooks/class.php" || url.searchParams.get("id") !== classId) continue;
    const page = Number(url.searchParams.get("page") || "1");
    if (!Number.isInteger(page) || page < 1 || page > maximumClassPages) {
      throw new Error("The STBB class page exposed pagination outside the supported page limit.");
    }
    pages.add(page);
  }
  return [...pages].sort((left, right) => left - right);
}

function parseBooks(html, classUrl) {
  const root = parse(html);
  const books = [];
  for (const card of root.querySelectorAll("a.book-card[href]")) {
    const url = safePortalUrl(card.getAttribute("href"), classUrl);
    const title = card.querySelector(".book-title")?.textContent.replace(/\s+/g, " ").trim() || "";
    const medium = card.querySelector(".book-medium-badge")?.textContent.replace(/\s+/g, " ").trim() || "Unspecified";
    if (!url || url.pathname !== "/ebooks/book.php" || !/^\d{1,6}$/.test(url.searchParams.get("id") || "")
        || !title || title.length > 180 || medium.length > 40) continue;
    books.push({ title, medium, sourceUrl: url.toString() });
    if (books.length > 30) throw new Error("An STBB class page exceeded the 30-book import limit.");
  }
  if (!books.length) throw new Error(`No textbook records were found on official class page ${new URL(classUrl).pathname}.`);
  return books;
}

async function fetchClassBooks(schoolClass, fetchPage) {
  const firstHtml = await fetchPage(schoolClass.url);
  const pageNumbers = parseClassPages(firstHtml, schoolClass.url);
  const booksByUrl = new Map(
    parseBooks(firstHtml, schoolClass.url).map((book) => [book.sourceUrl, book]),
  );
  for (const pageNumber of pageNumbers.slice(1)) {
    const pageUrl = new URL(schoolClass.url);
    pageUrl.searchParams.set("page", String(pageNumber));
    const html = await fetchPage(pageUrl.toString());
    for (const book of parseBooks(html, pageUrl.toString())) booksByUrl.set(book.sourceUrl, book);
  }
  const books = [...booksByUrl.values()];
  if (books.length !== schoolClass.bookCount) {
    throw new Error(`STBB listed ${schoolClass.bookCount} books for ${schoolClass.grade}, but ${books.length} unique book links were retrieved.`);
  }
  return books;
}

async function mapConcurrent(items, concurrency, mapItem) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapItem(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function fetchStbbCurriculumDrafts({ fetchPage = fetchPortalPage, fetchedOn = new Date().toISOString().slice(0, 10) } = {}) {
  const classes = parseClassLinks(await fetchPage(homeUrl));
  const classBooks = await mapConcurrent(classes, 3, async (schoolClass) => ({
    schoolClass,
    books: await fetchClassBooks(schoolClass, fetchPage),
  }));
  const rows = [curriculumHeaders];
  for (const { schoolClass, books } of classBooks) {
    for (const book of books) {
      rows.push([
        "Sindh Textbook Board (STBB)",
        "Sindh Textbook Board",
        schoolClass.grade,
        "Unspecified",
        "STBB textbooks (subject not stated by portal)",
        book.title,
        "",
        "",
        "",
        book.medium,
        book.sourceUrl,
        "",
        `STBB official portal listing fetched ${fetchedOn}`,
        schoolClass.url,
      ]);
    }
  }
  const curricula = normalizeCurriculumRows(rows);
  if (!curricula) throw new Error("STBB catalog metadata failed curriculum validation; no entries were imported.");
  return curricula;
}

module.exports = {
  fetchStbbCurriculumDrafts,
  parseClassPages,
  parseBooks,
  parseClassLinks,
  safePortalUrl,
};
