# crawler

A React and TypeScript app built with Vite and organised by feature.

## Scripts

- `npm run dev`: start the frontend and the crawler server together
- `npm run dev:client`: start only the Vite dev server
- `npm run dev:server`: start only the crawler server (port 3000, restarts on change)
- `npm run start:server`: start the crawler server without watching
- `npm run build`: type-check and build for production
- `npm run lint`: check the code with ESLint
- `npm run format`: format every file with Prettier

## Using the app

Run `npm run dev` and open the address Vite prints. Start a crawl from the form on the home page: give it start URLs and, optionally, fields to extract with CSS selectors. The crawl's page updates live while it runs. It shows the pages found at each link depth and a searchable results table, and you can stop the crawl or export its results as CSV or JSON.

## Where things go

- `src/app/`: the `App` component and the routes (`routes.tsx`)
- `src/components/`: components shared by several features
- `src/hooks/`: hooks shared by several features
- `src/features/`: one folder per feature, with its own components, hooks and services (`crawls` is the only one so far)
- `src/styles/`: global styles
- `server/`: the crawler API server (Fastify), run directly by Node with no build step

In development Vite forwards every `/api` request to the server, so the frontend calls relative URLs such as `/api/crawls`. Settings go in `.env.local`; see `.env.example`.

## API

| Method | Path                      | Purpose                                        |
| ------ | ------------------------- | ---------------------------------------------- |
| GET    | `/api/health`             | Liveness check                                 |
| POST   | `/api/crawls`             | Start a crawl (body below); it runs at once    |
| GET    | `/api/crawls`             | List crawls, newest first                      |
| GET    | `/api/crawls/:id`         | One crawl's status and page count              |
| POST   | `/api/crawls/:id/cancel`  | Stop a running crawl                           |
| GET    | `/api/crawls/:id/results` | Page results, paged with `?offset=0&limit=100` |

Start a crawl with:

```json
{
  "startUrls": ["https://example.com/"],
  "maxDepth": 2,
  "maxPages": 100,
  "sameDomain": true,
  "concurrency": 4,
  "delayMs": 1000,
  "fields": [
    { "name": "title", "selector": "title" },
    { "name": "price", "selector": ".price" },
    {
      "name": "images",
      "selector": "img",
      "attribute": "src",
      "multiple": true
    }
  ]
}
```

Only `startUrls` is required; the other values shown are the defaults, except `fields`, which defaults to the page title. Unknown keys are rejected.

## How the crawler behaves

- Crawls breadth-first from the start URLs, up to `maxDepth` links away and `maxPages` results in total. Every URL is normalised (no fragment, default port or empty query) and fetched once.
- With `sameDomain`, only links to the start URLs' sites are followed (`www.` is ignored).
- Reads each site's `robots.txt` first and never fetches disallowed URLs. If `robots.txt` answers 5xx or can't be reached, the site is treated as fully disallowed (RFC 9309). A `Crawl-delay` above `delayMs` is honoured, up to 60 seconds.
- Links marked `rel="nofollow"`, and every link on a page with `<meta name="robots" content="nofollow">`, are not followed.
- Requests to one host start at least `delayMs` apart; at most `concurrency` run at once.
- Each request times out after 15 seconds and is retried twice, with backoff, on timeouts, network errors, 408, 429 and 5xx. `Retry-After` is honoured up to 30 seconds.
- Only HTML is parsed; other content types are recorded without fields. Bodies over 5 MB are cut off.
- Crawls and results are stored in SQLite at `data/crawler.db` (Node's built-in `node:sqlite`). A crawl that was running when the server stopped is marked `failed`, because crawls don't resume.
