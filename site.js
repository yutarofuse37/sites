(() => {
  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  const lang = document.body.dataset.lang === "en" ? "en" : "ja";
  const dataUrl =
    lang === "en" ? "../data/site.en.json" : "./data/site.json";
  const base = lang === "en" ? "../" : "./";
  const enBase = lang === "en" ? "./" : "./en/";

  const privateLink = document.querySelector("[data-private-link]");
  const privateTrigger = document.querySelector("[data-private-trigger]");
  const privateSessionKey = "sites_private_unlocked";

  const revealPrivate = (focus = false) => {
    if (!privateLink) return;
    privateLink.hidden = false;
    try {
      sessionStorage.setItem(privateSessionKey, "1");
    } catch {
      // The command still works when browser storage is unavailable.
    }
    if (focus) privateLink.focus();
  };

  try {
    if (document.body.dataset.page === "private" || sessionStorage.getItem(privateSessionKey) === "1") {
      revealPrivate();
    }
  } catch {
    if (document.body.dataset.page === "private") revealPrivate();
  }

  if (privateLink) {
    let firstKeyTime = 0;
    document.addEventListener("keydown", (event) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
          event.target.closest?.("input, textarea, select, [contenteditable]")) return;
      const now = Date.now();
      if (event.key === "7" && firstKeyTime && now - firstKeyTime < 3000) {
        revealPrivate(true);
      }
      firstKeyTime = event.key === "3" ? now : 0;
    });

    let tapCount = 0;
    let lastTapTime = 0;
    privateTrigger?.addEventListener("click", () => {
      const now = Date.now();
      tapCount = now - lastTapTime < 1500 ? tapCount + 1 : 1;
      lastTapTime = now;
      if (tapCount === 3) {
        revealPrivate(true);
        tapCount = 0;
      }
    });
  }

  const copy =
    lang === "en"
      ? {
          loading: "Loading…",
          loadError: "Failed to load content. Please try again later.",
          about: "About",
          education: "Education",
          experience: "Experience",
          advisorLabel: "Advisor",
          links: "Links",
          papersHint: 'See <a href="./papers.html">Papers/Talks</a>.',
          papersTitle: "Papers / Talks",
          emailLabel: "e-mail",
          photoAlt: "Mathematical diagram on a chalkboard",
          photoPlaceholder: "Image",
        }
      : {
          loading: "読み込み中…",
          loadError:
            "内容の読み込みに失敗しました。しばらくしてから再度お試しください。",
          about: "自己紹介",
          education: "学歴",
          experience: "各種経歴",
          advisorLabel: "指導教員",
          links: "リンクマップ",
          papersHint:
            '論文・発表は <a href="./papers.html">Papers/Talks</a> を参照してください。',
          papersTitle: "Papers / Talks",
          emailLabel: "e-mail",
          photoAlt: "黒板に書かれた数式の図",
          photoPlaceholder: "画像",
        };

  const escapeHtml = (text) =>
    String(text ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  const safeUrl = (url) => {
    const value = String(url || "").trim();
    if (!value) return "";
    try {
      const parsed = new URL(value, window.location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
      return "";
    }
    return "";
  };

  const renderList = (items) => {
    if (!items || !items.length) return "";
    return `<ul class="list">${items
      .map(
        (item) =>
          `<li><span class="list__date">${escapeHtml(
            item.period
          )}</span><span>${escapeHtml(item.detail)}</span></li>`
      )
      .join("")}</ul>`;
  };

  const renderAdvisorNames = (advisors) => {
    if (!advisors || !advisors.length) return "";
    const names = advisors
      .map((person) => {
        const name = escapeHtml(person.name || "");
        if (!name) return "";
        const href = safeUrl(person.url);
        return href
          ? `<a href="${escapeHtml(
              href
            )}" target="_blank" rel="noopener noreferrer">${name}</a>`
          : name;
      })
      .filter(Boolean);
    if (!names.length) return "";
    const joiner = lang === "ja" ? "，" : ", ";
    return `<div class="list__advisor">${copy.advisorLabel}: ${names.join(
      joiner
    )}</div>`;
  };

  const renderEducation = (items) => {
    if (!items || !items.length) return "";
    return `<ul class="list">${items
      .map((item) => {
        const advisorsHtml = renderAdvisorNames(item.advisors);
        return `<li><span class="list__date">${escapeHtml(
          item.period
        )}</span><span>${escapeHtml(item.detail)}${advisorsHtml}</span></li>`;
      })
      .join("")}</ul>`;
  };

  const pickText = (item, key) => {
    if (!item) return "";
    if (lang === "ja") {
      return item[`${key}_ja`] || item[key] || "";
    }
    return item[key] || item[`${key}_ja`] || "";
  };

  const renderLinks = (item) => {
    const badges = [];
    const links = item.links || [];
    for (const link of links) {
      const href = safeUrl(link.url);
      if (!href || !link.label) continue;
      badges.push(
        `<a class="badge" href="${escapeHtml(
          href
        )}" target="_blank" rel="noopener noreferrer">${escapeHtml(
          link.label
        )}</a>`
      );
    }
    const slideHref = safeUrl(item.slide_url);
    if (slideHref) {
      const label =
        item.slide_label || (lang === "ja" ? "スライド" : "Slides");
      badges.push(
        `<a class="badge badge--slide" href="${escapeHtml(
          slideHref
        )}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
      );
    }
    if (!badges.length) return "";
    return `<span class="pub-links">${badges.join("")}</span>`;
  };

  const renderVenue = (item) => {
    const venue = pickText(item, "venue");
    if (!venue) return "";
    const href = safeUrl(item.venue_url);
    if (href) {
      return `<a class="pub-venue" href="${escapeHtml(
        href
      )}" target="_blank" rel="noopener noreferrer">${escapeHtml(venue)}</a>`;
    }
    return `<span class="pub-venue">${escapeHtml(venue)}</span>`;
  };

  const linkifyLabName = (text, labName, labUrl) => {
    const safe = escapeHtml(text);
    if (!labName || !labUrl) return safe;
    const nameEsc = escapeHtml(labName);
    if (!safe.includes(nameEsc)) return safe;
    const href = escapeHtml(labUrl);
    return safe.split(nameEsc).join(
      `<a href="${href}" target="_blank" rel="noopener noreferrer">${nameEsc}</a>`
    );
  };

  const renderLinkMap = (links) => {
    if (!links || !links.length) return "";
    const items = links
      .map((link) => {
        const label = escapeHtml(link.label || "");
        const href = safeUrl(link.url);
        if (!label || !href) return "";
        return `<li><a href="${escapeHtml(
          href
        )}" target="_blank" rel="noopener noreferrer">${label}</a></li>`;
      })
      .filter(Boolean)
      .join("");
    if (!items) return "";
    return `<h3>${copy.links}</h3>
      <ul class="link-map">${items}</ul>`;
  };

  const mediaUrl = (url) => {
    const value = String(url || "").trim();
    if (!value) return "";
    if (/^https?:\/\//i.test(value)) return safeUrl(value);
    // Site-root relative path (e.g. assets/uploads/photo.jpg)
    const relative = value.replace(/^\.?\//, "");
    const encoded = relative
      .split("/")
      .map((part) => encodeURIComponent(part))
      .join("/");
    return `${base}${encoded}`;
  };


  const formatHeroName = (name) => {
    const value = String(name || "").trim();
    const match = value.match(/^(.*?)([（(][^）)]+[）)])\s*$/u);
    if (match && match[1].trim()) {
      return `<span class="hero__name">${escapeHtml(
        match[1].trim()
      )}</span><span class="hero__reading">${escapeHtml(match[2])}</span>`;
    }
    return `<span class="hero__name">${escapeHtml(value)}</span>`;
  };

  const renderPhoto = (profile) => {
    const src = mediaUrl(profile.photo);
    if (src) {
      return `<div class="hero__board"><img class="hero__bg" src="${escapeHtml(
        src
      )}" alt="${escapeHtml(
        copy.photoAlt
      )}" width="890" height="1188" loading="eager" decoding="async" /></div>`;
    }
    return `<div class="hero__board"><div class="hero__bg hero__bg--empty" aria-hidden="true"></div></div>`;
  };

  const renderHome = (data, root) => {
    const p = data.profile || {};
    const displayName =
      lang === "en" ? p.name_en || p.name_ja : p.name_ja || p.name_en;
    const labUrl = safeUrl(p.lab_url);
    const intro = (p.intro || [])
      .map((paragraph) => {
        const text =
          typeof paragraph === "string"
            ? paragraph
            : paragraph.paragraph || paragraph.body || "";
        return text
          ? `<p>${linkifyLabName(text, p.lab_name || "", labUrl)}</p>`
          : "";
      })
      .join("");

    const experience = (data.experience || [])
      .map(
        (group) =>
          `<h3>${escapeHtml(group.title)}</h3>${renderList(group.items || [])}`
      )
      .join("");

    const urlNote = String(p.url_note || "").trim();
    const urlNoteHtml = urlNote
      ? `<p class="site-note">${escapeHtml(urlNote)}</p>`
      : "";

    root.className = "page page--home";
    root.innerHTML = `
      <header class="hero">
        <div class="hero__panel">
          <div class="hero__copy">
            <h1>${formatHeroName(displayName)}</h1>
            <p class="meta">${escapeHtml(p.affiliation || "")}<br />${
      copy.emailLabel
    }: ${escapeHtml(p.email)}</p>
          </div>
        </div>
        ${renderPhoto(p)}
      </header>
      <div class="page-body">
        <section>
          <h2>${copy.about}</h2>
          ${intro}
          ${renderLinkMap(data.links)}
          <p>${copy.papersHint}</p>
        </section>
        <section>
          <h2>${copy.education}</h2>
          ${renderEducation(data.education || [])}
        </section>
        <section>
          <h2>${copy.experience}</h2>
          ${experience}
        </section>
        ${urlNoteHtml}
      </div>
    `;

    document.title = `${displayName} — Yutaro Fuse`;
    if (p.description) {
      const meta = document.querySelector('meta[name="description"]');
      if (meta) meta.setAttribute("content", p.description);
    }
  };

  const renderPapers = (data, root) => {
    root.className = "page";
    const sections = (data.paper_sections || [])
      .map((section) => {
        const items = (section.items || [])
          .map((item) => {
            const authors = pickText(item, "authors");
            const title = pickText(item, "title");
            const note = pickText(item, "note");
            const authorsHtml = authors ? `${escapeHtml(authors)}: ` : "";
            const noteHtml = note
              ? `<div class="pub-note">${escapeHtml(note)}</div>`
              : "";
            return `<li>
              <div class="pub-authors">${authorsHtml}</div>
              <div class="pub-title"><strong>${escapeHtml(
                title
              )}</strong>.</div>
              <div class="pub-venue-line">${renderVenue(item)}</div>
              ${renderLinks(item)}
              ${noteHtml}
            </li>`;
          })
          .join("");
        return `<section>
          <h2>${escapeHtml(section.title)}</h2>
          <ol class="pub-list" reversed>${items}</ol>
        </section>`;
      })
      .join("");

    root.innerHTML = `<h1>${copy.papersTitle}</h1>${sections}`;
  };

  const papersUrl =
    lang === "en" ? "../data/papers.json" : "./data/papers.json";
  const privateUrl = `${base}data/private.json`;

  // Wire language switcher hrefs if present
  document.querySelectorAll("[data-lang-link]").forEach((el) => {
    const target = el.getAttribute("data-lang-link");
    const page = document.body.dataset.page || "home";
    const file = { papers: "papers.html", private: "private.html" }[page] || "index.html";
    el.href = target === "en" ? `${enBase}${file}` : `${base}${file}`;
  });

  const page = document.body.dataset.page;
  const root = document.getElementById("content");
  if (!page || !root) return;

  // Keep prerendered HTML for crawlers/users until fresh JSON arrives.
  // Wiping to "Loading…" made Google temporarily see a thin page.
  const hasPrerender = root.childElementCount > 0;
  if (!hasPrerender) {
    root.innerHTML = `<p class="meta" data-loading="1">${copy.loading}</p>`;
  }

  const loadJson = (url) =>
    fetch(url, { cache: "no-cache" }).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });

  const showLoadError = () => {
    if (!hasPrerender) {
      root.innerHTML = `<p class="meta">${copy.loadError}</p>`;
    }
  };

  if (page === "papers") {
    loadJson(papersUrl)
      .then((data) => renderPapers(data, root))
      .catch((error) => {
        console.error(error);
        showLoadError();
      });
  } else if (page === "private") {
    // The deployed Private page already contains the rendered portfolio.
    // Its content JSON is omitted from the published asset directory.
    if (hasPrerender) return;
    loadJson(privateUrl)
      .then((data) => {
        root.innerHTML = renderPrivateContent(data, lang);
      })
      .catch((error) => {
        console.error(error);
        showLoadError();
      });
  } else if (page === "home") {
    loadJson(dataUrl)
      .then((data) => renderHome(data, root))
      .catch((error) => {
        console.error(error);
        showLoadError();
      });
  }
})();
