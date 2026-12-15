# crawler

A web crawler with a browser UI. People sign in with an access token, start crawls that pull fields out of pages with CSS selectors, watch them run, and export the results. A Fastify server does the crawling; the frontend is React and TypeScript, built with Vite and organised by feature.

## Scripts

- `npm run dev`: start the frontend and the crawler server together
- `npm run dev:client`: start only the Vite dev server
- `npm run dev:server`: start only the crawler server (port 3000, restarts on change)
- `npm run start:server`: start the crawler server without watching, reading `.env.local`
- `npm start`: start the server for production (serves the built app from `dist/`)
- `npm run users -- <command>`: manage who can sign in (see below)
- `npm run build`: type-check and build for production
- `npm test`: run the tests once (`npm run test:watch` to keep running)
- `npm run lint`: check the code with ESLint
- `npm run format`: format every file with Prettier

## Running it locally

1. Copy `.env.example` to `.env.local` and uncomment `CRAWLER_ALLOW_PRIVATE_NETWORKS=true` if you want to crawl sites on your own machine or network.
2. Create yourself a token: `npm run users -- add yourname`. It is printed once.
3. Run `npm run dev`, open the address Vite prints, and paste the token to sign in.

## Using the app

Start a crawl from the form on the home page: give it start URLs and, optionally, fields to extract with CSS selectors. The crawl's page updates live while it runs. It shows the pages found at each link depth and a searchable results table, and you can stop the crawl or export its results as CSV or JSON.

## Where things go

- `src/app/`: the `App` component, the routes (`routes.tsx`) and the signed-in frame (`Shell.tsx`)
- `src/components/`: components shared by several features
- `src/hooks/`: hooks shared by several features
- `src/features/`: one folder per feature, with its own components, hooks and services (`auth` and `crawls`)
- `src/lib/`: the API client every feature uses (adds the access token)
- `src/styles/`: global styles
- `server/src/`: the crawler API server (Fastify), run directly by Node with no build step
- `server/test/`: server tests (Vitest); frontend tests sit next to the code they test

In development Vite forwards every `/api` request to the server, so the frontend calls relative URLs such as `/api/crawls`. Settings go in `.env.local`; see `.env.example`.

## Access tokens

Everyone signs in with a personal access token. Only a hash of each token is stored, so a lost token can't be recovered: rotate it instead.

| Command                          | What it does                                      |
| -------------------------------- | ------------------------------------------------- |
| `npm run users -- add <name>`    | Create a user and print their token               |
| `npm run users -- rotate <name>` | Replace a user's token; the old one stops working |
| `npm run users -- revoke <name>` | Stop a user's token from working                  |
| `npm run users -- list`          | List users                                        |

Each person sees only their own crawls. Someone else's crawl answers 404, as if it didn't exist. Crawls made before sign-in existed have no owner and are hidden.

## Deploying

The server serves the built app and the API from one origin, so no CORS setup is needed.

```sh
npm ci
npm run build
npm run users -- add alex          # once per person
HOST=0.0.0.0 PORT=3000 npm start
```

- Needs Node 22.19 or newer. The server runs its TypeScript directly, so there is no server build step.
- Put it behind a reverse proxy that terminates HTTPS, and set `TRUST_PROXY=true` so logs show real client IPs. Tokens travel in a header, so plain HTTP would expose them.
- Keep `data/` (the SQLite database) on persistent storage and back it up, or set `DATABASE_URL` to a hosted libSQL database such as Turso.
- Or set `CRAWLER_USERS` (see below) to manage who can sign in through a setting; it replaces the database's users on every start.
- Leave `CRAWLER_ALLOW_PRIVATE_NETWORKS` unset. Then crawls can't reach loopback, private networks or cloud metadata addresses. The check runs after DNS lookup and on every redirect, so a public name that points inside your network is refused too.
- Every response carries a strict Content-Security-Policy and other security headers.

### Guest access

Set `GUEST_ACCESS=true` to let anyone use the crawler without being given a token. Their browser gets a guest key on the first visit, and their crawls are private to that key. Guest keys are signed with `SECRET`, not stored, so set `SECRET` to a long random value to keep them valid across restarts. One address can get `LIMIT_GUEST_KEYS_PER_IP_PER_HOUR` keys an hour (5 by default); the other limits apply to guests as to everyone.

People with a token can still sign in from the "Sign in with a token" link.

### On Render's free plan

`render.yaml` sets this up as a free Render web service with guest access on. The free plan has no disk that survives a restart, so keep the data in a hosted database: create a free [Turso](https://turso.tech) database and set `DATABASE_URL` (its `libsql://` address) and `DATABASE_AUTH_TOKEN` in Render. Tables are created on the first start.

Without a hosted database it still runs, but crawls are wiped whenever it restarts or sleeps (after 15 minutes without visitors). A crawl running when it sleeps or restarts is marked failed.

Tokens you hand out can live in the `CRAWLER_USERS` setting: make an entry with `npm run users -- key <name>`, which prints the token to hand over and a `name:hash` line for the setting. Separate people with commas. Remove someone's entry to sign them out.

To deploy: push the repo to GitHub, then in Render choose New → Blueprint and pick the repo.

### Share links

On a crawl's page, Share makes a read-only link (`/s/<id>`) that anyone can open without signing in. They see the crawl, its results, search and export, but can't stop or change it. Stop sharing turns the link off; sharing again makes a new link.

### Limits

| Setting                            | Default | What it limits                       |
| ---------------------------------- | ------- | ------------------------------------ |
| `LIMIT_ACTIVE_CRAWLS_PER_USER`     | 2       | Crawls one person runs at once       |
| `LIMIT_CRAWLS_PER_USER_PER_DAY`    | 50      | Crawls one person starts in 24 hours |
| `LIMIT_ACTIVE_CRAWLS_TOTAL`        | 10      | Crawls running at once for everyone  |
| `LIMIT_MAX_PAGES_PER_CRAWL`        | 1000    | The page limit a crawl may ask for   |
| `LIMIT_GUEST_KEYS_PER_IP_PER_HOUR` | 5       | Guest keys one address gets an hour  |

Hitting a per-person limit answers 429; the server-wide limit answers 503. Both explain what to do in the message.

## API

Every endpoint except `/api/health`, `/api/guest` and `/api/shared/…` needs `Authorization: Bearer <token>` (a token or a guest key).

| Method | Path                           | Purpose                                        |
| ------ | ------------------------------ | ---------------------------------------------- |
| GET    | `/api/health`                  | Liveness check                                 |
| GET    | `/api/me`                      | Who the token belongs to                       |
| POST   | `/api/guest`                   | A new guest key, when guest access is on       |
| POST   | `/api/crawls/:id/share`        | Turn on a crawl's read-only link               |
| DELETE | `/api/crawls/:id/share`        | Turn the link off                              |
| GET    | `/api/shared/:shareId`         | A shared crawl (no sign-in)                    |
| GET    | `/api/shared/:shareId/results` | A shared crawl's results (no sign-in)          |
| POST   | `/api/crawls`                  | Start a crawl (body below); it runs at once    |
| GET    | `/api/crawls`                  | List your crawls, newest first                 |
| GET    | `/api/crawls/:id`              | One crawl's status and page count              |
| POST   | `/api/crawls/:id/cancel`       | Stop a running crawl                           |
| GET    | `/api/crawls/:id/results`      | Page results, paged with `?offset=0&limit=100` |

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

Only `startUrls` is required; the other values shown are the defaults, except `fields`, which defaults to the page title. `maxPages` can't exceed the server's `LIMIT_MAX_PAGES_PER_CRAWL`. Unknown keys are rejected.

## How the crawler behaves

- Crawls breadth-first from the start URLs, up to `maxDepth` links away and `maxPages` results in total. Every URL is normalised (no fragment, default port or empty query) and fetched once.
- With `sameDomain`, only links to the start URLs' sites are followed (`www.` is ignored).
- Reads each site's `robots.txt` first and never fetches disallowed URLs. If `robots.txt` answers 5xx or can't be reached, the site is treated as fully disallowed (RFC 9309). A `Crawl-delay` above `delayMs` is honoured, up to 60 seconds.
- Links marked `rel="nofollow"`, and every link on a page with `<meta name="robots" content="nofollow">`, are not followed.
- Requests to one host start at least `delayMs` apart; at most `concurrency` run at once.
- Each request times out after 15 seconds and is retried twice, with backoff, on timeouts, network errors, 408, 429 and 5xx. `Retry-After` is honoured up to 30 seconds.
- Only HTML is parsed; other content types are recorded without fields. Bodies over 5 MB are cut off.
- Crawls and results are stored in SQLite at `data/crawler.db`, or in the hosted libSQL database at `DATABASE_URL` (both through `@libsql/client`). A crawl that was running when the server stopped is marked `failed`, because crawls don't resume.
