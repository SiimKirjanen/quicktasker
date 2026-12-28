# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

### Frontend
```bash
npm run start          # dev mode (wp-scripts + Tailwind watch)
npm run build          # production build
npm run lint           # ESLint
npm run lint:fix       # ESLint with auto-fix
npm run format:fix     # Prettier auto-fix
```

### JavaScript unit tests
```bash
npm run test:unit                                          # all tests
npm run test:unit:watch                                    # watch mode
npm run test:unit -- --testPathPattern="ComponentName"     # single file
npm run test:unit -- --testNamePattern="test description"  # single test
```

### E2E tests (Playwright)
```bash
npm run test:e2e              # starts wp-env then runs all tests
npm run test:e2e:ci           # assumes wp-env already running
npm run test:e2e:headed       # visible browser
npm run test:e2e:ui           # Playwright UI mode
npm run test:e2e -- --grep "test name"  # single test
```

### API tests (Postman / Newman)
```bash
npm run test:api              # assumes wp-env already running
npm run test:api:build        # regenerate the collection after editing tests
```

### Token API docs (OpenAPI)
```bash
npm run api-docs              # Swagger UI for php/api/token-api.php on http://localhost:8890 (local only, not shipped)
```
The spec is `api-docs/openapi.yaml`. When you add, remove or change a route in `token-api.php`, update the spec too, including each operation's `x-token-permission`. The script prints any route or permission that differs from `token-api.php` when it starts.

### PHP
```bash
composer test:unit:be                                     # all PHPUnit tests
composer test:unit:be -- --filter "ClassName::methodName" # single test
composer cs:fix                                           # fix PHP code style
```

### Translations template
Regenerate `languages/quicktasker.pot` after adding or changing user-facing strings. It scans `build/`, so run `npm run build` first. The command is also in `README.md`:
```bash
wp i18n make-pot . languages/quicktasker.pot --exclude=node_modules,src --include="*.php,php/**/*.php,build/*.js,build/**/*.js"
```
Without a local WP-CLI, run it in wp-env. It needs more PHP memory for the built JS, and `MSYS_NO_PATHCONV=1` stops Git Bash rewriting the container path:
```bash
MSYS_NO_PATHCONV=1 npx wp-env run cli --env-cwd=wp-content/plugins/quicktasker php -d memory_limit=2048M /usr/local/bin/wp i18n make-pot . languages/quicktasker.pot --exclude=node_modules,src --include="*.php,php/**/*.php,build/*.js,build/**/*.js"
```

### wp-env
```bash
npm run wp-env:start   # start local WordPress on port 8889
npm run wp-env:stop
npm run wp-env:reset
```

### WordPress Playground
```bash
npm run playground     # in-memory Playground on http://127.0.0.1:9400, plugin mounted from this folder, logged in as admin
```
Runs PHP as WebAssembly like the plugin directory Live Preview, so use it to reproduce Playground-only bugs. Run `npm run build` first. Data is not kept between runs.

## Architecture

QuickTasker is a WordPress kanban-board plugin with two separate React apps and a PHP REST API backend.

### Frontend (`src/`)

Two webpack entry points (configured in `webpack.config.js`):
- **Admin app** (`src/index.js`) — full board management UI
- **User page app** (`src/user-page-app/`) — simplified public-facing task interface

Both apps follow the same pattern: Context providers wrap the app and hold global state (pipelines, modals, active board, loading). State mutations go through reducers dispatched via context. The modal system is centralized — `ModalContextProvider` holds open/closed state for every modal, and components dispatch actions like `OPEN_PIPELINE_MODAL` rather than managing local open state.

API calls live in `src/api/api.ts` (admin) and `src/user-page-app/api/` (user app). Components call hooks like `usePipelineActions`, `useTaskActions`, which internally call the API client and dispatch reducer actions.

Tailwind CSS uses the `wpqt-` prefix on all utility classes to avoid conflicts with WordPress styles.

### PHP backend (`php/`)

Service Locator pattern — `php/services/ServiceLocator.php` is the DI container. All services and repositories are registered there and retrieved via `ServiceLocator::get('ServiceName')`.

Layers:
- **Repositories** (`php/repositories/`) — raw DB queries only
- **Services** (`php/services/`) — business logic, call repositories
- **API files** (`php/api/`) — register REST endpoints, call services, return responses

Three API files map to three authentication contexts:
- `admin-api.php` — WordPress admin capability checks
- `user-page-api.php` — QuickTasker user session tokens
- `token-api.php` — API key authentication

Error handling is centralized in `ErrorHandlerService` — all API catch blocks call `handlePrivateApiError()` / `handlePublicApiError()`, which `error_log()`s the exception and returns a 400 response.

### Testing

- **JS unit tests**: Jest + `@testing-library/react`, configured in `jest.config.js`. Test files colocated with source (`*.test.tsx`).
- **PHP unit tests**: PHPUnit, tests in `tests/unit/be/`.
- **E2E tests**: Playwright in `tests/e2e/`. Auth state stored in `playwright/.auth/` (gitignored). Shared helpers in `tests/e2e/utils/` — use `getStageContainer()`, `getTaskCard()`, `createBoard()`, `createStage()`, `createTask()` rather than raw locators. Fixture files for import tests in `tests/e2e/fixtures/`.
- **API tests**: Newman in `tests/api/`. `quicktasker.postman_collection.json` is generated — edit `build-collection.js`, run `npm run test:api:build`, commit both. `admin-routes.js` lists every admin route with its required capability; the build fails if it drifts from `php/api/admin-api.php`. `run-api-tests.js` creates application passwords via wp-cli for `admin`, `qt-api-subscriber` and `qt-api-limited` (base QuickTasker cap only).

## Plugin page URLs (wp-env, port 8889)

Admin app — base: `http://localhost:8889/wp-admin/admin.php?page=wp-quicktasker`

Routes are hash-based (append to base URL):
- `#/` — Boards list (default)
- `#/board/{pipelineId}` — Board (kanban view)
- `#/board/{pipelineId}/overview` — Board overview
- `#/board/{pipelineId}/automations` — Board automations
- `#/board/{pipelineId}/webhooks` — Board webhooks
- `#/board/{pipelineId}/api-tokens` — Board API tokens
- `#/user-management` — User management
- `#/user-management/quicktaskers` — User management, opened on the QuickTaskers tab
- `#/user-management/{userId}` — Single user
- `#/user-management/{userId}/tasks` — User's tasks
- `#/tasks-app-settings` — Tasks app settings
- `#/quicktasker-sessions` — Quicktasker sessions
- `#/archive` — Archive
- `#/logs` — Logs
- `#/about` — About

User page app — routes (React Router, hash-based) defined in `src/user-page-app/UserPageApp.tsx`:
- `/`, `/user/profile`, `/user-tasks`, `/assignable-tasks`, `/tasks/:taskHash`, `/tasks/:taskHash/comments`, `/notifications`, `/user/comments`.
- Rendered on whichever WP page embeds the user-app script (no fixed URL).

## Working conventions

- **Playwright MCP screenshots**: when you take screenshots via `mcp__playwright__browser_take_screenshot` to inspect the UI, delete the resulting `.png` files from the project root before ending the task. Don't leave them lying around.
