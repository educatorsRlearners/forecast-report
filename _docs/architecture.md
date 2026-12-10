# Architecture and layout

How the pieces fit and where files live.

## How it works

```mermaid
flowchart LR
  UI["Browser<br/>React app, frontend/dist"] -->|"api/client.ts<br/>Authorization: Bearer"| API["FastAPI<br/>backend/"]
  API -->|"serves /, /assets, /app/*"| UI
  OA["openapi.yaml"] -.->|"npm run gen:api"| TYPES["frontend/src/api/schema.d.ts"]
  TYPES -.-> UI
  API --> S["Raw score, forecast,<br/>support levels, cache, and roles"]
  S --> DS["DataSource<br/>read-only scores"]
  S --> AS["AppStore<br/>settings, commitments, notes, referrals"]
  DS --> M["Toy scores<br/>seeded demo classes"]
  DS -.-> G["Google Sheets adapter<br/>planned"]
  AS --> SQ["SQLAlchemy store<br/>SQLite by default, DATABASE_URL-configured"]
  SQ -.-> PG["Postgres, etc.<br/>same store, different URL"]
```

- The contract is [`openapi.yaml`](../openapi.yaml). The frontend generates its types from it (`npm run gen:api` writes `frontend/src/api/schema.d.ts`), and `make check` fails when the committed file is stale. A contract test checks the running app against `openapi.yaml`.
- The frontend is a React, TypeScript, and Vite app in `frontend/`. It holds no scoring or support logic and renders what the API returns. FastAPI serves the built files (`frontend/dist`) from the same origin: `/` and every client route under `/app/` return `index.html`, so deep links survive a reload, and a missing file under `/assets/` is a 404. Client routes all live under `/app/`, so none equals an API path. The Docker image builds the app in a Node 22 stage and copies only `frontend/dist` into the runtime stage.
- Sign-in is an access code. The browser calls `GET /me` with the code as a Bearer token to learn the role, display name, and classes, so it never parses the token. The code lives in memory and `sessionStorage`, never `localStorage`. The role routes (`/app/student`, `/app/instructor`, `/app/advisor`) are a courtesy guard; the server enforces every role.
- Scores come through a read-only `DataSource`. Today that is two seeded toy classes of 24 students, 16 weeks, and 5 criteria each, including a tie, a missing entry, a perfect week, a zero week, and a late joiner. Entries run through all 16 weeks, so week 16 is the landing week.
- The read-write `AppStore` holds everything the service owns: class settings, baselines, weekly updates, the change log, notes, resources, referrals, the show-focus switch, and My focus acknowledgements. SQLAlchemy backs it against the database `DATABASE_URL` names. By default that is SQLite in memory, a fresh, empty store on every run. Set `DATABASE_URL` to a file (`sqlite:///./league_table.db`) or to another SQLAlchemy-supported database, such as the Neon Postgres the deployed services use, to keep data.
- Reads are cached for 60 seconds. If the source fails, the last good snapshot is served and marked stale. Refresh is rate-limited to once every 10 seconds.
- Problems in the data, such as an unknown student ID, are listed instead of breaking a screen.

## Project layout

| Path | What is in it |
| --- | --- |
| [`ops/alerts/`](../ops/alerts) | The exported Grafana alert rule and its evidence |
| [`render.yaml`](../render.yaml) | The Render Blueprint for the dev and prod services |
| [`e2e/`](../e2e) | The Playwright browser tests |
| [`.github/workflows/`](../.github/workflows) | CI and the deploy workflows |
| [`frontend/`](../frontend) | The React app. `src/api/` holds the typed fetch wrapper (`client.ts`, the only code that calls `fetch`) and the generated `schema.d.ts`; `src/auth/` the session and sign-in state; `src/pages/` and `src/components/` the screens; `src/wording/` the banned-word list; `src/test/` the Vitest tests; `_ds/` the Classical design system (plain CSS, not modified); `scripts/` the type generator and the source-rule check |
| [`backend/`](../backend) | The FastAPI service and its pytest suite. See [`backend/README.md`](../backend/README.md) |
| [`openapi.yaml`](../openapi.yaml) | The API contract |
| [`spec.md`](spec.md) | The product spec: goals, scoring rules, data model, and phasing |

## Frontend library choices

- **React, TypeScript (`strict`), Vite.** The build writes `frontend/dist/`. Vitest and Testing Library run in jsdom.
- **TanStack Query** for server data. Every query and mutation goes through `src/api/client.ts`. Sign-out clears the query cache so one user's data never shows for the next.
- **React Aria Components** for accessible controls (the access-code field and the Sign out button today; the shared primitives below). Chosen over Radix because it ships no styles, so the controls take the Classical classes (`.btn`, `.field`, `.input`) directly; it follows WAI-ARIA authoring practices for keyboard and screen-reader behavior; and it covers the form fields, tables, and date inputs that later phases need in one package.
- **UI primitives** live in `frontend/src/ui/` and are the only code that imports React Aria for these four. Each requires an accessible name, so a missing one does not compile.

  | Primitive | Required props | Optional props |
  | --- | --- | --- |
  | `Dialog` | `title`, `isOpen`, `onOpenChange` | `isDismissable` (default true), `role` (`dialog` or `alertdialog`), `children`, `actions` (focus starts on the dialog container, stays inside while open, and returns to the opener) |
  | `Tabs` | `label`, `tabs` (`id`, `title`, `content`, optional `disabled`) | `defaultSelectedKey`, or `selectedKey` with `onSelectionChange` to control it (for example from the URL) |
  | `Menu` | `label`, `trigger`, `items` (`id`, `label`, `onAction`, optional `disabled`) | `iconOnly` (without it the trigger's text names the button and `label` names only the menu) |
  | `DataTable` | `caption`, `columns`, `rows`, `getRowId`, `emptyText` | `isRowHeader` on a column |

  `Tooltip` (`content`, `children`; optional `focusable`, `maxWidth`, `minWidth`) also lives there. It uses no React Aria; it is a hover and focus tooltip that meets WCAG 1.4.13.

- **lucide-react** for icons, as the design system asks. Icon-only buttons need an accessible name.
- **Classical (`frontend/_ds`)** is plain CSS tokens and classes, imported once. App CSS uses only its tokens; `make check` rejects hex colours, literal font names, and px lengths beyond 1px and 2px hairlines. Where the design system's accent (tuned to 3:1) is too light for body-size text, `src/app.css` uses a deeper ramp step to reach 4.5:1.
- **Routing** is a small History API router (`src/router.tsx`). No router library is used, because the app has 13 routes, all in `ROUTES` (`src/routes.ts`); [Features](features.md) names the screen at each.
- **openapi-typescript** generates the API types. **ESLint with `eslint-plugin-jsx-a11y`** lints the source. No chart library, CSS framework, or state library beyond TanStack Query and React context is used.
