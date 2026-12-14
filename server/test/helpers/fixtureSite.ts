import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

export interface Hit {
  path: string;
  at: number;
  userAgent: string | undefined;
}

export interface FixtureSite {
  /** e.g. http://127.0.0.1:54321 (no trailing slash) */
  base: string;
  port: number;
  hits: Hit[];
  /** How robots.txt answers: normal rules, or a 503. */
  robots: "normal" | "unavailable";
  close: () => Promise<void>;
}

const page = (title: string, body: string) =>
  `<html><head><title>${title}</title></head><body>${body}</body></html>`;

/**
 * A small local website with the cases the crawler must handle: robots.txt
 * rules, redirects, a flaky page, a slow page, 404, non-HTML, nofollow, and an
 * endless chain of pages (/many/1, /many/2, …) for limit and pacing tests.
 */
export async function startFixtureSite(): Promise<FixtureSite> {
  let flakyCalls = 0;
  const site = { hits: [] as Hit[], robots: "normal" } as FixtureSite;

  const server = createServer(async (req, res) => {
    const path = req.url ?? "/";
    site.hits.push({
      path,
      at: Date.now(),
      userAgent: req.headers["user-agent"],
    });
    const html = (status: number, body: string, r: ServerResponse = res) => {
      r.writeHead(status, { "content-type": "text/html; charset=utf-8" });
      r.end(body);
    };

    switch (path) {
      case "/robots.txt":
        if (site.robots === "unavailable") return html(503, "down");
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end(
          "User-agent: *\nDisallow: /private\nAllow: /private/ok\n",
        );
      case "/":
        return html(
          200,
          page(
            "Home",
            `<h1 class="t">Home</h1>
             <a href="/a">a</a> <a href="/a#frag">a again</a> <a href="/b">b</a>
             <a href="/private/secret">secret</a> <a href="/private/ok">ok</a>
             <a href="/redirect">to b</a> <a href="https://other.invalid/">off-site</a>
             <a href="/skipme" rel="nofollow">nofollow</a> <a href="mailto:x@y.z">mail</a>
             <a href="/flaky">flaky</a> <a href="/missing">404</a> <a href="/file.pdf">pdf</a>
             <a href="/slow">slow</a> <a href="/meta-nofollow">meta nofollow</a>`,
          ),
        );
      case "/a":
        return html(
          200,
          page("Page A", `<h1 class="t">A</h1><a href="/c">c</a>`),
        );
      case "/b":
        return html(200, page("Page B", `<h1 class="t">B</h1>`));
      case "/c":
        return html(
          200,
          page("Page C", `<h1 class="t">C</h1><a href="/d">d</a>`),
        );
      case "/private/ok":
        return html(200, page("Private OK", "ok"));
      case "/redirect":
        res.writeHead(301, { location: "/b" });
        return res.end();
      case "/flaky":
        flakyCalls++;
        return flakyCalls === 1
          ? html(503, "try later")
          : html(200, page("Flaky", "recovered"));
      case "/file.pdf":
        res.writeHead(200, { "content-type": "application/pdf" });
        return res.end("%PDF-1.4");
      case "/slow":
        await sleep(2500);
        return html(200, page("Slow", "late"));
      case "/meta-nofollow":
        return html(
          200,
          `<html><head><meta name="robots" content="nofollow"><title>MNF</title></head><body><a href="/hidden">h</a></body></html>`,
        );
      default: {
        const many = /^\/many\/(\d+)$/.exec(path);
        if (many) {
          const n = Number(many[1]);
          return html(
            200,
            page(
              `Many ${n}`,
              `<a href="/many/${n + 1}">next</a><a href="/many/${n + 2}">skip</a>`,
            ),
          );
        }
        return html(404, page("Not found", "not found"));
      }
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  site.port = port;
  site.base = `http://127.0.0.1:${port}`;
  site.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return site;
}
