# DALAYON website and TinaCMS QA

25 December 2026 retest: QA-02 and QA-03 are fixed and verified in the local editor. The readiness panel now checks Rich text links, shared and individual section anchors, and unfinished copy. The current technical changes also cover contact form registration, additional Inquiries forms and Shopify store URLs, the phone selector, Booking fallback, Services finder, newsletter reliability and privacy, and provisional metadata assets. See the [technical QA change log](HANDOFF.md#2026-12-25--technical-qa-remediation) for verification and remaining checks. Draft approvals, domain setup, GitHub visibility, Gmail push provisioning, and the residual TinaCMS Zod advisory remain open.

15 December 2026 · Local checkout of `dc41a87` plus the social-link fix. Editor saves and published-content tests used a disposable local copy.

## Fix queue

| ID | Status | Finding and how to verify |
| --- | --- | --- |
| QA-01 | Fixed and checked | **Add profile could freeze TinaCMS.** In **Footer → Policies and links → Social media links → Profiles**, adding a row and pasting `www.instagram.com/example` triggered a repeating validation cycle. Tina rewrote equivalent field metadata after each render, and Final Form validated the same nested error again. Validation and recovery passed on the private hosted build. Save and reload passed locally at desktop and mobile widths. |
| QA-02 | Open | **Some TinaCMS text labels do not identify their inputs.** In **Global Settings → Brand**, the visible **Site name** label points to `brand.siteName`, and the input has no matching ID or accessible name. Clicking the label should focus the input, and assistive technology should announce its name. The new **Profile URL** field has a working label. Audit other native text fields when fixing this issue. |
| QA-03 | Open | **Publish readiness misses internal links inside Rich text.** Put a Rich text link to a draft page such as `/services/` on a published test page. The static build contains the link and omits its destination. Publish readiness flags the same destination in a dedicated button field while leaving the Rich text field unflagged. Local development serves standalone drafts, which can mask the broken link during preview. |
| QA-04 | Content pending | **Work and Blog are empty and have no visible menu links.** The public routes load. The example entries are drafts, Work is hidden in the header, and the Work and Blog footer links are hidden. Add approved content and confirm where both pages should appear in navigation. |
| QA-05 | Content pending | **Hidden sections still contain sample content.** The announcement bar has sample announcements and the slideshow includes `asdas` with a link to draft Services. These sections are hidden in current content. Replace the copy and check destinations before enabling them. |
| QA-06 | Hosted QA pending | **Run the remaining signed-in checks on the intended private deployment.** The four app screens loaded locally. Gmail background sync, Klaviyo sender authentication, and the post-publication signup check remain in the release handoff. Real submissions, emails, and appointments were outside the local audit. |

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
