import { useCallback, useEffect, useState } from "react";

export const GITHUB_USER = "BhargavBJ";

// Left out of the list: the profile README and this website itself.
// To hide any other repository, give it the topic "portfolio-hide" on GitHub.
const LEFT_OUT = ["bhargavbj", "bhargav-w"];
const HIDE_TOPIC = "portfolio-hide";

const CACHE_KEY = "repos";
const FRESH_FOR = 10 * 60 * 1000; // GitHub allows 60 anonymous requests an hour per visitor

export interface Repo {
  id: number;
  title: string;
  description: string;
  url: string;
  live: string | null;
  language: string;
  stars: number;
  updated: string;
}

interface GitHubRepo {
  id: number;
  name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  stargazers_count: number;
  topics?: string[];
  fork: boolean;
  archived: boolean;
  pushed_at: string;
}

function toRepo(repo: GitHubRepo): Repo {
  return {
    id: repo.id,
    title: repo.name.replace(/[-_]+/g, " "),
    description: (repo.description ?? "").replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, ""),
    url: repo.html_url,
    live: /^https?:\/\//.test(repo.homepage ?? "") ? repo.homepage : null,
    language: repo.language === "Jupyter Notebook" ? "Jupyter" : repo.language ?? "Other",
    stars: repo.stargazers_count,
    updated: new Date(repo.pushed_at).toLocaleDateString("en", { month: "short", year: "numeric" }),
  };
}

function readCache(): { at: number; repos: Repo[] } | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
  } catch {
    return null;
  }
}

async function fetchRepos(): Promise<Repo[]> {
  const found: GitHubRepo[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/users/${GITHUB_USER}/repos?sort=pushed&per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const batch: GitHubRepo[] = await response.json();
    found.push(...batch);
    if (batch.length < 100) break;
  }
  return found
    .filter((repo) => !repo.fork && !repo.archived && !LEFT_OUT.includes(repo.name.toLowerCase()) && !repo.topics?.includes(HIDE_TOPIC))
    .map(toRepo);
}

/** Every public repository, newest work first, straight from GitHub. */
export function useRepos() {
  const [repos, setRepos] = useState<Repo[] | null>(() => readCache()?.repos ?? null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const fresh = await fetchRepos();
      setRepos(fresh);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), repos: fresh })); } catch { /* storage is off */ }
    } catch (error) {
      console.error("Could not load repositories:", error);
      setFailed(true); // an older copy, if there is one, stays on screen
    }
  }, []);

  useEffect(() => {
    if (Date.now() - (readCache()?.at ?? 0) > FRESH_FOR) load();
  }, [load]);

  return { repos, failed, retry: load };
}
