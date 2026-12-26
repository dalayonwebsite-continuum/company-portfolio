# DALAYON Company Portfolio Handoff

**Status on 26 December 2026.** Runtime main `2e8cad4` is **Ready to publish**, unpublished (`6b2f4d2434c555d6c6bde7b0`). [Exact main QA](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51901544551), 18 email fixtures, existing integration regression, Astro diagnostics and full local editor QA passed. The authorized DALAYON owner signed into the candidate, verified Inquiries, Klaviyo/Newsletter Subscribers and Bookings and returned to the unchanged retention dashboard (no recorded automatic run). The shared branded owner notification handlers are ready for the separate approved launch configuration and real delivery tests. Both new webhook endpoints returned 404 in the authenticated unpublished candidate and remain disabled. Klaviyo's branded customer confirmation was activated with owner approval, Double opt-in remains enabled and the native internal alert contains the direct Review Subscribers link. Cal.com remains Individual Free with native customer emails. Netlify is private with auto-publishing off and its secret scan reported no exposed secrets. Both policies remain Draft and the earlier content, address, dates, domain, sender and final release prerequisites remain pending.

**Previous retention QA on 26 December 2026.** Netlify runtime main `61363df` reached **Ready to publish** (`6b2f482272f341212ba3de87`) with DALAYON-branded retention emails, direct Review Records links, and the synthetic deep-link correction. [Exact main QA](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51899307450) and full local editor QA passed. The earlier branding build `1091ec8` passed [exact QA](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51897870195) and delivered one additional explicitly approved branded [TEST] email at 12:43 PM Philippine time on 26 December. The received Gmail HTML rendered the brand colors, counts and lime Review Records button; clicking it opened authenticated Privacy & retention. DALAYON approved retaining the exact email preview origin `6b2f44d9f9f1f14c83d5042f` so that link remains usable. The corrected new authorized origin preserves synthetic mode when a signed-in owner opens a fresh QA link and cleanly returns to managed records, verified hosted and locally. Fresh sign-in may reset the destination to Homepage; reopen the link after authentication. The previously delivered sample link opens the retention tool and can be switched to synthetic mode from there. Real cases, scheduling and delivery history remain separate and the scheduled dashboard has no recorded run or notification. The production-only switch is enabled for eventual launch. Netlify auto-publishing remains off, the site is private, and anonymous live, staging, delivered and corrected candidate visitor/admin/sample endpoints return 401. No customer record was changed or deleted. Both policies remain Draft with address, dates, operational/legal confirmations and final approval pending.

The earlier compact Global Settings runtime `81cb7c4` and test-only source `dde4fec` passed exact GitHub QA. Previously approved combined dependency candidate `aea42ae` passed and was staged as `fcf8471` ([exact stage QA](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51884791982), [private stage deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?vv=deploy&vvDeploy=6b2f27e5bd81503d5f4f8028)). This stage predates the two owner content commits and the automatic-retention feature; reprepare against current main before a dependency release. The compatible batch (PRs #6 and #7, 15 updates) awaits separate approval to apply to main. TypeScript major PR #8 remains pending. No dependency or schema-lock changes in the retention work. TinaCMS stable core remains 3.15.4 with no stable v4 detected in the previous release check; eight monitored development findings remain under the existing risk acceptance. Content/legal approval, domain/sender, Gmail background provisioning, first real retention scheduled run and final release approval remain pending. [Open current full editor](https://6b2f4d2434c555d6c6bde7b0--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/privacy-retention). [Open verified staged editor](https://cms-updates--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/settings). [Current private Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?vv=deploy&vvDeploy=6b2f4d2434c555d6c6bde7b0).

**Klaviyo check on 10 December 2026.** **Check list access** on the live dashboard returned **List verified** for **Email List**. Netlify Forms captured a live homepage signup on the previous deploy, Klaviyo accepted it, and the double opt-in email arrived in Gmail Spam. Verify Email List membership after confirmation. Also check hosted folder actions, search, and signed-in visual previews before closing the handover.

**Private newsletter QA on 14 December 2026.** The additional `/work/` signup passed capture, double opt-in delivery, confirmation, and Klaviyo Email List membership on [private deploy `6b1fcdb8efd6af8fb6aa5986`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fcdb8efd6af8fb6aa5986). The preview key and list ID are scoped to `codex/newsletter-private-qa`.

## Handoff workflow

1. **Read before starting.** Open this file at the beginning of each project task. Check the current status, the newest change-log entries, and any pending verification.
2. **Update after making changes.** Before closing a task that changes code, content, documentation, TinaCMS or Netlify settings, or deployment state, add a dated entry at the top of **Change log**. Record what changed, what was checked and where, and any remaining work. Group related changes in one entry. For changes made in online TinaCMS, record them when you sync their GitHub commits into this checkout.
3. **Keep the guides current.** Update the status above when build or deployment status changes. Update the [README](README.md) when day-to-day editing, setup, build, or release steps change.
4. **Rotate the private TinaCloud QA URL.** For each new Netlify **Ready to publish** build, copy its exact private deploy origin from Netlify. Under **TinaCloud → Configuration → Site URLs**, add the new origin and verify that the owner can open its `/admin/index.html`. Remove the previous Ready build's private QA origin and confirm the new one is listed. Keep the live URL, localhost entries, and origins for separately authorized previews. Record the new deploy ID and QA results here. Keep Netlify auto-publishing off and leave the live site locked until publication is approved.

- [DALAYON GitHub repository](https://github.com/dalayonwebsite-continuum/company-portfolio)
- [DALAYON TinaCloud project](https://app.tina.io/projects/f554bb93-6bf1-4018-8f79-81d37ba97a5e/configuration)
- [Astro tutorial and build journal](https://chatgpt.com/space/page_c459cd885f488191a8c61c1c5177d6b8)

## Start here

The active Windows checkout is `C:\Users\JMS\Documents\GitHub\company-portfolio`. Open that folder in VS Code and run commands at the root, where `package.json` lives. Use Node.js 24, npm 11, the Astro version in `package-lock.json`, and the official VS Code Astro extension.

Run `npm ci` to install from the lockfile. Start one development session with `npm run dev`. In this checkout, that command launches both Astro and TinaCMS.

```powershell
npm ci
npm run dev
```

- [Local site](http://localhost:4321/)
- [Local homepage editor](http://localhost:4321/admin/index.html#/~/_cms/home)

If those links already work, use the running session. Use the port Astro prints if it differs. To restart your session, press **Ctrl+C** in the terminal that started it. If the running session was started elsewhere, run `npm run astro -- dev stop` from the project root before starting `npm run dev` again.

## Where to make changes

Paths below are relative to the repository root.

| File or folder | Purpose |
| --- | --- |
| `src/pages/index.astro` | Homepage entry point |
| `src/layouts/Layout.astro` and `src/styles/site.css` | Shared layout and styling |
| `src/components/HomeSections.astro` | Renders page templates, including Hero, Featured work, Rich text, and Contact form |
| `src/content/pages/home.json` | Homepage copy and section order |
| `src/content/settings/site.json` | Brand, global appearance, and default inquiry email |
| `src/content/header/` and `src/content/footer/` | Shared Header and Footer sections and links |
| `src/content/site-pages/work.json` and `src/content/site-pages/blog.json` | Editable Work and Blog index pages |
| `src/content/site-pages/` and `src/pages/[slug].astro` | Standalone pages created in TinaCMS and their public routes |
| `src/content/projects/` and `src/content.config.ts` | Markdown case studies and their validation schema |
| `src/content/blogs/` and `src/pages/blog/[...slug].astro` | Markdown posts and their public detail pages |
| `src/pages/work/[...slug].astro` | Public case study detail pages |
| `src/components/MainHeader.astro`, `src/components/AnnouncementBar.astro`, and `src/scripts/announcement-rotation.js` | Global header rendering and announcement behavior |
| `tina/config.ts`, `tina/page-groups.tsx`, `tina/section-outline.tsx`, and `src/editor/` | Editor schema, settings panels, outline, and preview routes |
| `tina/preview-toolbar.ts` and `tina/outline-transition.ts` | Preview widths, panel transitions, and page switching |
| `tina/publish-panel.tsx` and `src/lib/publish-readiness.ts` | Publish readiness diagnostics and links to the affected settings |
| `src/lib/site-forms.ts` and `netlify.toml` | Public form names and Netlify build configuration |
| `src/lib/seo.ts`, `src/layouts/Layout.astro`, and `astro.config.mjs` | Metadata, canonical URLs, and sitemap configuration |

Use either VS Code or TinaCMS to edit content. In TinaCMS, open **Homepage** from the main menu. The outline is on the left, the live preview is in the center, and section and block settings open on the right. Choose **Desktop**, **Laptop**, **Tablet**, or **Mobile** above the preview. Use **Add section** to search the available sections and preview their layouts. A section’s three-dot menu includes **Add above**, **Add below**, and **Duplicate**.

Use **Save page**, **Save header**, or **Save footer** at the top right to save the active group. Local TinaCMS writes to `src/content/`. Online TinaCMS commits to the connected GitHub branch. Save each group you edit. A blue progress line appears during saves, and **Changes saved** confirms success. Use **Open saved preview** for the current document’s saved version in a separate tab, including drafts. Open **Publish readiness** below **Referenced Files** to find incomplete content and jump to the relevant settings.

Open **Global Settings** to manage branding, colors, typography, page content width, buttons, and the default inquiry email. In a preview, **Template** edits the selected page and **Header** and **Footer** edit shared sections. Published pages opted into navigation appear after the links you arrange in the Header group. Draft and missing site pages are filtered from both menus.

Open **Footer → Policies and links → Social media links → Profiles** to add official HTTPS profile URLs for the sitewide footer. Enter a **Link label** for custom platforms or to override the recognized platform name. To preview a dimmed icon while the URL is pending, enter `#` with the platform name as the **Link label**. Check the preview and choose **Save footer**.

Open **Pages** and choose **Add File** to create a standalone page. The filename determines its URL. New pages start as drafts. Under **Page settings → Content visibility**, choose **Ready to publish** after approval. Select **Show in main navigation** to make the page appear in the site header after deployment.

When leaving a document with edits, use **Stay**, **Discard and leave**, or **Save and leave**. A new document uses its own **Save** button to create the draft. **Publish readiness** groups blockers by section. The Case studies rename dialog previews affected URLs and provides copyable Netlify redirect rules for case studies marked **Ready to publish**.

Use **Search** and **Visibility** in Pages, Blogs, and Case studies to find documents. Blogs and Case studies also have a **Category** filter and separate category lists. Use **Page settings → Search engine listing** to edit an article’s search title and description. **Featured work** shows published case studies marked for that section and can filter by category. **Blog posts** shows published posts and has its own category setting.

Open **Pages → Work** or **Pages → Blog** to edit the index. Global SEO defaults live under **Global Settings → SEO**. Use **Page settings → SEO** for individual standalone pages.

## Performance for new work

- Use Astro markup and CSS for layout and simple transitions. Add browser JavaScript when an interaction needs it, and load it only on pages where that feature is active. Keep Tina editor code in the editor.
- Keep component scripts small. Reuse existing behavior and clean up listeners, observers, and timers when a component disconnects.
- Use appropriately sized images for desktop and mobile. Prioritize the first visible Hero image and lazy-load images farther down the page.

Check what each new feature adds to the production build. The full site performance audit is a separate follow-up.

## Verify the build

Start development once to generate the local TinaCMS types before running Astro’s type check.

```powershell
npm run astro -- check --config astro.editor.config.mjs
npm run build
npm run preview
```

The standard static build writes to `dist/` and excludes local editor routes and draft entries. Git ignores generated Tina files under `.tina-local/` and `tina/__generated__/`. The Netlify build can also publish the authenticated TinaCloud admin and visual preview routes once the project's Client ID and read-only token are configured. See [Enable online editing on Netlify](README.md#enable-online-editing-on-netlify).

For a manual Netlify upload, rebuild with `SITE_URL` set to the intended public origin. Check the generated canonical URLs and sitemap before uploading. The build procedure is in the [README](README.md#build-and-publish).

## Transfer ownership

DALAYON plans to use its owner account for day-to-day editing. Confirm the team's receiving account when the project is complete and verify owner access during the handover.

1. **GitHub.** Pull any online TinaCMS saves and push the approved code, content, drafts, and uploads. Record the final `main` commit. Verify that a fresh clone includes `src/content/`, `public/uploads/`, the custom TinaCMS code, `tina/tina-lock.json`, `package-lock.json`, and `netlify.toml`. If the repository moves to a different organization, reconnect TinaCloud and Netlify to it and update the repository path in [the hosted folder-action handler](src/editor/cloud-project-folders.ts).
2. **TinaCloud.** Grant the incoming owner project Admin access and test their own sign-in at `/admin/index.html`. Check the linked repository and allowed site origins. If the project needs to leave its current TinaCloud organization, confirm the move with [TinaCloud Support](https://tina.io/docs/support).
3. **Netlify.** Transfer the existing project to the client’s team. Check billing, domain and DNS access where applicable, and form notifications. Export existing submissions if needed. Keep **Auto publish** off. Recreate the credentials under the incoming owner’s control using [the environment setup instructions](README.md#enable-online-editing-on-netlify). Update `TINA_FOLDER_OWNER_ID` and replace the repository-scoped `GITHUB_FOLDER_TOKEN`.
4. **Verify access.** Have the incoming owner clone the repo, run `npm ci` and `npm run dev`, and open the local editor. Then sign in online, save a test draft to the agreed branch, verify the GitHub commit and the separate saved preview tab, and check search and folder actions using disposable content. Review a staged build and have the incoming owner publish it when ready. Revoke replaced credentials after verification.

The separate **DALAYON Website Ownership Handover** Word document is the shareable version of this checklist.

## Change log
### 2026-12-26 — DALAYON branded Inquiries, Bookings and Newsletter notifications

- Added the shared DALAYON HTML email template and Gmail multipart formatter, matching the retention design with the forest wordmark, lime actions and accessible type. Inquiry replies now show **Contact DALAYON** linking to the public contact page, with the original operator message, plain-text alternative and Gmail conversation references preserved.
- Prepared each fully branded internal owner alert with an authenticated TinaCMS action: **Review Inquiry**, **Review Bookings** and **Review Subscribers**. Verified Netlify Forms events are scoped to contact forms. The Cal.com endpoint checks the raw webhook HMAC, Discovery Call event type, signed lifecycle payload and a seven-day timestamp window. It covers request, confirmation, reschedule, rejection and cancellation events. The Klaviyo endpoint checks the existing flow ID, shared header secret, exact list, provider-confirmed membership and email consent. Both new webhooks are held until publication and authorized provider setup. All three owner alert paths are explicitly disabled by default, current published production only, use the existing DALAYON Gmail sender/recipient and atomically claim hashed delivery keys before sending. Only minimal summary information is included in messages; actual records remain in their apps. No customer information or secrets are stored in the delivery ledger. The corresponding existing native owner alerts remain active until real controlled cutover tests pass.
- In the actual DALAYON Klaviyo account, updated the internal subscriber alert's sender display name, heading and **Review Subscribers** link to the authenticated app, and verified the existing Live status, recipient and Email List trigger. The provider's basic alert editor supports text and links. The current flow is configured for No re-entry. Customized the list-specific **Opt-in email** with a DALAYON subject and heading, forest text, warm pale background and lime **Confirm subscription** button. Verified desktop and mobile editor previews, the untouched native `{{ confirm_subscription_url }}` action, and Double opt-in selection. With explicit owner approval, activated this email template only; Klaviyo displayed **LIVE**. No test email or subscription was created. The account's flow editor exposes an optional Webhook action for the future full branded owner replacement.
- In the actual DALAYON Cal.com account, confirmed the **Individual — Free** plan, no existing custom workflows and separate owner notification preferences. The provider's native customer messages and secure meeting/cancel/reschedule actions remain in place. Full native customer email branding needs paid customization; the optional owner webhook replaces only the five verified event types at a future approved cutover. Guest invites, reminders and other notification types remain provider-managed.
- All 18 notification fixtures and existing mocked Netlify, Gmail, Klaviyo and Cal.com integration regressions passed. The shared owner email layout and three action links passed Chromium checks at 320, 390 and 820 px. The first isolated editor retest reached all Apps, responsive menu, Policies, Privacy & retention and System Updates checks, then hit a same-preview Vite reload during the disposable draft-save check. Added a bounded test-only retry for that specific navigation interruption while preserving the title, content and draft-status assertions. The corrected full isolated editor compatibility retest passed, and Astro diagnostics checked 235 files with zero errors, warnings or hints.
- Updated README with the notification management paths, production-only switches, secure provider configuration, matched-owner-alert cutover and rollback steps, and additional notification-ledger mapping for privacy review. The new site build has not been published, no webhook was configured, no provider email was disabled, and no records were written or deleted. Netlify owner view confirmed private access and automatic publishing off before changes. Domain/sender authentication and a controlled post-launch delivery test remain pending.
- Exact main `2e8cad4` passed [GitHub QA 51901544551](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51901544551). Netlify `6b2f4d2434c555d6c6bde7b0` reached Ready with no exposed secrets. In the DALAYON browser, verified the private visitor Homepage and signed into the new approved TinaCloud origin. Opened Inquiries via the direct app link, Klaviyo including Newsletter Subscribers, Bookings with Upcoming/Pending/Canceled, and Privacy & retention with no recorded automatic run. Both new webhook URLs returned 404 while signed into Netlify on the unpublished candidate. Anonymous live, stable staging and candidate visitor/admin/webhook requests all returned 401. After owner access, retired only `6b2f482272f341212ba3de87`; retained the live origin, localhost entries, stable stage and previously delivered retention-email origin `6b2f44d9f9f1f14c83d5042f`. Updated the [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) in place with verified work and launch cutover requirements. Verified no website publication.

### 2026-12-26 — Branded DALAYON retention email and Review Records link

- Replaced the plain-text-only retention email with a responsive HTML and plain-text multipart alternative, using the existing forest green, lime, off-white and muted green brand palette and DALAYON wordmark treatment. The email has clear review counts, source coverage, a distinct fictional sample panel when applicable, and the **Review Records** action. Production reminders target the stable authenticated TinaCMS Privacy & retention route, and sample reminders target the exact validated DALAYON private preview in synthetic mode. The fixed Gmail sender/recipient, owner-only same-origin action, count-only production content, manual approval and separate reminder ledger are retained. No remote tracking/image assets were introduced.
- Verified the HTML in desktop and 375/320 px mobile Chromium, valid multipart and direct URLs, invalid-origin rejection, and 40 privacy fixtures. Astro diagnostics passed (222 files, zero errors/warnings/hints). DALAYON approved one additional branded test today. The separate `one-sample-branded-v2` journal preserves the earlier plain-text sample attempt and keeps the conditional one-attempt-per-24-hour limit for the new format. Exact main 1091ec8 passed GitHub Actions QA 51897870195. Netlify deploy 6b2f44d9f9f1f14c83d5042f reached Ready, not published, and no exposed secrets detected. Confirmed private previews and automatic publication off and anonymous live, staging and candidate visitor/admin/sample endpoints returned 401. With the approved exact origin, DALAYON owner sent one branded sample and received the actual HTML message in Gmail Inbox at 12:43 PM Philippine time, including the brand wordmark, equal-height review counts, lime Review Records button, fictional 90-day details and approval note. Clicking the button directly opened authenticated Privacy & retention on that private build. Tina dropped the hash query on initial iframe mounting, so the delivered sample initially displayed managed mode. No records or cases were changed; the real scheduled ledger still reports no recorded run or notification. Retired the superseded pre-branding manual origin, retained the delivered sample origin, and updated the management guide with the actual branded email and click instructions. Added targeted Tina deep-link reconciliation and a pre-fetch guard so an explicit synthetic link opens the QA iframe without managed API calls; the corrective local editor regression passed both direct QA and clean return to managed records. The corrective 61363df private build 6b2f482272f341212ba3de87 reached Ready with no exposed secrets; exact GitHub QA 51899307450 and full isolated editor compatibility passed. After the user authorized the corrected origin and retention of the delivered-email origin, signed into the new Tina editor, opened the corrected sample link in a separate authenticated browser tab and verified actual iframe ?qa=1, synthetic workspace, prior 12:43 PM accepted sample status and disabled sample button. Return to managed records cleared the outer query and showed zero cases, no scheduled run or notification. Verified anonymous live, stage, original branded sample and corrected build endpoint responses 401. Fresh sign-in may reset Tina to Homepage; the guide explains reopening the link after authentication. The actual delivered email remains usable and open in the DALAYON account; no third email was sent. Updated and read back the existing management guide (19 figures with the actual branded email screenshot) and Go-Live Checklist. The first scheduled production run remains a post-launch test. Nothing was published.

### 2026-12-26 — Test retention notification with a fictional record

- Added a deliberately scoped **Send sample notification** action in the signed-in DALAYON owner's private hosted synthetic privacy workspace. The fixed fictional `QA-newsletter-sample-01` is a newsletter signup one day overdue under the approved 90-day rule. The sample passes through the real due-record planner, production reminder formatter and existing DALAYON Gmail send transport, with a `[TEST]` subject and plainly fictional details. The sample endpoint accepts only the explicit same-origin owner confirmation, uses the fixed DALAYON mailbox, and records a conditional single-attempt claim in a separate sample notification store. It is unavailable in local, staging or normal records mode; it never opens the real queue, provider customer data, register or scheduled reminder ledger. The 24-hour limit protects against accidental duplicate sends. No publication is needed to test the sample.
- All 39 privacy fixtures passed, including six new tests covering fictional dates, exact Gmail send MIME formatting, fixed recipient, concurrent 24-hour claims, unknown delivery, owner-only access and local/staging/cross-origin rejection. Astro diagnostics passed (220 files, zero errors/warnings/hints); isolated editor/browser QA passed including blocked sample requests in local mode, policies, privacy approval, System Updates, all apps, responsive editor and disposable draft save. Verified the DALAYON Netlify app remains private with auto-publishing off before preparing the new candidate. Exact main 996daf3 passed GitHub Actions QA 51895661478 and private build 6b2f3fefacbe0f0628ab4586 was Ready, not published, with no exposed secrets. After the owner approved the exact TinaCloud origin and signed into the new preview, the managed dashboard had no scheduled run/notification, zero candidates and zero cases. In synthetic mode the owner confirmed one sample, Gmail accepted it and the button disabled until 12:20 PM Philippine time on 27 December. Verified the actual [TEST] DALAYON retention records need review message arrived in the DALAYON Inbox at 12:20 PM Philippine time on 26 December; the body showed QA-newsletter-sample-01, 26 September 2026 activity, 25 December 2026 review date, one due record and no other signals. Returning to managed records confirmed the scheduled dashboard still had no recorded run/notification and no actual cases. Retired only the previous authorized manual origin, retained live, localhost and stable stage, and checked anonymous live, stage and exact preview visitor/admin/sample endpoint 401 responses. Updated and read back the Go-Live Checklist and management guide (19 figures, including the actual sample-send control and delivered fictional email). Only one test email was sent; no customer record, approval or publication was changed. The first actual scheduled run remains a post-launch check.

### 2026-12-26 — Automatic retention checks and owner reminders

- Added the `privacy-retention-check` scheduled Netlify function for 8 AM Philippine time daily (00:00 UTC). It reuses the bounded read-only provider scan and private register, distinguishes newly due records, verification signals, open due cases and incomplete coverage, and sends a count-only notification to the configured DALAYON Gmail mailbox. The strong-consistency `dalayon-privacy-retention-automation` Blob ledger stores opaque deduplication keys and delivery/check status, uses conditional writes and a bounded lease to protect concurrent invocations, and suppresses ambiguous sends until Gmail Sent evidence confirms them. New due dates can generate a new alert. The automatic worker has no deletion, case mutation or provider disposal capability. The existing owner approval, legal-hold and provider verification workflow remains required.
- Added the administrator-only **Automatic retention checks** card and GET status endpoint in **Global → Privacy & retention**, showing schedule, recipient, last run, Gmail delivery and coverage. Manual **Refresh data** and the register remain independently usable even if status cannot load. The owner explicitly approved preparing the production switch. In the signed-in DALAYON Netlify account, confirmed private previews and auto-publishing off, then saved `DALAYON_RETENTION_AUTOMATION_ENABLED=1` only for Production and `0` for Deploy Previews, Branches, Agent Runners and Local development. Scope selection is unavailable on the current plan; the non-secret key includes Functions. Netlify confirmed the setting applies from the next deploy. The old published deployment does not contain the new function, and Netlify schedules run only on published deploys. No live notification was sent. The first real scheduled check and email delivery remain a separate launch verification.
- Synchronized the owner's two existing TinaCMS content commits through `b899f1a` before changing the feature and verified Privacy Policy remains Draft. All 33 targeted planner, integration-isolation, scheduled worker and existing privacy-case fixtures passed, including due-date changes, source outages, held cases, retry/concurrency, uncertain delivery recovery, runtime budget, and no provider action. Astro diagnostics passed (218 files, zero errors/warnings/hints); isolated editor/browser compatibility passed across policies, privacy approval, fake notification states, status failure recovery, responsive UI, all apps, System Updates and disposable draft save. Updated README and the existing administrator guide with the daily schedule, status and manual approval instructions. Exact main commit 7e39ebb passed full GitHub Actions QA 51893662427, and Netlify private build 6b2f3b82608eaecd4fb49004 reached Ready with no exposed secrets detected. DALAYON signed in after the owner-approved exact TinaCloud origin was added, verified Ready, 8 AM schedule and mailbox, no recorded run or notification, all three source statuses Available with zero candidates and an empty actual register, manual refresh and synthetic isolation, then removed only the superseded manual origin. The current main, live and stable stage visitor/admin/status endpoints returned 401 anonymously. Updated the Go-Live Checklist with verified implementation and first scheduled run as a post-publication requirement, and added actual annotated screenshot 17 and the new private editor link to the existing guide. Read both documents back. No real email, case or provider mutation occurred and the website remains unpublished.

### 2026-12-26 — Policies and privacy management guide

- Created a separate DALAYON TinaCMS administrator guide in the existing Astro-inspired documentation style, covering policy editing, shared legal details and dates, readiness review, the approved retention schedule, retention intake, privacy request case management, connected-system verification, completion and synthetic rehearsal. Simplified the guide in place into plain-language steps with exact button labels and safe example references; preserved its headings, numbered lists, tables, dark title banner and preview links. The native Google Doc was read back and verified. [Policies and Privacy & Retention Management Guide](https://docs.google.com/document/d/18VCttHqqQd5hyDBLJXzv2TUozbOX-ynl2SNRpduSM0o/edit). The website and both policy drafts retain their existing unpublished state.
- Updated the same guide with 16 numbered, genuine TinaCMS screenshot figures captured in the signed-in DALAYON private preview. Cropped mouse-pointer overlays from the instructional images and added red outlines around the relevant fields, navigation and actions. The privacy request examples use the separate synthetic workspace and an existing completed fictional case; the intake forms were opened and cancelled without saving. Added a plain-language retention explanation with a linked-activity example, refresh-based review-date calculation, manual case review dates, incomplete provider coverage and authorized provider actions. Confirmed all 16 inline figures, captions, three original tables and the new retention section by reading the native Google Doc back. No policy settings, real cases, deployment or publication were changed. Business address, policy dates and final approvals remain pending.

### 2026-12-26 — Align Global Settings with the compact admin navigation

- Reused the shared TinaCMS menu action/list styles for all 12 Global Settings categories, including the Policies link, and standardized 14 px labels, 20 px line height, 18 px outlined icons, consistent 34 px desktop / 38 px mobile rows, selected, hover and keyboard focus states. The category sidebar uses the same compact gutters and light surface. Each category has a distinct icon from the shared catalog and the same icon carries into its settings panel header. Global Settings breadcrumbs, field labels and controls use the shared primary text scale, with 12 px supporting copy; existing responsive form layout and content controls are retained. Documented the shared UI standard in README for future updates.
- Astro diagnostics passed (211 files, zero errors, warnings or hints). Local isolated editor/browser QA passed all 12 category rows, desktop/mobile typography and icon sizing/order, selected states, keyboard navigation, SEO and mobile Typography details, returning focus when closing settings, existing Policies/legal fields, private app navigation, System Updates and disposable draft save. Runtime main `81cb7c4` passed exact main QA `51882917628`, and private Ready build `6b2f23e16212f1063fd46941` was verified signed in by DALAYON. The owner-approved exact TinaCloud origin was rotated following successful access. Hosted visual checks covered all 12 rows, the selected Typography row and its settings panel, plus Legal information and unchanged saved inputs. Combined QA `51883041610` exposed a mobile viewport selection timing assumption in the new regression. The first test-only correction (8a8198c) passed local QA and combined QA 51883662785. The parallel main run 51883585305 still encountered native editor initialization while resizing an already mounted desktop form. The regression now exercises all Global Settings mobile rows and the Typography panel in a fresh isolated browser context sized to 390 px before Tina mounts, mirroring normal mobile entry. Both test corrections skip new Netlify runtime builds. Final isolated local QA and exact main `dde4fec` QA `51884185819` passed. Trusted preparation `51884217481` generated candidate `aea42ae186f7bc60dfb486596d18fe2997f9bf51` with byte-identical previously approved package/lock files, combined QA `51884271002` passed, and approval `51884743964` staged it as `fcf847104707ee4065c8a413821d5980c3110d19` with exact candidate contents and staging history preserved. Exact stage QA `51884791982` passed, private Netlify deployment `6b2f27e5bd81503d5f4f8028` is Ready, and DALAYON verified all 12 Global Settings options, selected Colors and its original palette controls, Policies navigation, persistent Global/System/Apps sidebar and the correct stage revision. The refreshed stage dashboard displayed Tests passed, Preview verified, Includes current main and Approved for private staging. Anonymous live, stable staging and both exact private preview visitor/admin requests returned 401. No dependencies, site content or publishing changes.

### 2026-12-26 — Keep Global navigation visible across editor tools

- Removed the policy-only visibility rule for the fixed Global panel. Global Settings, Policies and Privacy & retention now remain available above System and Apps on all seven dashboard routes, including the previous System Updates URL. Editable documents continue to show their native editing controls and the main menu retains the compact layout and icons.
- Extended the existing browser compatibility suite to require all three panels and their links/icons on every dashboard, and verify direct System Updates → Policies/Privacy navigation and return. Local isolated editor/browser QA passed, including both cycles through all four apps, mobile/desktop navigation, legacy System Updates route and draft save. Astro diagnostics passed (211 files, zero errors, warnings or hints). Main `8147f8b` passed exact QA `51880592980`; private Ready deploy `6b2f1ed9ece69d853050341e` verified signed-in Global/System/Apps, direct Policies/Privacy/Inquiries navigation and compact selected rows. The owner approved and verified the exact new TinaCloud origin before removing the previous manual origin; live, localhost and stable staging entries remain authorized. The trusted preparation `51880643630` generated dependency-only candidate `326ebdddb238e9df663b1a5a1ac7d6f09f4b4bfb` with byte-identical previously approved package and lock files. Exact combined QA `51880676888` passed, and approval `51881154425` staged it as `c77b0a00a021cd7adf6c990ca1d33074da5ff5c4` with identical candidate contents and prior stage history preserved. Exact stage QA `51881197453` passed all steps and private deploy `6b2f202c07a3a7f4e98c71a4` is Ready. DALAYON verified Global Settings, Policies and Privacy & retention remain visible in the staged System Updates and app sidebar and confirmed direct navigation through Policies, Privacy, isolated Inquiries and native Global Settings. After refreshing, the staged dashboard displayed Approved for private staging, Tests passed, Preview verified and Includes current main. Anonymous live, stable stage and exact main/stage visitor/admin requests returned 401. Auto publish is off; publication and major TypeScript update remain pending.

### 2026-12-26 — Compact TinaCMS sidebar with matching navigation icons

- Revised the TinaCMS main navigation drawer and fixed tool-navigation panels with a compact 288 px drawer, 34 px desktop and 38 px mobile menu rows, tighter headings and consistent original outlined icons. All collection, global, system and app entries now have purpose-specific icons, along with Tina's native media, account, cloud and release actions. Active and keyboard-focused rows remain distinct, and unread/subscriber badges keep their existing behavior.
- Added isolated browser coverage for desktop/mobile drawer fit, menu grouping and order, decorative icon visibility and sizing, native actions, active/focus states and the dedicated tool navigation. Local Chromium verified all 14 primary entries, native menu options, the 390 px mobile drawer and the dedicated panels. The isolated editor compatibility suite passed, including content draft/save, policies, apps and System Updates. Astro diagnostics: 211 files, zero errors, warnings or hints. Repeat runs caught native drawer opening and mobile initialization timing. The regression waits for the settled drawer and visible rows, and closes the menu before switching viewport sizes. Two parallel isolated editor runs passed the corrected suite. Main `f801547` passed exact QA `51878981681`, and private Netlify Ready deploy `6b2f1b458076ea2cc5341dec` was verified with the DALAYON owner. Earlier identical sidebar builds `7200013` and `90b3131` were superseded only by QA timing corrections. The owner approved rotation to the latest exact TinaCloud origin; the previous manual origin was removed after sign-in. Hosted visual verification covered all native and custom navigation rows, including Media Manager, Project Config, User Management, Support, Event Log and Log Out, and the dedicated Global/System/Apps panel. Preparation `51879029192` produced `1c647fab4610fdaeb6982f07fad14f5bde9bc395` with byte-identical previously approved package files; combined QA `51879073002` passed. Owner approval `51879501293` advanced only `cms-updates` to `f386b85d72bac927af9b09601932fca62efc7f7c` with exact candidate contents and prior stage history preserved. Exact stage QA `51879548089` passed, private deploy `6b2f1c821cfe9fdc6ae46534` reached Ready, and DALAYON verified the staged drawer, System Updates and Inquiries selected icon rows and isolation. Anonymous live, exact main/stage and stable staging visitor/admin checks returned 401. Auto publish is off; publication and the TypeScript major review remain pending.
### 2026-12-25 — Review contrast across TinaCMS settings and apps

- DALAYON requested a full review of the editor settings and Apps after the System Updates disabled-button correction. Audited the native Tina editor, collection and section controls, Global Settings, Policies, Privacy & retention, System Updates, Inquiries, Klaviyo, Netlify Forms and Bookings. Corrected faded disabled labels and controls, strengthened low-contrast borders and form field colors, and retained clearly distinguishable status and action colors. Explicit light control color schemes keep the custom light dashboards consistent with either system appearance preference. Changes are scoped to the administration UI.
- Added rendered contrast checks to the isolated editor compatibility suite, including disabled control variants for provider-authenticated apps, native editor controls, policy dates, privacy form fields and System Updates. Local focused Chromium checks passed across all 11 Global Settings categories plus Policies, page settings, collections, mobile navigation, provider app controls under both OS appearances, and the isolated editor compatibility suite. Text samples met 4.5:1 and disabled dashboard buttons 7.12:1. Interactive dashboard borders met 3:1. Astro diagnostics: 209 files, zero errors, warnings or hints. Main `376a151` passed exact QA `51792093549` and Netlify private Ready deploy `6b2e6ed6d91bcbadfe2c48e9`. DALAYON signed in and rotated only the superseded manual TinaCloud origin. Hosted owner checks passed navigation, Home and Global Settings disabled save/reset and undo/redo, legal input labels and boundaries, original color-palette swatches, Pages filter/row controls, both Draft status badges, Privacy & retention, Inquiries list and internal QA detail/menu, Klaviyo connection (List verified), Netlify Forms and Bookings tabs/history. Preparation `51792143323` produced `1383d7dc1141b060e0a03c3652a63a464f19c55a` with byte-identical previously approved package and lock files. Combined QA `51792188921` passed. Owner approval `51792640829` advanced only `cms-updates` to `8fd214974aef83e061c2fa5b7df132203714285e` with exact candidate tree `048049fcb2591fd12f234ee40716bc28232ac363` and prior stage history retained. Exact stage QA `51792706797` passed and private stage deploy `6b2e700d1a070a17a7ab8a94` reached Ready. DALAYON visually verified all four Apps retain provider isolation, privacy fixture statuses and readable disabled Start review/New privacy request, and System Updates shows Tests passed, Preview verified and Includes current main. Anonymous live, stable stage and both exact private previews returned 401 for visitor/admin. Auto publish is off, published `e4a078c` remains unchanged, TypeScript major review and separate release approval remain pending.

### 2026-12-25 — Improve System Updates disabled control contrast

- Corrected the disabled button palette in the System Updates dashboard after DALAYON reported unreadable labels in private staging. Both primary and secondary disabled buttons use opaque dark gray text `#43516a` on `#eef2f7`, with a gray border `#7b8ba3` (text contrast 7.12:1 and border contrast 3.08:1 against fill). Hover changes now apply only to enabled controls. Active buttons, links, status badges and disabled control behavior are retained.
- Added a rendered contrast regression to the existing editor compatibility suite and stabilized the previously observed transient duplicate-date-field selector wait. The change affects the dashboard appearance and test reliability. Local editor compatibility QA passed. Corrected main `fcc3dfe` passed exact QA `51789266045` and private Netlify deploy `6b2e697f22a166122fad315f` reached Ready. DALAYON verified owner sign-in and rotated only the superseded manual TinaCloud preview origin. Preparation `51789331364` produced `f2f606ebfb9f690d5fb9bcda06508d7a72bd6fd7` with byte-identical package and lock files to the previously approved dependency candidate. Combined QA `51789388637` passed. Owner approval `51789912333` advanced only `cms-updates` to `d526ce9446625e8bb8ff7338ba8fac23f36b0f11` with exact candidate tree `d82e7ef742b6db65bdc0a329243f63ba00cb8f04` and prior stage history retained. Stage QA `51789967985` passed and deploy `6b2e6ad20bf2d6ec23dd5766` reached Ready. DALAYON visually verified all three disabled labels on the stable stage, then refreshed the dashboard to Tests passed, Includes current main and Preview verified. Anonymous live and private main/stage visitor and admin requests returned 401. TypeScript 7 remains pending, main dependency files are unchanged and publication remains on hold.

### 2026-12-25 — Approve verified Update All batch and retest private staging

- DALAYON approved exact candidate `536d9d549fbd2d76f84329c5653b5befcce25633` for private staging. The owner ran approval workflow `51785862926` from main `6cbec0521f17514538f490aab0e5cea4b5bf38a0`, generating stage `631d716b803ed836c43c5a07361c18b02920b9e2`, which preserves prior stage and candidate as parents and uses exact candidate tree `a92514a57f2088696249e30aff941e0c6b23b9b6`. Only the 15 compatible dependency updates from #6 and #7 are included. TypeScript major PR #8 remains pending, with TypeScript 6.0.3 locked. Main and candidate refs remained unchanged. The matching Netlify private branch deployment `6b2e62f73515ac659420f4cd` reached Ready.
- Exact staging QA `51785917647` initially encountered a Playwright strict-locator race while temporarily mounting two identical Effective date inputs during the Tina editor transition. All preceding security, build, visitor and integration checks had passed. The DALAYON owner reran the same exact failed job without changing scripts or branches. Attempt 2, job `160097642317`, passed every required check: 58 System Updates, 15 privacy fixtures, full website desktop/mobile, editor and disposable saves, both policy states, custom margins/buttons, controlled provider fixtures and security. Audit: zero production findings, zero blocking development findings, eight monitored development findings. No actual dependency compatibility issue was found.
- Hosted DALAYON owner retest at the stable stage origin verified both dashboards recognize Approved for private staging, stage Tests passed and current main; the staged dashboard reports Preview verified, with preparation and approval controls disabled. Main dashboard separately reports Preview unverified because no matching Netlify check or deployment status is present in GitHub for `631d716`; the exact Netlify Ready branch and staged editor were verified directly. Inquiries, Klaviyo, Netlify Forms and Bookings all showed their update-QA integration isolation notices. Privacy & retention showed an isolated preview, three fixture retention candidates, zero cases/due/holds, empty register and disabled New privacy request. Both policies are Draft with dates/address pending, both private saved previews rendered and visitor routes showed 404. Staged homepage editor desktop/mobile preview and saved view, hero responsive margins 80/0 desktop and 40/0 mobile, primary /contact/ and secondary /services/ button controls, and visitor Homepage, Services, Work, Contact and Book a Meeting passed. Fictional newsletter and contact demo confirmations succeeded and reset the forms; booking was disabled by design. No real inquiry, subscription, booking, privacy record or content save occurred.
- The earlier private main build `6cbec05` is still Ready; original privately published `e4a078c` and Auto publish off remain in place. Anonymous live, main Ready, stable stage, exact stage and visitor/admin/policy/privacy routes returned 401. The Go-Live Checklist records both approval and final private stage verification, including the main dashboard external-evidence limitation and TypeScript major pending. Separate release approval is required before applying the tested dependency changes to main; no publication occurred.

### 2026-12-25 — Verify final Update All owner dashboard

- Added the approved exact TinaCloud origin `https://6b2e586ab401daeb4168bdaf--dalayon-website-continuum.netlify.app`, authenticated the DALAYON owner and opened System → System Updates on main `6cbec05`. Removed only the superseded manual origin `6b2e51d08d37214a411f53c2` after successful owner sign-in. Verified the new exact origin, live, stable staging and both localhost entries remain in TinaCloud.
- Hosted Update All shows Ready for approval and Tests passed for exact candidate `536d9d549fbd2d76f84329c5653b5befcce25633`, with two included requests (#6 and #7, 15 dependency updates), zero blockers and TypeScript 7 major #8 for separate review. Refresh returned the same current candidate. The Update All button opened DALAYON's successful preparation workflow, the results link opened exact successful combined QA, and Copy candidate SHA pasted the full verified SHA into the trusted approval form. Verified the required unchecked approval checkbox and canceled without running. The individual requests still display their own stale QA state because they were safely reapplied and verified as a combined candidate.
- Netlify exact Ready deploy `6b2e586ab401daeb4168bdaf` remains unpublished, prior deploy `e4a078c` remains privately live, and Auto publish remains off. Main `6cbec05`, candidate `536d9d5` and private staging `289cf04` are unchanged. Anonymous checks on new preview site/admin/System Updates/Privacy & retention and live/stable staging returned 401. The Go-Live Checklist was updated with the verified dashboard and current links. Owner approval of the batch for private staging remains pending.

### 2026-12-25 — Update All with combined verification and owner approval

- Added an owner-only Update All control and combined report in System Updates. The button opens the authenticated DALAYON GitHub preparation workflow, which inventories all open dependency and v4 migration requests, validates each compatible npm proposal and assembles a dependency-only candidate from exact current main. Major releases, schema changes and GitHub Actions updates retain their separate review paths. Conflicting, failed or unverified compatible requests block batch approval.
- The dedicated `cms-update-all` candidate branch is excluded from Netlify previews and builds, including a fail-closed build guard before credential handling. Trusted workflow jobs load only immutable main policy, use metadata and dependency JSON, and never execute candidate packages with a write token. Credential-free combined QA verifies the exact candidate and protects DALAYON custom features through the existing website, TinaCMS, Policies, Privacy & retention, integration and security suites. Added dashboard status, individual included/blocked/excluded items, full test results and an exact SHA approval action that advances only `cms-updates` private staging after revalidation.
- The approval workflow requires explicit GitHub administrator approval after combined QA, and rechecks the current main, exact batch, open requests and QA before any private stage promotion. Final release and publication remain separate owner decisions. No dependency changes are applied to main by these workflows.
- Focused local QA passed all 58 System Updates release, staging and combined candidate fixtures, all 12 audit-policy fixtures, both deployment isolation checks, 207-file Astro editor diagnostics and the isolated full editor browser checks. The existing #6 and #7 dependency file deltas combine cleanly against the current baseline; TypeScript 7 is a separate major update. Exact main `6cbec05` passed GitHub QA `51780471668` and Netlify private candidate `6b2e586ab401daeb4168bdaf` reached Ready. DALAYON owner ran preparation `51780543598`, generating `536d9d549fbd2d76f84329c5653b5befcce25633` from exact current main, with #6 and #7 included, #8 excluded as major and zero blockers. Only package manifest and lock were changed in that isolated candidate. Combined QA `51780591150` passed the full suite, 58 System Updates fixtures, 15 privacy fixtures and audits (zero production and blocking development findings). The GitHub approval form requires the exact SHA and unchecked-by-default approval. It was inspected without dispatching. Private staging, main dependency files and publication remain unchanged. Anonymous final preview visitor/admin/policy/privacy and live/staging routes returned 401. DALAYON approved the exact private preview and the final signed-in retest is verified in the completion entry above.

### 2026-12-25 — Prepare System Updates for TinaCMS v4

- TinaCMS's official v4 progress report describes a new plugin/configuration architecture and unfinished migration tooling. The System Updates dashboard now monitors the stable core release under both `tinacms` and `@tinacms/tinacms` independently of the versions of the individual CLI and GraphQL packages. A scheduled credential-free GitHub workflow checks release availability and the dashboard distinguishes unreleased, preview, verified stable and unavailable states.
- Added administrator-triggered **Prepare TinaCMS v4 migration**. It checks the official latest stable v4 package and current main commit, creates a `cms-migration/v4-<version>` branch without changing dependencies, and safely preserves an existing branch. Unreviewed migration branches and PRs are excluded from Netlify builds. Added an opt-in migration candidate path to the existing trusted staging workflow with explicit owner review, exact registry/lock version, current main ancestry, complete QA, scoped files and protected deployment/data paths. The existing Dependabot route rejects new core majors; v3 compatible updates continue normally.
- Added a migration-specific checklist, private staging and recovery steps, and regression coverage. The actual v4 migration remains dependent on the official released package, migration tools and compatibility review of DALAYON's editor adapters and custom features. Keep Auto publish off and retain the current verified v3 deployment until the migration is explicitly approved and tested.
- The live registry monitor confirmed `tinacms` remains at stable 3.15.4 and no scoped v4 package has a stable latest release. The local suite passed all release/migration fixtures (40 passed, one POSIX shell-specific check reserved for Linux CI), 206-file Astro diagnostics, all website and provider regressions, privacy register tests, responsive System Updates controls and the complete editor QA. The independent audit again reported zero production findings and eight monitored development findings. The local tests simulate the future v4 preparation and staging path without changing the real dependency lock or branches. Private runtime build and exact GitHub QA are being prepared.
- The first private build `a2ab955` reached Ready and its daily monitor workflow was manually verified on GitHub run `51776737863` (no stable release). The first exact compatibility CI exposed indentation handling in the test for Netlify's ignore rules. Corrected the test and ran all eight preparation tests locally, including the actual POSIX shell conditions using the Git for Windows shell. No runtime or privacy behavior was changed by this test correction. The corrected exact candidate `d7fbc3d` passed all 42 System Updates fixtures and the full compatibility run `51777109848`. Private deploy `6b2e51d08d37214a411f53c2` is Ready. DALAYON owner verified the v4 dashboard and existing Apps, Policies and Privacy & retention, and the exact approved origin was rotated. The current core remains `3.15.4`, all nine package rows are current, the migration button is disabled until a stable v4 release, and no migration or dependency changes have occurred. The previous published deploy remains private with Auto publish off.

### 2026-12-25 — Add restricted privacy and retention management

- Added **Global → Privacy & retention** and a link from Policies. The dashboard shows the approved review schedule, read-only inquiry, booking and newsletter candidates, scan coverage and unresolved verification requirements. Record references are provider IDs. Operators verify related activity, consent, client obligations and preservation requirements before deciding the scope of actual provider actions.
- Added a restricted Netlify Blobs case register for access, correction, objection, consent withdrawal, erasure, portability, information and retention reviews. Cases track received and review dates, identity verification, preservation holds, approval or retention justification, evidence across six system groups and activity history. Completion is guarded, completed records are read-only, and concurrent writes are checked. Provider disposal remains manually performed and verified under authorization. Real case data stays out of GitHub.
- Added an isolated synthetic test mode with its own hosted store, local fixture register and no production access from System Updates staging. Added read-only provider inventory and register regression checks and browser workflow coverage to the compatibility suite. The registered business address, both policy dates, provider-specific disposal permissions and retention of contractual, financial, logs and backups, operator assignment and final legal approval remain pending. Both policies remain Draft. No real customer data was changed.
- All fourteen privacy fixtures, Astro diagnostics across 202 files, existing public and provider regressions, and the focused responsive privacy workflow passed. The completion step uses a visible inline confirmation to keep the embedded editor interaction reliable. Netlify auto-publishing is off and the latest private candidate is being prepared for owner retesting.
- The first private candidate's two CI attempts exposed an intermittent stale Tina form after dashboard navigation and a local fixture reset during content hot reload. Dashboard navigation now clears settled, clean stale form registrations only after the matching tool iframe loads. The synthetic fixture register persists within its development process, and its browser test runs before document-saving tests. The new fixture reload regression passes. The corrected private candidate `f15d0f3` passed complete exact-commit CI, and DALAYON owner verified the hosted dashboard, real inventory, isolated candidate intake, legal hold rejection and completed synthetic erasure case `QA-OWNER-PRIVACY-20261225`. A full TinaCMS reload returns to the managed workspace; reopen synthetic mode to resume tests. The synthetic record remained separate and completed. The Go-Live Checklist is updated and the exact approved preview origin rotated. The website remains private and unpublished.

### 2026-12-25 — Apply approved legal information and data-retention schedule

- DALAYON confirmed `Dalayon Continuum OPC` as the legal entity, `dalayonwebsite@gmail.com` as both the privacy and legal contact, Philippines as the governing jurisdiction, separate service agreements and Philippine/international business clients. Updated the simplified Privacy Policy, Terms & Conditions and centralized legal settings with those decisions. The business address explicitly remains pending, effective and last-reviewed dates are unset and both documents remain Draft.
- DALAYON approved the twelve-month retention period for unsuccessful enquiries and inactive bookings from last activity, ninety-day review of unconfirmed signup records, retention while newsletter consent is active, and minimum suppression data to respect opt-outs. The Privacy Policy records those periods and keeps the actual implementation and other necessary retention categories pending. Added the owner/admin retention and privacy request procedure to README, including targeted review and deletion across Forms/Blobs, Gmail, Cal.com/Google, Klaviyo, backups and exports. No automated or real-data deletion was performed.
- Verified the DALAYON Klaviyo Email → Tracking configuration in the owner browser. Email open, email click and email-to-website tracking are enabled. The website code contains no Klaviyo Analytics snippet, and the Privacy Policy now discloses the configured email measurement and distinction for website tracking. Review applicable consent requirements and provider arrangements before launch, including international clients. No Klaviyo tracking settings were changed.
- Verified both actual local policy saved previews render the approved details and revised wording. The shared readiness helper reports exactly four outstanding review groups for each draft: official address, effective date, last-reviewed date and unresolved owner-review copy. Neither policy is ready. The Go-Live Checklist records confirmed inputs, the approved retention schedule and remaining operational and legal review work. A new private Ready candidate is being prepared with auto-publishing off.
- Commit `0486526066baaf59a777c39278df9e84362e2569` reached Netlify Ready candidate `6b2e40ab8b04cbc4a1437cf7` without detected exposed secrets. The full local compatibility suite and exact GitHub run `51768076923` passed. With fresh owner approval, authorized the exact candidate Site URL and verified DALAYON owner sign-in before removing only `6b2e2d2c6212f1063f703ffb` from TinaCloud Site URLs. The live, stable staging and localhost URLs remain.
- Hosted owner review verified native company/contact/jurisdiction fields, the intentionally empty address, both Draft records and four review items each, saved policy contents and retention section navigation, 390 px mobile and desktop editing, and visitor homepage with zero public policy links. Both visitor policy URLs returned 404. Anonymous requests to the candidate, live and stable staging origins returned 401 for the homepage, both policy URLs, admin and Policies, and Netlify showed the prior published commit `e4a078c` with Auto publish off. No actual records or policy visibility changed. Updated and read back the [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) with the new verified candidate and current pending requirements.

### 2026-12-25 — Simplify the standard website policy drafts

- Prepared shorter local versions of both policy drafts in their existing ten-clause layouts, preserving the two canonical routes and draft visibility. The revised Privacy Policy summarizes the verified contact, scheduling and newsletter data flows in plain language. The revised Terms & Conditions proposes general website-use terms and separate service agreements for paid client work. No unconfirmed legal fields or dates were entered.
- Reviewed the actual integration paths. Netlify Forms and Blobs, Gmail, Cal.com, Google Meet and Klaviyo process or retain the relevant records. No public analytics or advertising script was found in the project, although provider-specific tracking, cookies, agreement details and log retention still need confirmation. Archiving an inquiry does not automatically delete its connected records.
- Proposed owner-review starting points for an implemented retention schedule: twelve months since last activity for unsuccessful enquiries and inactive bookings, ninety-day review of unconfirmed newsletter signups, confirmed subscriber records while consent remains active, and minimal suppression data to preserve opt-outs. Retention of client work, financial and legal records, provider logs, backups, security incidents and legal holds needs documented confirmation and an operational deletion/review process. These are proposals and are not currently automated retention commitments.
- Awaiting owner input for registered entity, official address, privacy/legal contacts, governing jurisdiction, separate paid service agreements and client markets before finalizing the wording. Keep both drafts unpublished. The currently authorized Netlify Ready candidate `6b2e2d2c6212f1063f703ffb` continues to show the previously verified review drafts until revised content is pushed and a new private candidate is tested.
- Both revised local saved previews returned HTTP 200 and contained the new wording. Full isolated `npm run qa:update` passed: generated Tina schema, Astro diagnostics (193 files, no issues), draft public exclusion, approved-policy fixture, missing-metadata build rejection, hosted adapter preview isolation, mocked provider checks, Policies editor and existing Apps/System Updates regression checks. The simplified text remains in the local working tree to consolidate confirmed legal inputs into the next private release candidate.

### 2026-12-25 — Verify hosted Policies and rotate TinaCloud preview access

- With DALAYON's approval, added the exact private candidate origin `https://6b2e2d2c6212f1063f703ffb--dalayon-website-continuum.netlify.app` to the TinaCloud project Site URLs. Owner sign-in succeeded, then the superseded manual QA origin `6b2e1867712a7e1c65510e0d` was removed. The live origin, stable `cms-updates` origin, and localhost:3000 and localhost:4321 remain authorized. No token or permission group was changed.
- Signed-in owner QA verified Policies navigation and refresh, both Draft records with seven review items each, native content and date fields, publish-readiness panels (nine Privacy and eight Terms issues), desktop and 390 px editor previews, saved standalone policy drafts and representative section jump links. The shared Legal information form and native Policies shortcut worked. Invalid synthetic email values in both legal contact fields prevented Save; both were reset without saving. Canonical policy action menus were disabled in Pages while normal page actions remained accessible.
- Verified both draft policy footer destinations in saved previews and the draft privacy notice beside contact, booking and newsletter. The contact notice successfully opened the saved Privacy Policy. No real inquiry, booking, subscription, policy edit or legal settings save was made.
- Reconfirmed remote main `4e4ae8b65a75232d1e749f8f91132a6f773839bb`, both policy documents remain drafts, all policy dates and five shared legal fields are unset, and exact GitHub QA run `51757546814` passed. Anonymous homepage, both policy URLs, admin and Policies requests returned HTTP 401 on both candidate and live origins. Netlify candidate remains Ready, the previous live commit is `e4a078c`, and Auto publish is off. [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) updated to verify hosted technical work while retaining legal/content, domain and final approval requirements.

### 2026-12-25 — Centralized Policies settings and legal review drafts

- Added Global Settings → Policies, a dedicated dashboard with independent Privacy Policy and Terms & Conditions statuses, native Tina editors, saved previews, review requirements and Legal information settings. The two policy filenames stay fixed. Shared company/contact/jurisdiction fields and each policy's effective and last review dates are optional during drafting; owner review is required before making either ready.
- Prepared both complete DALAYON drafts using the website's confirmed enquiry, booking, newsletter and hosting workflows and official Philippine legal references. Unknown entity, address, contacts, retention, commercial terms and related legal decisions remain owner review items. Both policy documents still have draft visibility enabled, and shared legal data remains unconfirmed.
- Approved policy routes, sitemap membership, footer links, and privacy notices are derived from the saved policy status and validated fields. A policy marked ready with missing content, confirmation markers, or invalid metadata blocks the build. Private editor and standalone previews allow review; the actual website must continue to exclude both drafts. Policy QA is included in System Updates for future upgrades.
- Local tests include generated Tina lock compatibility, 193-file Astro diagnostics, draft and synthetic-approved public builds, mobile and desktop route and link checks, both policy form flows and disposable saves, existing Apps and provider checks. No publication was requested. Retain the exact private manual QA origin for the Ready candidate, and leave owner legal approval, final domain, and release approval pending.
- Runtime commit `4e4ae8b65a75232d1e749f8f91132a6f773839bb` reached Netlify Ready deploy `6b2e2d2c6212f1063f703ffb`. Exact GitHub Actions run `51757546814` succeeded. Local public QA verified 14 draft-mode visitor routes and 524 link instances, plus 16 synthetic-approved visitor routes and 613 link instances across 1440 and 390 px. The incomplete approval build was rejected. Repeated focused editor suites verified both written policies, metadata and legal saves, fixed document actions, native Admin routes, responsive dashboard, integration Apps and System Updates. One repeat Windows run timed out on the legacy System Updates alias during Tina's URL polling; the exact-commit focused rerun and CI passed. This timing issue is independent of the Policies routes.
- In the DALAYON owner account, the private candidate's visitor homepage, contact fields, booking embed/fallback and both unapproved visitor routes were checked. Anonymous HEAD requests for the candidate homepage, both policy URLs, admin and Policies returned 401. Netlify showed the prior published commit `e4a078c`, and Auto publish remained off. The new admin login attempt returned TinaCloud's exact Site URLs authorization error. Approval was requested to rotate the existing manual preview origin `6b2e1867712a7e1c65510e0d` to the new candidate. The [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) records verified implementation, the pending hosted access check and both pending legal approvals.

### 2026-12-25 — Verify GitHub security and actual update promotion

- In the DALAYON owner browser verified all three Advanced Security switches On: Dependency graph, Dependabot alerts and Dependabot security updates. The dependency graph listed 1,760 packages and the newly enabled alerts page initially displayed zero open alerts. Independent `npm run qa:audit` passed with zero production findings, eight temporarily accepted development findings, zero blocking or other findings. Keep the exception monitored until a tested upstream fix.
- Started the built-in npm Check for updates from GitHub Dependency graph → Dependabot → Recent update jobs. Version update `1823021190` and rebase `1823021216` succeeded; PR #6 refreshed against exact current main `d566622789738f671644f47eba23362c1f113cb7` to `6bd56b359c295a8a20bf9b85ab255d732f16ad90`. Git comparison was 1 ahead, 0 behind, two dependency-only files changed; `@astrojs/sitemap` upgraded 3.7.6 → 3.7.8. [Candidate QA run 51750023734](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51750023734) passed. Grouped PR #7 also rebased and passed [QA 51750178706](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51750178706); it was not staged. PR #8 TypeScript 7 remains blocked by its incompatible peer range.
- The hosted dashboard displayed Prepare private staging with the exact passing SHA. Dispatched [Stage System Update run 51750489577](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51750489577) from main via the dashboard link in the DALAYON browser. The workflow succeeded, advanced only `cms-updates` to `289cf048f779e737df0973115eeaaa99cb3d225d` with parents baseline and candidate, and dispatched [exact staged QA run 51750524964](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51750524964). It passed all 35 policy/status tests, 188-file Astro diagnostics, 14 page routes at two viewports, 524 links, two editor navigation cycles, draft save and controlled provider checks. Independently verified identical candidate/staged trees, unchanged main and PR head, and only dependency versions changed compared to main.
- Netlify automatically built the trusted branch update as Ready private deploy `6b2e20830df05b152392dae4` for exact `289cf04`; all build stages completed and no exposed secrets detected. Stable owner-signed-in staging showed matching commit, tests passed, includes current main and preview verified with exact QA link. Checked Apps isolation, mobile homepage editor and saved standalone preview with draft Privacy Policy, staged visitor homepage, contact demo, disabled booking and local-only newsletter confirmation using a synthetic example.invalid address. Anonymous HEAD returned 401 for live, stable staging, staged permalink and main Ready origin. No production contact, subscriber, booking or published deploy was created. The first actual update promotion is verified. Updated and read back the existing [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit), preserving the remaining launch and accepted-risk requirements.

### 2026-12-25 — Standalone System Updates and owner access follow-up

- Moved System Updates from Apps into a dedicated System section of the main TinaCMS navigation. Its canonical editor route is `/_cms/system-updates`; the previous authenticated URL remains compatible. The four integration Apps retain their existing navigation and isolation. Focused editor QA passed both navigation cycles, main-menu selection, separate active System navigation, exact four Apps links, legacy alias, mobile/desktop preview, saved draft preview and persisted draft save.
- Updated the System Updates dashboard with prominent next actions, visible update requests and QA reasons, explicit staged candidate SHA and workflow controls when a current candidate passes, private editor/site links, security settings and release history. DALAYON approved configuring the verified owner identifier for staging and rotating the final preview origin. The production publication remains on hold.
- DALAYON owner verified the exact final main runtime `e1d4fcd` in private deploy `6b2e1867712a7e1c65510e0d`. Added its TinaCloud origin and removed the superseded manual staging permalink after login verification. The owner opened the separate System section and dashboard, ran manual refresh, opened the four integration Apps and checked the Klaviyo Email List connection. Final mobile homepage editor, saved standalone homepage and draft Privacy Policy passed; content remains in draft where applicable.
- Copied the authenticated owner’s existing verified identifier through the protected dashboard and saved it under Netlify TINA_FOLDER_OWNER_ID for exact branch cms-updates without changing production or other context values. Baseline staging `1b59a63` passed [CI 51747080539](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51747080539) and Netlify private deploy `6b2e1a49cbf37edd612fbf23` was Ready. Signed-in stable staging showed Tests passed, Preview verified and Includes current main; all four integration app notices remained isolated. Verified anonymous HTTP 401 on live, staging, and the final Ready candidate.
- First main CI found a transient partial draft JSON read; fixed the QA runner to retry parsing within the original bounded save window and passed focused browser retest. QA-only main commit `d566622` intentionally skipped Netlify so the tested runtime remains `e1d4fcd`. [Main CI 51747039614](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51747039614) passed. The first approved Dependabot rebase on PR #6 produced `3e7a4c7` and [passing QA 51746337793](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51746337793). The second approved refresh after the QA-only fix had no Dependabot reaction or reply after more than 11 minutes of monitoring. PR #6 remains on `3e7a4c7` / older base `e1d4fcd`; no current-main candidate staging was performed. See the [approved rebase request](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/6#issuecomment-8059694757). Guided the owner to the GitHub Dependency graph, Dependabot alerts and Dependabot security updates switches, all still Off at review. Updated the Go-Live Checklist. No production publication or merge occurred.

### 2026-12-25 — System Updates application and update QA

- Added the owner/admin-gated System Updates app with live npm stable release checks, locked package versions, Dependabot requests, exact-commit GitHub QA, staging evidence, security advisory status, review links and update history. It provides trusted workflow, review and rollback links while keeping approval in GitHub and Netlify.
- Added weekly grouped Dependabot updates, secret-free GitHub Actions QA, and administrator-dispatched staging of the exact tested Dependabot candidate on `cms-updates`. The staging workflow validates current main, candidate SHA and successful required checks, preserves branch history and dispatches read-only QA. The existing TinaCMS Zod advisory is monitored as a temporary scoped exception, and new high/critical findings or any production advisory block QA.
- Created `cms-updates`, verified its TinaCloud index, authorized the exact stable private origin, and created a branch-scoped read-only content token with leak protection enabled. Stored it under `CMS_UPDATES_TINA_TOKEN` in the Netlify `cms-updates` branch context only, with a harmless default for other contexts. The staging build uses its own token and never indexes search with production credentials. Preview contact/newsletter forms are demo-only, booking requests and live app actions are disabled, and the branch deploy excludes application event/scheduled functions.
- Full compatibility suite passed in an isolated workspace. Astro checked 188 files with zero errors, warnings or hints. Both 15-page builds, 14 public pages at desktop/mobile with 524 link checks, SEO, draft visibility, form behavior, staging isolation, Gmail worker, five TinaCMS Apps, and a disposable saved draft and standalone preview passed. Controlled Netlify, Gmail, Klaviyo and Cal.com fixtures passed. The deliberate broken-link injection exited 1 as expected. All staged-candidate and audit-policy tests passed. Hosted Netlify and GitHub Actions verification follows the integrated commit. No publication was performed.
- GitHub Actions passed on main `1ba772f` ([run 51741806369](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51741806369)) and staging `29da695` ([run 51741810951](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51741810951)). The initial staging scan rejected a shared placeholder; the build now excludes it. Corrected transient CI navigation and verified two full Apps cycles. Netlify staged deploy `6b2e10d685f3c0facab986b2` was Ready and unauthenticated requests returned 401.
- Rotated the manual TinaCloud origin to `https://6b2e10d3463b22e33561395f--dalayon-website-continuum.netlify.app` with DALAYON approval. Removed the preceding manual QA origin after signed-in testing. The live site, localhost entries, and stable `cms-updates` origin remain trusted. The owner opened the homepage editor and all five main Apps. System Updates showed the nine stable Tina packages current, eight monitored development findings, passing current staging CI, and actual npm PRs. The manual refresh worked. Inquiries loaded existing conversations, Netlify Forms loaded verified submissions, Bookings returned no upcoming meetings, and Klaviyo verified Email List. No new records were submitted.
- The stable staging TinaCloud sign-in and homepage editor worked; the four integration Apps returned the isolation notice. The visitor contact route displays “Demo only. No inquiry is sent” and Book disables requests. The staging System Updates gate requires the same verified owner ID (TinaCloud omits the owner role); authorization for branch-specific configuration is pending.
- Dependabot opened actual npm updates #6, #7 and #8. #6 QA passed against an earlier main; #7 and #8 failed and are held. Corrected the dashboard to withhold staging preparation unless current main, exact PR/QA base and candidate ancestry all match. All 35 policy and dashboard fixtures and 188-file Astro diagnostics passed. A real candidate promotion requires the current tested head, and the GitHub Dependency graph, Dependabot alerts and security updates are still disabled pending owner action.
- Final baseline `9ac0d12` (main) and `7dcc5e5` (cms-updates) passed [main CI 51743237288](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51743237288) and [staging CI 51743264543](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51743264543). Both Netlify builds are Ready, main deploy `6b2e136e532129e0ff464b45` (unpublished) and staging `6b2e137cbadec4d8b0aa3b76` (private). Anonymous HTTP HEAD returned 401 on the live, stable staging and final Ready origins. The owner browser rendered the final homepage, production-contact inputs and booking calendar; the latest stable staging mobile editor, saved standalone homepage and draft Privacy Policy also opened. Final exact manual QA origin `https://6b2e136e532129e0ff464b45--dalayon-website-continuum.netlify.app` still requires authorized rotation before the signed-in final System Updates retest.
- Dispatched [controlled stale PR #6 test 51743588906](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/51743588906) from the verified owner browser. The workflow rejected the outdated candidate before any write with “The candidate must target the current main commit.” Verified remote main, cms-updates and PR head were unchanged. Actual successful promotion requires a fresh candidate. Updated and read back the [Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit), including the two final CI runs, verified technical controls, pending owner settings and temporary Zod risk acceptance. No publication, merge, inquiry, subscription or booking was performed.

### 2026-12-25 — Launch-readiness follow-up

- Prepared the six replacement homepage section labels, discovery CTA heading and paragraph, and legal-review inputs in the existing Go-Live Checklist. They await owner approval. The existing internal prototype announcement is preview-only and its retirement is an owner decision.
- Configured privacy policy links in the inquiry, booking, newsletter, and footer components. The unapproved policy is available through a labeled draft link in live and saved Tina previews. Normal visitor links are only enabled when the policy is marked ready. A disposable approved-policy fixture confirmed all five link placements and their destination, including a generic homepage inquiry. The real legal document remains a draft.
- Prevented indexing of builds on the implicit Netlify subdomain until a final domain is configured. A custom production domain or explicit SITE_URL enables canonical metadata and the XML sitemap. Excluded editor routes and 404 from indexing and configured the admin X-Robots-Tag. Four static and editor-configuration builds and eight origin scenarios passed, including the 14-route sitemap and social metadata tests with a synthetic custom origin.
- Refreshed the dependency audit. Production dependencies reported zero findings. The eight TinaCMS development dependency findings still trace to Zod 3, and no compatible patched release is available within the current Tina dependency ranges. Astro diagnostics passed across 176 files with no errors, warnings, or hints. The Gmail push worker rebuilt successfully. Domain, sender authentication, hosted Gmail worker provisioning, and formal acceptance of residual security issues remain pending.
- In the DALAYON owner browser, the prior Ready build's mobile visual editor reported seven outstanding homepage fixes. Klaviyo list access verified Email List; Inquiries, Netlify Forms, and Bookings loaded. Netlify confirmed e4a078c remains published with Auto publish off; unauthenticated requests to both the prior Ready and live origins returned HTTP 401. No new inquiry, signup, or booking record was submitted.
- Netlify built `b76a4b2` as private deploy `6b2dfac826d8a645e8b80a18` and showed **Ready, not published yet**. The post-processing log detected both form schemas and the contact `shopify-store-url` field. The owner browser opened the new homepage, Contact, and Book. Calendar availability and the fallback contact link loaded. The provisional robots.txt omitted the sitemap and the actual homepage HTML contained `noindex` with no canonical link. Unauthenticated requests to both the new Ready and live origins returned 401.
- The new standalone preview requires sign-in. The new admin login returned “This site address isn't allowed” because the new private origin has not yet been added to TinaCloud Site URLs. The exact new origin is `https://6b2dfac826d8a645e8b80a18--dalayon-website-continuum.netlify.app`. The previously trusted `https://6b2def68b0a466bc5acc4a6d--dalayon-website-continuum.netlify.app` remains configured. Rotate the exact origins with owner authorization and then retest the latest signed-in editor and standalone privacy links. No access settings changed during this follow-up.

### 2026-12-25 — Technical QA remediation

- Registered the shared `contact` form with all fields independently of homepage section visibility, retained existing submissions, and expanded Inquiries to include additional `contact-` forms and Shopify store URLs. Fixed the phone country selector's accessible name and the Booking fallback link. The 15-page build and mocked form registrations, delivery payloads, searches, and provider fixtures passed.
- Rendered the Services finder in the live editor, saved preview, and visitor route through the same component. Moved its behavior into the layout's conditional script to restore the regular spacing between the finder and the closing CTA. Verified the four choices and 20–35 px gap at 320, 390, 768, and 1,440 px.
- Added shared section anchor calculation, Rich text link checks, unfinished-copy detection, a loading indicator for Publish readiness, and accessible labels for Tina's native fields. The local editor reported seven unfinished homepage fields and two on the Privacy Policy draft. Checked current visitor anchor IDs, Brand and Hero controls, and the Services finder in its live editor. The content files retain their existing approval status.
- Made newsletter acknowledgment independent of subscriber status and kept consent checks and deduplication server-side. Uncertain provider calls may retry on a distinct verified signup after a 30-minute cooldown. Mocked retry, concurrency, consent, legacy-record, and privacy checks passed. Actual newsletter delivery through the new event handler requires a published build.
- Added favicon and sharing-image fallbacks using the site's existing provisional DALAYON mark. The approved brand assets, social profile links, draft content, and legal copy remain for the team to confirm. The Netlify pre-launch toolbar can be minimized in the owner browser during QA.
- Updated compatible Astro and Tina releases and patched vulnerable transitive packages. The dependency audit reported zero production dependency findings and eight remaining high-severity package findings originating from TinaCMS's Zod 3 dependency. Its current supported dependency range has no patched release. Avoid overriding Tina's major Zod API version without upstream compatibility. The static build and dependency API smoke tests passed.
- Gmail worker bundle and mocked receiver, scheduled execution, reconciliation, and retry tests passed. The published-only Netlify schedule and Cloud Run push prerequisites remain to verify. The owner chose to keep GitHub public for now, so draft case-study exposure remains pending. No publication, domain registration, billing change, or content approval was performed.
- Netlify successfully built `e2599f7` as private deploy `6b2def68b0a466bc5acc4a6d`. Post-processing detected both the `contact` and `newsletter` form schemas and included `shopify-store-url`. One approved inquiry showed the thank-you dialog, became a verified Netlify submission, delivered the Gmail notification to the Contact Inquiry label, appeared unread in TinaCMS Inquiries, and cleared its unread badge when opened. The submitted Shopify URL appeared in both TinaCMS Inquiries and Netlify Forms.
- In the new owner-signed-in editor, Klaviyo reported List verified, Bookings loaded, Brand inputs had accessible labels, Homepage readiness reported seven fixes, and the live Services finder changed its link while the inspector was off. The Services standalone preview opened correctly. The Booking fallback and phone label also passed in the hosted visitor view. Both Netlify preview toolbars were dismissed for this browser. Added the exact new Site URL and removed the prior private QA origin with the owner's approval, keeping the live and both localhost origins.

### 2026-12-17 — Add Margin controls to all sections

- Reused **Margin** below **Padding** across page, article, header, and footer sections. Each section offers **Desktop top**, **Desktop bottom**, **Mobile top**, and **Mobile bottom** with 0–100 px inputs. A blank desktop value adds 0 px. Blank mobile values inherit their matching desktop values, and explicit 0 overrides inheritance. The existing Hero breadcrumb placement and spacing between bordered panels still apply.
- Verified all 69 section template entries in the TinaCMS schema across Homepage, Pages, Case studies, Blog, Header, and Footer. Compared 36 visitor and saved preview layouts at 390 and 1,200 px. Section geometry, existing margins, and sticky header behavior matched the baseline. Verified the Margin panel placement in 11 TinaCMS section editors. The controls use existing values and zero defaults.
- Changed and restored responsive margins in the live local editor for eight page and article section types and all five Header and Footer section types. Verified desktop inheritance, explicit mobile zero, full widths, and sticky header behavior. Multirow changes affect the section and leave its individual rows at their existing spacing. The Header and Footer files matched their starting contents.
- Astro diagnostics and the 15-page production build passed.

### 2026-12-17 — Match the bottom margin on every discovery CTA

- Extended the homepage’s **80 px desktop** and **40 px mobile** bottom margins to the nine other **Ready for your next step?** sections on About, FAQ, Process, Services, the four Shopify service pages, and Work. Each section keeps its existing copy and links. Other Rich text sections retain their existing margin settings.
- Verified all ten matching sections in the local visitor and saved previews at 1,200 and 390 px, plus the Margin controls in the Services and Work TinaCMS editors. The 15-page production build passed. The changes are local and unpublished.

### 2026-12-17 — Add Rich text margins and space below the homepage CTA

- Added **Margin** below **Padding** for Rich text, using the existing desktop and mobile top and bottom fields with pixel units. Blank desktop fields add 0 px. Blank mobile fields inherit the corresponding desktop value, and explicit 0 overrides it. Existing gaps between panels still apply.
- Set **Desktop bottom** to 80 px and **Mobile bottom** to 40 px on the homepage’s **Ready for your next step?** section. Verified both values in the visitor homepage and saved preview, and checked that About and Services still use 0 px. In TinaCMS, verified the live gap, the blank and zero behavior, and restoration of both values without saving. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Apply the full homepage layout across pages

- Applied the homepage’s inset Hero, wide pill navigation, Service cards, bordered content panels, and closing CTA treatment across 20 standalone page templates where those sections exist. Moved the existing Blog heading into its Hero and used Book’s existing page title for its Hero above the calendar. Existing copy, links, section order, forms, and visibility stayed intact. The custom 404 keeps its existing content and HTTP status.
- Reused **Layout → Frame → Bordered panel** for FAQ, Multirow, Blog posts, Featured work, Project listing, Contact form, and Booking. The Services finder uses the same frame in its original location.
- Applied the same inset introduction to Blog and Case Study details that start with Story. The reading column, article metadata, body, and Work return link use their existing content. Verified the five saved article drafts at 390 and 1,200 px, plus Blog and Case Study examples in the live TinaCMS editor and both color modes.
- Compared headings, links, anchors, forms, and accordions on all 36 visitor and saved page routes. Checked their 390 px Light and Dark layouts and exercised the finder, FAQ, Process jump links, and booking calendar mount. Checked regular page headings at 320 px and the desktop Service cards at 1,200 px. Verified six specialized Frame controls in TinaCMS. The booking page’s existing fallback **Send an inquiry** link still points to the hidden homepage form. The current visible inquiry form is on Contact.
- Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Apply the closing CTA layout across pages

- Applied the homepage’s Rich text **Inset panel** frame to 15 existing closing sections, including the service and company pages, Contact, the 404 template, and four draft pages. Matched the Brand and On brand palette, compact spacing, desktop button row, and full-width mobile controls. Each page kept its own copy, button labels, destinations, and button styles. Pages without a closing action received no new section. Home retains its separate numbered panel.
- Compared the full source documents before and after, apart from the updated closing sections’ Layout and Appearance values. Chrome checks passed on all 12 visitor routes and their saved previews at 390 and 1,200 px in Light and Dark. The Services finder stays above its CTA and still changes its destination. Verified draft actions in saved previews and the Services and Contact settings in TinaCMS at 390 px. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Separate panel 06 from the homepage discovery call

- Set **06 / PROPOSED SECTION** to **Final discovery CTA** using the first reference’s planning copy and the existing Bordered panel. Placed the **Ready for your next step?** Rich text section immediately below it with the original booking intro and both links. Its rounded green background uses **Layout → Frame → Inset panel** and the Brand and On brand appearance settings. On mobile the buttons still fill the content width.
- Verified the separate sections, both pill jump links, both button destinations, and the existing Light and Dark palettes. Checked the visitor homepage and saved preview at 320, 390, and 1,200 px. In the TinaCMS live preview, verified the panel order, the single numbered label, the Frame option, and the full-width mobile buttons. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Add full-width mobile discovery buttons

- Added **Rich text → Layout → Full-width buttons on mobile** and enabled it for **Ready for your next step?**. On mobile each Button block has its own row and fills the width inside the section padding. The desktop layout follows the existing Direction setting.
- Verified the visitor homepage and saved preview in Chrome. Both buttons fill the panel content width at 320, 390, 430, and 639 px. At 640 and 1,200 px they display side by side at their natural widths. The booking and sitemap links were verified, and About retains its existing button widths. Switching the setting off and on in TinaCMS updated the 390 px live preview. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Place the homepage discovery buttons side by side

- Added **Buttons side by side** to the existing Rich text **Layout → Direction** setting and selected it for **Ready for your next step?**. Adjacent Button blocks share a row beneath the copy and wrap when space is limited. Each button keeps its own label, link, and style controls.
- Verified the homepage and saved preview in Chrome. **Book a Discovery Call** and **View all pages** sit side by side at 430 and 1,200 px and stack at 320 and 390 px. Their destinations are `/book/` and `/sitemap/`. The About panel still uses its stacked layout. In TinaCMS, switching Direction updated the live preview, and clicking the Discovery button opened its own settings. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Match the Selected work review panel

- Matched the homepage wireframe using a bordered Multicolumn panel, an editable **05 / PROPOSED SECTION** label, and three responsive Service cards. **Review content** in TinaCMS controls the approval heading, introduction, and draft card list. **Card appearance** controls padding, corner radius, background, and border for Service and Bordered cards. Layout retains its existing column and gap settings.
- Added the existing Castor Spell, Sundae N Co, and Hard Hat articles as local draft records. Review cards open their saved draft previews. Visitor pages use the neutral cards and public destinations. Client names, final copy, and assets remain pending approval.
- Verified local TinaCMS live editing and draft navigation in Chrome. At 1,200 px, the panel is 1,152 by 427 px with 16 px gaps, matching the reference. At 390 px, the cards stack without overflow in Light and Dark. Visitor routes served the neutral cards and returned 404 for the three draft URLs. Astro diagnostics and the 15-page production build passed. The draft names are absent from the static output. The changes are local and unpublished.

### 2026-12-16 — Control the homepage panel label styles

- Added **Label style** to Rich text **Eyebrow** blocks and Multicolumn sections. Each label has a font size from 8 to 48 px, a site palette color, and a custom hex override. Blank size and default color use the existing section styling.
- Compared all six homepage label defaults in Chrome at 390 and 1,200 px in Light and Dark. In TinaCMS, verified size and palette changes on both panel types, wrapping at 48 px on mobile, custom hex overrides, and invalid-size feedback. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Add editable labels to the six homepage panels

- Added **01 / PROPOSED SECTION** through **06 / PROPOSED SECTION** above the six headings. The Rich text panels use their existing **Eyebrow** blocks. The Multicolumn panels use **Content → Text above heading**. The bordered panel style gives each label the small uppercase treatment from the reference.
- Checked all six rendered labels and their jump links at 320, 390, and 1,200 px in Light and Dark. In TinaCMS, edited and restored one Rich text label and one Multicolumn label in the live preview. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Build the stacked homepage panels

- Added **Layout → Frame → Bordered panel** to Rich text and Multicolumn. Used it for six homepage panels after the service grid, covering discovery, the four services, who DALAYON helps, its approach, selected work, and booking a call.
- Selected work contains three editable placeholders with links to existing public examples or service details. The named client case studies are in private review drafts pending approval.
- Checked panel layout and pill navigation at 320–1,440 px, both themes, the Selected work destinations, and the existing forms. In TinaCMS, switching between **Default** and **Bordered panel** updated Rich text and Multicolumn live. The saved preview shows 35 px between the panels at 1,200 px. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Make the Hero italic font editable

- Added **Hero → Typography → Italic heading font** with **Default for this Hero**, **Use heading font**, and the site’s font choices. The control targets italic words in **Content → Heading**. The homepage default uses Instrument Serif, and the standard brand Hero default uses Source Serif 4.
- Verified font selection and default restoration in TinaCMS. Checked desktop and mobile font rendering, theme colors, and the plain heading font on Home, Services, and Contact.
- Astro diagnostics and the 15-page production build passed. The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Build the homepage’s four service cards

- Updated the homepage Multicolumn section to **Four ways we can help.** It uses the new **Service cards** choice in **Layout → Column style**. Each column uses **Text above heading** for its Service label, the reference’s checklist-supported description, and its existing service destination. The Pill buttons row picks up the new section heading.
- Verified the style and editable labels in the live TinaCMS preview. Chrome checks passed for four columns on desktop, two on tablet, one on mobile, all four links, and Light and Dark. At 1,200 px, the cards measured 276 by 291 px with 16 px gaps. Astro diagnostics and the 15-page production build passed.
- Confirmed the inset Hero’s italic typeface is Instrument Serif from CSS. Its wording and italic formatting come from the TinaCMS Heading field. The service-card changes are local and unpublished.

### 2026-12-16 — Add pill background and border colors

- Added **Pill background color** and **Pill border color** under **Template → Pill buttons → Appearance**. Each has site palette choices and a custom hex override. The default pill fill is transparent, and the default border follows the site palette.
- Verified live palette changes, hover, transparent borders, custom hex overrides in both themes, and palette restoration after clearing the overrides in TinaCMS. Checked the default colors on Home and Services in Light and Dark at 390 and 1,440 px. Astro diagnostics and the 15-page production build passed.
- The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Add settings to the Pill buttons section

- Added **Layout**, **Typography**, **Appearance**, **Padding**, and **Margin** to **Template → Pill buttons**. Editors can set width, desktop and mobile alignment, gap, button text size, section background, pill text color, and responsive top and bottom spacing.
- Verified the controls in the local TinaCMS preview, including independent mobile values and margin inheritance. Compared the default pill positions, colors, wrapping, and destinations on Home and Services at 390 and 1,440 px in Light and Dark.
- Astro diagnostics and the 15-page production build passed. The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Name the jump-links section Pill buttons

- Renamed the TinaCMS section to **Pill buttons** in the outline and in **Add section → Navigation**. The visitor navigation uses **On this page** as its accessible label and each pill uses its target section’s heading.
- Regenerated the Tina schema lock. Verified the name in the local outline, settings, picker, and preview inspector. Checked public jump destinations and keyboard focus. The 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Make the jump links an editable section

- Added **Template → Add section → Navigation → On this page**. The section uses the existing pill design and builds links from visible section headings. Editors can move, hide, or remove the row in the outline. Section anchors remain available independently of the row.
- Inserted the new section after the Hero on the homepage and the 15 other pages or drafts that previously displayed the automatic row. Compared 82 pill labels and destinations against the previous output across 24 visitor and draft routes. Verified mobile wrapping in both themes, native anchor focus, and add, move, hide, show, and the empty state in the local TinaCMS editor. Astro diagnostics and the 15-page production build passed.
- The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Position breadcrumbs above the banner

- Added **Global Settings → Breadcrumbs → Position** with **Below header** and **Above banner**. DALAYON uses **Above banner**. The trail sits directly above a leading Hero and follows the inset panel’s edge. The Hero’s configured top margin sits before the trail. Pages without a leading Hero show the trail at the top of the content.
- Verified both positions and visibility in the local TinaCMS editor. Saved each position and checked Home and Services across visitor, visual, and saved views before restoring **Above banner**. Chrome matched the homepage trail to the panel edge from 320 to 1,920 px. Astro diagnostics and the 15-page production build passed. The changes are local and unpublished.

### 2026-12-16 — Label Hero margin units and add global breadcrumbs

- Added a visible **px** suffix beside each of the four Hero Margin inputs. Verified the suffixes, keyboard stepping, range validation, explicit zero, and blank mobile inheritance in the local TinaCMS preview.
- Added **Global Settings → Breadcrumbs → Show breadcrumbs**, enabled by default. The Home link and current page name appear below the header. Verified live and saved on/off behavior on Home and Services across visitor pages, the visual editor, and saved previews. The 390 px preview passed in Light and Dark. Restored the enabled setting after the local save test.
- Astro diagnostics and the 15-page production build passed. The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Add responsive Hero margins

- Added **Hero → Margin** directly below **Padding**, with separate desktop and mobile top and bottom values from 0 to 100 px. Desktop defaults to 0 px. Blank mobile values follow desktop, and an explicit 0 removes the corresponding mobile margin.
- The controls apply to both Hero frames. In the local TinaCMS preview, verified desktop edits, independent mobile values, explicit mobile zero, and inheritance after clearing a mobile value. No test edits were saved. Chrome checks confirmed that the margins change the exterior gap without changing the Hero’s width or internal padding. The bottom margin adds to the spacing before the jump links.
- Astro diagnostics and the 15-page production build passed. The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Add the homepage’s inset banner

- Added **Homepage → Template → Hero → Layout → Frame** with **Inset panel** and **Default**. The homepage uses the rounded panel with the reference’s copy, lime italic emphasis, and two buttons. Its existing section width, colors, typography, media and links remain editable. Existing Hero sections use the default frame when the new field is blank.
- Checked the local homepage at 320, 390, 768, 1,194, and 1,440 px. Both themes, both CTA destinations, the saved TinaCMS preview, and the full-width Heroes on Services and Contact passed. The TinaCMS visual editor switched from **Inset panel** to **Default** and back without saving. Astro diagnostics and the 15-page static build passed. The static build uses the inset frame only on the homepage.
- The changes are local and unpublished. Hosted verification is pending a deployment.

### 2026-12-16 — Match the reference announcement bar and header

- Added the screenshot’s lime internal notice to the editable TinaCMS Announcement bar and set it to **Preview only**. Local development, the visual editor, and saved previews show the notice. The static visitor build excludes it.
- Matched the white header, lowercase DALAYON wordmark, 5% desktop gutters, left-aligned navigation, mint theme switch, dark-green booking button, and full-width divider. The mobile header keeps the collapsible menu and both actions.
- Verified the local layout at 320, 390, 768, 1,440, and 2,503 px in Chrome, including dark mode, the booking destination, and the TinaCMS visual and saved previews. Astro diagnostics and the static build passed. All 15 production pages exclude the internal notice. The changes are local and unpublished.

### 2026-12-15 — Make the global theme controllable in TinaCMS

- Added **Global Settings → Theme** with **Default appearance** and **Show theme toggle**. The site defaults to Light with the switch visible. Visitor preferences apply while the switch is enabled. The header switch in the visual and saved previews applies a temporary preview choice.
- In the [local TinaCMS Theme panel](http://localhost:4321/admin/index.html#/~/_cms/settings), verified the preview switch with the inspector on, live settings updates, and a save round trip to the visitor site and saved preview. Restored Light with the switch enabled after testing. The Tina schema lock contains the new settings. Astro diagnostics and the static build passed. Hosted verification is pending deployment.

### 2026-12-15 — Match the wireframe’s global dark palette

- Applied the wireframe’s neutral backgrounds to the visitor site, including charcoal Hero and closing panels, white italic Hero text, and dark header, card, field, finder, and form-feedback surfaces. The configured light colors and green footer match the light and brand treatments selected for the site.
- The booking calendar loads the visitor’s theme and refreshes its own palette on a switch before the visitor enters the iframe. An active calendar keeps its appearance and booking progress because the hosted palette is applied during load. Verified the two visible calendar palettes, reload persistence, rapid mobile toggles, and preservation after date selection in local Chrome. [Cal.com inline embed instructions](https://cal.com/help/embedding/embed-instructions).
- Verified the palette and light restoration across all 15 visitor routes at 1,440 px and 390 px, including persistence across navigation and reload. The saved TinaCMS preview uses its configured light colors. Astro diagnostics and the production build passed. The work is local and unpublished.

### 2026-12-15 — Group the header navigation and booking controls

- Set **Header → Main header → Menu → Position** to **Left** so the navigation sits beside the logo. The existing Header links entry for /book/ renders as the primary action beside the light/dark toggle on the right. The link label and destination are still managed in Header links.
- On narrow screens the two actions wrap together to a right-aligned row beside or below the brand and Menu control. Increased the section jump offset for the taller sticky header at smaller widths.
- Checked 320, 390, 640, 768, 1,024, and 1,440 px in the local preview. Verified the six menu links, a single booking action, light/dark keyboard operation and persistence, the booking route, section jump clearance, and the saved TinaCMS preview. Astro diagnostics and the static build passed. The change is local and unpublished.

### 2026-12-15 — Complete the original wireframe’s layouts and visitor interactions

- Matched the review wireframe’s brand mark, heading treatments, breadcrumb, booking CTA, full-width layout, and Services, Company, and Resources footer groups. The internal review notice and Sitemap draft links are available in the local visitor preview. The existing TinaCMS sections and field definitions still author the page content.
- Added visitor light and dark modes, native section jump links, and the Services finder. The finder reads the existing linked service cards and is included in the saved Services preview. The Contact page now has full name, work email, Shopify store URL, optional phone, and message fields. It uses the homepage’s registered Netlify contact form and opens the editable confirmation after a successful response. The real 404 route renders the recovery content with HTTP 404.
- Checked 13 visitor routes at 1,440 px and 390 px, including section targets, light/dark persistence, finder choices, the no-send inquiry preview, and the 404 recovery path. Verified the saved Services preview and the three client drafts in the review worktree. Astro diagnostics and the production build passed. The static output includes 404.html, one registered contact form, and no draft routes.
- Client case studies, team and recruitment copy, legal pages, the public changelog, and the privacy contact are pending approval. Hosted inquiry delivery remains to be verified for release. The site remains local and unpublished.

### 2026-12-15 — Build the original DALAYON page wireframe

- Built the original interactive HTML’s page structure in the main checkout. Used the DALAYON Information Gathering Checklist for service, company, project, and delivery copy. Home and Services now link to four standalone Shopify service pages. Our Work has separate featured, evidence, and related-service sections. Process, Contact, FAQs, and Sitemap are available in the local visitor preview.
- Kept the full-width header, Hero banners, and both footer rows. Used only existing TinaCMS content and settings. The service finder uses linked Multicolumn cards, and the Contact page leads to the existing booking page or homepage inquiry form.
- Team, Careers, Changelog, Privacy Policy, Terms, Inquiry Confirmation, and Page Not Found are editable TinaCMS drafts. The last two are layout drafts for review alongside the existing form feedback and Astro fallback. The HTML prototype’s theme switch and automatic section jump menus require controls outside the current content settings.
- The Castor Spell, Sundae N Co, and Hard Hat case studies are draft previews in the separate review worktree on port 4322. The main site’s Work page contains no named client stories. Public case studies, visuals, and performance claims require clearance.
- Verified 13 local visitor routes at 1,440 px and 390 px, including the service links, Sitemap, FAQ, and Contact-to-inquiry path. Opened all seven main draft previews and three client draft previews. Checked that the static build excludes these drafts and preserves the existing contact and newsletter form names. Astro diagnostics passed.
- Pending DALAYON review includes public service names and scope, corporate statements, team and hiring copy, policy and terms, client story permission, and the monitored inquiry inbox. The work is local and unpublished.

### 2026-12-15 — Set both footer rows to full width

- Set **Footer → Main footer** and **Footer → Policies and links** to **Full width with gutters** using their existing Layout settings.
- Verified that both rows align with the header gutters on Home and Services at 1,440 px, 768 px, and 390 px. The footer’s discovery link still points to /book/. The update is local and unpublished.

### 2026-12-15 — Apply the DALAYON wireframe and set full-width layouts

- Applied the wireframe’s Home, Services, Our Work, and About content, shared navigation, and palette to the main checkout from the review worktree. Discovery uses the existing /book/ route. The named case study is available in the separate review worktree pending client permission.
- Set Header → Main header → Appearance → Width to **Full** and Homepage → Hero → Layout → Section width to **Full width with gutters**. The content uses existing TinaCMS sections, blocks, and settings.
- Restarted the [main local preview](http://localhost:4321/) so Astro picked up the updated standalone pages. Checked the full-width header and hero with matching gutters at 1,440 px, 768 px, and 390 px, the mobile menu, Services-to-Discovery navigation, About, Our Work, and the [TinaCMS homepage preview](http://localhost:4321/_cms/home). The static build and Astro diagnostics passed.
- Pending review covers service names and scope, corporate copy, publication permission for a case study, and the monitored inquiry inbox and privacy notice. The work is local and unpublished.

### 2026-12-15 — Add Link styling to editorial buttons

- Navigation buttons in Hero, Slideshow, Rich text, Image with text, Multicolumn, Multirow, and Video support **Primary**, **Secondary**, and **Link** with the existing destination controls. The Hero’s second button has its own style. **Link** displays underlined text. Contact and Email signup also support the style and keep their submit actions.
- Checked the settings and previews in isolated Chrome at desktop and 390 px. Saved and reloaded a test page, checked its website links and missing-destination filtering, and submitted both forms in local preview. The Tina schema build and Astro diagnostics passed. The static build retained the saved button styles and destinations. Hosted verification is pending deployment of these changes.

### 2026-12-15 — Verify social platform icons on the private Ready deploy

- Confirmed that GitHub `main` and Netlify deploy `6b211f3750656579ef48b37b` point to commit `26e70b2`. Netlify showed this deploy as **Ready to publish** and `e4a078c` as live. The staged homepage and editor returned HTTP 401 when signed out.
- Rotated the TinaCloud Site URLs entry from deploy `6b20eb59812053d4169bfd97` to `6b211f3750656579ef48b37b`. Confirmed that the production URL and both localhost entries are still listed. Signed in to the new preview as the DALAYON owner.
- Added unsaved Instagram and Facebook profiles with `#`. The hosted editor showed both dimmed logos in desktop and mobile previews and reported no publish readiness issues for the test entries. Discarded the entries and confirmed **Save footer** was disabled after reload. The staged homepage footer contained neither test profile. The deploy remains unpublished.

### 2026-12-15 — Show platform icons for social placeholders

- The TinaCMS footer preview shows a dimmed platform icon when a profile uses `#` and **Link label** names a supported platform. Other labels use the generic icon. The public footer and standalone saved preview show complete links.
- Isolated Chrome verified the Instagram and Facebook icons on desktop and at 390 px, the fallback for a custom label, and persistence after saving and reloading. All four public routes omitted the placeholders and kept the valid HTTPS profile. Astro diagnostics and the static build passed. Hosted verification is pending deployment.

### 2026-12-15 — Show dimmed social placeholders in the visual editor

- A visible social profile with `#` shows a dimmed link icon in the TinaCMS editor iframe. The icon uses the saved label when available and has no destination. The public footer and standalone saved preview show complete social links.
- Local Chrome verified the placeholder on desktop and at 390 px, replacement with a working HTTPS link, profile order, and persistence after saving and reloading. Home, Work, Blog, and Book a Meeting kept the valid link and omitted the placeholder. Astro diagnostics and the static build passed. Hosted verification is pending a deploy of these changes.

### 2026-12-15 — Allow anchors and social-profile placeholders

- Regular TinaCMS links accept `#` for the top of the current page and anchors such as `#contact` for a matching section. A social profile can save `#` as a placeholder and stays hidden in the public footer until it has a valid HTTPS URL.
- In an isolated local Chrome session, saved both regular anchor values and verified they navigated on the site. Saved and reloaded a social placeholder, verified it stayed out of the footer, and confirmed that an invalid HTTP profile URL still showed an error. Publish readiness fixtures, Astro diagnostics, and the static build passed. Hosted verification is pending a deploy of these changes.

### 2026-12-15 — Verify the ready social-profile fix on Netlify

- Confirmed the user’s `main` push `bf38f32` finished as [Ready deploy `6b20eb59812053d4169bfd97`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?vv=deploy&vvDeploy=6b20eb59812053d4169bfd97). Netlify still showed `e4a078c` as live, and the new preview’s admin returned HTTP 401 when signed out.
- Rotated TinaCloud’s private QA origin from deploy `6b20df5aeeb5701c73de04d9` to `6b20eb59812053d4169bfd97`. Verified that the new origin, production URL, and both localhost URLs are listed.
- In the signed-in private editor, an incomplete profile URL showed the HTTPS error and disabled **Save footer**. Correcting it restored Save and displayed the Instagram link in the footer preview. Discarded the unsaved test and refreshed the editor after Reset left the panel blank once. The saved footer reopened with Save disabled. Hosted saving was left for approved content.

### 2026-12-15 — Fix the TinaCMS social-profile freeze and audit the site

- Reproduced the editor freeze after adding a social profile and pasting a URL without its HTTPS scheme. Prevented repeated validation of unchanged field metadata. **Add profile** now focuses the labeled **Profile URL** field, which shows invalid input inline and lets the editor correct it.
- Chrome verified the add and preview flow at desktop and 390 px, plus invalid URL recovery, two saved profiles, persistence after reload, and validation in Global Settings. Astro diagnostics and the static build passed.
- Logged the website and TinaCMS coverage, remaining issues, and hosted checks in the [QA audit](QA-AUDIT.md). The audit used isolated content for saves. The fix remains local.
- A fresh isolated Chrome retest verified that an incomplete URL stayed out of the footer, two profiles persisted after reload, and a third profile with a custom label saved at 390 px. All three links appeared in order on Home, Work, Blog, and Book a Meeting.

### 2026-12-15 — Prepare the sitewide social profiles

- Made **Footer → Policies and links → Social media links → Profiles** the editing path for official HTTPS profile URLs. Recognized platforms supply labels automatically. Custom labels, ordering, and hidden entries use the existing social block.
- Added social URL and label checks to **Publish readiness**. The public footer displays complete, visible profiles and keeps the social area hidden while it is empty. Existing manually labeled entries remain supported.
- Astro diagnostics and the static build passed. In an isolated local TinaCMS session, an Instagram test profile previewed at desktop and 390 px, persisted after saving and reloading, and rendered on Home, Work, Blog, and Book a Meeting. Fixtures also verified custom labels, invalid URLs, legacy links, display order, and hidden entries. Official DALAYON URLs and hosted preview verification are pending.

### 2026-12-15 — Confirm the Klaviyo domain prerequisite

- DALAYON confirmed it has no registered domain. Updated the [go-live checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) to record domain registration as the first step for Klaviyo sender authentication. Hosted Gmail sync has its separate Google Cloud billing and Netlify credential prerequisites.

### 2026-12-15 — Set the release order for the remaining QA

- DALAYON wants the draft-stage setup complete before publication. The [go-live checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit) now requires verifying Klaviyo sender authentication and hosted Inquiries background Gmail sync on the private build before seeking publication approval. The live newsletter signup test follows approved publication.

### 2026-12-15 — Explain the remaining go-live checks

- Added the purpose of sender authentication, background Gmail sync, and the live newsletter test to the [DALAYON Go-Live Checklist](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit). Background sync keeps TinaCMS Inquiries current while the editor is closed and can be deferred if the team monitors Gmail directly.

### 2026-12-15 — Record remaining setup and recheck Gmail push

- Created the [DALAYON Go-Live Checklist — Remaining Setup](https://docs.google.com/document/d/1z4x_MSWO5jg1KfJ4ue4X1yJenIXn22_jRlBMb9x3-zQ/edit). The DALAYON Netlify team Domains page lists no domains, and the site uses the default Netlify hostname. Klaviyo sender authentication awaits DALAYON's root domain, DNS access, and sender address.
- Rebuilt the Gmail push worker with `npm run build:gmail-push`. [Google Cloud Billing](https://console.cloud.google.com/billing/linkedaccount?project=responsive-seat-517311-q6) shows no billing account linked to the Gmail OAuth project and no available account in the signed-in inventory. Netlify still lists the team as Free with only the owner. Hosted push awaits billing and a DALAYON-scoped credential for Netlify Blobs.
- Netlify confirmed `a4ee1e0` remains unpublished and live commit `e4a078c` remains locked.

### 2026-12-15 — Record the owner-account handover plan

- DALAYON confirmed the owner account will cover day-to-day TinaCMS editing. Removed the non-owner collaborator check from the [QA audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit). Verifying the receiving account's owner access is part of the handover after project completion.

### 2026-12-15 — Verify booking cancellation and the Draft filter on the Ready build

- On [Ready deploy `6b20c57f5d3c553d699b6c0a`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b20c57f5d3c553d699b6c0a) at `14d98a7`, the owner approved an internal Discovery Call for December 17, moved it from 10:00 to 9:00 a.m. Philippine time, and canceled it with the optional reason blank. TinaCMS showed **Booking canceled**, listed the replacement under **Canceled**, and showed no upcoming meetings.
- On the same signed-in editor, created one disposable draft on `main`, confirmed the old filename in **Draft**, renamed it through the native Pages list, and verified the Draft filter showed exactly one row under the new filename without a manual reload. Deleted the draft and verified both filenames were absent. The cleanup commit `a4ee1e0` has the same file tree as the tested commit.
- [Clean follow-up deploy `6b20c7ef9dc2579762dc275a`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b20c7ef9dc2579762dc275a) is Ready and unpublished. Its admin opened in the authorized browser and returned HTTP 401 when signed out. Replaced the previous Ready origin in TinaCloud with this exact private URL. Netlify confirmed live commit `e4a078c` remains locked.
- Updated the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit) with both signed-in results.

### 2026-12-15 — Stage the booking and Draft filter fixes

- Squash-merged [PR #5](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/5) into `main` at `14d98a7`. The reviewed branch passed private QA, and its final file tree excluded the disposable drafts and temporary Netlify branch overrides.
- Netlify built [deploy `6b20c57f5d3c553d699b6c0a`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b20c57f5d3c553d699b6c0a) from that commit. The build is Ready and unpublished. The private admin opened in the authorized browser and returned HTTP 401 when signed out.
- Added `https://6b20c57f5d3c553d699b6c0a--dalayon-website-continuum.netlify.app` to TinaCloud Site URLs and removed the previous private origin ending in deploy ID `6b1f9cf9b47ffe0a1a948db6`. Verified the new entry, the live URL, and both localhost entries in the allowlist.

### 2026-12-15 — Verify the hosted Draft filter after rename

- On [private PR #5 deploy `6b1ff50de30f6507c5375b7d`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ff50de30f6507c5375b7d), confirmed the original test page appeared in the Draft filter, renamed it from the native Pages list, and returned to the filter without manually reloading. The filter showed exactly one copy of the test page under the new filename.
- Deleted the disposable draft and verified both filenames were absent from the Bookings branch and `main`. Removed the temporary TinaCloud Site URLs entry. The exact preview returned HTTP 401 when signed out and remains unpublished. Live commit `e4a078c` remains locked.
- Recorded the pass in the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit) and removed the hosted Draft filter retest from the outstanding list.

### 2026-12-14 — Fix optional booking cancellation and refresh draft status

- TinaCMS sends a neutral host cancellation reason to Cal.com when the optional field is blank. The dialog shows the default wording, and a supplied reason still takes precedence. The request remains limited to the selected booking.
- The Pages, Blogs, and Case studies lists now read missing metadata directly from Tina when the native rows are newer than the separate page index. The lookup keeps the status and visibility filter usable after create or rename.
- Added the private Ready-build TinaCloud Site URLs rotation to the handoff workflow. Netlify auto-publishing stays off during verification.
- Astro diagnostics and the static build passed. A Cal.com fixture covered blank and whitespace-only inputs, a supplied reason, and repeated cancellation. An isolated TinaCMS browser test kept the page index stale throughout. Draft status resolved after create and rename without a manual reload, and the Draft filter included the renamed row.
- [Draft PR #5](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/5) uses the existing Bookings preview environment. On [private deploy `6b1ff16926ea86b502a1fb89`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ff16926ea86b502a1fb89), one internal Discovery Call was approved, moved from 10:00 to 11:00 a.m. Philippine time on December 16, and canceled with the reason blank. It appeared under Canceled and no longer appeared under Upcoming.
- The same hosted editor's build log confirmed TinaCloud was connected to `codex/calcom-bookings`. A disposable page showed Draft after creation and after renaming without a manual reload. The filtered list initially retained the old filename. The follow-up fix verifies matching rows against Tina before retaining them, and the isolated regression with the index held stale confirmed only the renamed draft appeared. The hosted draft was deleted, and both paths were absent from the branch and main.
- The preview returned HTTP 401 when signed out. Removed its temporary TinaCloud Site URLs entry after the tests. It was a pull-request preview, so the previously approved Ready URL remains in place until a replacement Ready build is tested. Netlify did not publish the preview or unlock live commit `e4a078c`.
- [Deploy `6b1ff4b99f8a4bdac54eb587`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ff4b99f8a4bdac54eb587) built the stale-row follow-up at `48dc0ff`. Netlify reported Ready in the pull-request preview context, no publication timestamp, and HTTP 401 for the signed-out editor. The follow-up was verified in the isolated browser test.
- Updated the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit) with the verified results and the remaining checks.

### 2026-12-14 — Remove completed checks from the open QA list

- Updated the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit) to remove completed checks from **Findings and remaining checks**. The open list retains the reproduced blank cancellation and draft-status issues, hosted editor verification, Klaviyo sender authentication, hosted Gmail push, and the post-publication newsletter smoke test. Completed results are recorded in the change log below. No release actions were taken.

### 2026-12-14 — Complete the private booking and editor QA pass

- On [Ready deploy `6b1fe14c82d7a8db28f55746`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fe14c82d7a8db28f55746) (`faee3dd`), the internal Discovery Call moved from Pending to Upcoming after approval and rescheduled from 10:00 to 11:00 a.m. Philippine time on December 16. Cancellation with the optional reason blank returned “Cal.com could not confirm the change” and left the replacement booking Upcoming. Retrying with an internal reason moved it to Canceled. No test meeting remains Upcoming. The blank-reason failure is open.
- In the signed-in hosted editor, Pages search and Draft filtering found Services. The mobile and standalone saved previews rendered, and opening Newsletter Subscribers cleared the Klaviyo badge. The temporary TinaCloud Site URL was removed after QA. Netlify confirmed the Ready deploy is unpublished, the signed-out admin URL returned HTTP 401, and live commit `e4a078c` remains locked.
- In an isolated checkout of the same commit, draft creation, save and reload, rename, deletion, empty-folder actions, media upload and persistence, and the 390 px preview passed. The status briefly showed a dash after create and rename, then showed Draft after reload. Cleaned up the disposable content and upload. Fixtures passed role permissions, per-admin badge isolation, and Cal.com, Klaviyo, and Netlify Forms pagination. Hosted editor writes target `main` and were left out of this test. Hosted non-owner access remains unverified.
- Updated the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit). Open checks also cover hosted Gmail push and a post-publication newsletter smoke test. The Klaviyo Gmail sender still needs an aligned sending domain.

### 2026-12-14 — Merge newsletter confirmation feedback into main

- Prepared [PR #3](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/3) by removing the private QA branch's Netlify build overrides. The release includes the signup dialog's follow-up checks and the distinction between a captured form and a request accepted by Klaviyo. Private test evidence and the prior Ready-build result are recorded below.
- Astro diagnostics and the static build passed. GitHub confirmed PR #3 merged at `faee3dd`. Netlify marked deploy `6b1fe14c82d7a8db28f55746` Ready and unpublished. The existing live build remains locked.
- Updated the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit) with the merged release, the private confirmation tests, the Gmail delivery timings, and the outstanding sender authentication issue. Verified the document's PR, deploy, and preview links after saving.

### 2026-12-14 — Keep checking for newsletter confirmation acceptance

- If the first status check is still processing, the open signup dialog now checks the same attempt again without resubmitting the Netlify form. It switches to **Check your email to confirm** when the status endpoint reports that Klaviyo accepted the request. Closing the dialog cancels further checks.
- A captured form without a recorded Klaviyo acceptance stays in the processing state. Local browser checks covered immediate and delayed acceptance, an unconfirmed request, closing the dialog, and an existing subscriber. The static build and the captured-versus-accepted status check passed.
- On [private deploy `6b1fd85ff6e2db15e909c72c`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fd85ff6e2db15e909c72c) at 8:05 p.m. Philippine time, the approved signup displayed **Check your email to confirm**. Netlify Forms recorded one verified `newsletter` submission for the test address.
- Gmail Inbox and Spam showed no confirmation by 8:14 p.m. Philippine time. The message appeared in Inbox later. Its headers place sending at 8:05:04 p.m. and Gmail acceptance at 8:16:17 p.m., an 11-minute, 13-second delay. Confirmed the original link and verified the exact test address joined Klaviyo’s Email List as its fifth member.
- Gmail reported a DMARC failure for the default `@gmail.com` sender on the delayed message and on two earlier messages that arrived promptly. Klaviyo has no branded sending domain configured. The headers identify the delivery delay but do not establish its cause. An aligned sender requires a domain DALAYON controls. Netlify kept the preview unpublished and `e4a078c` live and locked.
- A fresh approved retest at 8:24 p.m. Philippine time displayed **Check your email to confirm** and added one verified `newsletter` submission. Klaviyo sent the email at 8:24:46 p.m. and Gmail accepted it at 8:24:48 p.m., about six seconds after signup. Confirmed the opt-in and verified both test addresses in **Email List**, which had six members. Gmail still reported DMARC failure for the fresh message. The account sender and website publication settings stayed as configured.

### 2026-12-14 — Verify the newsletter on the Ready to publish build

- On [Ready deploy `6b1fcfff4719d273c0f67264`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fcfff4719d273c0f67264) at 7:20 p.m. Philippine time, submitted one approved test address through the homepage Email signup block. Netlify Forms showed the matching verified entry under `newsletter`. Its verified count increased from four to five.
- Gmail Inbox received **Confirm Your Subscription** about four seconds after submission. The page displayed **We’re processing your signup**. After confirming, Klaviyo showed the exact test address in **Email List** and recorded **Subscribed to Email Marketing** at 7:21 p.m. The test address remains subscribed. Function logs did not identify which deploy handled the verified event. The additional-block test with the updated handler is recorded below.
- Netlify confirmed the staged build remains Ready and unpublished, and `e4a078c` remains live and locked. The staged homepage returned HTTP 401 when signed out.

### 2026-12-14 — Merge newsletter QA PR #2

- Prepared [PR #2](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/2) for main by removing its temporary Work-page form and Netlify build overrides. Verified both files match main. Corrected the README to reflect that all public Email signup blocks use the same Klaviyo list and double opt-in.
- GitHub confirmed PR #2 merged into `main` at `aae4a7b`. Netlify marked the resulting deploy `6b1fcfff4719d273c0f67264` Ready and unpublished. The live deploy remains locked. The verified private test is recorded below.

### 2026-12-14 — Verify an additional newsletter signup through Klaviyo opt-in

- Created the approved **DALAYON Newsletter Preview QA** key with Lists, Profiles, and Subscriptions access. Saved it as the secret `KLAVIYO_PRIVATE_API_KEY` and set `KLAVIYO_LIST_ID` to Email List on the exact `codex/newsletter-private-qa` branch only. Rebuilt [draft QA PR #2](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/2) at `440bb0d`.
- At 7:07 p.m. Philippine time, the approved retry showed **Check your email to confirm** and Netlify Forms recorded one verified `newsletter-work` submission. Gmail received **Confirm Your Subscription** in the Inbox. Confirmed the link and verified **Subscribed** on the exact test profile at 7:08 p.m. Klaviyo’s **Email List** increased from two to three members. The test profile remains subscribed for QA evidence.
- Updated and read back the [QA audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit). Netlify returned 401 to signed-out access, confirmed `e4a078c` remains live and locked, and showed release `288a7fb` Ready and unpublished.
- Recorded the QA result on `main`, which already contains the newsletter fix at `288a7fb`. The temporary test form and branch configuration were isolated in PR #2 during testing. The handoff-only commit skips a Netlify rebuild.

### 2026-12-14 — Test an additional newsletter signup on the private preview

- Added a temporary `newsletter-work` block on `/work/` in [draft QA PR #2](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/2). The QA branch built the public site without unrelated integration settings after Netlify’s secret scan flagged inherited placeholders. Netlify detected the test form, and the preview returned HTTP 401 when signed out.
- At 6:51 p.m. Philippine time, one approved internal signup on [private deploy `6b1fc9daab1580a29cf43f31`](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fc9daab1580a29cf43f31) returned HTTP 503 from `newsletter-status` before capture. Netlify Forms showed zero verified or spam submissions for `newsletter-work`. Gmail searches including Spam found no opt-in email, and Klaviyo’s Email List still had two members without the test address.
- Updated and verified the [QA audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit). A retry needs working Klaviyo credentials scoped to a private preview and confirmation that the updated Netlify form event handler processes its submission. The project’s preview credential is a placeholder. Netlify verified `e4a078c` is still live and locked, and the Ready release `288a7fb` remains unpublished.

### 2026-12-14 — Refresh the TinaCMS integration guide and QA audit

- Updated the release snapshot, Klaviyo setup steps, and QA findings in the [TinaCMS Integration Guide and QA Audit](https://docs.google.com/document/d/1n4tXnMI-FHYDmHDPQS8i8i4GWoeyxq4WtaJitjfFDVg/edit). Recorded the staged newsletter fix, the passing build and duplicate-signup fixtures, and the outstanding real opt-in and Klaviyo list membership check.
- Read back the updated guide and verified the staged Netlify deploy link, existing headings, and tables. This update was limited to documentation. The deploy remains unpublished per the recorded release status.

### 2026-12-14 — Connect additional newsletter forms to Klaviyo

- All public **Email signup** blocks now reserve a signup before capture and show the Klaviyo confirmation message after the provider accepts the request. The verified-submission handler recognizes `newsletter` and the generated `newsletter-` form names. Existing Netlify form names, contact forms, and simulated TinaCMS previews keep their behavior.
- The reservation is still keyed by email and list, so a signup on one page blocks duplicates from other signup blocks. Existing Netlify submissions were left in place.
- Astro diagnostics, the static build, and the editor build passed. In the browser fixture, a second signup block on a standalone page showed **Check your email to confirm**. The same address on the homepage showed **You’ve already signed up**, with one simulated Netlify entry and one Klaviyo request. The function fixture also verified duplicate events, existing membership, a definite provider rejection and retry, and filtering out unrelated forms.
- Netlify packaged the updated `submission-created` function on private deploy `6b1fbc627e3ffad7188580da`. The staged homepage rendered the contact and newsletter forms. The deploy is **Ready to publish** and unpublished. The later private QA run above verified an additional signup through opt-in and list membership. [Staged deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1fbc627e3ffad7188580da)

### 2026-12-14 — Rename the TinaCMS app to Inquiries

- Renamed **Apps → Gmail** to **Apps → Inquiries**, including the page heading and title. Existing inbox links still use the same route. **Open Gmail** and **Open in Gmail** still describe the Gmail links they open.
- Astro diagnostics and the editor build passed. The served local route showed the **Inquiries** heading and title and the **Open Gmail** link, with sign-in still required. Verified the **Inquiries** sidebar label on private deploy `6b1f9cf9b47ffe0a1a948db6`. Netlify marked the build ready and unpublished. [Private TinaCMS Inquiries](https://6b1f9cf9b47ffe0a1a948db6--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/website-activity)

### 2026-12-14 — Clarify and validate guest invitations in TinaCMS

- Traced the failed internal invite to Cal.com’s attendee deduplication. It uses the address before the `+` tag, so the approved requester and guest aliases counted as the same inbox. TinaCMS now checks for that conflict before sending and explains how to enter a separate guest address. The invitation continues to update the existing Cal.com booking. [Cal.com guest validation](https://github.com/calcom/cal.diy/blob/main/packages/trpc/server/routers/viewer/bookings/addGuests.handler.ts)
- TinaCMS reports when a guest was added after an uncertain provider response. Astro diagnostics and the hosted editor build passed. Local checks exercised valid guests, same-inbox and exact duplicates, provider rejection, and recovery after Cal.com saves a guest without returning a clear response.
- The unpublished build `6b1f9772fbfc8620d0c1382b` opened the private booking calendar. Submitted one disposable booking for 17 December at 10:30 a.m. Philippine time with a separate, approved requester inbox. In the already trusted private editor `10d94d8`, approved the request and used **Invite guest** to send it to the DALAYON test guest alias. Gmail showed the new invitation addressed to that alias with the correct time, Google Meet details, and calendar attachments. Canceled the booking in TinaCMS and confirmed the matching row in **Canceled** and an empty **Upcoming** tab. The new origin has a pending TinaCloud Site URLs approval for signed-in testing of the revised form.

### 2026-12-14 — Verify booking management on the private deploy

- Added the approved exact `6b1f7b03307eacbdf71e64f2` deploy origin to TinaCloud Site URLs and signed in to the staged editor. The exact origin remains approved for private review. [Staged TinaCMS Bookings](https://6b1f7b03307eacbdf71e64f2--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/bookings)
- The 16 December internal request appeared in **Pending** at 10:00 a.m. Philippine time. **Approve** moved it to **Upcoming**. **Reschedule** moved it to 11:30 a.m. and kept it in **Upcoming**. **Invite guest** returned “Cal.com could not confirm the invitation.” A search across the DALAYON inbox, including Spam, found only the older invitation to the test guest alias. The cause of this invite failure is unconfirmed.
- The 17 December 11:00 a.m. request appeared in **Pending**. **Decline** cleared Pending, and the record appeared under **Canceled**. The first cancellation attempt for the rescheduled booking returned a generic error with a blank reason. A retry with an internal reason succeeded. Confirmed the correct 11:30 a.m. row in **Canceled** and an empty **Upcoming** tab. The cause of the first cancellation error is unconfirmed.
- Netlify still shows `10d94d8` as unpublished and **Ready to publish**, with auto-publishing off and `e4a078c` live.

### 2026-12-14 — Manage Discovery Call bookings in TinaCMS

- Added **Approve** and **Decline** to **Pending**, and **Reschedule** and **Invite guest** to **Upcoming**. Owners and admins confirm each action in TinaCMS. Rescheduling uses Cal.com availability in Philippine time and guest invitations use the existing booking.
- Astro diagnostics, the static build, and the hosted editor build passed locally. The compiled editor passed simulated Cal.com checks for each action, date and slot filtering, conflicts, reschedule recovery after a lost response, duplicate prevention, and owner, event and origin restrictions.
- The staged deploy `6b1f7b03307eacbdf71e64f2` built successfully and remains unpublished. Its private `/book/` opened the Discovery Call calendar and availability. The booking page, admin, and Bookings route returned `401` to a signed-out request. [Private booking page](https://6b1f7b03307eacbdf71e64f2--dalayon-website-continuum.netlify.app/book/)

### 2026-12-14 — Test the staged booking release end to end

- On Netlify deploy `6b1d7ea2286982226857eb10` for `42b3559`, submitted an approved internal test for 16 December at 10:00 a.m. Philippine time. TinaCMS showed the booking in **Pending**. The row opened the right booking in Cal.com, where approval moved it into **Upcoming** on refresh.
- Canceled the test through TinaCMS with an internal reason. The confirmation opened **Canceled** with the matching row, **Upcoming** cleared, and the slot reopened. DALAYON received the request, organizer approval notice, Google Meet invitation, and cancellation email. Netlify remained unpublished.
- The first direct Bookings load after an idle session showed **Sign in to TinaCMS to view this preview**. **Open TinaCMS** restored the session and reopening Bookings worked. No schema popup appeared during the test. The exact deploy origin stays approved in TinaCloud for staged review. [Staged TinaCMS Bookings](https://6b1d7ea2286982226857eb10--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/bookings)

### 2026-12-13 — Open Bookings on Upcoming and diagnose the staged TinaCMS error

- **Apps → Bookings** now opens on **Upcoming**, followed by **Pending** and **Canceled**. Direct links to each tab and the redirect after cancellation retain their selected view.
- Reproduced the staged editor’s schema-validation popup. TinaCloud rejected the Content API request from the deploy permalink `6b1d7a3645fee2097ec9d26a` because its temporary Site URLs entry had been removed. TinaCloud already trusts the primary production URL. The replacement staged origin was approved and its sign-in and booking tabs passed verification.

### 2026-12-13 — Merge the booking app and stage the production build

- Merged [pull request #1](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/1) into `main` as `154186a` after confirming that Netlify auto-publishing was off.
- Netlify finished production deploy `6b1d7a3645fee2097ec9d26a` and lists it as **Ready to publish**. Confirmed that `e4a078c` is still live and auto-publishing is still off. Manual publication is pending the owner's decision.
- On the exact staged production deploy, verified that `/book/` loads Discovery Call availability and opens the request form for a selected slot. Signed in to TinaCMS as the DALAYON owner after temporarily adding the approved deploy origin. **Pending** and **Upcoming** loaded and were empty, and **Canceled** showed both earlier test bookings. Removed the temporary Site URLs entry and confirmed the existing production URL was retained. The build still showed **Ready to publish** and `e4a078c` was still live.

### 2026-12-13 — Add canceled bookings and cancellation to TinaCMS

- Added **Canceled** to **Apps → Bookings**. The tab reads canceled Discovery Calls from Cal.com and keeps their original meeting time in Philippine time.
- Project owners and admins can open **Cancel booking** on a pending or upcoming row, review the selected meeting, and confirm with an optional reason. The server verifies that the booking belongs to the configured Discovery Call and sends a request for the selected booking only. After Cal.com confirms cancellation, TinaCMS opens **Canceled**.
- Astro check and both builds passed. The built editor passed simulated Cal.com checks for both active tabs, canceled history, editor and cross-origin denial, event scoping, duplicate submissions, and recovery after a lost response. Netlify preview `6b1d74b8286982226855930d` for `287cd7d` lists both previously canceled test calls and blocks a new cancellation form for an already canceled call. No new booking was canceled against the live Cal.com account. The preview remains private and the production deploy remains live. [TinaCMS Bookings](https://deploy-preview-1--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/bookings)

### 2026-12-13 — Verify booking status transitions in TinaCMS

- Submitted one internal Discovery Call from the private preview for 14 December 2026, 10:00–10:30 a.m. Philippine time. On refresh, **Apps → Bookings → Pending** displayed the test customer and meeting time. After approval in Cal.com, **Pending** cleared and the same booking appeared in **Upcoming**.
- Canceled the test in Cal.com and verified that the row disappeared from **Upcoming** after refresh and that the 10:00 a.m. slot reopened on the booking page. Netlify still shows the booking changes as a private deploy preview and the previous production deploy as live.

### 2026-12-13 — Restore booking preview access and update the booking layout

- Saved the verified DALAYON TinaCloud owner ID as a hidden Netlify override for `codex/calcom-bookings`. The preview checks the same signed-in owner identity as production. Netlify publishing remains locked.
- The **Book a Meeting** page places the editable Discovery Call details beside the calendar when the section has enough width and above it on mobile and in narrow editor views. Edit the heading, introduction, and Cal.com link in the Booking section. The direct calendar and inquiry links appear below the embed.
- Astro type check and static build passed. Netlify deploy `6b1d700505773ab01d75f683` for `a6f2a9f` is **Ready**. The DALAYON owner opened **Apps → Bookings** and verified that **Pending** and **Upcoming** both loaded from Cal.com and reported no current Discovery Call bookings. Checked the calendar layout on desktop and at 400 and 320 pixels wide, and confirmed that the booking page, admin, and dashboard still return `401` when signed out. The preview remains private and `e4a078c` remains live. [Private booking page](https://deploy-preview-1--dalayon-website-continuum.netlify.app/book/) · [TinaCMS Bookings](https://deploy-preview-1--dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/bookings)

### 2026-12-12 — Add Cal.com Discovery Call bookings

- Added the editable **Book a Meeting** page at `/book/` and linked it from the homepage near Contact. The **Booking** section embeds DALAYON’s 30-minute Discovery Call and offers direct Cal.com and inquiry links.
- Added **Apps → Bookings**. Project owners and admins can view pending requests and upcoming meetings for the configured Cal.com link. Open Cal.com from the app to approve a request or manage its guests.
- Saved **Requires confirmation → Always** for Discovery Call. The link uses DALAYON’s Google Calendar and Google Meet. Saved the approved 365-day key as a Netlify secret for production and the bookings preview branch, with the link ID stored separately. The key expires on **12 December 2027**. [Bookings setup and key renewal](README.md#bookings)
- Astro check and both builds passed. Browser tests loaded the real booking calendar at phone and desktop widths and checked fallback links with the embed blocked. The admin fixture checked anonymous and editor access, the two booking tabs, link scoping, pagination, Philippine time, and provider errors.
- The draft pull request’s Netlify preview passed after the bookings branch stopped inheriting shared placeholders for production-only integrations. Netlify returned `401` to signed-out access, kept the preview private, and left `e4a078c` live. Added `https://deploy-preview-1--dalayon-website-continuum.netlify.app` to TinaCloud Site URLs and signed in to the preview as the DALAYON project owner. [Draft pull request](https://github.com/dalayonwebsite-continuum/company-portfolio/pull/1) · [Private booking page](https://deploy-preview-1--dalayon-website-continuum.netlify.app/book/)
- Submitted a disposable Discovery Call from the preview for 14 December 2026 at 10:00 a.m. (Asia/Shanghai). Cal.com held it for approval. After approval, the attendee’s inbox received a confirmation containing the same Google Meet link shown to the organizer. Cal.com’s Add guests action rejected the second internal Gmail alias. Google Calendar accepted it on the same event and delivered an invitation with the same Meet link. Canceled the test in Cal.com and verified the 10:00 a.m. slot was available again.
- TinaCMS showed **Apps → Bookings**, but the initial preview denied access to the signed-in owner because it had a placeholder for `TINA_FOLDER_OWNER_ID`. The 13 December preview restored and verified access.

### 2026-12-12 — Expand Netlify Forms messages below the submission row

- **Apps → Netlify Forms** now shows a two-line Message preview with a chevron. The full-width panel opens below that submission and shows Subject when supplied, Name, Email, Phone number, the full message, and any other visible website form fields. Newsletter submissions can open their available details too.
- Astro type check, editor build, and the browser fixture passed. Checked the row span, preview clipping, preserved message line breaks, click and keyboard controls, Verified and Spam, newsletter details, and the table at desktop and phone widths.
- Added the approved exact preview URL to TinaCloud. In the signed-in preview, the existing controlled inquiry opened and closed and showed the original subject, name, email, blank phone indicator, and full message. Newsletter details showed the submitted email. Spam listed the two existing contact submissions. Netlify marked `6a4ec5f` Ready and unpublished, anonymous access returned `401`, and `e4a078c` stayed live and locked. [Signed-in preview](https://6b1cfba78180cc37e5685ff7--dalayon-website-continuum.netlify.app/admin/#/~/_cms/apps/netlify-forms)

### 2026-12-12 — Add the Netlify Forms app to TinaCMS

- Changed Gmail's header button to **Open Gmail**. It opens the DALAYON mailbox's Inbox in a separate tab. **Netlify Forms** now appears below Klaviyo and links to the project's Netlify dashboard.
- The owner and admins can browse original website submissions in a read-only table. Filters show counts for **All forms** and each site form, with separate **Verified** and **Spam** views. Messages expand to show submitted details. The app uses the configured project's existing Forms API connection.
- Astro check, editor build, and the browser fixture passed. Checked access restrictions, site and form scoping, counts and pagination, details, mobile scrolling, spam, and both external links. Existing Gmail and Klaviyo checks passed. [Netlify Forms editor guide](README.md#netlify-forms)
- Added the exact `6553fdd` preview origin to TinaCloud for the requested hosted test. Signed in and confirmed Netlify Forms appears below Klaviyo. The preview matched Netlify's nine verified submissions, five Contact and four Newsletter. Both form filters scoped the rows, a controlled contact message expanded, and Spam showed two Contact submissions with zero Newsletter submissions. **Open Netlify Forms** reached the project dashboard and **Open Gmail** reached the DALAYON inbox. The preview remained private and unpublished. [Signed-in preview](https://6b1cf2968d4e0e548cd3e856--dalayon-website-continuum.netlify.app/admin/#/~/_cms/apps/netlify-forms)

### 2026-12-12 — Show new Klaviyo subscribers in the TinaCMS sidebar

- Added a number beside **Apps → Klaviyo** for confirmed, deliverable newsletter subscribers who joined the configured list since the admin last opened **Newsletter Subscribers**. The first check establishes a baseline. The visible sidebar checks every 30 seconds, and each admin's last-viewed time persists across sessions on this project.
- Astro check, editor build, and the local browser and provider fixture passed. Verified new counts across Klaviyo pages, pending and suppressed profile exclusion, permission checks, per-admin clearing when the subscriber list opens, and preservation during a connection failure. The existing Gmail sidebar, search, and folder behavior passed regression checks. [Klaviyo editor guide](README.md#open-apps-in-tinacms)
- Added only the approved `74ae4fb` origin to TinaCloud. Signed in, opened Newsletter Subscribers, and confirmed the count endpoint returned zero against the real list. The local fixture verified a positive badge and clearing with controlled profiles. Netlify returned `401` to unauthenticated access, and the deploy is Ready and unpublished with `e4a078c` still live and locked. [Signed-in preview](https://6b1cef9cd568fee61e53fd6e--dalayon-website-continuum.netlify.app/admin/#/~/_cms/apps/klaviyo)

### 2026-12-12 — Verify search and sorting with two hosted Spam inquiries

- On the signed-in `f9e4560` preview, temporarily used the existing controlled `DALAYON Form Test` and `DALAYON QA` inquiries. Both started in Netlify Verified and TinaCMS Trash and had no linked Gmail thread. Marked only those two as Spam in Netlify and restored them from TinaCMS Trash so they appeared in the Spam list.
- Message search for `DLY-CONTACT-1210-01` returned only the newer inquiry. Case-insensitive sender search returned only the older inquiry. Clearing the search restored both rows and retained the selected sort. Verified both chronological orders and both sender orders against the displayed timestamps and names.
- Returned both inquiries to TinaCMS Trash and Netlify Verified. Netlify Forms displayed its spam-filter feedback when correcting the classification. Both records were verified in their original locations, TinaCMS Spam was empty again, and the Inbox unread count stayed at two. The preview displayed **Private**, and the API confirmed it remained Ready and unpublished with `e4a078c` live and locked. [Signed-in preview](https://6b1ce9bf031565fa03aea026--dalayon-website-continuum.netlify.app/admin/#/~/_cms/apps/website-activity?tab=contacts)

### 2026-12-12 — Verify Gmail search and sorting on the private preview

- Added only the approved `f9e4560` origin to TinaCloud Site URLs. Signed in to **Apps → Gmail** and tested search and sort selection in Inbox, Spam, Archive, and Trash. Inbox and Archive matched text from controlled Gmail replies, and Trash found the controlled sender and reversed the live list between oldest and newest. The empty Spam folder showed its expected empty and no-match states and retained the selected sort when the query was cleared.
- The local fixture seeded two inquiries per folder and passed message and sender search, folder isolation, and all four sort orders. The hosted checks were read-only. The preview showed **Private**, and the Netlify API confirmed it was still Ready and unpublished with `e4a078c` live and locked. [Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ce9bf031565fa03aea026)

### 2026-12-12 — Add message search and sorting in TinaCMS Gmail

- Added **Search messages** and **Sort by** within each original Gmail folder view. Search matches senders, inquiry text, and linked replies across all pages of the folder. Gmail's read-only search can find text beyond the reply preview. The sort menu uses the latest message date or the sender name.
- Astro type check, editor build, and the local browser fixture passed. Checked folder scoping, Gmail search pagination and unrelated message exclusion, sorting, clearing search, returning from an inquiry, a 320 px viewport, and the existing unread and folder actions. [Gmail editor guide](README.md#gmail)
- Netlify marked `f9e4560` Ready and unpublished. Unauthenticated preview access returned `401`, and `e4a078c` stayed live and locked. Signed-in verification is pending approval for this exact preview address. [Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ce9bf031565fa03aea026)

### 2026-12-12 — Restore the Gmail folder tabs

- Reverted the labeled folder filter from `4e86098` at the user's request. The original Inbox, Spam, Archive, and Trash tabs and unread badges are back. The requested controls are for searching messages and changing their sort order within a folder.

### 2026-12-12 — Add a folder filter to TinaCMS Gmail

- **Apps → Gmail** now groups **Inbox**, **Spam**, **Archive**, and **Trash** in a labeled **Filter by folder** control. The current folder is highlighted, and Inbox and Spam keep their unread badges. The filter opens each folder’s first page and preserves the folder links used by conversations, pagination, and refresh. [Gmail editor guide](README.md#gmail)
- Astro type check and the local browser fixture passed. The fixture switched through all four folders, checked which inquiries appeared and which option was selected, and verified unread counts, keyboard use at a 320 px viewport, folder actions, and draft recovery.
- Added the approved `4e86098` preview origin to TinaCloud Site URLs. Signed in and exercised all four filters. Spam showed its empty state, Archive and Trash showed their separate lists, and returning to Inbox kept its unread badge. Netlify showed the preview as Private, Ready, and unpublished and the live deploy `e4a078c` remained locked. [Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1ce5fa8152dca127d856c0)

### 2026-12-12 — Prepare Gmail push for closed TinaCMS sessions

- Built an authenticated Cloud Run receiver for Gmail’s Pub/Sub notifications. It reuses the existing read-only sync and updates only linked inquiry previews. It handles duplicate and out-of-order delivery, retries when Gmail is unavailable or still catching up, and renews the Gmail watch through Cloud Scheduler. The published Netlify schedule remains a fallback. [Setup and verification](README.md#set-up-gmail-push-for-background-sync)
- Astro type check, worker bundle, and local browser/provider tests passed. With the editor closed, simulated pushes updated the stored customer and DALAYON replies before the editor reopened. The customer reply added one unread, opening it cleared the count, and the DALAYON reply left the count unchanged. The worker also rejected an unexpected subscription and mailbox and recovered an expired history cursor.
- Hosted push setup and real mailbox timing are pending. The DALAYON Google OAuth project has no linked billing account and the account list did not offer an existing one. The Free Netlify project only lists its owner and shows **Invite members with Pro**, so a DALAYON-only integration credential was unavailable. Cloud services and credentials were left unprovisioned. Netlify confirmed `32c55f7` is still Ready and unpublished, its preview requires authentication, and `e4a078c` remains live and locked.

### 2026-12-12 — Verify live Gmail folder actions on the unpublished preview

- Added only the approved `32c55f7` preview origin to TinaCloud Site URLs. Tested with the controlled inquiry `910E440F3E53` in the signed-in Gmail app.
- **Archive** moved the inquiry to TinaCMS Archive. A search in the DALAYON Gmail mailbox found the same thread outside Inbox. **Move to Trash** moved it into TinaCMS Trash and the Gmail search `in:trash` found the same thread.
- **Restore from Trash** returned the inquiry to its prior Archive folder. **Move to Inbox** returned it to both inboxes. After establishing a read baseline in Gmail, **Mark as unread** made the thread show in Gmail’s unread Inbox search and raised the TinaCMS Inbox and sidebar counts from zero to one.
- Returned the inquiry to its original state in both inboxes. It is unread in Gmail and read in TinaCMS, matching the test baseline. The final Netlify API check confirmed `32c55f7` is still Ready and unpublished and `e4a078c` remains live and locked.

### 2026-12-12 — Verify end-to-end contact delivery and Spam handling

- Submitted controlled inquiry `DLY-QA-EMAIL-SPAM-32C55F7` from unpublished `5e4d85a`. Netlify captured it as Verified. Marking only that submission as Spam moved it into TinaCMS Spam and added one unread to the folder and sidebar. Opening it cleared the unread count and showed the Verify instruction in place of the reply composer.
- Restored the controlled submission to Verified and checked that TinaCMS returned it to Inbox with the reply composer available. A reply sent from TinaCMS reached the test recipient’s Gmail Inbox. The recipient replied in the same Gmail thread, and the reply appeared in the existing TinaCMS inquiry `910E440F3E53`.
- Netlify rebuilt with the hidden Gmail Modify keys and marked `32c55f7` Ready and unpublished. TinaCloud blocked sign-in until the exact new preview origin is allowlisted. Archive, Move to Trash, and Mark as unread still need the signed-in Gmail test on that build.

### 2026-12-12 — Authorize a dedicated Gmail client for inquiry actions

- Created the approved **DALAYON Gmail Inquiry Actions** OAuth client in the existing DALAYON Google Auth project. Authorized `gmail.modify` for the DALAYON mailbox with the local helper. The existing Gmail read and send connections are still in place.
- Saved all three Gmail action keys as hidden Netlify secrets. DALAYON’s current plan makes secrets available to Builds, Functions, and Runtime. The real values are set only for Production, with disabled values for other hosted contexts. Verify the configuration on a new unpublished deploy using the controlled Gmail conversation, and test both verified and spam form submissions.

### 2026-12-12 — Verify idle Gmail recovery on the unpublished preview

- Added the approved exact `5e4d85a` preview origin to TinaCloud Site URLs. Signed in and opened the existing controlled inquiry `2768E61AD029`.
- Removed only the preview’s temporary `__Host-dalayon-editor` cookie to simulate expiry. The next automatic Gmail fetch returned `401`, TinaCMS renewed the preview session with `204`, and Gmail’s retry returned `200`. The inquiry stayed open and the test draft remained in place without a page or frame reload. Cleared the test draft after verifying it.
- A final Netlify API check confirmed `5e4d85a` remains **Ready** and unpublished, and `e4a078c` is still live and locked.

### 2026-12-12 — Resume Gmail after the TinaCMS preview session expires

- When Gmail refresh encounters an expired preview session, the current TinaCMS editor renews the session and Gmail retries in the same frame. The inbox and sidebar also reconnect on return to the editor. The open inquiry and reply draft stay in place. [Gmail editor workflow](README.md#gmail)
- Astro’s type check and editor build passed. In the browser fixture, expiring the session triggered a fresh cookie and loaded a new reply without reloading the frame or losing the draft. Also verified automatic retry after a temporary session error, the sign-in prompt when the editor has no token, sidebar recovery with the last count visible during a failure, and TinaCloud’s redirect login callback.
- Netlify confirmed `5e4d85a` is **Ready** and unpublished, with `e4a078c` still live and locked. A signed-in idle test on the new host remains pending.

### 2026-12-12 — Verify automatic Gmail updates on the unpublished preview

- Added the approved exact Ready preview origin to TinaCloud Site URLs. Confirmed sign-in and opened the existing controlled inquiry `2768E61AD029` in the TinaCMS Gmail app.
- The customer reply `C1212-176C747` appeared automatically in the Inbox preview. The Inbox and sidebar badges rose from zero to one. The reply appeared in the existing conversation, and opening it cleared the unread badge.
- The follow-up `D1212-176C747`, sent directly from DALAYON Gmail, appeared once in the open TinaCMS thread after returning to its tab. The Inbox preview then showed the sent message with the **DALAYON:** label and updated timestamp. The badges stayed clear, and the test recipient received it in the original Gmail conversation.
- Short Gmail previews can include the quoted-reply attribution. The DALAYON test message also displayed that attribution in the open thread. The hosted check covered the editor refresh. The unpublished build’s scheduled worker remains inactive. A final Netlify API check confirmed `176c747` is still unpublished and `e4a078c` is live and locked.

### 2026-12-12 — Show the latest message and sync linked conversations

- Show the most recent message and its timestamp in each inquiry row. Replies sent from DALAYON Gmail appear in the linked TinaCMS conversation, update the preview, and keep the unread count unchanged. Customer replies update the preview, sort order, and unread count. Preserve drafts and prevent duplicate display of replies sent from TinaCMS.
- Added a Netlify function that checks Gmail history every minute on published deploys, updates previews for linked conversations, and resumes from the last successful check. The editor continues refreshing every 15 seconds while visible. The private project blocks incoming webhook requests. [Setup and verification](README.md#sync-linked-conversations-in-tinacms)
- Astro’s type check, editor build, and browser fixture with simulated Gmail and Netlify passed. Checked latest preview and ordering, direct Gmail replies, duplicate suppression, draft preservation, inquiry actions, and background sync with the editor closed. The worker retried a failed fetch and recovered an expired Gmail history cursor. Netlify confirmed `176c747` is **Ready** and unpublished, and the build log shows `contact-gmail-sync.ts` packaged. Its Functions page exposes the published deploy’s functions. The staged job was tested with simulated providers. TinaCloud blocked sign-in for the new preview until its exact origin is allowed.

### 2026-12-12 — Add inquiry actions and Gmail mailbox updates

- Added a **⋯** menu to each inquiry with Archive, Move to Trash, and Mark as unread. Added shared Trash and restore, retained existing archived records, and refresh the folder and sidebar unread counts after a change. Netlify retains the original form submissions.
- For linked inquiries, TinaCMS sends the action to the DALAYON mailbox before saving locally. Mark as unread applies to the latest customer email on the linked Gmail thread. The integration uses dedicated `gmail.modify` authorization. [Setup and verification](README.md#sync-inquiry-actions-to-gmail)
- Astro’s type check and the browser fixture with mocked Netlify and Gmail passed. Checked the menu on desktop and mobile, Inbox and sidebar counts, Trash restore, unlinked and Spam inquiries, authorization and failure handling, and existing reply and refresh behavior. The Netlify API confirmed that `821ceb2` reached **Ready** and remains unpublished, with `e4a078c` still live and locked. TinaCloud blocked sign-in for the exact new preview. After approving that origin and authorizing Gmail modify access, test with a signed-in admin and a DALAYON test conversation.

### 2026-12-12 — Refresh Gmail automatically and move the subscriber list

- Renamed the TinaCMS sidebar app to **Gmail**. The sidebar badge totals unread Inbox and Spam conversations. Gmail checks for updates every 15 seconds while visible. The sidebar checks every 30 seconds on other editor pages. Refreshing an open conversation preserves reply drafts.
- Added the shared **Archive** folder and **Move to Inbox**. Archive is stored in Netlify Blobs for TinaCMS and keeps the original Gmail thread accessible. Moved **Newsletter Subscribers** into **Apps → Klaviyo** and redirected old subscriber links to the new view.
- Astro’s type check and browser tests with mocked providers passed. Tests covered incoming replies without reload, draft preservation, sidebar counts across both apps, archive and restore across admin sessions, subscriber filtering, admin authorization, and Gmail threading. Netlify confirmed `3dad944` is **Ready** and unpublished, with `e4a078c` live. A signed-in check against live provider data is still pending on the new preview. [Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1caa1e8d4e0e548cc1bb9e)

### 2026-12-12 — Queue TinaCMS inbox work for 13 December

- Update the TinaCMS inbox and open conversations automatically in the background when new messages arrive. Update unread counts at the same time so editors can see new replies without pressing **Refresh**.
- Add an unread message badge beside **Submissions** in the TinaCMS Apps sidebar, then rename **Submissions** to **Gmail** so the badge appears beside **Gmail**.
- Move **Newsletter Subscribers** into the **Klaviyo** app.
- Add an **Archive** action for Gmail conversations and an **Archive** view to find archived messages.

### 2026-12-12 — Keep TinaCMS follow-ups in the recipient's Gmail thread

- Checked the headers in the controlled recipient's Gmail. Gmail had assigned the first outgoing message a different `Message-ID`, and the second TinaCMS send referenced the ID TinaCMS originally supplied. The customer reply and first message stayed together, while the TinaCMS follow-up appeared in a separate conversation.
- Follow-ups now read Gmail's recorded headers, link to the latest usable message in the original inquiry thread, and include its reply references. New messages use Gmail-assigned IDs. TinaCMS reports a problem if it cannot verify where to send a follow-up. [Submissions workflow](README.md#submissions)
- On Ready deploy `b36b9b4`, the follow-up used a real customer `Message-ID` from a branch the recipient already saw as split. Gmail grouped both branches on the DALAYON side. The sender's **Show original** confirmed the first message had the same Gmail-assigned ID as the recipient's first message. The correction now follows the direct reply references from that first message, so messages on the disconnected branch cannot become the parent. The account-aware **Open in Gmail** link was checked with the DALAYON mailbox.
- The follow-up regression passed with a later customer message on the split branch and a customer message on the original branch. Astro's type check passed. Added the approved exact preview origin to TinaCloud and sent `D1212-4008E88` from the existing test inquiry. The recipient's Gmail reported the same thread ID as the first DALAYON message and an `In-Reply-To` header matching the last customer reply on the original branch. Confirmed `4008e88` is Ready and `e4a078c` is still live. [Corrected Ready deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1c3aa92d801d90fcf70507)

### 2026-12-12 — Authorize Gmail reading for an unpublished deploy

- Google granted `gmail.readonly` for the DALAYON mailbox. Added a second secret to the existing OAuth client and saved `GMAIL_CONTACT_READ_CLIENT_SECRET` and `GMAIL_CONTACT_READ_REFRESH_TOKEN` as Netlify secrets. Production has the active values. Other contexts have disabled placeholders. Netlify's current plan includes Functions and does not let this project narrow the scopes further. [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)
- Confirmed **Auto publish** is off and `e4a078c` remains live. The Astro type check passed with zero diagnostics, and Netlify's `a724570` production-context build reached **Ready** with no exposed secrets detected. Added the exact Ready permalink origin to TinaCloud's Site URLs with approval so admins can sign in to review it. The Ready deploy is unpublished. [DALAYON deploy status](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1c36690d305a611c57ef17)
- On that Ready deploy, verified the controlled inquiry `D1212-A724570` in Netlify Forms and TinaCMS. Opened it, sent a reply from TinaCMS, and replied in the same thread from the approved separate mailbox. After **Refresh**, the customer reply appeared below the DALAYON reply. Inbox went from 3 to 4 unread and Contact Inquiries from 5 to 6. Reopening returned both to baseline. Spam stayed at 2 unread during the exchange. The test reply included the sender's quoted copy of the earlier email. [Verified TinaCMS conversation](https://6b1c36690d305a611c57ef17--dalayon-website-continuum.netlify.app/admin/#/~/_cms/apps/website-activity?tab=contacts&inquiry=6b1c36dd54512768e61ad029#inquiry)

### 2026-12-12 — Append customer replies and show unread inquiries

- Customer replies in a linked Gmail conversation appear in chronological order above the TinaCMS reply composer. **Refresh** checks for new activity, and **Open in Gmail** opens the original email conversation for attachments. [Submissions workflow](README.md#submissions)
- **Inbox** and **Spam** show unread conversation counts across all pages. **Contact Inquiries** shows their sum. Opening the conversation marks the displayed messages as read for all admins. A later reply makes it unread again. Older submissions start unread on first use.
- The Astro type check and local Netlify editor build passed. Mocked provider and Chrome checks covered desktop and narrow editor panes, counts across multiple pages, an incoming HTML email, same-address inquiry separation, shared read status, admin and origin checks, duplicate sends, and send-only fallback.
- The initial implementation used simulated provider responses. The same-day entry above records hosted verification of a customer reply and its Inbox unread count. Opening a Spam inquiry has been checked with simulated submissions. [Gmail read setup and hosted verification](README.md#show-customer-replies-in-tinacms)

### 2026-12-11 — Keep inquiry conversations in TinaCMS and show Spam

- **Apps → Submissions → Contact Inquiries** opens to **Inbox** with **Spam** beside it. Both folders open inquiry details in the editor pane with the TinaCMS sidebar visible. **Back to inbox** and **Back to spam** return to the selected folder and page. Spam shows Netlify's flagged contact messages for review. Sending a reply requires a verified inquiry. [Submissions workflow](README.md#submissions)
- The Astro type check and Netlify editor build passed. Checked verified and spam lists with mock Netlify responses, including pagination, message details, access control, and the verified-inquiry check on the reply endpoint. In a browser editor-frame fixture, opened a message from each folder and confirmed the sidebar stayed visible. Verify both folders with DALAYON records in the next Ready deploy.

### 2026-12-10 — Check contact capture and open inquiry conversations in tabs

- In the DALAYON browser, Netlify Forms showed three verified `contact` submissions and two newer contact tests in **Spam**. Both test submissions reached Netlify. The spam classification was left in place. [DALAYON Netlify Forms](https://app.netlify.com/projects/dalayon-website-continuum/manage/forms)
- Made **Contact Inquiries** the first and default Submissions tab. An inquiry now opens in a separate browser tab with the original message and replies sent from TinaCMS. Netlify Blobs stores the conversation per inquiry and recipient. Follow-ups reuse Gmail's thread ID and include reply headers. Incoming replies remain in Gmail with the current send-only authorization. [Submissions workflow](README.md#submissions)
- The Astro type check and both editor builds passed, including the Netlify function bundle. With mocked providers, checked reply history, thread separation for the same email address, Gmail reply headers, duplicate suppression, and rejection and retry. In the DALAYON browser, opened a sample inquiry in a new tab and verified that a mocked reply appeared in the conversation. Verify Gmail threading with a controlled inquiry on the next Ready production deploy.

### 2026-12-10 — Connect DALAYON Gmail for contact replies

- Accepted the approved Google Cloud and Google API setup terms. In the DALAYON account, created the **DALAYON Contact Replies** OAuth client in the Personal mode project `responsive-seat-517311-q6` and enabled the Gmail API. Google granted `gmail.send` for `dalayonwebsite@gmail.com`. The local setup helper exchanged the authorization code for a refresh token through the registered loopback callback. [DALAYON Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=responsive-seat-517311-q6)
- Saved `GMAIL_CONTACT_CLIENT_ID`, `GMAIL_CONTACT_CLIENT_SECRET`, and `GMAIL_CONTACT_REFRESH_TOKEN` in the DALAYON Netlify project and reloaded the page to verify all three are marked **Secret** and available to Functions. Production has the usable values. Deploy Previews, branch deploys, and agent runs have placeholders. [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)
- After the inline reply changes are pushed, verify a reply to a controlled test address from **Apps → Submissions → Contact Inquiries** on the next Ready production deploy. [Gmail setup](README.md#connect-gmail-for-contact-replies)

### 2026-12-10 — Send contact replies inside TinaCMS

- Added an inline **Reply** composer to **Apps → Submissions → Contact Inquiries**. Only TinaCloud project owners and admins can send. The server looks up the recipient from the verified Netlify inquiry, sends from the DALAYON mailbox using Gmail's `gmail.send` scope, and uses Netlify Blobs to prevent the same send attempt from being delivered twice. The reply body stays out of the send-attempt record.
- The Astro check and the local and Netlify editor builds passed. Mocked tests covered owner and admin sends, access and origin checks, recipient selection, invalid addresses, repeated and concurrent requests, a Gmail rejection and retry, and an uncertain send. In the browser, the composer showed **Reply sent** after a simulated send and fit at 390 px.
- Verify delivery to a controlled test address on a Ready production deploy that includes the composer. [Gmail setup](README.md#connect-gmail-for-contact-replies)

### 2026-12-10 — Open contact inquiries in an inbox

- **Apps → Submissions → Contact Inquiries** now lists message previews alongside a reading pane on desktop. On phones, an inquiry opens with **Back to inbox** to return to the list. **Reply in Gmail** opens a compose window with the visitor's address and a subject, using the DALAYON mailbox when it is signed in. The operator sends the reply in Gmail. [Submissions workflow](README.md#submissions)
- The Astro type check and editor build passed. With mock TinaCloud, Netlify, and Klaviyo responses, verified admin access, denial for signed-out visitors and non-admin members, inquiry selection and pagination, missing reply addresses, and the original Gmail compose link with a plus-addressed recipient. Checked the desktop and 390 px layouts in the browser.

### 2026-12-10 — Configure Netlify access for Submissions

- Created the **DALAYON Submissions** personal access token with no expiration at the site owner's request. Stored it in **Keys and secrets** as `NETLIFY_FORMS_API_TOKEN` and reloaded the project settings to verify Netlify marked it **Secret** and made it available to Functions. The real value is set for Production. Deploy Previews, branch deploys, and agent runs have placeholder values. Local development has no value. [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)
- After the Submissions changes are pushed, verify **Apps → Submissions → Contact Inquiries** with real Netlify records on a new Ready production deploy while signed in as a TinaCloud owner or admin. [Submissions setup](README.md#submissions)

### 2026-12-10 — Move Submissions to the top of Apps

- Renamed Website Activity to **Submissions** in the TinaCMS menu and dashboard and moved it above **Klaviyo**. Verified the menu order and the Newsletter Subscribers and Contact Inquiries tabs in the local editor. [Submissions setup](README.md#submissions)

### 2026-12-10 — Add Website Activity to TinaCMS

- Added **Apps → Website Activity** with read-only **Newsletter Subscribers** and **Contact Inquiries** tabs. The newsletter tab lists active, confirmed members of the configured Klaviyo list. The contact tab shows verified entries from Netlify’s homepage `contact` form, with expandable messages. The server requires a signed-in TinaCloud project owner or admin before it reads either provider.
- In TinaCMS, checked both app links and verified tab switching by pointer and keyboard, including Tina's query-bearing editor URLs. Checked the layout at mobile width. A production SSR test with mocked APIs covered owner and admin access, member and signed-out denial, pagination, consent filtering, escaped messages, and missing provider configuration.
- Verify the app with real Klaviyo and Netlify records on the next hosted production build that includes Submissions. [Submissions setup](README.md#submissions)

### 2026-12-10 — Audit TinaCMS and clean up the website

- Hid the sample announcements, promotional images, and incomplete homepage sections while keeping their settings in TinaCMS. Set About, Services, and the example blog post to draft. Kept the Work and Blog routes available and hid their menu links until real content is ready. Linked the hero, header, and footer to the contact form. Added a keyboard skip link and corrected the hosted editor and Netlify deploy links in the README.
- Aligned Publish readiness with slideshow and rich-text links, verified mobile gallery images are retained by the content schema, and stopped incomplete content sections and unanswered FAQ items from rendering on the website. Kept contact and newsletter submissions simulated in the standalone and embedded Tina previews.
- Checked all 15 page section templates, both article routes, shared navigation, and the generated Tina field choices. In the browser, verified desktop and 390 px rendering, slideshow and gallery navigation, FAQ expansion, deferred video loading, keyboard skip and contact links, phone country selection, and both form previews. In local TinaCMS, checked the section picker, search, visibility filters, settings, and Apps → Klaviyo. Created and saved a test draft and created and renamed a temporary Case studies folder. Removed both test items after verification. The Astro check, production build, and simulated contact and Klaviyo submission checks passed.
- Review the next Ready deploy, including signed-in TinaCMS and actual Netlify and Klaviyo delivery. Add approved About and Services copy, case studies, blog posts, and assets before making those sections visible again. [Editing and publishing workflow](README.md#client-workflow)

### 2026-12-10 — Block duplicate newsletter entries before capture

- DALAYON’s Netlify logs show the published `submission-created` handler accepted both requests from the two test entries submitted on the Ready deploy. Saved the verified historical signup in `NEWSLETTER_PREVIOUS_CONFIRMATIONS` for the next build.
- The homepage reserves each normalized email before posting to Forms. A repeat while awaiting opt-in shows **You’ve already signed up** and asks the visitor to check their inbox or spam. The stored reservation also covers simultaneous submissions and immediate repeats on a Ready deploy. A definite Klaviyo rejection can retry confirmation using the same verified entry.
- Checked duplicate submissions across desktop and mobile Chrome tabs, case variants, the seeded historical signup, a Ready deploy with an older published event handler, and Klaviyo errors with simulated services. The contact form, Astro check, static build, and Netlify function bundle passed. Verify the Forms count on the next Ready deploy and the complete email flow after publishing. [Newsletter test steps](README.md#newsletter-signups)

### 2026-12-10 — Wait for the newsletter confirmation request

- The homepage keeps the loader visible while it checks Email List membership and processes new signups. Netlify records the verified submission, then the page waits for the result of its Klaviyo request before showing **Check your email to confirm**. Pending and confirmed addresses get their own messages without another confirmation request. A definite rejection keeps the address available for retry. An uncertain result continues to block duplicate requests.
- Verified the three signup states, a delayed confirmation request, a failed request and retry, concurrent verified events, and an uncertain result in the built site with simulated Netlify and Klaviyo responses. Checked the contact form’s confirmation and subject in the same run. The Astro check, static build, and Netlify function bundle passed. Verify actual opt-in delivery and Email List membership on the next hosted deploy. [Newsletter test steps](README.md#newsletter-signups)

### 2026-12-10 — Prevent repeat newsletter confirmation requests

- The homepage checks Klaviyo’s **Email List** before posting a signup. Confirmed subscribers see **You’re already subscribed**, other list members see **This email is already registered**, and people waiting to opt in see **We’ve already sent you a confirmation email** after Klaviyo accepts their request. The popup asks them to check their inbox or spam folder and click the confirmation link. The verified submission function rechecks Klaviyo and uses an atomic Netlify Blobs write to send at most one request for concurrent signups.
- Checked `dalayonwebsite@gmail.com` in Klaviyo. It is an **Email List** member and its email consent is **Never subscribed**. Reproduced that state with mocked services on the built homepage, which showed the registered message and sent zero signup requests. Also verified confirmed subscribers, pending requests, concurrent duplicates, suppressed addresses, and recoverable failures. The Astro type check and static build passed. Verify the popup on the next Ready deploy. [Klaviyo Email List](https://www.klaviyo.com/list/XKfYdT)
- Verified the pending popup copy in the built homepage with a simulated accepted Klaviyo request. The form shows **We’re processing your signup** while the result is unresolved. Both states suppress a second request.

### 2026-12-10 — Make the newsletter arrow work in previews

- Reproduced the inactive newsletter arrow on the hosted saved homepage preview from `48e403c`. The TinaCMS editor, saved preview, and local site now validate the email and show **Newsletter signup preview**. To test Netlify and Klaviyo delivery, use the homepage on a hosted deploy.
- Verified the local saved preview in DALAYON Chrome and checked the local homepage, saved preview at 390 px, and TinaCMS iframe route for validation, confirmation, dismissal, and zero signup requests. The public build passed simulated Netlify submission and retry checks. The Astro type check and static build passed. Verify the saved preview on the next hosted deploy. [Newsletter test steps](README.md#newsletter-signups)

### 2026-12-10 — Add contact form placeholders

- Added **Your name**, **you@example.com**, and **How can we help?** as hints in the Name, Email, and Message fields. The phone field continues to show a number example for the selected country.
- Verified the hints, required fields, Philippines **+63** example, and a simulated submission in the built homepage at desktop and 390 px widths. The Astro type check and static build passed. Review the placeholders on the next hosted deploy.

### 2026-12-10 — Include the visitor’s email in contact inquiry subjects

- The contact form submits `Contact Inquiry (visitor@example.com)` as the Netlify notification subject. Updated the DALAYON Gmail filter to match **Contact Inquiry** from Netlify’s form notification address. Gmail preview matched the two earlier inquiries, and the saved rule applies the **Contact Inquiry** label. [DALAYON Gmail filters](https://mail.google.com/mail/u/0/#settings/filters)
- The Astro type check and static build passed. Verified the submitted subject in Chrome against a simulated Netlify endpoint, including plus-addresses and retry with a changed email. Verify the delivered subject and Gmail label with one contact inquiry on the next hosted deploy.

### 2026-12-10 — Use the pointer cursor on site buttons

- Enabled site buttons, button links, and disclosure controls share a pointer cursor. Forms still show a wait cursor during submission, and unavailable carousel arrows show the default cursor.
- Checked the built homepage in Chrome at desktop and 390 px widths, including contact and newsletter submit buttons, both confirmation dialogs, and carousel controls. The Astro type check and static build passed. The change is ready for the next hosted deploy.

### 2026-12-10 — Apply the selected contact confirmation design

- The website contact form now shows **Message sent** after a successful submission, with a centered checkmark, a short email follow-up message, and a **Done** button. TinaCMS and local development previews continue to identify test submissions in the same layout.
- Compared the built dialog with the selected mockup in Chrome and checked its layout at desktop and 390 px widths with simulated submissions. Verified dismissal and passed the Astro type check and static build. Verify the confirmation on the next hosted deploy.

### 2026-12-10 — Default the contact dialing code and enable preview submissions

- The contact phone field starts with the Philippines flag and **+63**. Visitors can choose another country or paste a full international number. The phone number stays optional.
- **Send message** now validates the form and shows a test confirmation in TinaCMS and the local site. Verified the behavior in the Tina visual editor with **Preview inspector** off, and checked that preview submissions made no delivery request. The production build passed desktop and mobile tests for submission, phone formatting, and retry after a simulated Netlify failure. The Astro type check and static build passed. Verify live delivery on the next hosted deploy.

### 2026-12-10 — Add a country code picker to the contact form

- The optional **Phone number** field has a searchable country picker on the left. The selected flag and code are shown next to the number. Pasting a full international number also selects its country code. Netlify receives the full number in the existing `phone` field, with the extension when supplied.
- The picker leaves country selection to the visitor and loads as the field approaches the viewport. Verified country search and keyboard selection in Chrome at 1,440, 390, and 320 px, plus pasted numbers, optional blank values, extensions, and the Netlify payload with simulated submissions. The Astro type check and static build passed.

### 2026-12-10 — Validate contact phone numbers

- Updated the optional **Phone number** input with a mobile telephone keypad hint and browser validation for local and international formats, including extensions.
- Verified the built homepage in desktop Chrome and at a 390 px mobile viewport. Invalid text stopped submission, while a valid number or a blank phone field submitted successfully to a mocked Netlify endpoint. The Astro type check and static build passed. Verify on the next hosted deploy.

### 2026-12-10 — Skip repeat newsletter requests for confirmed subscribers

- The verified newsletter handler now checks Email List membership in Klaviyo before submitting another subscription request for an address with existing email consent. Netlify still records verified submissions. The thank-you popup prompts new subscribers to check their inbox.
- Simulated confirmed repeats, consent on another list, new signups, protected profiles, and failed membership lookups. Confirmed the handler skips the subscription request for existing Email List subscribers. The Astro type check and static build passed. Verify the behavior on the next hosted deploy. [Newsletter test steps](README.md#newsletter-signups)

### 2026-12-10 — Enable contact and newsletter email alerts

- Added a Netlify email notification for the homepage `contact` form to `dalayonwebsite@gmail.com` with subject **New DALAYON contact inquiry**. Submitted one labeled test from the live site, verified the submission in Netlify, and found the notification in the DALAYON Inbox. [Netlify notification settings](https://app.netlify.com/projects/dalayon-website-continuum/manage/forms/notifications)
- Created and activated the Klaviyo **DALAYON newsletter subscriber alert**. The internal alert runs when someone joins **Email List**, after double opt-in for website signups. Confirmed the DALAYON inbox as the recipient and verified the action showed **Live**. A preview email arrived in Gmail Spam and was marked **Not spam**. Verify the first alert from a new confirmed subscriber. [Klaviyo alert flow](https://www.klaviyo.com/flow/TFzCPt/edit)

### 2026-12-10 — Confirm contact and newsletter submissions on the same page

- Contact form and Email signup share a loading indicator and a thank-you popup after Netlify accepts the submission. The homepage newsletter popup reminds visitors to confirm by email. Both forms preserve entered values when visitors need to retry.
- Verified the built homepage in Chrome at 1,440, 390, and 320 px using simulated Netlify responses. Checked each form’s URL-encoded payload and identifier, one request while loading, keyboard dismissal, focus restoration, reduced motion, and retry after HTTP and network failures. The Astro type check and static build passed.
- Verify contact and newsletter capture on the next hosted deploy, then complete the newsletter double opt-in. [Contact test steps](README.md#contact-form-submissions), [Newsletter test steps](README.md#newsletter-signups)

### 2026-12-10 — Verify the published Klaviyo dashboard

- After the owner published `e4a078c`, confirmed Netlify marked deploy `6b1977b42b17b9f816496fe6` as **Live**. Opened **Apps → Klaviyo** on the live domain in the signed-in DALAYON browser. **Check list access** returned **List verified** for **Email List**. [Live Klaviyo dashboard](https://dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/klaviyo)

### 2026-12-09 — TinaCMS Apps and Klaviyo dashboard

- Added **Apps → Klaviyo** to DALAYON’s editor navigation. The dashboard checks access to the configured Klaviyo list and links to the homepage editor, lists and segments, campaigns, and flows.
- Earlier local checks covered the dashboard, editor navigation, setup-needed result, and return to the homepage editor on desktop and at 390 px. Simulated list checks covered successful access, invalid configuration, denied permissions, a missing list, rate limits, malformed responses, and timeouts. The Astro check, public static build, and local Netlify adapter build passed.
- Resolved the documentation conflicts and retained the release and dashboard instructions. The Astro type check and public production build passed again. The build includes the homepage and excludes the editor dashboard route. [Klaviyo dashboard setup](README.md#open-apps-in-tinacms)
- Used the signed-in DALAYON browser on Ready deploy `6b1977b42b17b9f816496fe6` (`e4a078c`). In **Apps → Klaviyo**, **Check list access** returned **List verified** for **Email List**. Removed the temporary TinaCloud Site URL and verified the original allowlist. The deploy remains **Ready** for the owner’s **Publish deploy** decision. [Verified Netlify deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?av=deploy&avDeploy=6b1977b42b17b9f816496fe6)

### 2026-12-09 — Send homepage newsletter signups to Klaviyo

- Included the existing homepage **Email signup** section. Added the Netlify Forms event handler for verified `newsletter` submissions. The handler checks email consent and suppression before requesting a Klaviyo subscription. Other forms keep their existing behavior.
- Enabled form detection in `dalayon-website-continuum`. Verified `KLAVIYO_LIST_ID` and the secret `KLAVIYO_PRIVATE_API_KEY` are present in the Netlify project. Confirmed that **Email List** is set to double opt-in in Klaviyo.
- Checked the function locally for accepted signups, invalid and unrelated submissions, existing unsubscribes and suppressions, and Klaviyo request failures. The site build and Netlify function bundle passed.
- Published production deploy `6b19552824f0647f5bcedc25` from `e59e7e0` after approval. Netlify recorded the live signup under **Forms → newsletter** and the `submission-created` log recorded Klaviyo accepting the request. The confirmation email arrived in Gmail Spam. Verify list membership after the subscriber confirms. [Newsletter setup and verification](README.md#newsletter-signups)

### 2026-12-09 — Klaviyo production credentials in Netlify

- Verified the existing **Email List** in the DALAYON Klaviyo account and saved its ID as `KLAVIYO_LIST_ID` in the `dalayon-website-continuum` Netlify project.
- Created the custom `DALAYON Netlify Signup` key with read and write access to List, Profiles, and Subscriptions. Klaviyo confirmed those three scopes. Saved it as `KLAVIYO_PRIVATE_API_KEY` and verified after reloading Netlify that both variables were present and the private key was marked **Secret**. The production context has the real values. Other contexts have placeholders.
- The credentials were configured while `83e27f3` was live. The subsequent newsletter deploy used the production settings to forward the test signup.

### 2026-12-04 — Netlify secret scan for the public TinaCloud Client ID

- Tina, Astro, and Netlify function bundling finished on `5d07065`. Netlify's secret scan blocked deploy `6b127f325bc3bb2916472d47` after finding the public TinaCloud Client ID in this handoff's project link. Netlify had marked the ID as a secret.
- Added `NEXT_PUBLIC_TINA_CLIENT_ID` as the only exclusion in `SECRETS_SCAN_OMIT_KEYS`. Tested the exact Netlify Build 37.9.0 scanner's environment-variable filter with fixture values. It still selects the TinaCloud content and search tokens, the GitHub folder token, and the owner setting for scanning. The owner can build the commit containing this fix and publish after reviewing the result.

### 2026-12-04 — GitHub folder token with no scheduled expiration

- Created the fine-grained token **DALAYON Netlify folders (no expiry)**. GitHub confirms it has no expiration date. Its write access is limited to the contents of `dalayonwebsite-continuum/company-portfolio`.
- Updated and verified the hidden production value of `GITHUB_FOLDER_TOKEN` in Netlify. The replacement takes effect on the next production build and deploy. The previous token remains active until the replacement is verified on a deploy. The owner controls building and publishing.

### 2026-12-04 — Restore Case studies folder controls after the transfer

- Updated the hosted folder service to use `dalayonwebsite-continuum/company-portfolio`. Case studies now shows a message if the folder service is unavailable. The menu still requires an authorized account and a successful folder listing.
- Verified that the staged editor opens Case studies and lists **Priorities**. TinaCloud lists the DALAYON account as project Owner, and its verified sign-in response provides a user ID without a role. Saved that ID in Netlify's `TINA_FOLDER_OWNER_ID`.
- Created the DALAYON owner's fine-grained GitHub token for this repository with **Contents → Read and write**. It expires on 4 March 2027. Verified Netlify lists both folder settings as secrets. Only the production deploy context has the real values.
- Astro's type check passed. Local tests with simulated responses verified the session, owner permission and token checks, the transferred repository lookup, and the Case studies menu's recovery after a successful folder listing. **Priorities** was left intact. Commit and push the fix when ready to build, then verify the folder menu on that deploy. The owner handles Netlify publishing.

### 2026-12-04 — TinaCloud setup for the new DALAYON Netlify project

- Confirmed that the DALAYON-owned TinaCloud project and the `dalayon-website-continuum` Netlify project use `dalayonwebsite-continuum/company-portfolio`. TinaCloud lists `main` as indexed. Added `https://dalayon-website-continuum.netlify.app` to the project's allowed site URLs.
- Configured `NEXT_PUBLIC_TINA_CLIENT_ID`, `TINA_TOKEN`, and `TINA_SEARCH_TOKEN` as hidden values on the new Netlify project. The Free plan applies Builds, Functions, and Runtime to those values. Verified all three keys in Netlify without recording their values here.
- Verified **Auto publishing is off** and that the initial `0cadbe0` deploy is the version serving the new address. The owner starts the next build via **Activity → Deploys → Trigger deploy**. On the resulting Ready deploy, verify signed-in previews and search before publishing. Hosted Case studies folder actions also require the updated GitHub repository path and owner-issued credentials.

### 2026-12-03 — Client and developer README instructions

- Added responsibility by update type, the client’s edit-to-publish workflow, developer build commands, and the details to send when a build, sign-in, preview, or form needs attention. The site owner retains the final publish decision.
- Verified the README links within the repository, the Astro type check, and a local static build.

### 2026-12-03 — Handoff maintenance workflow

- Added a repository instruction to read this handoff before starting and update it before finishing work that changes the project.

### 2026-12-03 — Netlify staging and ownership handover

- Confirmed that `69ed5a0` is on GitHub `main` and is **Ready** in Netlify. Production remains on `433f6b2` with Auto publish off.
- Verified the published editor’s saved previews for FAQ, Example case study, and Example blog post, plus search and the **Priorities** folder on local and online TinaCMS. GitHub recorded the hosted rename from `twast` to `Priorities`. Opened and canceled the online **Delete folder** confirmation. A completed hosted deletion remains unverified.
- Prepared the Astro-themed Word handover and documented repository access, TinaCloud and Netlify ownership, credential replacement, and the incoming owner’s release checks.

### 2026-12-03 — Hosted TinaCMS previews and responsive image sizing

- Send complete hosted preview documents with Tina’s form data in the body. The editor retries once if a hosted response arrives incomplete.
- Slideshow uses the first visible slide’s image proportions at the active viewport size. Hero banners and Gallery carousels can also use TinaCloud image dimensions.
- Page, case study, and blog previews use the latest saved Global Settings from TinaCloud. Blank saved page previews show their page title when it is set to display.
- Opened the saved section and nested block panels on the published editor and checked all eight Global Settings categories. The local Netlify adapter fixture verified desktop and mobile TinaCloud image dimensions, slide navigation, private preview responses, and the Header, Home, and Footer live-preview updates. In Chrome, a simulated incomplete preview recovered in one retry and registered all three editor groups. A complete response loaded on its first request. Astro checks and both builds passed. The staged Netlify editor still needs an end-to-end check.

### 2026-12-03 — Visual editor search, text fields, and save labels

- **Find a section** searches existing sections and nested blocks across Header, Template, and Footer. Selecting a result uses the normal settings panel, including on mobile.
- Rich-text editors use their visible field names for accessibility. Short and empty fields use less space and still grow with the content.
- The toolbar names the active save target. **Open saved preview** opens the current document’s last saved version in a separate tab.
- Chrome verified search, rich-text labels and sizing, and live versus saved preview at 320, 390, and 1,440 px. An isolated local checkout verified each scoped save writes only its named group. The Astro type check and static build passed.

### 2026-12-03 — Case Studies folder controls

- Added **Rename folder** and **Delete folder** to the three-dot menu on folder rows and inside each folder in the local Case Studies list. Rename keeps the contents and changes their URLs. Delete lists the number of files and asks for confirmation before removing the folder and its contents.
- Folder menus line up with the case study row menus at the right edge of the list.
- Chrome verified the menu at 320 and 1,280 px, renaming a folder with a nested draft, handling a name collision, canceling deletion, and deleting empty and populated folders. Verified that a deleted folder name can be reused. The temporary folders were removed and `twast` was preserved. The Astro type check and static build passed.

### 2026-12-03 — Mobile editor tab labels

- Renamed the mobile **Outline** and **Edit** tabs to **Sections** and **Settings**. Selecting a section opens its settings.
- Chrome verified the labels and section switching at 320 and 390 px. The Astro type check passed.

### 2026-12-03 — Touch scrolling in mobile Preview

- Tina’s hidden sidebar wrappers no longer intercept touch gestures in Preview. Swipes scroll the site inside the preview while the editor controls stay in place.
- Chrome touch emulation verified scrolling both ways at 320 and 390 px, reaching the homepage footer, and scrolling a blog post. Switching between Edit and Preview kept unsaved Hero changes and left Save accessible. Astro’s type check and static build passed.

### 2026-12-03 — Mobile Case Studies and Blog lists and filtered actions

- Case Studies and Blog use the compact Pages layout below 740 px. Each row shows the title, category, status, and three-dot menu. The category appears under the title, and long titles wrap.
- Filtered results in Pages, Case Studies, and Blog now offer Edit in Admin, Duplicate, Rename, and Delete. After a successful rename or deletion, the list restores the current filters and search and uses the confirmed filename while the content index catches up.
- Verified all three collections in Chrome at 320 and 390 px. A temporary draft verified editing, saving a duplicate, renaming, canceling deletion, and deleting. The test drafts were removed, and the Astro type check and static build passed.

### 2026-12-03 — Mobile Pages list

- Below 740 px, the Pages list shows each title, **Draft** or **Ready to publish** badge, and three-dot menu in one row. Long titles wrap, and file metadata stays available in the desktop list. Search fits alongside its button on phones.
- Chrome verified the layout at 320, 390, and 739 px, plus search, visibility filters, and the draft row menu. The desktop Pages list and Blog route were checked at 1,280 px. Astro’s type check and static build passed.

### 2026-12-03 — Full-width mobile editor views

- Added **Sections**, **Settings**, and **Preview** below 740 px. Selecting a section opens **Settings**. The mobile Preview uses the phone's full width and includes unsaved changes. **Open saved preview** opens the saved version.
- Chrome checks covered full-width views, the section actions menu, and Global Settings. Switching views and resizing back to desktop preserved the active editor and unsaved Hero, Header, and page-title edits.

### 2026-12-03 — Duplicate live preview requests

- Ignore identical TinaCMS snapshots repeated within the bridge debounce window. The first update still registers with the bridge, and changed snapshots and explicit development refreshes still render. Fresh homepage editor loads sent three island requests instead of six.
- Chrome checks in an isolated copy verified live edits and saves for Header, Home, and Footer. Each active group saved its own changes, and the live iframe kept pending edits from other groups. Astro’s type check and static build passed.

### 2026-12-03 — Save state for section settings

- Opening a section can initialize its blank rich-text fields. The editor preserves the saved blank values so opening Hero or Video leaves Save and Undo disabled.
- Chrome verified that opening, focusing, and switching both panels kept the form clean. Editing either heading enabled Save and updated the live preview. Undo restored the clean state. The Astro type check and static build passed.

### 2026-12-03 — Compact document creation in TinaCMS

- Centered the **Create New** forms and their settings for Pages, Case studies, and Blogs in a column up to 720 px wide. Reduced spacing between fields and aligned Save and Reset with the form. The visibility options stack on narrow screens.
- Chrome checks covered desktop and mobile widths, filename generation, SEO, and rich-text editing for new case studies and posts. Astro’s type check passed locally.

### 2026-12-03 — Tina Preview button

- Added **Preview** above the page. It opens the last saved version of the current page, case study, or blog post in a new browser tab, including drafts. The original tab keeps its editing session and unsaved edits.
- Verified the new-tab action in Chrome with the keyboard, after switching pages, and at widths from 320 to 739 px. The Astro type check and static build passed. The hosted editor also supports standalone preview after TinaCloud sign-in.
- Created and saved a temporary draft in TinaCMS, opened it from the Pages list, and verified that Preview opened its exact title and URL in a separate tab. Opening from that list uses browser history navigation, so the preview link also updates when the editor frame changes. Removed the temporary draft after testing.
- Created a fresh draft case study and blog post in TinaCMS and verified each title and story in its own Preview tab alongside the editor. Preview can read the saved article directly from Tina while Astro indexes a new file. Removed both test drafts after verification.

### 2026-12-03 — Tina settings performance

- Batched field metadata updates, deferred most controls inside closed accordions, and reduced the markup copied for transitions. The section picker renders its options when opened.
- Across six local switches between Video, Hero, and Main header, the median time for settings controls to become ready fell from 1.03 seconds to 0.47 seconds. Chrome verified that these switches kept the preview open and that an unsaved Hero edit survived switching to Header and back. The homepage link from Global Settings, accordion controls, and picker search also passed. Astro’s type check and static build passed.

### 2026-12-02 — Visual editor layout and publishing workflow

- Added the three-panel editor, distinct section and block icons, independently scrolling settings, and top-right Save and Reset. Added Laptop at 1,280 px and Tablet at 768 px alongside Desktop and Mobile at 390 px.
- Header, Footer, Global Settings, and Homepage open directly from the menu. Page and panel transitions retain the outgoing view while loading the new settings. Breadcrumb parents remain navigable, the current item is readable as text, and an inline loading indicator covers settings initialization. Chrome checks covered desktop, mobile, keyboard navigation, reduced motion, and unsaved edits.
- Added the searchable section picker with layout previews, insertion above and below, duplication, and starting layouts for Services and Case Studies. **Publish readiness** sits below **Referenced Files**, groups warnings by priority, and opens the affected controls. Saving updates the live preview and shows progress and confirmation.

### 2026-12-02 — Collections and article settings

- Added search and visibility filters to Pages, Blogs, and Case studies, plus category filters and indicators for Blogs and Case studies. Categories can be created, removed, and restored in Tina. Added article author, search listing, and content width settings, plus separate desktop and mobile controls for text alignment and content position.
- Verified publishing status changes, category management, and the homepage filters for published content in Tina and the static build.

### 2026-12-02 — Page sections and forms

- Updated FAQ with animated answers, a right-aligned caret, and optional question borders. Added responsive Video, Multicolumn, Multirow, and Email Signup controls. Added empty-section placeholders in Tina and kept the footer at the bottom of short pages.
- Added Grid, Slideshow, Carousel, and Editorial Gallery layouts. Gallery, Blog Posts, and Slideshow share Embla. Previous and Next controls use the same design across carousels and the announcement slider. Local checks covered responsive layouts, editing and saving, keyboard and swipe navigation, and the static build.
- Contact and Email Signup use Netlify Forms. The homepage uses `contact` and `newsletter`, with page-specific names on other routes. Form markup and simulated submissions were checked locally. Verify form detection and real submissions on the intended Netlify project.

### 2026-12-01 to 2026-12-02 — Section cleanup and responsive controls

- Added Hero **Adapt to image**, updated Rich Text and Image with Text, and added layout and item-count controls for Featured Work. Added mobile typography controls and removed automatic dividers between sections.
- Removed the standalone Call to Action and Capabilities sections. Updated Marquee with reorderable blocks, full-width layout, and reduced-motion support. Verified the section updates locally on desktop and mobile.

### 2026-11-28 — Embla slideshow and playback controls

- All Slideshow sections use Embla for drag, swipe, and slide navigation. The public site loads the slider bundle on pages with a multi-slide section. The editor loads it in advance so newly added slides work in preview.
- **Playback** offers arrows, dots, a slide counter, placement over the image or below the slide, arrow visibility, drag and swipe, looping, and auto-rotation. Existing settings still apply. Auto-rotation adds a Play and Pause control.
- Chrome checks covered desktop and mobile navigation, first-image height, reduced motion, clicking and dragging linked slides, and Tina’s live settings and slide selection. Astro’s type check and static build passed.

### 2026-11-28 — Adjacent slide reveal while dragging

- The previous or next slide enters the frame as the pointer moves. A short drag returns to the current slide, and a longer drag completes the transition. The slideshow reuses the existing images and loads the incoming one when the drag reveals it.
- Chrome verified both directions on desktop and mobile, reversing a drag, snap-back, reduced motion, and dragging a clickable banner in Tina. The Astro type check and static build passed.

### 2026-11-28 — First slide height for the homepage

- **Adapt to first slide image** sizes the slideshow from its first visible image. Astro reads the desktop and mobile proportions and includes them in the rendered page. Later slides fill the same image area.
- The homepage uses this mode, and the first banner links to its saved **Button destination**. Chrome verified consistent heights across both slides in Desktop and Mobile in Tina and in a production build. The Astro type check passed.

### 2026-11-28 — Slideshow sizing and playback

- Slideshow now offers **Adapt to image** for desktop and mobile image proportions. Top and bottom padding default to **None**. **Playback → Navigation** adds **None**, with arrows centered over the image and dots along the bottom when enabled.
- Auto-rotation pauses on hover and resumes on pointer leave. Mouse drag, touch swipe, and keyboard navigation work with every navigation setting. The play and pause buttons are gone. Each slide can use its **Button destination** for the whole banner, including image-only slides.
- Chrome checks covered desktop and mobile sizing, both control placements, hover playback, safe dragging over links, published destination filtering, and live editing in Tina. The Astro type check and static build passed. The public slideshow script loads only on pages with multiple slides.

### 2026-11-28 — Preview inspector and history shortcuts

- The toolbar has a Preview inspector toggle beside Desktop and Mobile. It starts on for click-to-edit. Turning it off clears the preview outlines and lets links and controls respond normally. **Ctrl+Shift+I** also toggles it.
- **Ctrl+Z** and **Ctrl+Y** use builder history from the sidebar or the preview. Focused text fields keep their own undo and redo. Chrome checks covered shortcuts in both frames, Inspector state during live edits and navigation, mobile preview, and playback of the Announcement bar and Slideshow.

### 2026-11-28 — Tina Undo and Redo

- The preview toolbar has Undo and Redo arrows beside Desktop and Mobile. They follow the order of edits across Header, Template, and Footer and also work in Global Settings. Saving keeps the page’s history available. Reset clears the active group’s history, and opening another page starts a fresh history.
- Chrome checks covered text and rich-text edits, section and block order, visibility, adding a section, removing a block, Save, Reset, and page navigation. The Astro type check and static build passed.

### 2026-11-28 — Tina preview sizes

- The Tina visual editor has **Desktop** and **Mobile** controls above the live preview. Desktop fills the pane. Mobile centers the preview at up to 390 px wide. Chrome verified responsive layouts, keyboard access, continued live editing with unsaved changes when switching sizes, and retention of the selected size when changing pages. The Astro type check and static build passed.

### 2026-11-28 — Slideshow section

- **Template → Add section → Slideshow** adds a page-specific slideshow with reorderable slides. Slides support desktop and mobile images, text, and a button. Layout controls slide height and whether copy sits over or below the image. Playback controls arrows, dots, and optional auto-rotation. Selecting a slide holds it in view in Tina. Local Chrome checks covered save and reload, preview selection, draft-link filtering, manual navigation, swipe, autoplay, pause, and reduced motion. The Announcement bar preview selection still works.
- Slides with copy over an image now offer **Text position** and **Media overlay**. The section's **Layout → Section width** offers **Edge to edge**. Chrome checks covered the default bottom-left position, original gradient and gutters, independent slide styles, and save and reload on desktop and mobile.

### 2026-11-28 — Hero section

- The Hero uses a shared Astro component across page templates. Tina groups both buttons, responsive images, layout and typography, and color overrides inside the Hero panel. An image can sit below the text or on either side on desktop. The existing homepage heading, copy, and Work button are the defaults. Chrome verified uploads, live preview, filtered draft links, save and reload, and the desktop and mobile image layouts in an isolated copy. Astro’s type check and static build passed.
- Banner is an optional Hero image layout. It uses the existing desktop and mobile images with a full-width cover, minimum height, horizontal and vertical content placement, and solid or gradient media overlay. Full screen on the first section accounts for the header and announcement bar. Verified conditional controls, save and reload, live header height changes, mobile and desktop image selection, keyboard focus, and long content expanding the Banner.
- Hero images now use Banner by default. Saved image layouts take precedence, and a Hero without an image displays as text. Chrome verified the automatic Banner on upload, overlay controls, mobile rendering, and saving an explicit Below text layout.

### 2026-11-27 — Visual builder, Announcement bar, and saved order

- The global Header and Footer surround the page-specific Template. Main header has Logo, Menu, Appearance, and Colors settings. Announcement bar has its own section and supports Slider or Grid. Slider autoplay runs in Tina’s preview, and Next and Previous restart the timer. **Hide navigation arrows** keeps autoplay available. With autoplay off and arrows hidden, the bar shows every message.
- Moving a section or block now enables Save. In an isolated local editor, moving and saving Header and Template sections and dragging an announcement block preserved order after reload. A pending Header move also survived saving the Template first.
- Work moved into Pages while retaining `/work/`. The Blog index and Blogs collection have separate editing paths. Local checks verified that published posts appear in the build and sitemap and drafts are excluded.
- Browser checks covered the floating Add section picker, inline settings, announcement autoplay and reduced motion. The latest work is ready for local review. Git and Netlify release verification is pending.
- Section rows are inset under their group headings and use stronger title weight. Nested blocks have a deeper indent, a light blue tint, and a stronger guide line. Checked the outline, block and section editing, hidden and drag-target styles, and the Add section picker in the local editor at 850px and 1500px viewport widths.
- The live preview outlines the section or block being edited in blue and labels it with the sidebar name. The label follows the selection while scrolling and updates as block text changes. Returning to the outline marks the last edited row. Local browser checks at 850px and 1450px covered the Announcement bar, individual messages, a header link, a Template section, and Footer content.
- Hovering over a section or editable block in the Tina preview shows its sidebar name on a blue outline before it is selected. The active selection stays visible while hovering another item, and the hover label clears when the pointer leaves the preview. Local browser checks at 1100px and 1450px covered the Announcement bar and its messages, a header link, the Hero, and the footer. The public page has no editor labels.
- The three-dot actions for sections and blocks now open in a floating dropdown anchored to the button. Opening it keeps the outline rows in place. Local browser checks at 850px and 1450px covered placement, keyboard focus, dismissal, moving a section, and removing a block without saving the test changes. The Add section picker still passed its layout and dismissal checks.
- Dragging from the grip now shows the entire section or block row attached to the pointer. Local Chrome checks at 850px and 1450px verified the full-row drag image, reordering a Template section and an announcement block, and the enabled Save button.
- The global Footer now has a Main footer with Brand, Explore, and Contact, plus a Footer utilities row with Copyright, Policy links, and Social links. Explore starts with Work, Services, and Blog. Use Layout, Colors, and Spacing for section overrides. Contact uses its saved destination or an inquiry email. Unconfigured contact, policy, and social items stay hidden on the public site. Local browser checks covered nested editing, preview selection, reordering with save and reload, and the shared layout across Home, Work, Services, and Blog at desktop and mobile widths.

## Next developer session

- [ ] Confirm the monitored inquiry inbox and privacy notice for the homepage contact form.
- [ ] Approve the Services and About copy and review the Blog index before publication.
- [ ] Add one approved case study with a cover image, useful alt text, and the project outcome. Check its card, detail page, and mobile layout.
- [ ] Review the working tree, run the type check and production build, then commit and push the approved changes.
- [ ] Rebuild with the intended Netlify origin, then test the sitemap and the visitor path from the homepage through the case study to Contact in the next hosted preview.
- [ ] Verify a test inquiry under **Forms → contact**. If email copies are needed, verify delivery to DALAYON’s chosen inbox. For the newsletter test, confirm the Klaviyo opt-in and check **Email List → Members**.
- [ ] If DALAYON staff need browser access from their own computers, set up authenticated hosted editing and verify how a saved edit reaches GitHub and triggers a new build.
