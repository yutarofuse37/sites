const { execFileSync } = require("node:child_process");

const CHANNEL_ID = "UCDv9vBhz8fHoMJYok57AqNA";
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const UPLOADS_ID = `UU${CHANNEL_ID.slice(2)}`;
const UPLOADS_URL = `https://www.youtube.com/playlist?list=${UPLOADS_ID}`;
const SOURCE = "東京科学大学サッカー部 YouTube";
const BLOG_SOURCE = "東京科学大学サッカー部 公式サイト";
const BLOG_URL = "https://www.tokyotech-fc.org/";
const VIDEO_ID = /^[\w-]{11}$/;

// Parse the official Atom feed using Python's bundled XML parser.
// Reject document types and bound the input before invoking the parser.
const PARSE_FEED = String.raw`
import json, sys, xml.etree.ElementTree as ET

ns = {
    "atom": "http://www.w3.org/2005/Atom",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "media": "http://search.yahoo.com/mrss/"
}
root = ET.parse(sys.stdin).getroot()
if root.tag != "{http://www.w3.org/2005/Atom}feed":
    raise ValueError("Unexpected YouTube Atom feed")
entries = []
for entry in root.findall("atom:entry", ns):
    thumbnail = entry.find("media:group/media:thumbnail", ns)
    entries.append({
        "id": entry.findtext("yt:videoId", namespaces=ns),
        "channel": entry.findtext("yt:channelId", namespaces=ns),
        "title": entry.findtext("atom:title", namespaces=ns),
        "published": entry.findtext("atom:published", namespaces=ns),
        "description": entry.findtext("media:group/media:description", namespaces=ns),
        "thumbnail": thumbnail.get("url") if thumbnail is not None else None
    })
print(json.dumps(entries, ensure_ascii=False))
`;

function parseFeed(xml) {
  if (typeof xml !== "string" || xml.length > 2_000_000 || /<!DOCTYPE/i.test(xml)) {
    throw new Error("Unexpected YouTube feed response");
  }
  return JSON.parse(execFileSync("python3", ["-c", PARSE_FEED], {
    input: xml,
    encoding: "utf8",
    maxBuffer: 4_000_000,
    timeout: 5000,
  }));
}

function videoId(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    const host = parsed.hostname.toLowerCase();
    const [first, second] = parsed.pathname.split("/").filter(Boolean);
    let id;
    if (host === "youtu.be") {
      id = first;
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host)) {
      if (first === "watch") id = parsed.searchParams.get("v");
      else if (["shorts", "embed", "live"].includes(first)) id = second;
    }
    return id && VIDEO_ID.test(id) ? id : "";
  } catch {
    return "";
  }
}

function explicitCredit(description) {
  if (typeof description !== "string") return "";
  // An isolated credit line is stronger evidence than mentioning the surname
  // in the match report or player list. Review is still needed to confirm identity.
  const grade = "(?:新\\s*)?(?:[BMD]\\s*[1-6]|(?:学部|修士|博士|大学院(?:修士|博士)?)?\\s*[1-6]\\s*年(?:生)?)";
  const creditPattern = new RegExp(
    `^(?:撮影\\s*[・/＆&]\\s*)?(?:動画|映像)?(?:編集|制作|製作)\\s*:?\\s*(?:${grade}\\s*)?布施(?:\\s*祐大郎)?(?:\\s*\\(\\s*${grade}\\s*\\))?$`
  );
  // Credits sometimes assign the main program and opening/thumbnail to
  // different editors. Preserve only the explicitly attributed component.
  const componentPattern = new RegExp(
    `^(?:OP|オープニング|サムネイル)(?:\\s*[&・/]\\s*(?:OP|オープニング|サムネイル))?(?:制作|編集)?\\s*(?:${grade}\\s*)?布施(?:\\s*祐大郎)?$`
  );
  for (const line of description.split(/\r?\n/).map((value) => value.trim())) {
    const normalized = line.normalize("NFKC");
    if (creditPattern.test(normalized)) return line;
    if (/^編集\s*:/.test(normalized)) {
      const component = normalized.replace(/^編集\s*:\s*/, "").split(/[,、]/)
        .map((value) => value.trim()).find((value) => componentPattern.test(value));
      if (component) return `編集: ${component}`;
    }
  }
  return "";
}

function thumbnailUrl(url, id) {
  try {
    const parsed = new URL(url);
    const [kind, video, filename, ...rest] = parsed.pathname.split("/").filter(Boolean);
    if (parsed.protocol !== "https:" ||
        !/^i[1-4]?\.ytimg\.com$/.test(parsed.hostname) ||
        kind !== "vi" || video !== id || rest.length ||
        !/^[\w-]+\.(?:jpg|jpeg|png|webp)$/i.test(filename || "")) return "";
    return parsed.href;
  } catch {
    return "";
  }
}

async function collectSoccerCandidates(currentPrivate, fetchText, warn = console.warn) {
  let entries;
  try {
    entries = parseFeed(await fetchText(FEED_URL));
  } catch (error) {
    warn(`${SOURCE}: ${error.message || error}`);
    throw error;
  }

  return candidatesFromVideos(currentPrivate, entries);
}

function candidatesFromVideos(currentPrivate, entries) {
  const projects = currentPrivate?.projects || [];
  const existingSources = new Set(projects.map((project) => project.source_id));
  const existingVideos = new Set(projects.map((project) => videoId(project.url)).filter(Boolean));
  const candidates = new Map();
  for (const entry of entries) {
    const title = entry.title?.trim();
    const date = entry.published?.slice(0, 10);
    const credit = explicitCredit(entry.description);
    if (entry.channel !== CHANNEL_ID || !VIDEO_ID.test(entry.id || "") || !title || !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !credit) {
      continue;
    }
    const id = `youtube:${entry.id}`;
    if (existingSources.has(id) || existingVideos.has(entry.id)) continue;

    const url = `https://www.youtube.com/watch?v=${entry.id}`;
    const image = thumbnailUrl(entry.thumbnail, entry.id);
    const opening = /OP|オープニング/.test(credit);
    const thumbnail = credit.includes("サムネイル");
    const creditedPartsJa = [opening && "オープニング", thumbnail && "サムネイル"].filter(Boolean).join("・");
    const creditedPartsEn = [opening && "opening", thumbnail && "thumbnail"].filter(Boolean).join(" and ");
    candidates.set(id, {
      id,
      source: SOURCE,
      source_url: url,
      published_at: date,
      review_note: `公開動画の説明欄のクレジット: 「${credit}」。ご本人の担当内容を確認してから掲載してください。`,
      item: {
        source_id: id,
        date,
        title_ja: title,
        title: "",
        category_ja: thumbnail ? "映像・画像制作" : "映像制作",
        category: thumbnail ? "Video and image production" : "Video production",
        description_ja: creditedPartsJa
          ? `${creditedPartsJa}の担当クレジットが掲載された公式YouTube映像（${date}公開）。`
          : `東京科学大学サッカー部公式YouTube掲載映像（${date}公開）。`,
        description: creditedPartsEn
          ? `Official soccer club video with a production credit for the ${creditedPartsEn}, published on ${date}.`
          : `Video published on the official Science Tokyo soccer club YouTube channel on ${date}.`,
        url,
        image,
        image_alt_ja: image ? `${title}のサムネイル` : "",
        image_alt: image ? "Official video thumbnail" : "",
      },
    });
  }
  return [...candidates.values()];
}

// Extract JSON embedded in an ordinary public YouTube HTML page. Never run scripts
// from the page or access any stream URLs.
function embeddedJson(html, variable) {
  if (typeof html !== "string" || html.length > 15_000_000) throw new Error("Unexpected YouTube page");
  const assignment = new RegExp(`(?:var\\s+)?${variable}\\s*=\\s*(?=\\{)`).exec(html);
  if (!assignment) throw new Error(`${variable} not found in public page`);
  const start = assignment.index + assignment[0].length;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < html.length; i += 1) {
    const char = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth += 1;
    else if (char === "}" && --depth === 0) return JSON.parse(html.slice(start, i + 1));
  }
  throw new Error(`Incomplete ${variable} JSON`);
}

function uploadsVideoIds(html) {
  const data = embeddedJson(html, "ytInitialData");
  const ids = new Set();
  function visit(node) {
    if (!node || typeof node !== "object") return;
    const endpoint = node.lockupViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint ||
      node.playlistVideoRenderer?.navigationEndpoint?.watchEndpoint;
    if (endpoint?.playlistId === UPLOADS_ID && VIDEO_ID.test(endpoint.videoId || "")) ids.add(endpoint.videoId);
    for (const value of Object.values(node)) visit(value);
  }
  visit(data.contents);
  if (!ids.size) throw new Error("No verified upload playlist entries found");
  return [...ids];
}

function watchMetadata(html, video) {
  const data = embeddedJson(html, "ytInitialPlayerResponse");
  const details = data.videoDetails;
  const microformat = data.microformat?.playerMicroformatRenderer;
  if (!details || details.videoId !== video || details.channelId !== CHANNEL_ID || details.isPrivate === true || microformat?.isUnlisted === true) {
    return null;
  }
  return {
    id: details.videoId,
    channel: details.channelId,
    title: details.title,
    published: microformat?.publishDate || microformat?.uploadDate,
    description: details.shortDescription,
    thumbnail: details.thumbnail?.thumbnails?.find((thumbnail) => thumbnailUrl(thumbnail.url, video))?.url,
  };
}

// Optional historical backfill. Only the initial public uploads playlist page
// and public watch metadata are read; the routine refresh uses the Atom feed.
async function collectHistoricalSoccerCandidates(currentPrivate, fetchText, warn = console.warn, skipIds = []) {
  const skip = new Set([...skipIds].map((id) => String(id).replace(/^youtube:/, "")));
  for (const project of currentPrivate?.projects || []) {
    skip.add(videoId(project.url));
    if (project.source_id?.startsWith("youtube:")) skip.add(project.source_id.slice(8));
  }
  let videos;
  try {
    videos = uploadsVideoIds(await fetchText(UPLOADS_URL)).filter((id) => !skip.has(id));
  } catch (error) {
    warn(`${SOURCE}: historical uploads playlist: ${error.message || error}`);
    throw error;
  }

  const results = [];
  const failures = [];
  let index = 0;
  async function worker() {
    while (index < videos.length) {
      const video = videos[index++];
      try {
        const metadata = watchMetadata(await fetchText(`https://www.youtube.com/watch?v=${video}`), video);
        if (metadata) results.push(metadata);
        else failures.push(video);
      } catch {
        failures.push(video);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, videos.length) }, worker));
  if (failures.length) warn(`${SOURCE}: unable to verify ${failures.length}/${videos.length} historical watch pages (${failures.slice(0, 5).join(", ")})`);

  return candidatesFromVideos(currentPrivate, results).sort((a, b) =>
    b.published_at.localeCompare(a.published_at) || a.id.localeCompare(b.id)
  );
}

function postId(url) {
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol) ||
        !["www.tokyotech-fc.org", "tokyotech-fc.org"].includes(parsed.hostname)) return "";
    const id = parsed.searchParams.get("p");
    return /^\d+$/.test(id || "") ? id : "";
  } catch {
    return "";
  }
}

function plainTitle(html) {
  if (typeof html !== "string") return "";
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return html.replace(/<[^>]*>/g, "").replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, value) => {
    if (value[0] !== "#") return named[value.toLowerCase()] || entity;
    const code = /^#x/i.test(value) ? parseInt(value.slice(2), 16) : Number(value.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }).replace(/\s+/g, " ").trim();
}

function blogByline(title) {
  // The club's WordPress authors are shared account IDs; require the author's
  // full name in the visible blog byline, rather than a matching player roster.
  if (!/(?:ブログ|\bvol\.)/i.test(title.normalize("NFKC"))) return "";
  const byline = title.match(/[\/／]\s*布施\s*祐大郎(?:\s*[（(][^）)]{1,12}[）)])?\s*$/) ||
    title.match(/[（(]\s*(?:新\s*)?(?:[BMDＢＭＤ]?\s*[\d０-９]+\s*年\s*)?(?:[\d０-９]+\s*)?布施\s*祐大郎\s*[）)]\s*$/);
  return byline ? byline[0].trim() : "";
}

async function collectSoccerBlogCandidates(currentPrivate, fetchJson, warn = console.warn) {
  const projects = currentPrivate?.projects || [];
  const existingSources = new Set(projects.map((project) => project.source_id));
  const existingPosts = new Set(projects.map((project) => postId(project.url)).filter(Boolean));
  const candidates = new Map();
  const seenPosts = new Set();
  const pageSize = 50;

  try {
    for (let offset = 0; ; offset += pageSize) {
      const url = new URL(BLOG_URL);
      url.search = new URLSearchParams({
        rest_route: "/wp/v2/posts",
        search: "布施",
        status: "publish",
        per_page: String(pageSize),
        offset: String(offset),
        _fields: "id,date,link,title",
      });
      const posts = await fetchJson(url.toString());
      if (!Array.isArray(posts) || posts.length > pageSize) throw new Error("Unexpected public blog response");
      let newPosts = 0;
      for (const post of posts) {
        if (!Number.isSafeInteger(post?.id) || post.id <= 0 || seenPosts.has(post.id)) continue;
        seenPosts.add(post.id);
        newPosts += 1;

        const title = plainTitle(post.title?.rendered);
        const byline = blogByline(title);
        const date = typeof post.date === "string" ? post.date.slice(0, 10) : "";
        if (!byline || !/^\d{4}-\d{2}-\d{2}$/.test(date) || postId(post.link) !== String(post.id)) continue;

        const id = `science-tokyo-fc:post:${post.id}`;
        if (existingSources.has(id) || existingPosts.has(String(post.id))) continue;
        const sourceUrl = `${BLOG_URL}?p=${post.id}`;
        candidates.set(id, {
          id,
          source: BLOG_SOURCE,
          source_url: sourceUrl,
          published_at: date,
          review_note: `公式ブログの公開タイトルの著者表記: 「${byline}」。ご本人の執筆・投稿か確認してから掲載してください。`,
          item: {
            source_id: id,
            date,
            title_ja: title,
            title: "",
            category_ja: "記事制作",
            category: "Article writing",
            description_ja: `東京科学大学サッカー部公式サイト掲載記事（${date}公開）。`,
            description: `Article published on the official Science Tokyo soccer club website on ${date}.`,
            url: sourceUrl,
            image: "",
            image_alt_ja: "",
            image_alt: "",
          },
        });
      }
      if (posts.length < pageSize) break;
      if (!newPosts) throw new Error("The official blog returned a repeated page");
    }
  } catch (error) {
    warn(`${BLOG_SOURCE}: ${error.message || error}`);
    throw error;
  }

  return [...candidates.values()];
}

module.exports = { collectSoccerCandidates, collectSoccerBlogCandidates, collectHistoricalSoccerCandidates };
