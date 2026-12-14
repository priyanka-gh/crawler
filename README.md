# crawler

A React and TypeScript app built with Vite and organised by feature.

## Scripts

- `npm run dev`: start the development server
- `npm run build`: type-check and build for production
- `npm run lint`: check the code with ESLint
- `npm run format`: format every file with Prettier

## Where things go

- `src/app/`: the `App` component and the routes (`routes.tsx`)
- `src/components/`: components shared by several features
- `src/hooks/`: hooks shared by several features
- `src/features/`: one folder per feature, with its own components, hooks and services
- `src/styles/`: global styles

Code outside a feature should import it only through the feature's `index.ts`. Styling uses Tailwind CSS utility classes. Import across folders with `@/`, for example `@/features/home`.

`react-architect.json` records these conventions for the React Architect VS Code extension.
