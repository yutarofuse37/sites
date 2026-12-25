#!/usr/bin/env node
const fs = require("node:fs/promises");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { collectResearchCandidates } = require("./research-candidates.cjs");
const { collectPortfolioCandidates } = require("./portfolio-candidates.cjs");
const { collectSoccerCandidates, collectSoccerBlogCandidates, collectHistoricalSoccerCandidates } = require("./soccer-candidates.cjs");
const { collectRefereeCandidates } = require("./referee-candidates.cjs");

const root = path.resolve(__dirname, "..");
const defaultOutput = path.join(root, "automation/candidates.json");

async function readJson(filename) {
  return JSON.parse(await fs.readFile(filename, "utf8"));
}

async function fetchResponse(url, accept, userAgent = "YutaroFuse-site-content-review (https://yutarofuse37.github.io/sites/)", options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: accept,
      "User-Agent": userAgent,
      ...options.headers,
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

const fetchJson = async (url) => (await fetchResponse(url, "application/json")).json();
const fetchText = async (url) => (await fetchResponse(url, "application/atom+xml, application/xml, text/xml")).text();
const fetchHtml = async (url, options) => (await fetchResponse(url, "text/html", "Mozilla/5.0", options)).text();

async function readPrevious(filename) {
  try {
    const report = await readJson(filename);
    if (report.version === 1 && Array.isArray(report.papers) && Array.isArray(report.projects)) {
      return report;
    }
    throw new Error("Unsupported candidate report format");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { papers: [], projects: [] };
  }
}

async function collectWithFallback(collector, current, previous, sourceName, warnings, getData) {
  const sourceWarnings = [];
  const warn = (message) => sourceWarnings.push(String(message));
  let candidates = [];
  try {
    candidates = await collector(current, getData, warn);
  } catch (error) {
    if (!sourceWarnings.length) warn(`${sourceName}: ${error.message}`);
  }
  warnings.push(...sourceWarnings);
  if (!sourceWarnings.length) return candidates;

  // Keep the last known candidates from a source that could not be refreshed.
  // The report displays the warnings, and every candidate still requires review.
  const failedSources = sourceWarnings.map((warning) => warning.toLowerCase());
  const retained = previous.filter((candidate) =>
    candidate.source && failedSources.some((warning) =>
      warning.startsWith(candidate.source.toLowerCase()) ||
      warning.startsWith(sourceName.toLowerCase() + ":")
    )
  );
  return [...new Map([...retained, ...candidates].map((candidate) => [candidate.id, candidate])).values()];
}

function youtubeBacklog(previous, fresh, currentPrivate) {
  const published = new Set((currentPrivate.projects || []).map((project) => project.source_id));
  const freshIds = new Set(fresh.map((candidate) => candidate.id));
  return previous.filter((candidate) => !published.has(candidate.id) && !freshIds.has(candidate.id));
}

function uniquePaperCandidates(candidates) {
  const dois = new Set();
  return candidates.filter((candidate) => {
    const links = (candidate.item.links || []).map((link) => String(link.url || ""));
    const paperDois = links.filter((url) => /^https?:\/\/(?:dx\.)?doi\.org\//i.test(url))
      .map((url) => url.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").toLowerCase());
    if (paperDois.some((doi) => dois.has(doi))) return false;
    paperDois.forEach((doi) => dois.add(doi));
    return true;
  });
}

async function collectReport({
  currentPapers,
  currentPrivate,
  previous = { papers: [], projects: [] },
  getJson = fetchJson,
  getText = fetchText,
  getHtml = fetchHtml,
  backfillSoccer = false,
  now = new Date(),
}) {
  // Each source has its own warnings so a failure cannot discard successful results.
  const paperWarnings = [];
  const githubWarnings = [];
  const youtubeWarnings = [];
  const blogWarnings = [];
  const refereeWarnings = [];
  const historyWarnings = [];
  const previousGithub = previous.projects.filter((candidate) => candidate.source === "GitHub");
  const previousYoutube = previous.projects.filter((candidate) => candidate.source === "東京科学大学サッカー部 YouTube");
  const previousBlog = previous.projects.filter((candidate) => candidate.source === "東京科学大学サッカー部 公式サイト");
  const previousReferees = previous.projects.filter((candidate) =>
    ["東京都大学サッカー連盟", "高円宮杯 JFA U-18 東京Tリーグ"].includes(candidate.source));
  const [papers, github, youtube, blog, referees] = await Promise.all([
    collectWithFallback(collectResearchCandidates, currentPapers, previous.papers, "Research", paperWarnings, getJson),
    collectWithFallback(collectPortfolioCandidates, currentPrivate, previousGithub, "GitHub", githubWarnings, getJson),
    collectWithFallback(collectSoccerCandidates, currentPrivate, previousYoutube, "東京科学大学サッカー部 YouTube", youtubeWarnings, getText),
    collectWithFallback(collectSoccerBlogCandidates, currentPrivate, previousBlog, "東京科学大学サッカー部 公式サイト", blogWarnings, getJson),
    collectWithFallback(collectRefereeCandidates, currentPrivate, previousReferees, "Referee", refereeWarnings, getHtml),
  ]);
  const shouldBackfill = backfillSoccer || previous.soccer_history_pending === true;
  const historical = shouldBackfill
    ? await collectHistoricalSoccerCandidates(currentPrivate, getHtml, (message) => historyWarnings.push(String(message)),
        [...youtube, ...previousYoutube].map((candidate) => candidate.id.replace(/^youtube:/, "")))
      .catch((error) => {
        if (!historyWarnings.length) historyWarnings.push(`サッカー部YouTubeの過去動画: ${error.message}`);
        return [];
      })
    : [];
  const recentAndHistorical = [...new Map([...youtube, ...historical].map((candidate) => [candidate.id, candidate])).values()];
  const allVideos = [...recentAndHistorical, ...youtubeBacklog(previousYoutube, recentAndHistorical, currentPrivate)]
    .sort((left, right) => String(right.published_at || "").localeCompare(String(left.published_at || "")));
  const publishedPapers = new Set((currentPapers.paper_sections || [])
    .flatMap((section) => (section.items || []).map((item) => item.source_id)));
  const publishedProjects = new Set((currentPrivate.projects || []).map((project) => project.source_id));
  return {
    version: 1,
    generated_at: now.toISOString(),
    soccer_history_pending: shouldBackfill && historyWarnings.length > 0,
    papers: uniquePaperCandidates(papers).filter((candidate) => !publishedPapers.has(candidate.id)),
    projects: [...allVideos, ...blog, ...referees, ...github]
      .filter((candidate) => !publishedProjects.has(candidate.id)),
    warnings: [...paperWarnings, ...youtubeWarnings, ...historyWarnings, ...blogWarnings, ...refereeWarnings, ...githubWarnings],
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      output: { type: "string", default: defaultOutput },
      previous: { type: "string" },
      "backfill-soccer": { type: "boolean", default: false },
    },
  });
  const output = path.resolve(values.output);
  const [currentPapers, currentPrivate, previous] = await Promise.all([
    readJson(path.join(root, "data/papers.json")),
    readJson(path.join(root, "data/private.json")),
    readPrevious(path.resolve(values.previous || output)),
  ]);
  const report = await collectReport({ currentPapers, currentPrivate, previous, backfillSoccer: values["backfill-soccer"] });
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(report, null, 2) + "\n");
  await fs.rename(temporary, output);
  console.log(`Collected ${report.papers.length} research and ${report.projects.length} portfolio candidates.`);
  for (const warning of report.warnings) console.warn(warning);
  console.log(`Review report: ${output}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { collectReport };
