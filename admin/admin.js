(() => {
  const REPO = "yutarofuse37/sites";
  const BRANCH = "main";
  const TOKEN_KEY = "sites_github_token";
  const DISMISSED_CANDIDATES_KEY = "sites_dismissed_candidates";

  const loginView = document.getElementById("login-view");
  const editorView = document.getElementById("editor-view");
  const tokenInput = document.getElementById("token-input");
  const loginBtn = document.getElementById("login-btn");
  const previewBtn = document.getElementById("preview-btn");
  const editorHint = document.getElementById("editor-hint");
  const editorMode = document.getElementById("editor-mode");
  const logoutBtn = document.getElementById("logout-btn");
  const loginError = document.getElementById("login-error");
  const saveBtn = document.getElementById("save-btn");
  const draftBtn = document.getElementById("draft-btn");
  const draftImport = document.getElementById("draft-import");
  const statusEl = document.getElementById("status");
  const langJaBtn = document.getElementById("lang-ja");
  const langEnBtn = document.getElementById("lang-en");
  const langEdit = document.getElementById("lang-edit");

  const panels = {
    profile: document.getElementById("panel-profile"),
    education: document.getElementById("panel-education"),
    experience: document.getElementById("panel-experience"),
    papers: document.getElementById("panel-papers"),
    private: document.getElementById("panel-private"),
    candidates: document.getElementById("panel-candidates"),
  };

  const requirePanel = (key) => {
    const panel = panels[key];
    if (!panel) {
      throw new Error(
        `編集パネル (${key}) が見つかりません。ページを再読み込みしてください。`
      );
    }
    return panel;
  };

  let token = localStorage.getItem(TOKEN_KEY) || "";
  let data = null;
  let papersData = { paper_sections: [] };
  let privateData = { intro: {}, projects: [] };
  let editLang = "ja";
  let activeTab = "candidates";
  let ready = false;
  let busy = false;
  let previewMode = false;
  let localEditable = false;
  let privateSearch = "";
  let privateCategoryFilter = "";
  let candidateReport = null;
  let publicCandidateReport = null;
  let localActivityReport = null;
  let selectedActivityReport = null;
  let publicCandidateError = "";
  let localActivityError = "";
  let activityFileError = "";
  let candidateLoading = false;
  const candidateFilters = { source: "", section: "", search: "" };
  const selectedCandidateKeys = new Set();
  let candidateImportNotice = "";
  const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  previewBtn.hidden = !isLocalhost;

  const files = {
    ja: { path: "data/site.json", label: "日本語" },
    en: { path: "data/site.en.json", label: "English" },
    papers: { path: "data/papers.json", label: "論文・発表" },
    private: { path: "data/private.json", label: "Private" },
  };
  const pendingImages = new Map();

  const decodeGithubFile = (file) =>
    decodeURIComponent(
      Array.prototype.map
        .call(atob(file.content.replace(/\n/g, "")), (c) =>
          "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)
        )
        .join("")
    );

  const githubFilePath = (path) =>
    `/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(BRANCH)}`;

  const putGithubContent = async (path, sha, content, message) => {
    try {
      const result = await api(`/repos/${REPO}/contents/${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          content,
          ...(sha ? { sha } : {}),
          branch: BRANCH,
        }),
      });
      return result.content.sha;
    } catch (error) {
      // A failed response could follow a successful write. Read back before retrying.
      const remote = await api(githubFilePath(path)).catch(() => null);
      let remoteContent = remote?.content;
      if (remote?.encoding === "none" && remote.sha) {
        const blob = await api(`/repos/${REPO}/git/blobs/${remote.sha}`).catch(() => null);
        remoteContent = blob?.content;
      }
      if (remoteContent?.replace(/\s/g, "") === content) return remote.sha;
      if (remote && remote.sha !== sha) {
        throw new Error("GitHub 上の内容が変更されています。下書きをダウンロードし、再読み込みして内容を確認してください。");
      }
      throw error;
    }
  };

  const putGithubFile = async (path, sha, payload, message) => {
    const json = JSON.stringify(payload, null, 2) + "\n";
    const content = btoa(unescape(encodeURIComponent(json)));
    return putGithubContent(path, sha, content, message);
  };

  const api = async (path, options = {}) => {
    const res = await fetch(`https://api.github.com${path}`, {
      cache: "no-store",
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.headers || {}),
      },
    });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text };
    }
    if (!res.ok) {
      const message = body && body.message ? body.message : `HTTP ${res.status}`;
      const error = new Error(message);
      error.status = res.status;
      throw error;
    }
    return body;
  };

  const setStatus = (message, isError = false) => {
    statusEl.textContent = message;
    statusEl.classList.toggle("status--error", isError);
  };

  const showLogin = (errorMessage = "") => {
    loginView.hidden = false;
    editorView.hidden = true;
    logoutBtn.hidden = true;
    if (errorMessage) {
      loginError.hidden = false;
      loginError.textContent = errorMessage;
    } else {
      loginError.hidden = true;
      loginError.textContent = "";
    }
  };

  const showEditor = () => {
    loginView.hidden = true;
    editorView.hidden = false;
    logoutBtn.hidden = false;
    logoutBtn.textContent = previewMode ? "編集を終了" : "ログアウト";
    editorMode.textContent = previewMode
      ? localEditable ? "ローカル編集" : "ローカルプレビュー"
      : "GitHub 公開用編集";
    editorHint.textContent = previewMode
      ? localEditable ? "変更はこのPCのデータに保存されます。" : "編集内容は下書きとしてダウンロードできます。"
      : "保存するとGitHub Pagesへの反映が開始されます。";
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  const field = (label, name, value, multiline = false) => {
    const safe = escapeHtml(value);
    if (multiline) {
      return `<label class="field"><span>${escapeHtml(
        label
      )}</span><textarea data-name="${escapeHtml(
        name
      )}">${safe}</textarea></label>`;
    }
    return `<label class="field"><span>${escapeHtml(
      label
    )}</span><input ${name === "date" ? 'type="date"' : ""} data-name="${escapeHtml(name)}" value="${safe}" /></label>`;
  };

  const validDate = (value) => {
    const match = String(value || "").match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (!match) return "";
    const date = new Date(`${match[1]}T00:00:00Z`);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === match[1] ? match[1] : "";
  };

  const projectDate = (project) => validDate(project.date) || validDate(project.published_at) ||
    validDate(project.description_ja) || validDate(project.description);

  const imagePreview = (value) => {
    const relative = typeof value === "string" && value.replace(/^\.\//, "");
    if (relative && /^assets\/uploads\/[\w.-]+$/u.test(relative) && !relative.includes("..")) return `../${relative}`;
    return externalUrl(value);
  };

  const introParagraphText = (item) =>
    typeof item === "string" ? item : item.paragraph || item.body || "";

  const renderProfile = () => {
    const p = data.profile || {};
    const introText = (p.intro || [])
      .map(introParagraphText)
      .join("\n\n");
    const linksText = (data.links || [])
      .map((link) => `${link.label || ""}|${link.url || ""}`)
      .join("\n");
    requirePanel("profile").innerHTML = `
      <h2>プロフィール</h2>
      ${field("氏名（日本語）", "name_ja", p.name_ja || "")}
      ${field("氏名（英語）", "name_en", p.name_en || "")}
      ${field("所属", "affiliation", p.affiliation || "")}
      ${field("研究室名（自己紹介文中でリンク化）", "lab_name", p.lab_name || "")}
      ${field("研究室 URL", "lab_url", p.lab_url || "")}
      ${field(
        "画像 URL（顔写真以外でも可。例: assets/uploads/photo.jpg または https://...）",
        "photo",
        p.photo || ""
      )}
      ${field("メール（表示用・リンクなし）", "email", p.email || "")}
      ${field("サイト説明（SEO）", "description", p.description || "", true)}
      ${field("自己紹介（段落は空行で区切る）", "intro", introText, true)}
      ${field(
        "URLの37についての注記（小さく表示・空なら非表示）",
        "url_note",
        p.url_note || "",
        true
      )}
      ${field(
        "リンクマップ（表示名|URL を1行ずつ。researchmap / Google Scholar / ORCID など）",
        "links",
        linksText,
        true
      )}
    `;
  };

  const renderEducation = () => {
    const items = data.education || [];
    const panel = requirePanel("education");
    panel.innerHTML = `
      <h2>学歴</h2>
      <p class="status">指導教員は「氏名|URL」を1行ずつ（清水先生のページと同じく、学歴の下に「指導教員: …」と出ます）。</p>
      <button type="button" class="btn btn--small" data-add="education">＋ 追加</button>
      <div id="education-list"></div>
    `;
    const list = panel.querySelector("#education-list");
    list.innerHTML = items
      .map((item, index) => {
        const advisorsText = (item.advisors || [])
          .map((person) => `${person.name || ""}|${person.url || ""}`)
          .join("\n");
        return `
      <div class="item-card" data-index="${index}">
        ${field("期間", "period", item.period || "")}
        ${field("内容", "detail", item.detail || "", true)}
        ${field("指導教員（氏名|URL）", "advisors", advisorsText, true)}
        <div class="row-actions">
          <button type="button" class="btn btn--small btn--danger" data-remove="education" data-index="${index}">削除</button>
        </div>
      </div>`;
      })
      .join("");
  };

  const renderExperience = () => {
    const groups = data.experience || [];
    const panel = requirePanel("experience");
    panel.innerHTML = `
      <h2>各種経歴</h2>
      <div id="experience-list"></div>
      <button type="button" class="btn btn--small" data-add="experience-group">＋ グループ追加</button>
    `;
    const list = panel.querySelector("#experience-list");
    list.innerHTML = groups
      .map((group, gi) => {
        const items = (group.items || [])
          .map(
            (item, ii) => `
          <div class="item-card" data-g="${gi}" data-i="${ii}">
            ${field("期間", "period", item.period || "")}
            ${field("内容", "detail", item.detail || "", true)}
            <div class="row-actions">
              <button type="button" class="btn btn--small btn--danger" data-remove="experience-item" data-g="${gi}" data-i="${ii}">削除</button>
            </div>
          </div>`
          )
          .join("");
        return `
          <div class="item-card" data-g="${gi}">
            ${field("見出し", "title", group.title || "")}
            <h3>項目</h3>
            <button type="button" class="btn btn--small" data-add="experience-item" data-g="${gi}">＋ 項目追加</button>
            ${items}
            <div class="row-actions">
              <button type="button" class="btn btn--small btn--danger" data-remove="experience-group" data-g="${gi}">グループ削除</button>
            </div>
          </div>`;
      })
      .join("");
  };

  const renderPapers = () => {
    const sections = papersData.paper_sections || [];
    const panel = requirePanel("papers");
    panel.innerHTML = `
      <h2>Papers / Talks（日英まとめて登録）</h2>
      <p class="status">1回の登録で日本語・英語の両方に反映されます。英語欄が空なら日本語欄を表示します。会場URLを入れると会場名がリンクになります。スライドURLもここに付けます。追加リンクは「表示名|URL」を1行ずつ。</p>
      <div id="papers-list"></div>
      <button type="button" class="btn btn--small" data-add="paper-section">＋ セクション追加</button>
    `;
    const list = panel.querySelector("#papers-list");
    list.innerHTML = sections
      .map((section, si) => {
        const items = (section.items || [])
          .map((item, ii) => {
            const linksText = (item.links || [])
              .map((link) => `${link.label || ""}|${link.url || ""}`)
              .join("\n");
            return `
          <details class="item-card item-card--detail" data-s="${si}" data-i="${ii}" ${item.title || item.title_ja ? "" : "open"}>
            <summary>${escapeHtml(item.title_ja || item.title || "新しい業績")}</summary>
            <div class="field-pair">
            ${field("著者（英語）", "authors", item.authors || "")}
            ${field("著者（日本語）", "authors_ja", item.authors_ja || "")}
            ${field("タイトル（英語）", "title", item.title || "")}
            ${field("タイトル（日本語）", "title_ja", item.title_ja || "")}
            ${field("掲載先・会議名（英語）", "venue", item.venue || "", true)}
            ${field("掲載先・会議名（日本語）", "venue_ja", item.venue_ja || "", true)}
            </div>
            ${field("会場 / 会議 HP URL", "venue_url", item.venue_url || "")}
            ${field("スライド URL", "slide_url", item.slide_url || "")}
            ${field("スライド表示名（空なら「スライド」/ Slides）", "slide_label", item.slide_label || "")}
            ${field("追加リンク（表示名|URL）", "links", linksText, true)}
            ${field("補足（英語）", "note", item.note || "", true)}
            ${field("補足（日本語）", "note_ja", item.note_ja || "", true)}
            <div class="row-actions">
              <button type="button" class="btn btn--small btn--danger" data-remove="paper-item" data-s="${si}" data-i="${ii}">削除</button>
            </div>
          </details>`;
          })
          .join("");
        return `
          <div class="item-card" data-s="${si}">
            ${field("セクション名", "title", section.title || "")}
            <div class="row-actions">
              <button type="button" class="btn btn--small" data-add="paper-item" data-s="${si}">＋ 業績追加</button>
            </div>
            ${items}
            <div class="row-actions">
              <button type="button" class="btn btn--small btn--danger" data-remove="paper-section" data-s="${si}">セクション削除</button>
            </div>
          </div>`;
      })
      .join("");
  };

  const privateListingFields = { media: "media_listing", refereeing: "referee_listing" };
  const privateListingLabels = { listed: "一覧に表示", grouped: "まとめて表示", "count-only": "件数のみ" };
  const projectListing = (project, category) => {
    if (category === "media") return privateMediaPresentation(project).listing;
    if (category === "refereeing") return privateRefereeListing(project);
    return "";
  };

  const renderPrivate = () => {
    const panel = requirePanel("private");
    const ordered = (privateData.projects || []).map((project, index) => ({ project, index })).sort((a, b) => {
      const empty = (project) => !project.title && !project.title_ja;
      return Number(empty(b.project)) - Number(empty(a.project)) || projectDate(b.project).localeCompare(projectDate(a.project)) || a.index - b.index;
    });
    panel.innerHTML = `
      <div class="panel-heading">
        <h2>Private</h2>
        <button type="button" class="btn btn--primary" data-add="private-project">＋ 作品・活動を追加</button>
      </div>
      <details class="private-intro-editor">
        <summary>ページの紹介文（日・英）</summary><div class="field-pair">
        ${field("紹介文（日本語）", "intro_ja", privateData.intro?.ja || "", true)}
        ${field("紹介文（英語）", "intro_en", privateData.intro?.en || "", true)}
      </div></details>
      <div class="panel-heading private-list-head">
        <div>
          <h3>項目 <span id="private-count">${ordered.length}件</span></h3>
          <p class="status" data-private-listing-summary hidden></p>
        </div>
        <div class="private-list-filters">
          <label class="field"><span>分類</span><select data-private-category>
            <option value="">すべて</option>
            <option value="media"${privateCategoryFilter === "media" ? " selected" : ""}>映像制作</option>
            <option value="refereeing"${privateCategoryFilter === "refereeing" ? " selected" : ""}>審判実績</option>
          </select></label>
          <label class="field"><span>項目を検索</span><input type="search" data-private-search value="${escapeHtml(privateSearch)}" placeholder="試合名、分類、日付" /></label>
        </div>
      </div>
      <div id="private-list">${ordered.map(({project, index}) => {
        const category = privatePortfolioCategory(project)?.key;
        const listing = projectListing(project, category);
        return `
        <details class="item-card item-card--detail" data-index="${index}" ${project.title || project.title_ja ? "" : "open"}>
          <summary class="private-summary">
            ${imagePreview(project.image) ? `<img class="private-summary-thumb" src="${escapeHtml(imagePreview(project.image))}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : ""}
            <span class="private-summary-text"><span class="private-item-title">${escapeHtml(project.title_ja || project.title || "新しい項目")}</span><small class="private-item-meta">${escapeHtml([project.category_ja || project.category, projectDate(project)].filter(Boolean).join(" · "))}</small></span>
            <span class="private-listing-badge" data-listing="${listing}"${listing ? "" : " hidden"}>${privateListingLabels[listing] || ""}</span>
          </summary>
          <div class="private-detail-fields">
          ${Object.entries(privateListingFields).map(([key, name]) => `
          <label class="field private-listing-field" data-private-listing-field="${key}"${category === key ? "" : " hidden"}>
            <span>Privateでの表示</span>
            <select data-name="${name}">
              <option value="">自動判定</option>
              ${["listed", "count-only"].map((value) =>
                `<option value="${value}"${project[name] === value ? " selected" : ""}>${privateListingLabels[value]}</option>`).join("")}
            </select>
          </label>`).join("")}
          <div class="field-pair">
            ${field("タイトル（日本語）", "title_ja", project.title_ja || "")}
            ${field("タイトル（英語）", "title", project.title || "")}
            ${field("カテゴリー（日本語）", "category_ja", project.category_ja || "")}
            ${field("カテゴリー（英語）", "category", project.category || "")}
            ${field("公開日・活動日（並び順）", "date", projectDate(project))}
            ${field("詳細ページの URL", "url", project.url || "")}
            ${project.video_url || category === "refereeing"
              ? field("試合ハイライト URL（任意）", "video_url", project.video_url || "") : ""}
            ${field("紹介文（日本語）", "description_ja", project.description_ja || "", true)}
            ${field("紹介文（英語）", "description", project.description || "", true)}
          </div>
          <details class="private-secondary"><summary>画像・サムネイル</summary>
          ${field("画像 URL / サイト内の画像パス（任意）", "image", project.image || "")}
          <label class="field">
            <span>画像を選択して登録（JPEG / PNG / WebP / GIF / AVIF、5 MBまで）</span>
            <input type="file" data-project-image accept="image/jpeg,image/png,image/webp,image/gif,image/avif" />
            <small class="image-selection">${escapeHtml(pendingImages.get(project.image)?.name || "")}</small>
          </label>
          <div class="field-pair">
            ${field("画像の説明（日本語）", "image_alt_ja", project.image_alt_ja || "")}
            ${field("画像の説明（英語）", "image_alt", project.image_alt || "")}
          </div></details>
          <div class="row-actions">
            ${externalUrl(project.url) ? `<a href="${escapeHtml(externalUrl(project.url))}" target="_blank" rel="noopener noreferrer">内容を見る ↗</a>` : ""}
            <button type="button" class="btn btn--small btn--danger" data-remove="private-project" data-index="${index}">削除</button>
          </div>
          </div>
        </details>
      `;
      }).join("")}</div>
    `;
    filterPrivateItems();
  };

  const updatePrivateCounts = () => {
    const panel = requirePanel("private");
    const visible = panel.querySelectorAll("#private-list > .item-card:not([hidden])");
    panel.querySelector("#private-count").textContent = `${visible.length}件`;
    const summary = panel.querySelector("[data-private-listing-summary]");
    summary.hidden = !privateListingFields[privateCategoryFilter];
    if (summary.hidden) return;
    const statuses = Array.from(visible, (card) => card.querySelector("[data-listing]").dataset.listing);
    const keys = privateCategoryFilter === "media" ? ["listed", "grouped", "count-only"] : ["listed", "count-only"];
    summary.textContent = keys.map((key) =>
      `${privateListingLabels[key]} ${statuses.filter((status) => status === key).length}件`).join(" · ");
  };

  const filterPrivateItems = () => {
    const panel = requirePanel("private");
    const terms = normalizeSearch(privateSearch).split(/\s+/).filter(Boolean);
    panel.querySelectorAll("#private-list > .item-card").forEach((card) => {
      const fields = readFields(card);
      const matchesCategory = !privateCategoryFilter || privatePortfolioCategory(fields)?.key === privateCategoryFilter;
      const haystack = normalizeSearch(Object.values(fields).join(" "));
      card.hidden = !matchesCategory || !terms.every((term) => haystack.includes(term));
    });
    updatePrivateCounts();
  };

  const renderSite = () => {
    renderProfile();
    renderEducation();
    renderExperience();
  };

  const readFields = (root) => {
    const result = {};
    root.querySelectorAll("[data-name]").forEach((el) => {
      // Nested .item-card fields belong to the child card, not this root.
      const ownerCard = el.closest(".item-card");
      if (ownerCard && ownerCard !== root) {
        return;
      }
      result[el.dataset.name] = el.value;
    });
    return result;
  };

  const collectSiteData = () => {
    const profilePanel = requirePanel("profile");
    const educationPanel = requirePanel("education");
    const experiencePanel = requirePanel("experience");
    const profileFields = readFields(profilePanel);
    const previousIntro = data.profile?.intro || [];
    const previousText = previousIntro.map(introParagraphText).join("\n\n");
    const intro = profileFields.intro === previousText
      ? previousIntro
      : profileFields.intro
        .split(/\n\s*\n/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part, index) => {
          const previous = previousIntro[index];
          if (!previous || typeof previous === "string") return part;
          const key = previous.paragraph || !("body" in previous) ? "paragraph" : "body";
          return { ...previous, [key]: part };
        });

    const education = [...educationPanel.querySelectorAll(".item-card")].map(
      (card, index) => {
        const f = readFields(card);
        const advisors = String(f.advisors || "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [name, ...rest] = line.split("|");
            return {
              name: (name || "").trim(),
              url: rest.join("|").trim(),
            };
          })
          .filter((person) => person.name);
        return {
          ...data.education?.[index],
          period: f.period || "",
          detail: f.detail || "",
          advisors,
        };
      }
    );

    const experience = [];
    experiencePanel
      .querySelectorAll(":scope > #experience-list > .item-card")
      .forEach((groupCard, gi) => {
        const title =
          groupCard.querySelector('[data-name="title"]')?.value || "";
        const items = [...groupCard.querySelectorAll(".item-card")].map(
          (card, ii) => {
            const f = readFields(card);
            return { ...data.experience?.[gi]?.items?.[ii], period: f.period || "", detail: f.detail || "" };
          }
        );
        experience.push({ ...data.experience?.[gi], title, items });
      });

    const links = String(profileFields.links || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [label, ...rest] = line.split("|");
        return {
          label: (label || "").trim(),
          url: rest.join("|").trim(),
        };
      })
      .filter((link) => link.label);

    return {
      ...data,
      profile: {
        ...data.profile,
        name_ja: profileFields.name_ja || "",
        name_en: profileFields.name_en || "",
        affiliation: profileFields.affiliation || "",
        lab_name: profileFields.lab_name || "",
        lab_url: profileFields.lab_url || "",
        photo: profileFields.photo || "",
        email: profileFields.email || "",
        description: profileFields.description || "",
        intro,
        url_note: profileFields.url_note || "",
      },
      links,
      education,
      experience,
    };
  };

  const collectPapersData = () => {
    const paper_sections = [];
    requirePanel("papers")
      .querySelectorAll(":scope > #papers-list > .item-card")
      .forEach((sectionCard, si) => {
        const title =
          sectionCard.querySelector('[data-name="title"]')?.value || "";
        const items = [...sectionCard.querySelectorAll(".item-card")].map(
          (card, ii) => {
            const f = readFields(card);
            const links = String(f.links || "")
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => {
                const [label, ...rest] = line.split("|");
                return {
                  label: (label || "").trim(),
                  url: rest.join("|").trim(),
                };
              })
              .filter((link) => link.label && link.url);
            const entry = {
              ...papersData.paper_sections?.[si]?.items?.[ii],
              authors: f.authors || "",
              authors_ja: f.authors_ja || "",
              title: f.title || "",
              title_ja: f.title_ja || "",
              venue: f.venue || "",
              venue_ja: f.venue_ja || "",
              venue_url: f.venue_url || "",
              links,
              note: f.note || "",
              note_ja: f.note_ja || "",
              slide_url: f.slide_url || "",
              slide_label: f.slide_label || "",
            };
            return entry;
          }
        );
        paper_sections.push({ ...papersData.paper_sections?.[si], title, items });
      });
    return { ...papersData, paper_sections };
  };

  const collectPrivateData = () => {
    const panel = requirePanel("private");
    const fields = readFields(panel);
    const projects = [...panel.querySelectorAll("#private-list > .item-card")]
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
      .map((card) => {
        const project = {
          ...privateData.projects?.[Number(card.dataset.index)],
          ...readFields(card),
        };
        for (const name of Object.values(privateListingFields)) {
          if (project[name] === "") delete project[name];
        }
        return project;
      });
    return {
      ...privateData,
      intro: { ...privateData.intro, ja: fields.intro_ja, en: fields.intro_en },
      projects,
    };
  };

  const readDismissedCandidates = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(DISMISSED_CANDIDATES_KEY) || "[]");
      return new Set(Array.isArray(saved) ? saved : []);
    } catch {
      return new Set();
    }
  };

  const dismissedCandidates = readDismissedCandidates();

  const saveDismissedCandidates = () => {
    try {
      localStorage.setItem(DISMISSED_CANDIDATES_KEY, JSON.stringify([...dismissedCandidates]));
    } catch {
      setStatus("候補の非表示設定をこのブラウザに保存できませんでした。", true);
    }
  };

  const externalUrl = (value) => {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
        ? url.href
        : "";
    } catch {
      return "";
    }
  };

  const projectUrl = (value) => {
    const href = externalUrl(value);
    if (!href) return "";
    const url = new URL(href);
    const path = url.pathname.replace(/\/$/, "");
    if (url.hostname === "github.com") {
      const [owner, repository] = path.split("/").filter(Boolean);
      return owner && repository ? `github.com/${owner}/${repository.replace(/\.git$/i, "")}`.toLowerCase() : "";
    }
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(url.hostname)) {
      const [route, id] = path.split("/").filter(Boolean);
      const video = url.hostname === "youtu.be" ? route :
        route === "watch" ? url.searchParams.get("v") :
        ["shorts", "live", "embed"].includes(route) ? id : "";
      if (/^[\w-]{11}$/.test(video || "")) return `youtube:${video}`;
    }
    return `${url.hostname}${path}${url.search}`;
  };

  const paperDois = (item) => (Array.isArray(item.links) ? item.links : []).map((link) => {
    const href = externalUrl(link?.url);
    if (!href) return "";
    const url = new URL(href);
    if (!["doi.org", "dx.doi.org"].includes(url.hostname)) return "";
    try {
      return decodeURIComponent(url.pathname).replace(/^\//, "").toLowerCase();
    } catch {
      return "";
    }
  }).filter(Boolean);

  const samePaperTitleAndVenue = (left, right) => {
    const normalized = (value) => String(value || "").trim().toLowerCase();
    const title = normalized(left.title || left.title_ja);
    const venue = normalized(left.venue || left.venue_ja);
    return title && venue && title === normalized(right.title || right.title_ja) &&
      venue === normalized(right.venue || right.venue_ja);
  };

  const candidateImported = (kind, candidate) => {
    if (kind === "projects") {
      const url = projectUrl(candidate.item.url || candidate.source_url);
      const referee = candidate.item.category_ja === "審判実績" || candidate.item.category === "Refereeing";
      return (privateData.projects || []).some((project) => project.source_id === candidate.id ||
        (!referee && url && projectUrl(project.url) === url));
    }
    const dois = paperDois(candidate.item);
    return (papersData.paper_sections || []).some((section) =>
      (section.items || []).some((item) => item.source_id === candidate.id ||
        paperDois(item).some((doi) => dois.includes(doi)) ||
        samePaperTitleAndVenue(candidate.item, item)));
  };

  const candidateKey = (kind, candidate) => `${kind}:${candidate.id}`;

  const candidateSection = (kind, candidate) => kind === "papers"
    ? candidate.section || "未分類" : candidate.item.category_ja || candidate.item.category || "未分類";

  const availableCandidates = () => ["papers", "projects"].flatMap((kind) =>
    (candidateReport?.[kind] || []).map((candidate, index) => ({ candidate, index, kind }))
      .filter(({ candidate }) => !candidateImported(kind, candidate) &&
        !dismissedCandidates.has(candidateKey(kind, candidate))));

  const normalizeSearch = (value) => String(value || "").normalize("NFKC").toLowerCase();

  const visibleCandidates = (available = availableCandidates()) => {
    const terms = normalizeSearch(candidateFilters.search).trim().split(/\s+/).filter(Boolean);
    return available.filter(({ kind, candidate }) => {
      if (candidateFilters.source && candidate.source !== candidateFilters.source) return false;
      if (candidateFilters.section && candidateSection(kind, candidate) !== candidateFilters.section) return false;
      const haystack = normalizeSearch([
        candidate.source, candidate.section, candidate.review_note, candidate.credit, candidate.year,
        candidate.published_at, ...Object.values(candidate.item).filter((value) => typeof value === "string"),
      ].filter(Boolean).join(" "));
      return terms.every((term) => haystack.includes(term));
    });
  };

  const pruneCandidateSelection = (available) => {
    const availableKeys = new Set(available.map(({ kind, candidate }) => candidateKey(kind, candidate)));
    for (const key of selectedCandidateKeys) {
      if (!availableKeys.has(key)) selectedCandidateKeys.delete(key);
    }
  };

  const candidateGroup = (kind, label, visible) => {
    const candidates = visible.filter((entry) => entry.kind === kind)
      .sort((a,b) => validDate(b.candidate.item.date || b.candidate.published_at).localeCompare(validDate(a.candidate.item.date || a.candidate.published_at)) || a.index - b.index);
    const items = candidates.map(({ candidate, index }) => {
      const item = candidate.item;
      const title = item.title_ja || item.title;
      const description = kind === "projects"
        ? item.description_ja || item.description
        : [item.authors_ja || item.authors, item.venue_ja || item.venue].filter(Boolean).join("\n");
      const category = candidateSection(kind, candidate);
      const source = externalUrl(candidate.source_url);
      const image = kind === "projects" && imagePreview(item.image);
      const date = validDate(item.date || candidate.published_at);
      const selected = selectedCandidateKeys.has(candidateKey(kind, candidate));
      return `<article class="candidate-card ${image ? "" : "candidate-card--plain"} ${selected ? "is-selected" : ""}">
        <input class="candidate-check" id="candidate-${kind}-${index}" type="checkbox" data-candidate-select data-kind="${kind}" data-index="${index}" ${selected ? "checked" : ""} />
        ${image ? `<img class="candidate-thumb" src="${escapeHtml(image)}" alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer" />` : ""}
        <div class="candidate-body">
        <label class="candidate-title" for="candidate-${kind}-${index}">${escapeHtml(title)}</label>
        <div class="candidate-meta">
          ${category ? `<span class="candidate-category">${escapeHtml(category)}</span>` : ""}
          ${date ? `<time class="candidate-date" datetime="${date}">${date}</time>` : ""}
          <span class="candidate-source">${source ? `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">${escapeHtml(candidate.source || "原文")} ↗</a>` : escapeHtml(candidate.source || "不明")}</span>
        </div>
        ${description ? `<p class="candidate-description">${escapeHtml(description)}</p>` : ""}
        ${candidate.review_note ? `<p class="candidate-review-note">${escapeHtml(candidate.review_note)}</p>` : ""}</div>
        <div class="row-actions">
          <button type="button" class="btn btn--small btn--primary" data-candidate-action="import" data-kind="${kind}" data-index="${index}">下書きに追加</button>
          <button type="button" class="btn btn--small" data-candidate-action="dismiss" data-kind="${kind}" data-index="${index}">候補を非表示</button>
        </div>
      </article>`;
    }).join("");
    if (!candidates.length) return "";
    return `<section class="candidate-group">
      <div class="panel-heading">
        <h3>${label}（${candidates.length}件）</h3>
      </div>
      ${items}
    </section>`;
  };

  const candidateFilterOptions = (values, selected) =>
    ['<option value="">すべて</option>', ...[...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b, "ja")).map((value) =>
      `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(value)}</option>`)].join("");

  const updateCandidateSelection = () => {
    const panel = requirePanel("candidates");
    const visible = visibleCandidates();
    const visibleSelected = visible.filter(({ kind, candidate }) => selectedCandidateKeys.has(candidateKey(kind, candidate))).length;
    const count = panel.querySelector("#candidate-selected-count");
    if (!count) return;
    const selected = selectedCandidateKeys.size;
    count.textContent = `表示 ${visible.length}件 ・ 選択 ${selected}件${selected > visibleSelected ? `（表示外 ${selected - visibleSelected}件を含む）` : ""}`;
    const importButton = panel.querySelector('[data-candidate-action="import-selected"]');
    importButton.disabled = selected === 0;
    importButton.textContent = `選択した ${selected} 件を追加`;
    panel.querySelector('[data-candidate-action="deselect-all"]').disabled = selected === 0;
    panel.querySelector('[data-candidate-action="select-visible"]').disabled = visible.length === 0 || visibleSelected === visible.length;
    panel.querySelectorAll("[data-candidate-select]").forEach((input) => {
      const candidate = candidateReport?.[input.dataset.kind]?.[Number(input.dataset.index)];
      if (candidate) {
        input.checked = selectedCandidateKeys.has(candidateKey(input.dataset.kind, candidate));
        input.closest(".candidate-card").classList.toggle("is-selected", input.checked);
      }
    });
  };

  const renderCandidateResults = () => {
    const results = requirePanel("candidates").querySelector("#candidate-results");
    if (!results) return;
    const visible = visibleCandidates();
    results.innerHTML = visible.length ? `${candidateGroup("papers", "論文・発表", visible)}${candidateGroup("projects", "Private の制作物", visible)}` : '<p class="status">条件に一致する候補はありません。</p>';
    updateCandidateSelection();
  };

  const mergeCandidateReports = (reports) => {
    if (!reports.length) return null;
    return Object.fromEntries(["papers", "projects"].map((kind) => [kind,
      [...new Map(reports.flatMap(({ report }) => report[kind]).map((candidate) => [candidate.id, candidate])).values()]
    ]));
  };

  const candidateMetadata = ({ label, report }) => {
    const generatedAt = new Date(report.generated_at);
    const date = Number.isFinite(generatedAt.getTime()) ? generatedAt.toLocaleString("ja-JP") : "不明";
    return `<div class="candidate-report-info">
      <p class="candidate-date">${label}の収集日時 ${escapeHtml(date)}</p>
      ${report.warnings.length ? `<div class="candidate-warnings"><h3>${label}の収集時の注意事項</h3><ul>${report.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
    </div>`;
  };

  const renderCandidates = () => {
    const panel = requirePanel("candidates");
    const reports = [
      { label: "公開情報", report: publicCandidateReport },
      { label: "ローカル活動候補", report: localActivityReport },
      { label: "読み込んだ活動候補", report: selectedActivityReport },
    ].filter(({ report }) => report);
    candidateReport = mergeCandidateReports(reports);
    const available = availableCandidates();
    const navCount = document.getElementById("candidate-nav-count");
    navCount.textContent = available.length;
    navCount.hidden = !candidateReport;
    pruneCandidateSelection(available);
    const sources = available.map(({ candidate }) => candidate.source || "");
    const sections = available.map(({ kind, candidate }) => candidateSection(kind, candidate));
    if (!sources.includes(candidateFilters.source)) candidateFilters.source = "";
    if (!sections.includes(candidateFilters.section)) candidateFilters.section = "";
    const hiddenCount = ["papers", "projects"].reduce((count, kind) => count +
      (candidateReport?.[kind] || []).filter((candidate) => !candidateImported(kind, candidate) &&
        dismissedCandidates.has(candidateKey(kind, candidate))).length, 0);
    const errors = [publicCandidateError, localActivityError, activityFileError].filter(Boolean);
    panel.innerHTML = `
      <div class="panel-heading">
        <h2>自動更新候補</h2>
        <button type="button" class="btn btn--small" data-candidate-action="refresh" ${candidateLoading ? "disabled" : ""}>候補を再読み込み</button>
      </div>
      <div class="candidate-intro">
      <p class="status">掲載したい候補を選択してまとめて追加し、保存してください。</p>
      <details class="candidate-info" ${errors.length ? "open" : ""}><summary>収集状況・候補ファイル${reports.some(({ report }) => report.warnings.length) ? `（注意 ${reports.reduce((count, {report}) => count + report.warnings.length, 0)}件）` : ""}</summary>
      <div class="candidate-file">
        <label class="field">
          <span>活動候補ファイルを読み込む</span>
          <input type="file" data-activity-candidates accept="application/json,.json" />
        </label>
        <p class="status">JSONファイルはこの画面で読み込みます。ファイル内の確認用メモは候補の確認に使います。</p>
        ${selectedActivityReport ? '<button type="button" class="btn btn--small" data-candidate-action="clear-activity-file">読み込んだ活動候補を外す</button>' : ""}
      </div>
      ${reports.map(candidateMetadata).join("")}
      </details></div>
      ${candidateLoading ? '<p class="status" role="status">候補を読み込み中…</p>' : ""}
      ${errors.map((error) => `<p class="error" role="alert">${escapeHtml(error)}</p>`).join("")}
      ${candidateReport ? `<div class="candidate-controls">
        <div class="candidate-filters">
          <label class="field"><span>取得元</span><select data-candidate-filter="source">${candidateFilterOptions(sources, candidateFilters.source)}</select></label>
          <label class="field"><span>分類</span><select data-candidate-filter="section">${candidateFilterOptions(sections, candidateFilters.section)}</select></label>
          <label class="field candidate-search"><span>検索（タイトル・説明・クレジット・年）</span><input type="search" data-candidate-filter="search" value="${escapeHtml(candidateFilters.search)}" /></label>
        </div>
        <div class="candidate-bulk">
          <p id="candidate-selected-count" class="status" aria-live="polite"></p>
          <div class="row-actions">
            <button type="button" class="btn btn--small" data-candidate-action="select-visible">表示中をすべて選択</button>
            <button type="button" class="btn btn--small" data-candidate-action="deselect-all" disabled>選択解除</button>
            <button type="button" class="btn btn--primary" data-candidate-action="import-selected" disabled>選択した 0 件を追加</button>
          </div>
        </div>
        </div>
        ${candidateImportNotice ? `<p class="status" role="status">${escapeHtml(candidateImportNotice)}</p>` : ""}
        ${hiddenCount ? `<button type="button" class="btn btn--small" data-candidate-action="restore">非表示の候補を戻す（${hiddenCount}件）</button>` : ""}
        <div id="candidate-results"></div>`
      : !candidateLoading && !errors.length ? '<p class="status">候補を再読み込みすると、収集済みの情報が表示されます。</p>' : ""}
    `;
    renderCandidateResults();
  };

  const validateCandidateReport = (report) => {
    if (report?.version !== 1 || !Array.isArray(report.papers) || !Array.isArray(report.projects) ||
      !Array.isArray(report.warnings) ||
      [...report.papers, ...report.projects].some((candidate) => typeof candidate?.id !== "string" ||
        !candidate.id || !candidate.item || !(candidate.item.title || candidate.item.title_ja)) ||
      report.papers.some((candidate) => typeof candidate.section !== "string" || !candidate.section.trim())) {
      throw new Error("候補データの形式を確認してください。");
    }
    return report;
  };

  const readLocalCandidateReport = async (path) => {
    const response = await fetch(`../automation/${path}`, { cache: "no-store" });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return validateCandidateReport(await response.json());
  };

  const readPublicCandidateReport = async () => {
    if (previewMode) return readLocalCandidateReport("candidates.json");
    let file = await api(`/repos/${REPO}/contents/automation/candidates.json?ref=content-candidates`);
    if (file.encoding === "none" && file.sha) {
      file = await api(`/repos/${REPO}/git/blobs/${file.sha}`);
    }
    return validateCandidateReport(JSON.parse(decodeGithubFile(file)));
  };

  const loadCandidates = async () => {
    if (!ready || busy) return;
    candidateLoading = true;
    publicCandidateError = "";
    localActivityError = "";
    setBusy(true);
    renderCandidates();
    try {
      const [publicResult, activityResult] = await Promise.allSettled([
        readPublicCandidateReport(),
        previewMode ? readLocalCandidateReport("activity-candidates.json") : Promise.resolve(null),
      ]);
      if (publicResult.status === "fulfilled") {
        publicCandidateReport = publicResult.value;
      } else {
        const error = publicResult.reason;
        publicCandidateError = error.status === 404
          ? previewMode
            ? "公開情報の候補データがありません。リポジトリで node scripts/collect-content.cjs を実行してください。"
            : "公開情報の候補データがまだありません。GitHub Actions の収集が完了した後、再読み込みしてください。"
          : `公開情報の候補の読み込みに失敗しました。${error.message}`;
        if (publicCandidateReport) publicCandidateError += " 最後に取得できた公開情報の候補を表示しています。";
      }
      if (activityResult.status === "fulfilled") {
        localActivityReport = activityResult.value;
      } else if (activityResult.reason.status === 404) {
        // The optional activity report may not have been generated yet.
        localActivityReport = null;
      } else {
        localActivityError = `ローカル活動候補の読み込みに失敗しました。${activityResult.reason.message}`;
        if (localActivityReport) localActivityError += " 最後に取得できたローカル活動候補を表示しています。";
      }
    } finally {
      candidateLoading = false;
      setBusy(false);
      renderCandidates();
    }
  };

  const loadActivityCandidateFile = async (file) => {
    if (!ready || busy || !file) return;
    activityFileError = "";
    candidateLoading = true;
    setBusy(true);
    renderCandidates();
    try {
      selectedActivityReport = validateCandidateReport(JSON.parse(await file.text()));
    } catch (error) {
      activityFileError = `活動候補ファイルの読み込みに失敗しました。${error.message}`;
      if (selectedActivityReport) activityFileError += " 最後に読み込んだ活動候補を表示しています。";
    } finally {
      candidateLoading = false;
      setBusy(false);
      renderCandidates();
    }
  };

  const publishedCandidateItem = (kind, candidate) => {
    const fields = kind === "papers"
      ? ["authors", "authors_ja", "title", "title_ja", "venue", "venue_ja", "venue_url",
        "slide_url", "slide_label", "note", "note_ja"]
      : ["title", "title_ja", "category", "category_ja", "description", "description_ja",
        "url", "image", "image_alt", "image_alt_ja"];
    const isCalendar = /calendar|カレンダー/i.test(candidate.source || "");
    const privateSource = isCalendar ? externalUrl(candidate.source_url) : "";
    const privateLink = (value) => {
      const href = externalUrl(value);
      if (!href) return false;
      const url = new URL(href);
      return href === privateSource || url.hostname === "calendar.google.com" ||
        (url.hostname === "www.google.com" && url.pathname.startsWith("/calendar"));
    };
    const item = Object.fromEntries(fields.map((field) => {
      let value = typeof candidate.item[field] === "string" ? candidate.item[field] : "";
      if (privateLink(value)) value = "";
      if (privateSource && candidate.source_url) value = value.replaceAll(candidate.source_url, "").trim();
      return [field, value];
    }));
    if (kind === "papers") {
      item.links = (Array.isArray(candidate.item.links) ? candidate.item.links : [])
        .filter((link) => typeof link?.label === "string" && externalUrl(link.url) && !privateLink(link.url))
        .map((link) => ({ label: link.label, url: link.url }));
    } else {
      item.date = validDate(candidate.item.date) || validDate(candidate.published_at) || projectDate(item);
    }
    return { ...item, source_id: candidate.id };
  };

  const addCandidatesToDrafts = (entries) => {
    captureForms();
    const sectionCounts = new Map();
    const imported = [];
    let projectCount = 0;
    for (const { kind, candidate } of entries) {
      if (candidateImported(kind, candidate)) continue;
      const item = publishedCandidateItem(kind, candidate);
      if (kind === "papers") {
        let sectionIndex = papersData.paper_sections.findIndex((section) => section.title === candidate.section);
        if (sectionIndex < 0) {
          sectionIndex = papersData.paper_sections.length;
          papersData.paper_sections.push({ title: candidate.section, items: [] });
        }
        const index = sectionCounts.get(sectionIndex) || 0;
        papersData.paper_sections[sectionIndex].items.splice(index, 0, item);
        sectionCounts.set(sectionIndex, index + 1);
        imported.push({ kind, sectionIndex, index });
      } else {
        privateData.projects.splice(projectCount, 0, item);
        imported.push({ kind, index: projectCount });
        projectCount += 1;
      }
    }
    if (sectionCounts.size) {
      files.papers.draft = papersData;
      renderPapers();
    }
    if (projectCount) {
      files.private.draft = privateData;
      privateSearch = "";
      privateCategoryFilter = "";
      renderPrivate();
    }
    updateStatus();
    return imported;
  };

  const importCandidate = (kind, candidate) => {
    const [imported] = addCandidatesToDrafts([{ kind, candidate }]);
    selectedCandidateKeys.delete(candidateKey(kind, candidate));
    if (!imported) {
      renderCandidates();
      return;
    }
    activeTab = kind === "papers" ? "papers" : "private";
    const detail = kind === "papers"
      ? requirePanel("papers").querySelector(`details[data-s="${imported.sectionIndex}"][data-i="${imported.index}"]`)
      : requirePanel("private").querySelector(`details[data-index="${imported.index}"]`);
    showTab();
    if (detail) {
      detail.open = true;
      detail.querySelector("summary").focus();
    }
  };

  const importSelectedCandidates = () => {
    const entries = availableCandidates().filter(({ kind, candidate }) =>
      selectedCandidateKeys.has(candidateKey(kind, candidate)));
    const imported = addCandidatesToDrafts(entries);
    const papers = imported.filter((entry) => entry.kind === "papers").length;
    const projects = imported.length - papers;
    selectedCandidateKeys.clear();
    candidateImportNotice = `${imported.length}件を下書きに追加しました（論文・発表 ${papers}件、Private ${projects}件）。各編集タブで内容を確認できます。`;
    renderCandidates();
  };

  const snapshot = (value) => JSON.stringify(value);

  const captureForms = () => {
    files[editLang].draft = data = collectSiteData();
    files.papers.draft = papersData = collectPapersData();
    files.private.draft = privateData = collectPrivateData();
  };

  const changedFiles = () =>
    Object.values(files).filter((file) => snapshot(file.draft) !== file.saved);

  const showTab = () => {
    document.querySelectorAll(".tabs .tab").forEach((tab) => {
      tab.classList.toggle("is-active", tab.dataset.tab === activeTab);
    });
    Object.entries(panels).forEach(([key, panel]) => {
      panel.hidden = key !== activeTab;
    });
    langEdit.hidden = ["papers", "private", "candidates"].includes(activeTab);
  };

  const updateSaveButton = () => {
    const changed = ready ? changedFiles() : [];
    saveBtn.disabled = (previewMode && !localEditable) || busy || !changed.length;
    saveBtn.hidden = previewMode && !localEditable;
    draftBtn.hidden = !changed.length;
    draftBtn.disabled = busy;
    const label = localEditable ? "変更を保存" : "GitHubに保存";
    saveBtn.textContent = changed.length ? `${label}（${changed.length}）` : label;
  };

  const updateStatus = () => {
    const changed = changedFiles();
    setStatus(changed.length
      ? `未保存の変更　${changed.map((file) => file.label).join("・")}`
      : previewMode && !localEditable ? "プレビュー中" : "保存済み");
    const privateCount = document.getElementById("private-nav-count");
    privateCount.textContent = privateData.projects?.length || 0;
    privateCount.hidden = !ready;
    updateSaveButton();
  };

  const setBusy = (value) => {
    busy = value;
    logoutBtn.disabled = value;
    langJaBtn.disabled = value;
    langEnBtn.disabled = value;
    draftImport.disabled = value;
    document.querySelectorAll(".tabs button").forEach((tab) => {
      tab.disabled = value;
    });
    Object.values(panels).forEach((panel) => {
      panel.inert = value;
    });
    updateSaveButton();
  };

  const loadContent = async () => {
    ready = false;
    setBusy(true);
    setStatus(previewMode ? "ローカルデータを読み込み中…" : "GitHub から読み込み中…");
    try {
      localEditable = false;
      let localFiles = null;
      if (previewMode) {
        const response = await fetch("/api/local-content", { cache: "no-store" });
        if (response.ok) {
          const local = await response.json();
          if (!local.files || !Object.values(files).every((file) => local.files[file.path]?.data && typeof local.files[file.path].sha === "string")) {
            throw new Error("ローカル編集APIの応答が正しくありません。");
          }
          localFiles = local.files;
          localEditable = true;
        } else if (![404, 405, 501].includes(response.status)) {
          throw new Error(`ローカル編集APIの読み込みに失敗しました（${response.status}）。`);
        }
        showEditor();
      }
      const loaded = await Promise.all(
        Object.entries(files).map(async ([key, file]) => {
          if (previewMode) {
            if (localFiles) return [key, { sha: localFiles[file.path].sha, draft: localFiles[file.path].data }];
            const result = await fetch(`../${file.path}`, { cache: "no-store" });
            if (!result.ok) throw new Error(`${file.path} を読み込めませんでした。`);
            return [key, { sha: "", draft: await result.json() }];
          }
          try {
            const result = await api(githubFilePath(file.path));
            return [key, { sha: result.sha, draft: JSON.parse(decodeGithubFile(result)) }];
          } catch (error) {
            if (key !== "private" || error.status !== 404) throw error;
            return [key, { sha: "", draft: { intro: { ja: "", en: "" }, projects: [] } }];
          }
        })
      );
      for (const [key, result] of loaded) Object.assign(files[key], result);
      // Initialize baselines with the same form representation used for edits.
      for (const lang of ["ja", "en"]) {
        data = files[lang].draft;
        renderSite();
        files[lang].draft = collectSiteData();
        files[lang].saved = snapshot(files[lang].draft);
      }
      data = files[editLang].draft;
      renderSite();
      papersData = files.papers.draft;
      privateData = files.private.draft;
      renderPapers();
      renderPrivate();
      files.papers.draft = papersData = collectPapersData();
      files.private.draft = privateData = collectPrivateData();
      files.papers.saved = snapshot(papersData);
      files.private.saved = snapshot(privateData);
      renderCandidates();
      showTab();
      ready = true;
      updateStatus();
    } finally {
      setBusy(false);
    }
    if (activeTab === "candidates") await loadCandidates();
  };

  const readImage = async (file) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  };

  const uploadPrivateImages = async () => {
    const usedPaths = new Set(privateData.projects.map((project) => project.image));
    for (const [path, file] of pendingImages) {
      if (usedPaths.has(path)) {
        await putGithubContent(path, "", await readImage(file), "Upload portfolio image");
      }
      pendingImages.delete(path);
    }
  };

  const saveContent = async () => {
    if ((previewMode && !localEditable) || !ready || busy) return;
    captureForms();
    const changed = changedFiles();
    if (!changed.length) return;
    if (changed.includes(files.private) &&
      privateData.projects.some((project) => !project.title?.trim() && !project.title_ja?.trim())) {
      activeTab = "private";
      showTab();
      setStatus("Private の各項目に日本語か英語のタイトルを入力してください。", true);
      return;
    }

    setBusy(true);
    const failures = [];
    let savedCount = 0;
    try {
      if (localEditable) {
        setStatus("ローカルの変更を保存中…");
        try {
          const usedPaths = new Set(privateData.projects.map((project) => project.image));
          const images = changed.includes(files.private) ? await Promise.all([...pendingImages]
            .filter(([path]) => usedPaths.has(path)).map(async ([path, file]) => ({ path, content: await readImage(file) }))) : [];
          const response = await fetch("/api/local-content", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ files: changed.map(({path, sha, draft}) => ({path, sha, data: draft})), images }),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || result.message || `HTTP ${response.status}`);
          if (!changed.every((file) => typeof result.files?.[file.path]?.sha === "string")) throw new Error("保存結果を確認できませんでした。");
          for (const file of changed) {
            file.sha = result.files[file.path].sha;
            file.saved = snapshot(file.draft);
          }
          if (changed.includes(files.private)) pendingImages.clear();
          setStatus("ローカルに保存しました。");
        } catch (error) {
          setStatus(`保存に失敗しました。未保存の変更を保持しています。${error.message}`, true);
        }
        return;
      }
      for (const file of changed) {
        setStatus(`${file.label} を保存中…`);
        try {
          if (file === files.private) await uploadPrivateImages();
          file.sha = await putGithubFile(
            file.path, file.sha, file.draft, `Update ${file.path} via admin UI`
          );
          file.saved = snapshot(file.draft);
          savedCount++;
        } catch (error) {
          failures.push(`${file.label}：${error.message}`);
        }
      }
      if (failures.length) {
        setStatus(
          `${savedCount} 件保存済み。保存に失敗した変更は編集画面に残っています。再度保存できます。 ${failures.join(" / ")}`,
          true
        );
      } else {
        setStatus("全ての変更を保存しました。数分後に公開サイトへ反映されます。");
      }
    } finally {
      setBusy(false);
    }
  };

  const downloadDraft = () => {
    if (!ready || busy) return;
    captureForms();
    const draft = Object.fromEntries(changedFiles().map((file) => [file.path, file.draft]));
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "site-draft.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (pendingImages.size) {
      setStatus("下書きをダウンロードしました。まだ保存していない画像は元のファイルを再選択できます。");
    }
  };

  const loadDraftFile = async (file) => {
    if (!file || !ready || busy) return;
    const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
    const records = (value) => Array.isArray(value) && value.every(isObject);
    const recordGroups = (value) => records(value) && value.every((group) => records(group.items));
    try {
      const draft = JSON.parse(await file.text());
      const entries = isObject(draft) ? Object.entries(draft) : [];
      const byPath = new Map(Object.values(files).map((entry) => [entry.path, entry]));
      if (!entries.length || entries.some(([path, value]) => {
        if (!byPath.has(path) || !isObject(value)) return true;
        if (path === files.private.path) return !isObject(value.intro) || !records(value.projects);
        if (path === files.papers.path) return !recordGroups(value.paper_sections);
        return !isObject(value.profile) || !records(value.education) || !recordGroups(value.experience) ||
          (value.links !== undefined && !records(value.links)) ||
          (value.profile.intro !== undefined && (!Array.isArray(value.profile.intro) || value.profile.intro.some((item) => typeof item !== "string" && !isObject(item))));
      })) throw new Error("この編集画面からダウンロードしたJSONを選択してください。");
      captureForms();
      const labels = entries.map(([path]) => byPath.get(path).label).join("、");
      if (!window.confirm(`${labels} の編集内容を読み込んだ下書きに入れ替えますか？`)) return;
      for (const [path, value] of entries) byPath.get(path).draft = value;
      data = files[editLang].draft;
      papersData = files.papers.draft;
      privateData = files.private.draft;
      renderSite();
      renderPapers();
      renderPrivate();
      renderCandidates();
      captureForms();
      updateStatus();
      setStatus(`下書き（${labels}）を読み込みました。確認してから保存してください。`);
    } catch (error) {
      setStatus(`下書きの読み込みに失敗しました。${error.message}`, true);
    }
  };

  const login = async () => {
    if (loginBtn.disabled || busy) return;
    previewMode = false;
    token = tokenInput.value.trim();
    if (!token) {
      showLogin("トークンを入力してください。");
      return;
    }
    loginBtn.disabled = true;
    previewBtn.disabled = true;
    loginError.hidden = true;
    try {
      await api("/user");
      localStorage.setItem(TOKEN_KEY, token);
      showEditor();
      try {
        await loadContent();
      } catch (loadError) {
        showLogin(`内容の読み込みに失敗しました：${loadError.message}。もう一度お試しください。`);
      }
    } catch (error) {
      token = "";
      localStorage.removeItem(TOKEN_KEY);
      showLogin(
        `ログインに失敗しました：${error.message}（Contents: Read and write 権限を確認してください）`
      );
    } finally {
      loginBtn.disabled = false;
      previewBtn.disabled = false;
    }
  };

  const hasChanges = () => ready && changedFiles().length > 0;

  const logout = () => {
    if (busy) return;
    if (hasChanges() && !window.confirm("未保存の変更を破棄してログアウトしますか？")) return;
    const localSession = previewMode;
    token = "";
    ready = false;
    previewMode = false;
    localEditable = false;
    privateSearch = "";
    privateCategoryFilter = "";
    activeTab = "candidates";
    data = null;
    candidateReport = null;
    publicCandidateReport = null;
    localActivityReport = null;
    selectedActivityReport = null;
    publicCandidateError = "";
    localActivityError = "";
    activityFileError = "";
    selectedCandidateKeys.clear();
    Object.assign(candidateFilters, { source: "", section: "", search: "" });
    candidateImportNotice = "";
    pendingImages.clear();
    Object.values(files).forEach((file) => {
      delete file.sha;
      delete file.saved;
      delete file.draft;
    });
    Object.values(panels).forEach((panel) => panel.replaceChildren());
    if (!localSession) localStorage.removeItem(TOKEN_KEY);
    tokenInput.value = "";
    showLogin();
  };

  document.querySelectorAll(".tabs .tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      if (!ready || busy) return;
      activeTab = tab.dataset.tab;
      if (activeTab === "private") {
        captureForms();
        renderPrivate();
      }
      showTab();
      window.scrollTo({ top: 0, behavior: "instant" });
      if (activeTab === "candidates") {
        captureForms();
        renderCandidates();
        if (!candidateReport) loadCandidates();
      }
    });
  });

  const emptyPaper = () => ({
    authors: "",
    authors_ja: "",
    title: "",
    title_ja: "",
    venue: "",
    venue_ja: "",
    venue_url: "",
    slide_url: "",
    slide_label: "",
    links: [],
    note: "",
    note_ja: "",
  });

  editorView.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn || !ready || busy) return;
    const { candidateAction, kind } = btn.dataset;
    if (candidateAction) {
      if (candidateAction === "refresh") {
        loadCandidates();
      } else if (candidateAction === "import-selected") {
        importSelectedCandidates();
      } else if (candidateAction === "deselect-all") {
        selectedCandidateKeys.clear();
        updateCandidateSelection();
      } else if (["select-visible", "deselect-visible"].includes(candidateAction)) {
        for (const entry of visibleCandidates().filter((entry) => !kind || entry.kind === kind)) {
          const key = candidateKey(entry.kind, entry.candidate);
          if (candidateAction === "select-visible") selectedCandidateKeys.add(key);
          else selectedCandidateKeys.delete(key);
        }
        updateCandidateSelection();
      } else if (candidateAction === "clear-activity-file") {
        selectedActivityReport = null;
        activityFileError = "";
        renderCandidates();
      } else if (candidateAction === "restore") {
        dismissedCandidates.clear();
        saveDismissedCandidates();
        renderCandidates();
      } else if (["papers", "projects"].includes(kind)) {
        const candidate = candidateReport?.[kind]?.[Number(btn.dataset.index)];
        if (!candidate) return;
        if (candidateAction === "import") {
          importCandidate(kind, candidate);
        } else if (candidateAction === "dismiss") {
          dismissedCandidates.add(candidateKey(kind, candidate));
          selectedCandidateKeys.delete(candidateKey(kind, candidate));
          saveDismissedCandidates();
          renderCandidates();
        }
      }
      return;
    }
    const { add, remove, index, g, i, s } = btn.dataset;
    if (!add && !remove) return;
    captureForms();
    if (add === "education") {
      data.education.unshift({ period: "", detail: "", advisors: [] });
      renderEducation();
    }
    if (remove === "education") {
      data.education.splice(Number(index), 1);
      renderEducation();
    }
    if (add === "experience-group") {
      data.experience.push({ title: "", items: [{ period: "", detail: "" }] });
      renderExperience();
    }
    if (remove === "experience-group") {
      data.experience.splice(Number(g), 1);
      renderExperience();
    }
    if (add === "experience-item") {
      data.experience[Number(g)].items.unshift({ period: "", detail: "" });
      renderExperience();
    }
    if (remove === "experience-item") {
      data.experience[Number(g)].items.splice(Number(i), 1);
      renderExperience();
    }
    if (add === "paper-section") {
      papersData.paper_sections.push({ title: "", items: [emptyPaper()] });
      renderPapers();
    }
    if (remove === "paper-section") {
      papersData.paper_sections.splice(Number(s), 1);
      renderPapers();
    }
    if (add === "paper-item") {
      papersData.paper_sections[Number(s)].items.unshift(emptyPaper());
      renderPapers();
    }
    if (remove === "paper-item") {
      papersData.paper_sections[Number(s)].items.splice(Number(i), 1);
      renderPapers();
    }
    if (add === "private-project") {
      const category = privateCategories.find(({key}) => key === privateCategoryFilter);
      const project = category ? { category_ja: category.ja, category: category.en } : {};
      privateData.projects.unshift(project);
      privateSearch = "";
      renderPrivate();
      const card = requirePanel("private").querySelector('details[data-index="0"]');
      card?.querySelector('input[data-name="title_ja"]')?.focus();
    }
    if (remove === "private-project") {
      privateData.projects.splice(Number(index), 1);
      renderPrivate();
    }
    captureForms();
    updateStatus();
  });

  editorView.addEventListener("input", (event) => {
    if (!ready || busy) return;
    if (event.target.matches('[data-candidate-filter="search"]')) {
      candidateFilters.search = event.target.value;
      renderCandidateResults();
      return;
    }
    if (event.target.matches("[data-private-search]")) {
      privateSearch = event.target.value;
      filterPrivateItems();
      return;
    }
    if (!event.target.matches("[data-name]")) return;
    const card = event.target.closest("details.item-card");
    if (card && ["title", "title_ja"].includes(event.target.dataset.name)) {
      (card.querySelector(".private-item-title") || card.querySelector("summary")).textContent =
        card.querySelector('[data-name="title_ja"]').value ||
        card.querySelector('[data-name="title"]').value || "新しい項目";
    }
    if (card?.querySelector(".private-item-meta")) {
      const fields = readFields(card);
      card.querySelector(".private-item-meta").textContent = [fields.category_ja || fields.category, validDate(fields.date)].filter(Boolean).join(" · ");
      const category = privatePortfolioCategory(fields)?.key;
      card.querySelectorAll("[data-private-listing-field]").forEach((field) => {
        field.hidden = field.dataset.privateListingField !== category;
      });
      const badge = card.querySelector("[data-listing]");
      const listing = projectListing(fields, category);
      badge.dataset.listing = listing;
      badge.textContent = privateListingLabels[listing] || "";
      badge.hidden = !listing;
      updatePrivateCounts();
    }
    captureForms();
    updateStatus();
  });

  const imageExtensions = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
  };

  editorView.addEventListener("change", (event) => {
    const input = event.target;
    if (!ready || busy) return;
    if (input.matches("[data-private-category]")) {
      privateCategoryFilter = input.value;
      filterPrivateItems();
      return;
    }
    if (input.matches('[data-candidate-filter="source"], [data-candidate-filter="section"]')) {
      candidateFilters[input.dataset.candidateFilter] = input.value;
      renderCandidateResults();
      return;
    }
    if (input.matches("[data-candidate-select]")) {
      const { kind, index } = input.dataset;
      const candidate = candidateReport?.[kind]?.[Number(index)];
      if (!candidate) return;
      const key = candidateKey(kind, candidate);
      if (input.checked) selectedCandidateKeys.add(key);
      else selectedCandidateKeys.delete(key);
      updateCandidateSelection();
      return;
    }
    if (input.matches("[data-activity-candidates]")) {
      const file = input.files[0];
      input.value = "";
      loadActivityCandidateFile(file);
      return;
    }
    if (!input.matches("[data-project-image]")) return;
    const file = input.files[0];
    if (!file) return;
    const extension = imageExtensions[file.type];
    if (!extension || file.size > 5 * 1024 * 1024) {
      setStatus("対応している画像形式で、5 MB以内のファイルを選んでください。", true);
      input.value = "";
      return;
    }
    const path = `assets/uploads/private-${crypto.randomUUID()}.${extension}`;
    pendingImages.set(path, file);
    const card = input.closest(".item-card");
    card.querySelector('[data-name="image"]').value = path;
    card.querySelector(".image-selection").textContent = file.name;
    input.value = "";
    captureForms();
    updateStatus();
  });

  loginBtn.addEventListener("click", login);
  previewBtn.addEventListener("click", () => {
    if (!isLocalhost || busy || loginBtn.disabled) return;
    previewMode = true;
    showEditor();
    loadContent().catch((error) => {
      previewMode = false;
      showLogin(`ローカルプレビューに失敗しました：${error.message}`);
    });
  });
  logoutBtn.addEventListener("click", logout);
  saveBtn.addEventListener("click", saveContent);
  draftBtn.addEventListener("click", downloadDraft);
  draftImport.addEventListener("change", () => {
    const file = draftImport.files[0];
    draftImport.value = "";
    loadDraftFile(file);
  });
  tokenInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") login();
  });

  const switchEditLang = (nextLang) => {
    if (!ready || busy || nextLang === editLang) return;
    captureForms();
    editLang = nextLang;
    langJaBtn.classList.toggle("is-active", editLang === "ja");
    langEnBtn.classList.toggle("is-active", editLang === "en");
    data = files[editLang].draft;
    renderSite();
    updateStatus();
  };

  langJaBtn.addEventListener("click", () => switchEditLang("ja"));
  langEnBtn.addEventListener("click", () => switchEditLang("en"));

  window.addEventListener("beforeunload", (event) => {
    if (hasChanges() || (ready && busy)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  if (token) {
    showEditor();
    loadContent().catch((error) => {
      tokenInput.value = token;
      if (error.status === 401) {
        token = "";
        tokenInput.value = "";
        localStorage.removeItem(TOKEN_KEY);
      }
      showLogin(`内容の読み込みに失敗しました：${error.message}。もう一度お試しください。`);
    });
  } else {
    showLogin();
  }
})();
