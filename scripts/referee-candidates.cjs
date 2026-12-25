const UNIVERSITY_SOURCE = "東京都大学サッカー連盟";
const T_LEAGUE_SOURCE = "高円宮杯 JFA U-18 東京Tリーグ";
const UNIVERSITY_ROOT = "https://www.f-togakuren.com";
const UNIVERSITY_DATA = "https://data.f-togakuren.com/api/collections/get";
const UNIVERSITY_JS = `${UNIVERSITY_ROOT}/wp-content/themes/togakuren/js/common.js`;
const OWNER_NAME = "布施祐大郎";
const ROLE_NAMES = [
  ["主審", "Referee"],
  ["副審1", "Assistant referee 1"],
  ["副審2", "Assistant referee 2"],
  ["第4の審判員", "Fourth official"],
];

function isOwnerName(name) {
  return typeof name === "string" && name.normalize("NFKC").replace(/\s+/gu, "") === OWNER_NAME;
}

function validDate(raw) {
  const date = typeof raw === "string" && raw.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!date) return "";
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : "";
}

// The public league frontend uses this display-only authorization value to
// read its collections. Read it from the official script each time, never
// save or print it, and request already-published records only.
async function universityRecords(fetchHtml) {
  const common = await fetchHtml(UNIVERSITY_JS);
  const authorization = common.match(/Authorization\s*=\s*["'](Bearer [^"'\s]+)["']/)?.[1];
  if (!authorization) throw new Error("公式サイトの公開データ取得方式を確認できませんでした");

  async function read(collection, query) {
    const response = await fetchHtml(`${UNIVERSITY_DATA}/${collection}`, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify(query),
    });
    const data = JSON.parse(response);
    if (!Array.isArray(data.entries) || (Number.isInteger(data.total) && data.total > data.entries.length)) {
      throw new Error("公式サイトの公開記録がすべて取得できませんでした");
    }
    return data.entries;
  }

  const [games, series] = await Promise.all([
    read("games", {
      filter: {
        published: true,
        gameOver: true,
        referees: { $regex: "^\\s*布施[\\s　]*祐大郎\\s*$" },
      },
      fields: {
        _id: 1, seriesId: 1, published: 1, gameOver: 1, actualDate: 1,
        date: 1, hideDate: 1, referees: 1, gameRecords: 1, section: 1, noJustification: 1,
      },
      populate: 1,
      sort: { date: -1 },
    }),
    read("series", {
      filter: { published: true },
      fields: { _id: 1, published: 1, year: 1, name: 1, shortName: 1, type: 1 },
    }),
  ]);
  return { games, series };
}

function teamName(record) {
  const name = record?.team?.display || record?.team?.shortName;
  return typeof name === "string" ? name.trim() : "";
}

function scoreText(game, series) {
  const teams = game.gameRecords;
  // The official frontend shows a win/loss mark, rather than a score, for a
  // tournament decided without play. Do not publish it as a played result.
  if (series.type === "tournament" && teams.some((record) => Number(record.manualGoals) > 0)) return "";
  const scores = teams.map((record) => String(record.score ?? ""));
  if (!scores.every((score) => /^\d+$/.test(score))) return "";
  return scores.join("–");
}

function universitySourceUrl(series, game, home, away) {
  const url = new URL(`${UNIVERSITY_ROOT}/match`);
  url.searchParams.set("fy", String(series.year));
  url.searchParams.set("srys", series._id);
  // The official site opens game records in a popup. Its league sections have
  // round anchors; the named teams give an additional text-fragment hint.
  const round = series.type !== "tournament" && /^\d+$/.test(String(game.section)) ? `round-${game.section}` : "";
  url.hash = `${round}:~:text=${encodeURIComponent(home)},${encodeURIComponent(away)}`;
  return url.href;
}

function makeCandidate({ id, source, url, date, competition, home, away, score, role, section = "", tournament = false, note }) {
  const [japaneseRole, englishRole] = role;
  const title = `${home} vs ${away}`;
  const result = score ? ` ${score}` : "";
  const round = section && !tournament ? `（第${section}節）` : "";
  const roundEn = section && !tournament ? ` (Matchweek ${section})` : "";
  return {
    id,
    source,
    source_url: url,
    published_at: date,
    review_note: note,
    item: {
      source_id: id,
      title_ja: title,
      title,
      category_ja: "審判実績",
      category: "Refereeing",
      date,
      description_ja: `${japaneseRole}｜${competition}${round}${result}`,
      description: `${englishRole} | ${competition}${roundEn}${result}`,
      url,
      image: "",
      image_alt_ja: "",
      image_alt: "",
    },
  };
}

function universityCandidates({ games, series }) {
  const byId = new Map(series.filter((entry) => entry.published === true).map((entry) => [entry._id, entry]));
  const candidates = [];
  for (const game of games) {
    if (game.published !== true || game.gameOver !== true || game.hideDate === true || game.noJustification === true) continue;
    if (!/^[a-f\d]{24}$/i.test(game._id || "") || !Array.isArray(game.referees) || game.gameRecords?.length !== 2) continue;
    const competition = byId.get(game.seriesId);
    if (!competition || !/^[a-f\d]{24}$/i.test(competition._id || "") || !/^\d{4}$/.test(String(competition.year))) continue;
    if (competition.type === "tournament" && game.gameRecords.some((record) => Number(record.manualGoals) > 0)) continue;
    const competitionName = (competition.name || competition.shortName || "").trim().replace(/\s+/g, " ");
    const date = validDate(game.actualDate || game.date);
    const [home, away] = game.gameRecords.map(teamName);
    const score = scoreText(game, competition);
    if (!competitionName || !date || !home || !away || !score) continue;
    const url = universitySourceUrl(competition, game, home, away);
    game.referees.slice(0, ROLE_NAMES.length).forEach((referee, index) => {
      if (!isOwnerName(referee)) return;
      const role = ROLE_NAMES[index];
      candidates.push(makeCandidate({
        id: `referee:tokyo-university:${game._id}:${index}`,
        source: UNIVERSITY_SOURCE,
        url,
        date,
        competition: competitionName,
        home,
        away,
        score,
        role,
        section: /^\d+$/.test(String(game.section)) ? String(game.section) : "",
        tournament: competition.type === "tournament",
        note: `公式の終了済み試合記録に「${role[0]}：布施 祐大郎」と氏名が掲載されています。リンク先の大会ページで ${home} vs ${away} を選択すると試合詳細を確認できます。`,
      }));
    });
  }
  return candidates;
}

// The PDF records below were checked against the corresponding public T3/T4
// schedules and the referee-name field in each original official PDF.
// Some PDFs are scanned images. This bounded, manually verified set does not
// claim to cover every T League match or depend on unreliable OCR.
function verifiedTLeagueCandidates() {
  const verified = [
    { pdf: "1757244989", date: "2025-09-06", group: "T3 A", home: "FC町田ゼルビアユースB", away: "暁星", score: "6–0", section: "8" },
    { pdf: "1790561995", date: "2026-09-26", group: "T4 A", home: "日本体育大学荏原高等学校", away: "暁星高等学校", score: "4–0", section: "8" },
    { pdf: "1790840916", date: "2026-09-30", group: "T3 B", home: "都立石神井高等学校", away: "東海大学菅生高等学校", score: "2–3", section: "7" },
    { pdf: "1791179210", date: "2026-10-03", group: "T4 A", home: "横河武蔵野FC U-18(B)", away: "暁星高等学校", score: "3–4", section: "9" },
  ];
  return verified.map((record) => makeCandidate({
    id: `referee:tokyo-u18:p_${record.pdf}:0`,
    source: T_LEAGUE_SOURCE,
    url: `https://tokyo-u18.sakura.ne.jp/_data/game/p_${record.pdf}.pdf#page=1`,
    date: record.date,
    competition: `${record.date.slice(0, 4)}年度 高円宮杯 JFA U-18サッカーリーグ 東京 ${record.group}ブロック`,
    home: record.home,
    away: record.away,
    score: record.score,
    role: ROLE_NAMES[0],
    section: record.section,
    note: `公式記録PDFの主審欄に氏名「布施 祐大郎」が掲載されています。${record.group}ブロックの公式日程・結果にも${record.score}の結果を確認しています。`,
  }));
}

async function collectRefereeCandidates(currentPrivate, fetchHtml, warn = console.warn) {
  let records = verifiedTLeagueCandidates();
  try {
    records = [...records, ...universityCandidates(await universityRecords(fetchHtml))];
  } catch (error) {
    warn(`${UNIVERSITY_SOURCE}: ${error.message || error}`);
  }

  const projects = currentPrivate?.projects || [];
  const published = new Set(projects.map((project) => project.source_id));
  const links = new Set(projects.map((project) => project.url).filter(Boolean));
  return records.filter((record) => !published.has(record.id) && !links.has(record.source_url))
    .sort((a, b) => b.published_at.localeCompare(a.published_at) || a.id.localeCompare(b.id));
}

module.exports = { collectRefereeCandidates };
