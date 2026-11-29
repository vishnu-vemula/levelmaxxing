# Levelmaxing participant web app

Use the same participant account on the web and mobile. The app covers profile setup, the calendar, training plans and workouts, nutrition, recipes, groceries, check-ins, daily review, weight and activity, the guide library, record archives and account export.

## Local development on Windows

From the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm dev:setup
$env:LEVELMAXING_ALLOWED_ORIGIN = 'http://127.0.0.1:5174'
pnpm dev:api
```

In a second PowerShell window:

```powershell
$env:VITE_LEVELMAXING_AUTH_MODE = 'local'
pnpm dev:web
```

Open [Levelmaxing](http://127.0.0.1:5174) and enter the value of `LEVELMAXING_LOCAL_TOKEN` from the ignored `.local/access.env` file. Use fictional data. This mode is limited to a loopback Vite development server. The local API keeps its data in memory. Restarting it creates a new dataset, and the browser may ask you to review queued changes or reconnect the weight log.

## Hosting

1. Copy `.env.example` to `.env.production.local` here. Set the public configuration for the Firebase web app in the same Firebase project as the phone and API. Leave `VITE_FIREBASE_AUTH_DOMAIN` unset to use the project's default auth domain.
2. Enable Firebase Email/Password and configure its reset handler and authorized domains. The existing [Firebase identity setup](../docs/engineering/firebase-identity.md) supplies the approved path for the `role: authenticated` claim and Supabase account binding. Creating a Firebase user and successfully binding a Levelmaxing participant account are separate steps.
3. Run `pnpm build:web` and serve `web/dist` at the root of a dedicated HTTPS origin with HSTS. Serve the operator console on its own origin. Forward same-origin `/api/*` requests before serving static assets, strip the `/api` prefix, and preserve the request method, authorization and body. Set the backend's allowed origin to the exact participant web origin when forwarding `Origin`. For Supabase Edge ingress, the proxy supplies the public gateway `apikey` if required and forwards the caller's Firebase bearer. Keep server-only keys outside the build environment.
4. Disable caching of `/api/*` responses and keep auth headers, request bodies, and private records out of proxy and monitoring logs. Use a Content Security Policy that restricts scripts and assets to this app, disallows framing and plugins, and allows connections only to this origin and the configured Firebase Auth endpoints. Verify sign-in, account creation, password recovery, export reauthentication and ingress on an approved staging account.

## Offline and sync behavior

The API establishes identity before the browser opens a local account store. Firebase sessions are restricted to the browser tab. The browser encrypts workspace, archive operations and recent weight data in IndexedDB with a non-exportable Web Crypto key scoped to the verified account. This protects stored record payloads at rest within the browser boundary. Scripts running on the app's origin share the browser's storage trust boundary, so use a dedicated origin and a restricted script policy. One tab owns a given account's writable browser store at a time.

An open session accepts offline edits and resumes sync on reconnect, focus or a manual retry. Reopening the app requires an online account binding. When offline changes are queued, keep local browser data until they sync. Clearing site data or browser eviction can remove unsynced edits. The weight trend keeps the 30 most recent confirmed measurements locally. The export API paginates the full confirmed history. After a sync dataset changes, review unresolved weight records before entering them again.

`@levelmaxing/client-core` contains the common mobile and browser state transitions and transport logic. Web storage, identity and UI adapters stay in this deployable. The four workspace sections use conditional snapshots and at most one in-flight command per section. Account data is linearly validated against the existing bounded sections, calendar counts index records by date in one pass, and weight catch-up works in bounded protocol waves. Archive commands persist before transmission and retry with the same operation ID and body.

## Verification

Run `pnpm check`, `pnpm build:web`, and `pnpm test:web:browser` from the root. The browser command uses isolated local credentials and free ports 4321 and 5174. On Windows it selects installed Chrome by default. Set `CHROME_BIN` to a different Chromium executable if needed.

The web app uses the currently supported participant endpoints. AI coaching, catalog-backed barcode lookup, OCR, camera capture, retailer data, account deletion, billing and native integrations still require the corresponding backend services or release work. See the [delivery ledger](../docs/engineering/delivery-status.md).
