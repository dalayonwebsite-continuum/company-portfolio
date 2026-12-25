# DALAYON website and TinaCMS QA

25 December 2026 follow-up: Privacy policy links and preliminary domain-independent SEO configuration were implemented and verified locally. The approved-policy fixture confirmed public inquiry, newsletter, booking, and footer links. Current draft links remain limited to previews. Provisional builds are noindex without a sitemap, and the synthetic custom-domain build generated a 14-route sitemap excluding drafts, editor routes, and 404. The new [private Ready deploy](https://6b2dfac826d8a645e8b80a18--dalayon-website-continuum.netlify.app/) passed owner visitor checks, form-schema detection and hosted noindex/robots checks. The new signed-in TinaCMS preview awaits exact origin authorization. Content approval, actual domain activation, sender authentication, hosted Gmail provisioning, the public-repository decision, and the remaining TinaCMS advisory are still pending. See the [launch-readiness follow-up](HANDOFF.md#2026-12-25--launch-readiness-follow-up).

25 December 2026 retest: QA-02 and QA-03 are fixed and verified locally and on [private deploy `6b2def68b0a466bc5acc4a6d`](https://6b2def68b0a466bc5acc4a6d--dalayon-website-continuum.netlify.app/). The owner verified the visual editor, apps, and one approved inquiry in Netlify Forms, Gmail, and TinaCMS. See the [technical QA change log](HANDOFF.md#2026-12-25--technical-qa-remediation) for verification and remaining checks. Draft approvals, domain setup, GitHub visibility, Gmail push provisioning, the updated newsletter's end-to-end delivery, and the residual TinaCMS Zod advisory remain open. The deploy remains unpublished.

15 December 2026 · Local checkout of `dc41a87` plus the social-link fix. Editor saves and published-content tests used a disposable local copy.

## Fix queue

| ID | Status | Finding and how to verify |
| --- | --- | --- |
| QA-01 | Fixed and checked | **Add profile could freeze TinaCMS.** In **Footer → Policies and links → Social media links → Profiles**, adding a row and pasting `www.instagram.com/example` triggered a repeating validation cycle. Tina rewrote equivalent field metadata after each render, and Final Form validated the same nested error again. Validation and recovery passed on the private hosted build. Save and reload passed locally at desktop and mobile widths. |
| QA-02 | Fixed and checked | **TinaCMS native field labels.** Native inputs now have matching labels and accessible names. Local tests covered Brand, SEO and Hero controls. Hosted Brand fields announce Site name and desktop/mobile logo height. |
| QA-03 | Fixed and checked | **Publish readiness checks Rich text destinations and section anchors.** Shared anchor computation matches public routes. Local fixtures covered draft links, unavailable fragments and valid current links. The hosted editor flags unfinished homepage copy and reports no issues on Services. |
| QA-04 | Content pending | **Work and Blog lack approved articles.** Work is linked in navigation and displays an empty case-study listing. Blog has no published posts and no visible menu link. Client drafts await approval. |
| QA-05 | Content pending | **Homepage and legal drafts contain unfinished copy.** The Homepage readiness panel flags the six proposed-section labels and the planning copy. The internal announcement appears in editor previews. Approve the final copy, legal details and supporting assets before publication. |
| QA-06 | Partially checked | **Signed-in owner checks passed on the latest private deployment.** Inquiries, Netlify Forms, Bookings and Klaviyo loaded, and one approved inquiry passed through the contact workflow. Gmail background provisioning, Klaviyo sender authentication, and the newsletter smoke test through the new published handler remain in the release handoff. |

## Coverage

| Area | What was checked |
| --- | --- |
| Public site | Home, Work, Blog, and Book a Meeting returned HTTP 200 at 1,440, 768, 390, and 320 px. The pages each had one H1, no duplicate element IDs, and no horizontal overflow. A populated fixture exercised the 16 page section types, both article detail templates, slideshow and gallery controls, FAQ interaction, and required form fields. The static output contained the Netlify form markup, canonical URL and sharing image for the test page, and a sitemap that excluded drafts. |
| TinaCMS page sections | Opened and expanded the settings for Hero, Slideshow, Rich text, Image with text, Featured work, Project listing, Marquee, Blog posts, Gallery, Video, FAQ, Multicolumn, Multirow, Contact form, Email signup, Booking, Case study story, and Blog post. Opened individual slide, rich-text block, marquee item, question, column, row, and gallery image settings. Checked the available controls and conditional groups in the tested section states. |
| TinaCMS shared sections | Opened Main header, Announcement bar, Main footer, Policies and links, and the standalone footer Text section. Checked nested header links, announcement messages, and the footer’s brand, menu, text, contact, copyright, policy, and social settings. In the social block, tested automatic labels, a custom label, invalid input and correction, adding multiple profiles, live preview, and save and reload. |
| Global Settings | Opened Brand, SEO, Article categories, Colors, Typography, Page layout, Buttons, and Contact. The Brand name updated the visual preview before saving. Entering an out-of-range logo height produced a validation error and left the editor responsive. |
| Collections and apps | The Draft filter returned the expected results in Pages, Case studies, and Blogs. Category filtering passed for case studies and blogs using disposable entries. The Inquiries, Bookings, Klaviyo, and Netlify Forms screens returned HTTP 200 locally. |
| Schema and build | Inventoried 2,574 field paths across seven Tina collections, including shared section fields repeated across collections. Checked 7,423 sample values against the Astro content schemas for standalone pages, case studies, and blog posts. The two Markdown bodies are handled separately by Astro and both rendered on their article pages. Astro diagnostics and the static build passed. |

The browser audit covers section panels and representative workflows. Individual saves for every control combination and hosted service actions remain unverified.

## Social link retest

In a fresh isolated Chrome session, an incomplete URL showed an inline error and produced no footer link. After correcting it, two profiles saved and survived an editor reload. A third profile with a custom label saved at 390 px. Home, Work, Blog, and Book a Meeting showed all three saved links in order.

In the signed-in hosted preview for `bf38f32`, an incomplete URL showed the inline error and disabled Save. Correcting it displayed the Instagram link in the live footer preview. Reset left the editor blank once, and a browser refresh reopened the saved footer with Save disabled. The hosted test used unsaved edits. [Ready Netlify deploy](https://app.netlify.com/projects/dalayon-website-continuum/deploys?vv=deploy&vvDeploy=6b20eb59812053d4169bfd97)
