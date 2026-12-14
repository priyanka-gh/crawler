import type { CrawlerConfig } from "../config.ts";
import { describeError } from "./errors.ts";
import { fetchPage } from "./fetchPage.ts";

interface Rule {
  allow: boolean;
  /** Path pattern with `*` wildcards, percent-encoded, plus a trailing `*` unless it ended in `$`. */
  pattern: string;
  /** Length of the rule as written, used to pick the most specific match. */
  specificity: number;
}

interface Group {
  agents: string[];
  rules: Rule[];
  crawlDelaySeconds: number | null;
}

const MAX_ROBOTS_BYTES = 500 * 1024;
const MAX_CRAWL_DELAY_SECONDS = 60;

export class RobotsRules {
  private readonly rules: Rule[];
  readonly crawlDelayMs: number;
  /** Set when robots.txt couldn't be read and everything is disallowed as a result. */
  readonly unavailableReason: string | null;

  constructor(
    rules: Rule[],
    crawlDelaySeconds: number | null,
    unavailableReason: string | null = null,
  ) {
    this.rules = rules;
    this.crawlDelayMs =
      Math.min(crawlDelaySeconds ?? 0, MAX_CRAWL_DELAY_SECONDS) * 1000;
    this.unavailableReason = unavailableReason;
  }

  static allowAll(): RobotsRules {
    return new RobotsRules([], null);
  }

  static disallowAll(reason: string): RobotsRules {
    return new RobotsRules(
      [{ allow: false, pattern: "/*", specificity: 1 }],
      null,
      reason,
    );
  }

  /** The longest matching rule wins; on a tie, Allow wins (RFC 9309). */
  isAllowed(url: URL): boolean {
    const path = url.pathname + url.search;
    if (path === "/robots.txt") return true;
    let best: Rule | null = null;
    for (const rule of this.rules) {
      if (!wildcardMatch(rule.pattern, path)) continue;
      if (
        !best ||
        rule.specificity > best.specificity ||
        (rule.specificity === best.specificity && rule.allow)
      ) {
        best = rule;
      }
    }
    return best?.allow ?? true;
  }
}

/**
 * Parses robots.txt and keeps the rules for `agentToken` (case-insensitive),
 * or for `*` when no group names it. Groups naming the same agent are merged.
 */
export function parseRobots(text: string, agentToken: string): RobotsRules {
  const groups: Group[] = [];
  let current: Group | null = null;
  let previousWasAgent = false;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      if (!current || !previousWasAgent) {
        current = { agents: [], rules: [], crawlDelaySeconds: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      previousWasAgent = true;
      continue;
    }
    previousWasAgent = false;
    if (!current) continue;

    if ((key === "allow" || key === "disallow") && value) {
      current.rules.push(makeRule(key === "allow", value));
    } else if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) {
        current.crawlDelaySeconds = seconds;
      }
    }
  }

  const token = agentToken.toLowerCase();
  let matched = groups.filter((group) => group.agents.includes(token));
  if (matched.length === 0) {
    matched = groups.filter((group) => group.agents.includes("*"));
  }
  const delays = matched
    .map((group) => group.crawlDelaySeconds)
    .filter((delay) => delay !== null);

  return new RobotsRules(
    matched.flatMap((group) => group.rules),
    delays.length > 0 ? Math.max(...delays) : null,
  );
}

function makeRule(allow: boolean, raw: string): Rule {
  const anchored = raw.endsWith("$");
  const body = (anchored ? raw.slice(0, -1) : raw)
    // Match the percent-encoded form that URL.pathname uses.
    .replace(/[^\x21-\x7e]/gu, encodeChar)
    .replace(/\*+/g, "*");
  return {
    allow,
    pattern: anchored ? body : `${body}*`,
    specificity: raw.length,
  };
}

function encodeChar(char: string): string {
  try {
    return encodeURIComponent(char);
  } catch {
    return char; // a lone surrogate can't be encoded
  }
}

/** `*` matches any run of characters; everything else is literal. O(n·m), no regex backtracking. */
function wildcardMatch(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let resume = 0;
  while (t < text.length) {
    if (p < pattern.length && pattern[p] !== "*" && pattern[p] === text[t]) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      resume = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++resume;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

/** Fetches each origin's robots.txt once per crawl. */
export class RobotsCache {
  private readonly cache = new Map<string, Promise<RobotsRules>>();
  private readonly config: CrawlerConfig;
  private readonly agentToken: string;

  constructor(config: CrawlerConfig) {
    this.config = config;
    this.agentToken = config.userAgent.split("/")[0].trim();
  }

  get(url: URL, signal: AbortSignal): Promise<RobotsRules> {
    let rules = this.cache.get(url.origin);
    if (!rules) {
      rules = this.load(url.origin, signal);
      this.cache.set(url.origin, rules);
    }
    return rules;
  }

  private async load(
    origin: string,
    signal: AbortSignal,
  ): Promise<RobotsRules> {
    try {
      const response = await fetchPage(`${origin}/robots.txt`, {
        ...this.config,
        maxBodyBytes: MAX_ROBOTS_BYTES,
        accept: "text/plain,*/*;q=0.5",
        readAnyBody: true,
        signal,
      });
      if (response.status >= 200 && response.status < 300) {
        return parseRobots(response.body ?? "", this.agentToken);
      }
      // RFC 9309: a 4xx means no restrictions; a 5xx means assume everything is disallowed.
      if (response.status < 500) return RobotsRules.allowAll();
      return RobotsRules.disallowAll(
        `robots.txt unavailable (HTTP ${response.status})`,
      );
    } catch (error) {
      if (signal.aborted) throw error;
      return RobotsRules.disallowAll(
        `robots.txt unreachable (${describeError(error)})`,
      );
    }
  }
}
