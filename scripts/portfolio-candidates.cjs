const OWNER = "yutarofuse37";
const PAGE_SIZE = 100;
const EXCLUDED_NAMES = new Set(["sites", OWNER]);

const repositoryLink = (url) => {
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.hostname !== "github.com") {
      return "";
    }
    const [owner, name] = parsed.pathname.split("/").filter(Boolean);
    if (!owner || !name) return "";
    return `${owner}/${name.replace(/\.git$/i, "")}`.toLowerCase();
  } catch {
    return "";
  }
};

const isPublicProject = (repo) => {
  if (!repo || typeof repo.name !== "string" || !/^[\w.-]+$/.test(repo.name)) return false;
  return (
    typeof repo.owner?.login === "string" &&
    repo.owner.login.toLowerCase() === OWNER &&
    typeof repo.full_name === "string" &&
    repo.full_name.toLowerCase() === `${OWNER}/${repo.name.toLowerCase()}` &&
    repo.private === false &&
    repo.visibility === "public" &&
    repo.fork === false &&
    repo.archived === false &&
    repo.disabled !== true &&
    Number.isSafeInteger(repo.id) &&
    repo.id > 0 &&
    !EXCLUDED_NAMES.has(repo.name.toLowerCase())
  );
};

async function collectPortfolioCandidates(currentPrivate, fetchJson, warn = console.warn) {
  const projects = currentPrivate?.projects || [];
  const existingIds = new Set(projects.map((project) => project.source_id).filter(Boolean));
  const existingLinks = new Set(projects.map((project) => repositoryLink(project.url)).filter(Boolean));
  const candidates = new Map();
  const fullPages = new Set();

  for (let page = 1; ; page += 1) {
    const endpoint = `https://api.github.com/users/${OWNER}/repos` +
      `?type=owner&per_page=${PAGE_SIZE}&page=${page}&sort=full_name&direction=asc`;
    let repositories;
    try {
      repositories = await fetchJson(endpoint);
      if (!Array.isArray(repositories) || repositories.length > PAGE_SIZE) {
        throw new Error("Unexpected GitHub repository response");
      }
      if (repositories.length === PAGE_SIZE) {
        const key = JSON.stringify(repositories.map((repo) => repo?.id));
        if (fullPages.has(key)) throw new Error("GitHub returned the same full page twice");
        fullPages.add(key);
      }
    } catch (error) {
      warn(`GitHub page ${page}: ${error.message || error}`);
      throw error;
    }

    for (const repo of repositories.filter(isPublicProject)) {
      const id = `github:${repo.id}`;
      const sourceUrl = `https://github.com/${OWNER}/${repo.name}`;
      if (existingIds.has(id) || existingLinks.has(repositoryLink(sourceUrl))) continue;

      candidates.set(id, {
        priority: Array.isArray(repo.topics) && repo.topics.includes("portfolio") ? 1 : 0,
        updatedAt: Date.parse(repo.pushed_at || repo.updated_at) || 0,
        entry: {
          id,
          source: "GitHub",
          source_url: sourceUrl,
          published_at: typeof repo.created_at === "string" ? repo.created_at.slice(0, 10) : "",
          item: {
            source_id: id,
            date: typeof repo.created_at === "string" ? repo.created_at.slice(0, 10) : "",
            title_ja: "",
            title: repo.name,
            category_ja: "GitHub",
            category: "GitHub",
            description_ja: "",
            description: typeof repo.description === "string" ? repo.description.trim() : "",
            url: sourceUrl,
            image: "",
            image_alt_ja: "",
            image_alt: "",
          },
        },
      });
    }

    if (repositories.length < PAGE_SIZE) break;
  }

  return [...candidates.values()]
    .sort((a, b) =>
      b.priority - a.priority ||
      b.updatedAt - a.updatedAt ||
      a.entry.item.title.localeCompare(b.entry.item.title, "en") ||
      a.entry.id.localeCompare(b.entry.id, "en")
    )
    .map((candidate) => candidate.entry);
}

module.exports = { collectPortfolioCandidates };
