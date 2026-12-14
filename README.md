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

## Where things go

- `src/app/`: the `App` component and the routes (`routes.tsx`)
- `src/components/`: components shared by several features
- `src/hooks/`: hooks shared by several features
- `src/features/`: one folder per feature, with its own components, hooks and services
- `src/styles/`: global styles
- `server/`: the crawler API server (Fastify), run directly by Node with no build step

In development Vite forwards every `/api` request to the server, so the frontend calls relative URLs such as `/api/crawls`. Settings go in `.env.local`; see `.env.example`.

## API

| Method | Path                      | Purpose                                              |
| ------ | ------------------------- | ---------------------------------------------------- |
| GET    | `/api/health`             | Liveness check                                       |
| POST   | `/api/crawls`             | Start a crawl: `{ startUrls, maxDepth?, maxPages? }` |
| GET    | `/api/crawls`             | List crawls, newest first                            |
| GET    | `/api/crawls/:id`         | One crawl's status                                   |
| GET    | `/api/crawls/:id/results` | Pages crawled so far                                 |

Crawls are kept in memory and stay `queued` until the crawl engine (phase 2) exists.

Code outside a feature should import it only through the feature's `index.ts`. Styling uses Tailwind CSS utility classes. Import across folders with `@/`, for example `@/features/home`.

`react-architect.json` records these conventions for the React Architect VS Code extension.
