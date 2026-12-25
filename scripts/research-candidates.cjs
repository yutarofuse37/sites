// Public metadata sources. The collector only proposes additions to the site.
const RESEARCHMAP = "https://api.researchmap.jp/yutaro_fuse";
const ORCID = "0009-0006-3757-3541";

const text = (value) => typeof value === "string" ? value.trim() : "";
const normalize = (value) => text(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const list = (value) => Array.isArray(value) ? value : [];

function localized(value, lang) {
  if (typeof value === "string") return lang === "en" ? text(value) : "";
  return text(value?.[lang]);
}

function localizedNames(value, lang) {
  return list(value?.[lang]).map((person) => text(person?.name || person)).filter(Boolean)
    .join(lang === "ja" ? "，" : ", ");
}

function dateRange(start, end) {
  const from = text(start);
  const to = text(end);
  return from && to && from !== to ? `${from}–${to}` : from || to;
}

function doi(value) {
  const id = text(value).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
  return /^10\.\d{4,9}\/\S+$/i.test(id) ? id.toLowerCase() : "";
}

function doiLinks(values) {
  return [...new Set(list(values).map(doi).filter(Boolean))]
    .map((id) => ({ label: "DOI", url: `https://doi.org/${id}` }));
}

function makeItem({ title, title_ja, authors, authors_ja, venue, venue_ja, links }) {
  return {
    authors, authors_ja, title, title_ja, venue, venue_ja, venue_url: "",
    links, note: "", note_ja: "", slide_url: "", slide_label: "",
  };
}

function researchmapSection(record, type) {
  if (type === "presentations") return "Presentations";
  switch (record.published_paper_type) {
    case "scientific_journal":
    case "report_scientific_journal":
      return record.referee === true ? "Journal Papers (Peer-Reviewed)" : "Journal Articles";
    case "international_conference_proceedings":
      return record.referee === true ? "International Conferences (Peer-Reviewed)" : "Conference Papers";
    case "symposium":
    case "research_society":
    case "summary_international_conference":
    case "summary_national_conference":
      return "Conference Papers";
    case "technical_report":
      return "Preprints / Technical Reports";
    default:
      return "Other Publications";
  }
}

function researchmapRecord(record, type) {
  if (!record || (record.display && record.display !== "disclosed")) return null;
  const rawId = text(record["rm:id"]) || text(record["@id"]).split("/").pop();
  if (!rawId || !/^[\w-]+$/.test(rawId)) return null;

  const presentation = type === "presentations";
  const titles = presentation ? record.presentation_title : record.paper_title;
  const people = presentation ? record.presenters : record.authors;
  const venueName = presentation ? record.event : record.publication_name;
  const date = presentation
    ? dateRange(record.from_event_date || record.publication_date, record.to_event_date)
    : text(record.publication_date);
  const volume = text(record.volume);
  const issue = text(record.number);
  const pages = dateRange(record.starting_page, record.ending_page);

  function venue(lang) {
    const name = localized(venueName, lang);
    if (!name) return "";
    if (presentation) {
      const location = localized(record.location, lang);
      return [name, location, date].filter(Boolean).join(lang === "ja" ? "，" : ", ");
    }
    return [name, volume && (lang === "ja" ? `${volume}巻` : `Vol. ${volume}`),
      issue && (lang === "ja" ? `${issue}号` : `No. ${issue}`),
      pages && (lang === "ja" ? `${pages}頁` : `pp. ${pages}`), date]
      .filter(Boolean).join(lang === "ja" ? "，" : ", ");
  }

  const item = makeItem({
    title: localized(titles, "en"), title_ja: localized(titles, "ja"),
    authors: localizedNames(people, "en"), authors_ja: localizedNames(people, "ja"),
    venue: venue("en"), venue_ja: venue("ja"),
    links: presentation ? [] : doiLinks(record.identifiers?.doi),
  });
  if ((!item.title && !item.title_ja) || (!item.authors && !item.authors_ja)
      || (!item.venue && !item.venue_ja)) return null;

  return {
    id: `researchmap:${type}:${rawId}`,
    source: "researchmap",
    source_url: `https://researchmap.jp/yutaro_fuse/${type}/${rawId}`,
    section: researchmapSection(record, type),
    item,
    // Compare the venue's name separately from the citation's other fields.
    venueNames: [localized(venueName, "en"), localized(venueName, "ja")],
  };
}

function crossrefRecord(record) {
  const id = doi(record?.DOI);
  if (!id || !list(record.author).some((person) => text(person?.ORCID).replace(/^https?:\/\/orcid\.org\//i, "") === ORCID)) return null;
  const sections = { "journal-article": "Journal Articles", "proceedings-article": "Conference Papers", "posted-content": "Preprints / Technical Reports", "book-chapter": "Other Publications" };
  const section = sections[record.type];
  if (!section) return null;

  const names = list(record.author).map((person) => text(person?.name) || [text(person?.given), text(person?.family)].filter(Boolean).join(" "))
    .filter(Boolean).join(", ");
  const title = text(list(record.title)[0]);
  const venueName = text(list(record["container-title"])[0]) || text(record.event?.name) || text(record.publisher);
  const parts = list(list(record.published?.["date-parts"] || record.issued?.["date-parts"])[0]);
  const date = parts.length && Number.isInteger(parts[0]) ? parts.join("-") : "";
  const venue = [venueName, text(record.volume) && `Vol. ${text(record.volume)}`,
    text(record.issue) && `No. ${text(record.issue)}`, text(record.page) && `pp. ${text(record.page)}`, date]
    .filter(Boolean).join(", ");
  if (!title || !names || !venueName) return null;

  return {
    id: `crossref:${id}`, source: "Crossref", source_url: `https://doi.org/${id}`, section,
    item: makeItem({ title, title_ja: "", authors: names, authors_ja: "", venue, venue_ja: "", links: doiLinks([id]) }),
    venueNames: [venueName, text(record.event?.name)],
  };
}

function sectionKind(section) {
  if (/journal/i.test(section)) return "journal";
  if (/conference|presentation|symposium|talk|workshop/i.test(section)) return "conference";
  if (/preprint|technical report/i.test(section)) return "preprint";
  return "other";
}

function venueMatches(left, right) {
  const a = normalize(left);
  const b = normalize(right);
  return a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a));
}

function years(item) {
  return new Set([item.venue, item.venue_ja].flatMap((value) => text(value).match(/\b(?:19|20)\d{2}\b/g) || []));
}

function sameRecord(candidate, entry) {
  const item = candidate.item;
  const existing = entry.item;
  const itemDois = list(item.links).map((link) => doi(link.url)).filter(Boolean);
  const oldDois = list(existing.links).map((link) => doi(link.url)).filter(Boolean);
  if (itemDois.some((id) => oldDois.includes(id))) return true;
  if (itemDois.length && oldDois.length) return false;
  if (sectionKind(candidate.section) !== sectionKind(entry.section)) return false;
  const titles = [item.title, item.title_ja].map(normalize).filter(Boolean);
  if (![existing.title, existing.title_ja].map(normalize).some((title) => titles.includes(title))) return false;

  const newYears = years(item);
  const oldYears = years(existing);
  if (newYears.size && oldYears.size && ![...newYears].some((year) => oldYears.has(year))) return false;

  const venues = [...list(candidate.venueNames), item.venue, item.venue_ja];
  const oldVenues = [...list(entry.venueNames), existing.venue, existing.venue_ja];
  return venues.some((venue) => oldVenues.some((oldVenue) => venueMatches(venue, oldVenue)));
}

async function fetchResearchmap(type, fetchJson) {
  const records = [];
  const limit = 100;
  let start = 1;
  while (true) {
    const result = await fetchJson(`${RESEARCHMAP}/${type}?format=json&start=${start}&limit=${limit}`);
    if (!Array.isArray(result?.items)) throw new Error("invalid items response");
    records.push(...result.items);
    const total = Number(result.total_items);
    const hasNext = Boolean(result._links?.next) || (Number.isFinite(total) && records.length < total);
    if (!hasNext) break;
    if (!result.items.length || records.length >= 10000) throw new Error("unexpected pagination");
    start += result.items.length;
  }
  return records.map((record) => researchmapRecord(record, type)).filter(Boolean);
}

async function fetchCrossref(fetchJson) {
  const records = [];
  const rows = 100;
  while (true) {
    const result = await fetchJson(`https://api.crossref.org/works?filter=orcid:${ORCID}&rows=${rows}&offset=${records.length}`);
    const items = result?.message?.items;
    const total = result?.message?.["total-results"];
    if (!Array.isArray(items) || !Number.isInteger(total)) throw new Error("invalid works response");
    records.push(...items);
    if (records.length >= total) break;
    if (!items.length || records.length >= 10000) throw new Error("unexpected pagination");
  }
  return records.map(crossrefRecord).filter(Boolean);
}

async function collectResearchCandidates(currentPapers, fetchJson, warn = () => {}) {
  const existing = list(currentPapers?.paper_sections).flatMap((section) =>
    list(section.items).map((item) => ({ section: section.title, item })));
  const results = await Promise.allSettled([
    fetchResearchmap("published_papers", fetchJson),
    fetchResearchmap("presentations", fetchJson),
    fetchCrossref(fetchJson),
  ]);
  const sources = ["researchmap (papers)", "researchmap (presentations)", "Crossref"];
  const candidates = [];
  for (let index = 0; index < results.length; index++) {
    const result = results[index];
    if (result.status === "rejected") {
      warn(`${sources[index]}: ${result.reason?.message || result.reason}`);
      continue;
    }
    for (const candidate of result.value) {
      if (existing.some((entry) => sameRecord(candidate, entry)) || candidates.some((entry) =>
        entry.id === candidate.id || sameRecord(candidate, entry))) continue;
      candidates.push(candidate);
    }
  }
  return candidates.sort((a, b) => a.id.localeCompare(b.id)).map(({ venueNames, ...candidate }) => candidate);
}

module.exports = { collectResearchCandidates };
