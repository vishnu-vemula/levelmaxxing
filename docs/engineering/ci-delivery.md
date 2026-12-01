# GitHub Actions delivery

[Workflow](../../.github/workflows/verify.yml) · [Test harness](harness.md) · [Release acceptance](../product/01-release-plan.md)

Pull requests to `main`, merge queues, pushes to `main` and manual runs execute the full matrix. Each job uses a fresh hosted runner. The workflow has read-only repository permissions. The API checks use synthetic data and run without a database. Database application, deployment, store signing and rollout belong to the release owner.

| Job | Evidence before delivery |
| --- | --- |
| Regression | Dependency boundaries, every TypeScript workspace, backend and client tests, multi-client TCP journeys, static SQL/PL/pgSQL parsing, workflow lint |
| Edge API | Typecheck and start the extracted Supabase Edge source archive under Deno. Check gateway-prefixed liveness and unauthenticated participant and operator responses |
| Web | Run both Chrome UI journeys against the local API. Build both Vite apps and open their compiled sign-in forms on disposable HTTPS origins |
| React Native | Bundle Android and iOS JavaScript and assets. Compile the embedded APK, verify its signature, install it on an emulator and wait for the Firebase sign-in screen. Compile and inspect the unsigned release AAB |
| Android ports | Run the Kotlin client protocol regression against the backend handler through JUnit. Analyze Flutter and run its widgets. Build separate debug APKs |
| Watch | Run Swift model tests and compile the unsigned watchOS Simulator app |

## Merge protection

Require **Levelmaxing required checks** on `main` from the GitHub Actions app. Enable the up-to-date branch requirement or the merge queue so the prospective merge receives the checks. GitHub branch rules are account settings. The workflow supplies a stable status and returns failure for a failed, skipped or cancelled dependency. Review workflow changes as carefully as release code. [GitHub required checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)

## Owner handoff

1. Open **Actions → Levelmaxing delivery**. A successful push to `main` produces a `levelmaxing-fixture-<commit>` artifact for evaluation. Fixture builds use a fictional Firebase project and an unreachable API domain.
2. To build for an approved environment, set the public repository variables below. Use **Run workflow** on `main` and select **Build with the owner's public Firebase and API configuration**. The workflow validates the inputs before building. The final artifact is `levelmaxing-owner-<commit>`. Both browser origins must be authorized in the selected Firebase project and proxy `/api` to the API. [Hosting contract](../../web/README.md#hosting)
3. Download the final artifact from that successful run. Extract it, inspect `revision.json` for the expected commit, run and configuration, and run `sha256sum --check SHA256SUMS`. Intermediate `part-*` uploads are inputs to the final packaging job. A failed matrix cannot produce a final candidate.
4. The two web tarballs contain independently hosted static sites. Extract the Edge tarball at its root and preserve its directory structure, including the relative imports into backend and contracts. The React Native AAB is unsigned. The three debug APKs and the Watch simulator bundle are for evaluation. The iOS bundle contains JavaScript and assets. A native iPhone target is still open.
5. Verify the exact candidate on approved staging, including real Firebase sign-in, API routing, backward compatibility and a physical-device upgrade. Retain the prior working web/Edge artifact and mobile release before switching traffic. Follow V01–V09 and the owner's rollback procedure. The final candidate expires from Actions after 14 days.

| Public repository variable | Build input |
| --- | --- |
| `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID` | Firebase web registration shared by the participant, operator and React Native clients |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional authorized custom domain |
| `APP_PUBLIC_API_URL` | Full HTTPS mobile API base including the Edge function path |
| `APP_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public gateway key |
| `APP_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Web OAuth client ID for the Android Google picker |
