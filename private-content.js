const normalizePrivateText = (value) => String(value ?? "").normalize("NFKC").trim().toLowerCase();
const privateCategories = [
  { key: "media", ja: "映像制作", en: "Video production", aliases: ["映像制作", "画像制作", "映像・画像制作", "動画制作", "Video production", "Image production", "Video and image production", "Video & image production"] },
  { key: "writing", ja: "記事制作", en: "Articles & writing", aliases: ["記事制作", "記事執筆", "記事・投稿", "Article writing", "Articles", "Articles & writing", "Writing"] },
  { key: "refereeing", ja: "審判実績", en: "Refereeing", aliases: ["審判実績", "審判活動", "サッカー審判", "Refereeing", "Football refereeing"] },
  { key: "sports", ja: "スポーツ", en: "Sports", aliases: ["スポーツ", "Sports"] },
  { key: "software", ja: "ソフトウェア", en: "Software", aliases: ["GitHub", "ソフトウェア", "Software"] },
];
const privateCategoryAliases = new Map(privateCategories.flatMap((category, order) =>
  category.aliases.map((alias) => [normalizePrivateText(alias), { ...category, order }])));

function privatePortfolioCategory(project) {
  return privateCategoryAliases.get(normalizePrivateText(project.category_ja)) ||
    privateCategoryAliases.get(normalizePrivateText(project.category));
}

function privatePortfolioUrl(url, base = "./") {
  const value = String(url || "").trim();
  if (!value) return "";
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) {
    try {
      const parsed = new URL(value, "https://yutarofuse37.github.io/sites/");
      return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
      return "";
    }
  }
  return `${base}${value.replace(/^\.?\//, "")}`;
}

const hasPrivateProjectTitle = (project) =>
  [project.title_ja, project.title].some((title) => String(title ?? "").trim());

const privateListingOverride = (value) => value === "listed" || value === "count-only" ? value : "";

function privateRefereeListing(project) {
  if (!hasPrivateProjectTitle(project)) return "";
  const override = privateListingOverride(project.referee_listing);
  if (override) return override;
  if (privatePortfolioUrl(project.video_url)) return "listed";
  const descriptions = [project.description_ja, project.description].map(normalizePrivateText);
  const roles = descriptions.map((description) => description.split(/[|:]/, 1)[0].trim());
  if (roles.some((role) => /^(?:主審|referee)$/.test(role))) return "listed";
  const isTokyoCupAssistant = roles.some((role) => /^(?:副審\s*[12]?|assistant referee(?:\s+[12])?)$/.test(role)) &&
    descriptions.some((description) => /東京\s*カップ|\btokyo cup\b/.test(description));
  return isTokyoCupAssistant ? "listed" : "count-only";
}

const isPrivateYouTube = (href) => /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(href);

function privateVideoSeries(project, href) {
  if (!isPrivateYouTube(href)) return "";
  const titles = [project.title_ja, project.title].map(normalizePrivateText);
  // Older club Shorts have watch URLs and a standard jersey-number and tag format.
  if (/youtube\.com\/shorts\//i.test(href) || titles.some((title) =>
    /#(?:shorts|ショート)(?![\p{L}\p{N}_])/u.test(title) ||
    (/^\d+\s+\S/.test(title) && title.includes("#jufa") &&
      title.includes("#sciencetokyo") && title.includes("#サッカー部")))) return "shorts";
  return titles.some((title) => /^(?:ハイライト|(?:match\s+)?highlights?\b)/.test(title)) ? "highlights" : "";
}

function privateMediaPresentation(project, href = privatePortfolioUrl(project.url)) {
  if (!hasPrivateProjectTitle(project)) return { listing: "", series: "" };
  const override = privateListingOverride(project.media_listing);
  if (override) return { listing: override, series: "" };
  const series = privateVideoSeries(project, href);
  return { listing: series ? "grouped" : "listed", series };
}

// Used by both the public page and the prerender build.
function renderPrivateContent(data, lang) {
  const isJapanese = lang === "ja";
  const base = isJapanese ? "./" : "../";
  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  const pickText = (project, key) => {
    const japanese = String(project[`${key}_ja`] ?? "");
    const english = String(project[key] ?? "");
    return (isJapanese ? [japanese, english] : [english, japanese])
      .find((text) => text.trim()) || "";
  };

  const siteUrl = (url) => privatePortfolioUrl(url, base);

  const intro = data.intro || {};
  const introduction = [intro[lang], intro[isJapanese ? "en" : "ja"]]
    .find((text) => String(text ?? "").trim()) || "";

  const categoryFor = (project) => {
    const known = privatePortfolioCategory(project);
    if (known) return { key: known.key, order: known.order, label: known[lang === "ja" ? "ja" : "en"] };
    const japanese = normalizePrivateText(project.category_ja);
    const english = normalizePrivateText(project.category);
    return {
      key: `custom:${japanese || english || "other"}`,
      order: privateCategories.length + Number(!japanese && !english),
      label: pickText(project, "category") || (isJapanese ? "その他" : "Other"),
    };
  };

  // The date field is shared by both languages. Older imported entries may
  // have their source's publication date only in the description.
  const dateFor = (project) => {
    const validDate = (value) => {
      const match = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
      if (!match) return "";
      const date = new Date(`${match[1]}T00:00:00Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[1] ? match[1] : "";
    };
    const explicit = validDate(project.date) || validDate(project.published_at);
    if (explicit) return explicit;
    for (const description of [project.description_ja, project.description]) {
      const match = String(description ?? "").match(/(?:^|[^\d])(\d{4}-\d{2}-\d{2})(?!\d)/);
      if (match && validDate(match[1])) return validDate(match[1]);
    }
    return "";
  };

  const timeHtml = (date) => date
    ? `<time class="private-date" datetime="${date}">${date.replaceAll("-", ".")}</time>`
    : "";

  const entryLink = (href, content, className) => href
    ? `<a class="${className}" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${content}</a>`
    : `<div class="${className}">${content}</div>`;

  const galleryCard = (entry, heading) => {
    const isVideo = isPrivateYouTube(entry.href);
    const metadata = entry.summary
      ? `<span class="private-date">${escapeHtml(entry.summary)}</span>`
      : timeHtml(entry.date);
    const action = entry.summary
      ? (isJapanese ? "代表作を見る" : "Watch a sample")
      : isVideo ? (isJapanese ? "動画を見る" : "Watch video") : (isJapanese ? "作品を見る" : "View project");
    const image = entry.image
      ? `<div class="private-card__media"><img class="private-card__image" src="${escapeHtml(entry.image)}" alt="${escapeHtml(entry.alt)}" loading="lazy" decoding="async" />${isVideo ? '<span class="private-card__play" aria-hidden="true"></span>' : ""}</div>`
      : "";
    const content = `${image}<div class="private-card__body">
        ${metadata}
        <${heading}>${escapeHtml(entry.title)}</${heading}>
        ${entry.description ? `<p class="private-card__description">${escapeHtml(entry.description)}</p>` : ""}
        ${entry.href ? `<span class="private-card__action">${action} <span aria-hidden="true">↗</span></span>` : ""}
      </div>`;
    return `<article class="private-card${entry.image ? "" : " private-card--text"}">${entryLink(entry.href, content, "private-card__surface")}</article>`;
  };

  const videoCollections = (entries) => {
    const series = [
      { key: "highlights", title: isJapanese ? "試合ハイライト" : "Match highlights", description: isJapanese ? "公式戦の試合ダイジェストを編集。" : "Edited match recaps from official competitions." },
      { key: "shorts", title: isJapanese ? "ショート動画" : "Shorts", description: isJapanese ? "ゴールやセーブなど、試合の見どころを短編に編集。" : "Edited short clips of goals, saves, and other match moments." },
    ];
    const cards = series.map(({ key, title, description }) => {
      const videos = entries.filter((entry) => entry.series === key);
      if (!videos.length) return "";
      const sample = videos.find((entry) => entry.image) || videos[0];
      const years = videos.filter((entry) => entry.date).map((entry) => entry.date.slice(0, 4));
      const latest = years[0];
      const earliest = years.at(-1);
      const period = earliest === latest ? latest : `${earliest}–${latest}`;
      const amount = isJapanese ? `${videos.length}本` : `${videos.length} ${videos.length === 1 ? "video" : "videos"}`;
      const summary = [amount, period].filter(Boolean).join(" · ");
      return galleryCard({ ...sample, title, description, summary }, "h3");
    }).join("");
    return cards ? `<div class="private-collections">${cards}</div>` : "";
  };

  const recordRow = (entry, group, heading) => {
    const recordClass = `private-record${entry.date ? "" : " private-record--undated"}`;
    const linkLabel = group.key === "refereeing"
      ? (entry.resultOnly ? (isJapanese ? "公式結果" : "Official result") : (isJapanese ? "公式記録" : "Match record"))
      : group.key === "writing" ? (isJapanese ? "記事を読む" : "Read article") : (isJapanese ? "詳細を見る" : "View project");
    const actionLabel = (label) => `${label} <span aria-hidden="true">↗</span>`;
    const content = `<div class="private-record__date">${timeHtml(entry.date)}</div>
      <div class="private-record__body"><${heading}>${escapeHtml(entry.title)}</${heading}>
        ${entry.description ? `<p>${escapeHtml(entry.description)}</p>` : ""}
      </div>`;
    if (group.key === "refereeing" && entry.videoHref) {
      const match = entry.href ? entryLink(entry.href, actionLabel(linkLabel), "private-record__action") : "";
      const video = entryLink(entry.videoHref, actionLabel(isJapanese ? "ハイライト" : "Highlights"), "private-record__action");
      return `<li><div class="${recordClass}">${content}
        <div class="private-record__links">${match}${video}</div></div></li>`;
    }
    const action = entry.href ? `<span class="private-record__action">${actionLabel(linkLabel)}</span>` : "";
    return `<li>${entryLink(entry.href, content + action, recordClass)}</li>`;
  };

  const groups = new Map();
  (Array.isArray(data.projects) ? data.projects : []).forEach((project, index) => {
    if (!project || typeof project !== "object") return;
    const title = pickText(project, "title");
    if (!title.trim()) return;
    const category = categoryFor(project);
    if (!groups.has(category.key)) groups.set(category.key, { ...category, total: 0, entries: [] });
    const group = groups.get(category.key);
    group.total += 1;
    if (category.key === "refereeing" && privateRefereeListing(project) !== "listed") return;
    const href = siteUrl(project.url);
    const media = category.key === "media" ? privateMediaPresentation(project, href) : null;
    if (media?.listing === "count-only") return;
    group.entries.push({
      title,
      description: pickText(project, "description"),
      image: siteUrl(project.image),
      alt: pickText(project, "image_alt"),
      href,
      videoHref: siteUrl(project.video_url),
      resultOnly: project.result_only === true,
      date: dateFor(project),
      series: media?.series || "",
      index,
    });
  });
  const sections = [...groups.values()].sort((left, right) =>
    left.order - right.order || (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  sections.forEach((group, index) => {
    group.anchor = `portfolio-${index + 1}`;
    group.entries.sort((left, right) =>
      (left.date > right.date ? -1 : left.date < right.date ? 1 : 0) || left.index - right.index);
  });

  const countLabel = (n) => isJapanese ? `${n}件` : `${n} ${n === 1 ? "item" : "items"}`;
  const categoryNav = sections.length > 1
    ? `<nav class="private-category-nav" aria-label="${isJapanese ? "活動分野" : "Portfolio categories"}">${sections.map((group) =>
        `<a href="#${group.anchor}">${escapeHtml(group.label)} <span>${group.total}</span></a>`).join("")}</nav>`
    : "";

  const renderGroup = (group) => {
    let summary = countLabel(group.total);
    if (group.entries.length < group.total) {
      if (group.key === "media") {
        const countOnly = group.total - group.entries.length;
        summary = isJapanese ? `全${summary}（件数のみ${countLabel(countOnly)}）` : `${summary} total (${countOnly} count-only)`;
      } else {
        summary = isJapanese
          ? `全${summary}（一覧${countLabel(group.entries.length)}）`
          : `${summary} total (${group.entries.length} shown)`;
      }
    }
    const years = new Map();
    group.entries.forEach((entry) => {
      if (entry.series) return;
      const year = entry.date.slice(0, 4);
      if (!years.has(year)) years.set(year, []);
      years.get(year).push(entry);
    });
    const gallery = group.key !== "refereeing" && (group.key === "media" || group.entries.some((entry) => entry.image));
    const items = [...years].map(([year, entries]) => {
      const showYear = years.size > 1;
      const yearTitle = showYear
        ? `<h3 class="private-year">${year || (isJapanese ? "日付未設定" : "Undated")}</h3>`
        : "";
      const heading = showYear ? "h4" : "h3";
      const itemList = gallery
        ? `<div class="private-grid">${entries.map((entry) => galleryCard(entry, heading)).join("")}</div>`
        : `<ul class="private-records">${entries.map((entry) => recordRow(entry, group, heading)).join("")}</ul>`;
      return `<div class="private-year-group${showYear ? " private-year-group--labeled" : ""}">${yearTitle}${itemList}</div>`;
    }).join("");
    return `<section class="private-projects" id="${group.anchor}" aria-labelledby="${group.anchor}-title">
      <header class="private-section-header"><h2 id="${group.anchor}-title">${escapeHtml(group.label)}</h2><p>${summary}</p></header>
      ${group.key === "media" ? videoCollections(group.entries) : ""}
      ${items}
    </section>`;
  };

  return `<header class="private-intro">
      <h1>Private</h1>
      ${introduction ? `<div class="private-intro__description"><p>${escapeHtml(introduction)}</p></div>` : ""}
    </header>
    ${categoryNav}
    <div class="private-sections">${sections.map(renderGroup).join("")}</div>`;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = renderPrivateContent;
}
