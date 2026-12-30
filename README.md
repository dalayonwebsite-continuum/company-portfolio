# DALAYON Company Portfolio

## Who handles each update

| Update | Who handles it |
| --- | --- |
| Copy, images, links, page sections, case studies, blog posts, and the shared Header, Footer, or Global Settings | The client or content editor updates these in [online TinaCMS](https://dalayon-website-continuum.netlify.app/admin/index.html). |
| Template behavior, design defaults, new TinaCMS fields, redirects, build errors, login, or deployment settings | The developer updates the code or configuration and supplies a checked build for review. |
| Content approval, publishing, and the destination for form submissions | The client or site owner approves the changes and publishes the matching deploy in Netlify. |

### Client workflow

1. Edit in TinaCMS and save the group you changed. Keep new content as **Draft** while it is under review. Use **Open saved preview** to review the saved version and the in-editor **Preview** to check unsaved edits and mobile layout.
2. Check **Publish readiness**, links, images, and shared header or footer changes. Once the content is approved, switch its visibility to **Ready to publish** and save.
3. Open the matching **Ready** deploy in [Netlify](https://app.netlify.com/projects/dalayon-website-continuum/deploys). The site owner reviews its preview, then uses **Publish deploy**. Check the public URL after it goes live.

The example content and unfinished homepage sections are available in TinaCMS. Use **Show on site** on a section after its content is approved. The Work and Blog indexes keep their URLs. Restore their hidden menu links when there are approved entries to show. About, Services, and the example blog post are drafts. The homepage, header, and footer link to the existing contact form at `/#contact`.

An online TinaCMS save creates a GitHub commit and can queue a Netlify build. TinaCMS **Ready to publish** makes a document eligible for the public build. Netlify **Ready** means the build is available for review. The public site updates when the owner publishes that build. [Netlify deploy management](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/)

## Run the site and visual editor

### 1. Clone the repository once

Install Git and Node.js 22.23.4 or newer. Use Node.js 24 to match Netlify. Accept your GitHub invitation. You’ll need **Write** access to push a review branch to the DALAYON repository.

```powershell
git clone https://github.com/Dalayon-Website/company-portfolio.git
cd company-portfolio
npm ci
```

### 2. Pull the latest changes and start Tina

From the `company-portfolio` folder, read [HANDOFF.md](HANDOFF.md) before starting. Pull `main` before editing content that may have changed in online TinaCMS, then start on a branch that describes your edit.

```powershell
git switch main
git pull --ff-only
git switch -c content/homepage-update
```

If the pull updated `package-lock.json`, run `npm ci` again. Start Astro and Tina together.

```powershell
npm run dev
```

- [Local site](http://localhost:4321/)
- [Visual editor](http://localhost:4321/admin/index.html#/~/_cms/home)

Use the port printed by Astro if it differs. Choose **Enter Edit Mode** if prompted. Edit the page or section and use the active group’s save button in Tina. Save each group you edit.

### 3. Send your changes for review

Open a second terminal in the project folder, or press **Ctrl+C** to stop the local server. Check which files changed. This example stages a Homepage edit. Stage the files you changed and include any new images from `public/uploads/`.

```powershell
git status --short
git add src/content/pages/home.json
git commit -m "Update homepage copy"
git push -u origin content/homepage-update
```

On GitHub, choose **Compare & pull request**. Set **base** to `main` and **compare** to your branch. Summarize the edits, attach a screenshot if the layout changed, and request a review from the project owner. The project owner will merge and publish approved changes. [Open the repository’s compare page](https://github.com/Dalayon-Website/company-portfolio/compare)

## Use the visual editor

Use **Desktop**, **Laptop**, **Tablet**, or **Mobile** above the live preview to check different screen sizes while editing. Mobile uses a centered 390 px preview when space is available.

On a narrow screen, use **Sections**, **Settings**, and **Preview** at the bottom of the editor. Selecting a section opens its **Settings**. **Preview** fills the screen with the current draft, including unsaved edits.

Section and block settings open with every available accordion expanded. Select an accordion's heading to collapse or reopen it as needed while editing.

Click **Open saved preview** in the desktop toolbar or mobile Preview view to open the last saved version of the current page, case study, or blog post in a separate tab. You can preview saved drafts locally or in the signed-in online editor. Keep the preview tab open while you save in TinaCMS so it can refresh with the latest saved changes. The embedded preview also shows unsaved edits.

If you leave a document with unsaved edits, choose **Stay**, **Discard and leave**, or **Save and leave**. On a new document, choose **Stay** and use the form’s **Save** button to create the draft.

Use **Undo** and **Redo** beside the preview size controls to step through your edits. Saving keeps the current history. Use the active group’s save button to write an undo or redo to the content files. Opening another page starts a fresh history, and **Reset** clears the selected group’s history.

Press **Ctrl+Z** to undo and **Ctrl+Y** to redo builder edits from the preview or sidebar. Text fields retain their own editing shortcuts while focused.

The **Preview inspector** is on by default. Click an outlined section or block to open its settings. Use the pointer icon beside **Desktop / Mobile** or press **Ctrl+Shift+I** to turn the inspector off and try links and controls in the preview.

The main menu groups Homepage under **Main page**, Pages, Case studies, and Blogs under **Pages**, and Header, Footer, Global Settings, and Policies under **Global**. The **Site** menu holds the Media Manager. Use **Search** in the Pages, Case studies, or Blogs collection to find documents.

## Edit a page template

Copy fields in Tina have a rich-text toolbar. Use bold and italic in headings, and add subheadings, links, or lists in longer text. Captions and announcements also support inline links.

Choose a page, case study, or blog post in the **Page** picker. The outline lists **Header**, **Template**, and **Footer** in page order. Use **Find a section** to search existing sections and blocks, or choose **Add section** to insert one. Expand a link or image list under a section to see its items. Drag a section or item within its list, or use **Move up** or **Move down** in its actions menu. **Save page**, **Save header**, or **Save footer** saves the active group and keeps the live preview open. A blue line shows save progress, then **Changes saved** confirms success. Opening a section such as Hero or Video leaves Save disabled until you edit. Manage collections from Tina’s main menu.

Selecting a section or block opens its settings in the sidebar. Expand settings groups such as **Layout**, **Typography**, or **Appearance** in that panel. Use **Page outline** to return to the section list or **Page settings** to edit the current page’s title and options. The info button beside **Page settings** explains what belongs there. Use the eye button in the outline to show or hide a section or block in the preview, then save its group. Use a section’s action menu to **Add above**, **Add below**, or **Duplicate** its content and settings. You can duplicate individual blocks from their action menus too.

Open **Publish readiness** below **Referenced Files** to review sample copy, missing content, CTA destinations, and image descriptions. Blocking issues appear first, grouped by section. Select an item to jump to its settings. The panel shows unsaved groups and the saved visibility. Push saved changes and check Netlify Deploys for the public deployment.

Open **Pages → Work** to edit the `/work/` index. Its **Project listing** section displays published case studies. Each case study has a **Case study story** section that displays its title, summary, cover, and **Story content**.

## Adjust an individual section

Section and block editors group related fields under headings such as **Content**, **Image**, and **Links**. Lists such as **Slides**, **Images**, and **Footer blocks** appear first. Open a section’s **Padding** panel to set **Top**, **Bottom**, **Mobile top**, and **Mobile bottom**. Mobile follows the desktop value until you choose a mobile preset or **Custom**. Custom padding accepts 0–100 px.

Open **Margin** below **Padding** on any page, article, header, or footer section to add space outside it. Enter 0–100 px for desktop and mobile top and bottom margins. Blank desktop fields add 0 px. Blank mobile fields follow desktop, and an explicit 0 overrides that value. The layout’s existing spacing between panels still applies.

Open a section under **Sections**. In **Typography**, use **Use global default** where offered to inherit the site-wide setting. An explicit value applies to the selected section. Use **Mobile heading size**, **Mobile text size**, or **Mobile button text size** where available. **Same as desktop** keeps the existing responsive typography. Media uses the available width on small screens.

For a navigation button, enter its label and choose a published page, site path, anchor, or HTTPS URL in the link field. Choose **Primary**, **Secondary**, or **Link** for the style. **Link** displays the label as underlined text. Contact form and Email signup buttons also support the style and submit their forms when clicked.

Open **Homepage → Template → Hero** to edit the heading and text under **Content**. Use **Buttons** to set a primary link and an optional second button. The primary button defaults to Work when its link is blank. Use **Media 1** for the main image and **Mobile media** for an optional mobile image. **Layout** controls media position, alignment, gap, width, and height. With **Banner (behind text)** selected, set **Height → Adapt to image** to size the banner from the desktop or mobile image in use. Use **Appearance** for background and text colors.

Set **Hero → Layout → Frame** to **Inset panel** for a rounded banner with page gutters. Choose **Default** for the full-bleed Hero. Use **Section width** to set the inset panel’s width and **Appearance** to choose its colors.

Use **Hero → Typography → Italic heading font** to choose the typeface for words formatted as italic in **Content → Heading**. **Default for this Hero** uses the frame’s font treatment, including Instrument Serif in brand-colored inset Heroes. **Use heading font** applies the site’s heading typeface to the italic words.

The homepage uses **Layout → Media position → Editorial (two media areas)**. Edit the map in **Media 1**, and use **Media 2** to add the second image or keep its editable empty area visible. **Content** contains the headline, description and supporting review line; the **Preview review text only** option keeps an unverified review claim in previews until it has been confirmed. **Buttons** controls both destinations. Use **Partner strip** to replace the technology-logo image, supply a mobile image and meaningful alt text, or change its caption. The editorial colors control the gradient, italic headline emphasis and primary button. The editorial Hero begins immediately below the header and stacks its media on narrow screens.

Hero images appear behind the text by default. Use **Layout → Media position** to choose **Below text** or a split layout. For a banner, set **Alignment**, **Position**, and **Height**. Choose **Adapt to image** to size the banner from the selected desktop or mobile image without cropping. The banner can grow if the text needs more room. With an image selected, use **Appearance → Media overlay** for a solid tint or gradient. The first section’s **Full screen** height includes the space used by the header and announcement bar. A Banner with no image displays as a text Hero.

## Add a new section type

Use **Add section** in the **Template** group to insert an existing section. For **Image with text** and **Gallery**, choose your images in the media picker and provide alt text for meaningful images.

Choose **Template → Add section → Navigation → Pill buttons** to add a row of links to sections on the current page. The pill labels come from visible section headings. Move the row in the outline to change where it appears, or use the eye button to hide it. Edit the linked section’s heading to change its pill label.

Open **Pill buttons → Layout** to set the width, desktop and mobile alignment, and gap between pills. **Typography** controls the desktop and mobile button text size. **Appearance** controls the section background and the pills’ text, background, and border colors. Clear a custom pill color to use its selected palette color. **Padding** adds space inside the section, and **Margin** adds space around it. Both have separate desktop and mobile top and bottom values. The default places 20 px above the pills and uses full width with page gutters.

In **Add section**, expand or collapse categories and browse sections alphabetically. Search by name, category, or purpose. Hover or focus an option for a layout preview, then select it to insert the section. Start an empty page with **Use Services layout**, or add **Use Case study layout** when a case study contains only its story. Fill in the starting sections and save the Template group.

Choose **Image with text** to pair an image with a heading, formatted copy, and an optional button. Use **Image** for desktop and mobile images, aspect ratio, and caption. Use **Layout** for placement, width, and text alignment. The chosen image-first or text-first order also applies when the layout stacks on mobile.

The homepage Our Story section uses **Image with text → Layout → Presentation → Editorial** for the wider photo, asymmetric corners, compact CTA, and italic heading emphasis. Edit the eyebrow, heading and paragraphs in **Content**, replace the photograph in **Image**, and change the button label and destination in **Button**. The editorial emphasis and primary button colors are available in **Appearance**. Use the regular layout and spacing controls to adjust the desktop and mobile section.

Choose **Principles with image** for an introductory heading, short description, a supporting photograph and a numbered list of principles. The homepage A Better Way to Work section uses this layout. Edit the six principles by adding, removing, reordering or editing their headings and descriptions. Numbers follow the order of the visible principles. Change the photograph, destination, appearance and responsive spacing through the section settings.

Choose **Rich text** for a section with reorderable **Heading**, **Text**, and **Button** blocks. Use **Layout** to set direction, alignment, gap, and width. Horizontal blocks stack on mobile. **Appearance** sets section colors, and **Padding** has separate desktop and mobile controls. Existing Text sections open as Rich text with their saved copy in blocks.

Set **Layout → Direction → Buttons side by side** to keep consecutive Button blocks in a row beneath the copy. The buttons wrap when they run out of room. Turn on **Layout → Full-width buttons on mobile** to stack them and fill the width inside the section padding on mobile.

Use **Layout → Frame → Bordered panel** to match the homepage’s stacked panels. The same frame is available for Rich text, Multicolumn, Multirow, FAQ, Blog posts, Featured work, Project listing, Contact form, and Booking. The frame follows the site theme and works with the section’s existing content, appearance, and padding settings.

Choose **Inset panel** in Rich text for the discovery call section’s deeper padding, rounded corners, and outlined Secondary button. Set **Appearance → Background** to **Brand** and **Text** to **On brand** to use the same palette as the homepage banner.

Edit the numbered label above a Rich text panel’s heading in its **Eyebrow** block. In a Multicolumn panel, edit **Content → Text above heading**. Each label is stored as text, so you can change its number and wording.

Use **Label style** in the Rich text **Eyebrow** block or in the Multicolumn section for label size and color. Enter a whole number from 8 to 48 px or leave the size blank to use the default. Choose a palette color or enter a custom hex color. Clearing the custom color restores the selected palette color.

Choose **Slideshow** to add slides to the current page. Under **Slides**, add and reorder slides, then open a slide to edit its image, text, and button. In **Button**, turn on **Make slide clickable** to apply its **Link** to the whole banner. Leave **Label** blank to link the banner without showing a button. Open **Button colors** to customize the selected style. The **Link** style uses the text and hover text colors.

Open the slideshow’s **Typography** settings to set sizes for all slides. An individual slide can override the heading, text, and button sizes. Heading presets scale with the preview width.

In the slideshow’s section settings, **Width** controls the section width and **Content position** places content **On media** or **Below media**. Under **Media height**, choose **Adapt to image** to use each slide’s desktop or mobile image proportions. Choose **Adapt to first slide image** to size the media area from the first visible slide with an image. The mobile preview uses that slide’s mobile image when one is set. Later slides keep the same media height and can crop if their proportions differ. Under **Padding**, both **Top** and **Bottom** default to **None**. Choose **Custom** to set either edge from 0 to 100 px.

Under **Navigation**, use **Icons** to show chevrons and **Pagination** to choose dots, a counter, or none. Use **Controls placement** to put navigation over the image or below the slide. For chevrons over the image, use **Arrow visibility** to choose when they appear.

**Allow drag and swipe** and **Loop slides** are on by default. Visitors can also focus the slideshow and use the left and right arrow keys. When **Auto-rotate slides** is on, set **Speed** and use **Hide Play/Pause for mouse** to hide the button on devices that only use a mouse pointer. Touch screens always show the playback button when slides auto-rotate. Hover pauses rotation temporarily. Visitors can stop playback by pressing **Escape** while focused on the slideshow. Selecting a slide in Tina’s outline holds it in view while you edit.

Open any slide to find **Layout** and **Media overlay**. Set **Alignment** and **Position** in Layout. These settings apply when the slide has content over its image. The defaults place copy at the bottom left over the original gradient. Choose **Solid** or **Gradient** for a custom color and opacity, or choose **Off** to remove the tint. Choose **Width → Full** in the slideshow’s section settings to extend it across the page.

To extend the page Template menu, add a section template in `tina/page-sections.ts`, include its template name and saved fields in `src/content.config.ts`, and render it in `src/components/HomeSections.astro` or a component it uses. Use the same template name in all three places. Restart the local dev command if the editor still shows the previous schema.

In **Template → Add section**, choose **Marquee**, **Email signup**, **Blog posts**, **Video**, **FAQ**, **Multicolumn**, or **Multirow**. Their Layout, Typography, Appearance, and Padding panels include mobile controls. Empty sections show placeholders in Tina’s preview, and you can click a placeholder with the preview inspector to open its settings. Add and reorder marquee blocks, questions, columns, and rows from the outline.

In **Multicolumn → Layout → Column style**, choose **Editorial services** for the homepage’s dark, numbered service-card design. Use the section’s background image and appearance controls to change the decorative map, colors and service heading emphasis. Edit the introductory copy and **Explore All Services** button in the section settings. Open each column to change its linked title, description, and editable Highlights. The highlight labels use IBM Plex Mono and numbers follow the order of visible columns. Cards wrap into centered rows when the available desktop width cannot fit the selected column count comfortably. Mobile follows the configured mobile columns. **Service cards** remains available for the existing rounded card presentation. The section’s column count and typography controls apply to the cards.

In **Multicolumn → Card appearance**, set the padding, corner radius, background color, and border color for Bordered and Service cards. Blank controls use the selected column style. **Review content** supplies alternate headings, text, and cards in TinaCMS and saved previews when enabled. For a review card that points to a draft case study, enter its regular Work path in **Link**. The preview opens the draft page, and the visitor site uses the public Content and Columns fields.

In **Gallery → Layout**, choose **Grid** for an even set of images, **Slideshow** for one image at a time, **Carousel** for a horizontal strip, or **Editorial** for a layout with larger featured images. Set the Carousel **Aspect ratio** to **Auto (first image)** to use the first visible image’s proportions, including images from TinaCloud. Empty galleries use thumbnail placeholders in the editor preview.

- **Marquee** repeats Text, Icon, Logo, and Divider blocks. Layout sets the direction, speed, block spacing, width, and optional heading. Marquee uses edge-to-edge **Full width** by default. Add a custom logo or use the logo from Global Settings. Visitors who prefer reduced motion see a static strip.
- **Email signup** offers stacked and side-by-side layouts, desktop and mobile form widths, and an integrated or separate submit button. Every published block saves signups in Netlify and forwards them to the Klaviyo Email List. Additional blocks use page-specific form names and the same double opt-in flow. [Newsletter signups](#newsletter-signups)
- **Blog posts** shows published posts newest first in the preview and on the site. Choose Grid, Carousel, or Editorial, set a post limit and card spacing, and optionally use a carousel on mobile. **Post cards** sets the image shape, alignment, and whether to show the cover, date, author, or summary.
- **Video** can use an MP4 or WebM from Tina’s media library, a direct file URL, or a YouTube or Vimeo link. Set a cover image, aspect ratio, desktop and mobile widths, and optional looping or muted autoplay. Local videos can use an English WebVTT file. In **Caption**, add optional text and set the link’s label, destination, and style.
- **FAQ** uses rows with right-aligned carets and smoothly expanding rich-text answers. Use **Layout → Show question borders** to add row dividers. Layout can also open the first question by default.
- **Multicolumn** starts with three plain, centered columns that stack on mobile. Set column counts, alignment, spacing, or borders in **Layout**. Open a column in the outline to edit its image, text, button, alignment, image ratio, spacing, or desktop and mobile typography.
- **Multirow** uses repeatable Image with text rows. Set their desktop placement, mobile order, image size, alignment, and spacing under Layout. Each row can override the shared image and text settings.

## Edit Global Settings, the header, and the footer

Open **Global Settings** in TinaCMS. **Brand** contains the site name, logo, and favicon. Use **Colors**, **Typography**, **Page layout**, and **Buttons** to set the defaults and check the homepage preview before saving. Page content width applies to the main content, and case study text has its own reading width. The favicon appears in the browser tab after saving and reloading.

In **Global Settings → Theme**, choose the default appearance and control whether visitors see the light/dark switch. Use the header switch to try either appearance in the current Tina preview. Choose **Save settings** to store the default and visibility choices. Visitors who have used the switch keep their preference while it is enabled.

In **Global Settings → Breadcrumbs**, use **Show breadcrumbs** to show or hide the Home link and current page name below the header. The setting is on by default. Check the change in the homepage preview, then choose **Save settings** to apply it across the site.

Set **Position** to **Above banner** to place the trail directly above the first Hero. It follows the Hero’s top margin and aligns with the edge of an inset banner. On a page without a leading Hero, it appears at the top of the content. Choose **Below header** to place the trail directly after the header.

After saving Global Settings online, open a page, case study, or blog post preview to see the latest saved settings. The public site picks up the changes when the project owner publishes the corresponding Netlify build.

Under **Buttons**, open **Primary** or **Secondary** to set background, text, and border colors. Use the palette or set a custom color with the picker or a hex code. Clear the custom color to use the palette selection again.

Open **Header** or **Footer** from a page preview to edit the group across the site. In **Main header**, arrange **Header links** or add an **Announcement bar** to the group.

In regular link fields, enter `#` to jump to the top of the current page. Use an anchor such as `#contact` to jump to a section with that ID on the same page. Use `/#contact` to reach the homepage contact form from another page.

Under **Footer → Main footer**, edit **Brand**, **Explore**, and **Contact**, or add another Menu or Text block. Brand uses the logo or site name from Global Settings. Contact uses its own link or email, then the default inquiry email. Under **Policies and links**, edit the copyright notice and any additional footer links. The copyright notice defaults to the current year and site name. The public footer shows Contact and link blocks once they have usable destinations. The Privacy Policy and Terms & Conditions links are managed automatically from **Policies**.

To connect DALAYON’s accounts, expand **Footer → Policies and links → Social media links → Profiles** and choose **Add profile**. Paste the full HTTPS profile URL or save `#` as a placeholder until the URL is ready. For a placeholder, enter a platform name such as `Instagram` or `Facebook` in **Link label** to show its dimmed icon in the visual editor. Other labels use a generic link icon. The public footer hides placeholders. Recognized profile URLs supply the link label automatically, and you can customize it in **Link label**. Drag to change the order and use **Hide on site** to keep a profile off the website. Check the desktop and mobile previews, then choose **Save footer**. Complete, visible profiles appear in the shared footer after deployment. **Publish readiness** flags incomplete profiles and invalid URLs.

The **Main header** panel groups logo position, menu layout and links, appearance, typography, and color overrides. Upload the logo and set its desktop and mobile heights in **Global Settings → Brand**. Under **Global Settings → Typography**, Instrument Sans is the default body font and the heading font follows it. In either Header section, open **Typography** to inherit the global family or choose another family and set desktop and mobile text sizes. The current announcement uses 12px and the main header uses 15px. The Main header's Colors panel also controls the discovery-call button background and divider color. Select **Bottom row** in the Menu panel to access bottom-row colors and the divider between rows.

In **Header → Announcement bar**, add and reorder messages and give them optional destinations. For a link on only part of a message, select that text in the rich-text editor and use its link control, leaving the message's separate Link field blank. Open **Display** and choose **Slider** or **Grid**. With Slider, enable automatic rotation, set the interval, or hide the arrows. Using an arrow restarts the timer when autoplay is on. Hiding the arrows with autoplay off shows every message. Selecting an individual announcement in the editor holds it in view while you edit. Grid shows up to three columns and stacks on small screens.

Enable **Preview only** for internal notices that should appear in local development and TinaCMS previews. For a public announcement, add approved copy and turn off **Preview only** before saving the header.

The header lists your links first, followed by published pages opted into **Show in main navigation**. The outline marks those pages **Automatic**. Choose **Add to list** to edit the link or reorder it, then save the Header group. To remove an automatic link, turn off **Show in main navigation** for that page. Links to draft or missing site pages stay hidden. Set the default inquiry email under **Global Settings → Contact**. The Contact form section can show a direct email link beneath the form. Its own email takes precedence over the global inquiry email.

## Manage website policies

Open **Global → Policies** in TinaCMS, or use **Global Settings → Policies**. This is a global website setting. The Apps area manages integrations. The policy overview lists the two required written policies and their saved status, review items, dates, and fixed public URLs.

| Policy | Public URL | Saved editor preview |
| --- | --- | --- |
| Privacy Policy | `/privacy-policy/` | `/_cms/pages/privacy-policy?standalone` |
| Terms & Conditions | `/terms/` | `/_cms/pages/terms?standalone` |

The policies use the existing visual page editor and have fixed document names and routes. Manage their text through **Edit policy**, using the section and rich-text controls. Keep the document on **Draft** while reviewing it.

1. Under **Legal and contact information**, click **Manage details**. In **Global Settings → Legal information**, enter the confirmed registered company or legal entity name, official business address, privacy contact email, legal contact email, and applicable jurisdiction. Save the settings. These details appear automatically on the policies and can be maintained in one place.
2. Open **Edit policy** for each document. Complete the written policy, resolve all owner-review placeholders and internal drafting notes, and review the policy against DALAYON's actual services, data practices, and approved business information. In **Page settings → Policy information**, enter the confirmed **Effective date** and **Last reviewed date**. Save the page.
3. Check **Publish readiness** in the page editor and the review items in the Policies overview. Use the overview's **Preview** button or the editor's **Open saved preview** to inspect the saved document. Use the Desktop and Mobile preview controls to review layout, readable text, section links, and contact links. Click **Refresh status** on the overview after saving.
4. Once the site owner has approved the final legal wording, details and dates, set **Content visibility** to **Ready to publish** and save. The policy overview shows **Draft** for work in progress, **Needs review** if an approval toggle has been set but review items remain, or **Ready to publish** when the policy also passes the required checks. Leave unapproved policies on **Draft**.

The policy dates, applicable contact, legal entity, address, and jurisdiction are displayed automatically on each policy. The public build includes a policy route only when the document is marked **Ready to publish** and its required legal information, dates and written body pass the review checks. The shared footer adds the available policy links automatically and suppresses duplicate links. Contact, booking and newsletter signup sections automatically link to the available Privacy Policy. Draft policies remain available in the editor preview for review.

To review locally, start `npm run dev` as described under [Run the site and visual editor](#run-the-site-and-visual-editor), open the local visual editor, and select **Policies**. For hosted review, open TinaCMS on the owner-approved private Netlify preview, sign in, and use the same Policies workflow. An online save writes to GitHub and can initiate a Netlify build. Saving a policy or making it ready in TinaCMS does not publish the website. The site owner must review the matching **Ready** build in Netlify and authorize publication separately.

### Privacy requests and data retention

Dalayon Continuum OPC approved the retention periods below. The privacy and legal contact is `dalayonwebsite@gmail.com`. The business address, policy dates, and final policy review remain pending. The retention schedule is an owner/admin procedure managed in TinaCMS under **Global → Privacy & retention**. The review dashboard scans bounded read-only provider records, tracks privacy cases and approval decisions, and records provider outcomes. Provider disposal is performed manually by the authorized operator.

| Record | Approved review and retention rule |
| --- | --- |
| Unsuccessful project enquiries | 12 months from the last relevant enquiry or conversation activity. |
| Inactive discovery-call bookings | 12 months from the last relevant activity, including booking closure or later follow-up. Preserve records associated with ongoing client work under its separate agreement. |
| Unconfirmed newsletter signups | Review after 90 days. Check the actual signup and consent status before deciding which unneeded records can be removed. |
| Confirmed newsletter subscribers | Keep while their consent is valid for the newsletter purpose. Stop newsletter marketing when consent is withdrawn and keep only the suppression information necessary to respect opt-outs. |
| Client, contractual, financial, legal, security/log and backup records | Document the applicable purpose, required retention period or review date, and disposal method for each category. Keep records subject to applicable obligations or a legal hold until the reason for preservation ends. |

Retain personal information only as needed for the declared purposes and applicable legal requirements. Dispose of it securely when retention is no longer justified. [National Privacy Commission implementing rules](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/)

#### Run a retention review or respond to a privacy request

Open **Global → Privacy & retention** when its notification badge shows a number. The badge counts distinct untracked retention candidates and open cases. When an item already has an open retention case, it is counted once. A plus sign indicates that some sources or the register could not be fully checked, and an exclamation mark indicates incomplete or unavailable review data. The sidebar refreshes periodically while the editor is open, and loading or updating the review dashboard updates the displayed count. Local and staging samples are isolated from the hosted managed-record count.

Start with the **Review notifications** panel. Select an inquiry, booking or newsletter count to go to its highlighted source section. Select the open, due or hold case controls to find the matching cases in the register. Use **Start review** to begin an untracked candidate or **Open existing review** to resume its case. Within an open case, pending identity and decision fields and unresolved connected-system checks are highlighted, including checks whose selected outcome still needs evidence. If a source is incomplete, use its review notice and connected management app to verify records manually. The count reflects current review signals, so closing a case removes its open-case alert; an underlying provider record that remains flagged can still require review. Use **Refresh data** to rescan without sending an email. All deletion and approval safeguards in the steps below continue to apply.

1. The assigned DALAYON administrator monitors the privacy mailbox and acknowledges new requests. In **Global → Privacy & retention → New privacy request**, choose the request type, received date and optional review date, then select **Create request**. The register assigns the next unique reference, for example `PRIV-001` or `PRIV-002`, on successful creation. Existing case references and provider references for retention reviews are preserved. Synthetic test requests use their own isolated `QA-PRIV-` sequence. Keep the reference with the original request in the restricted mailbox or provider. Verify the requester's identity or authorization proportionately before sharing, correcting or deleting records. Handle access, rectification, objection, withdrawal and erasure requests under the applicable law, including any additional rules that apply to an international client. [Data Privacy Act, Chapter IV](https://privacy.gov.ph/Data-Privacy-Act/)
2. Set a monthly review and track individual due dates against the approved schedule. Review the candidate inventory and its source availability, open a retention case, and set its review date. A candidate is a prompt for investigation. Before removing anything, find the relevant form submissions, mailbox threads, booking/calendar IDs and marketing profile and its consent status. Check the most recent relevant activity across the connected systems, the separate project agreement and any applicable recordkeeping requirement, dispute, incident investigation or legal hold. Suspend affected deletion where preservation is required and document the reason and next review date.
3. Record identity verification where required, any legal hold, the proposed action and the decision rationale in the restricted register. The owner or authorized administrator approves each actual deletion scope. Remove only the identified data after checking related records and shared conversations.
4. Apply the approved action across the systems in the table below. When a provider needs to handle the request, use its authorized support or privacy channel and track the response. For access or export requests, redact other people's information where appropriate and provide the information securely. Use the same system inventory for corrections.
5. Verify each result directly in its provider or store, including linked records, pending trash periods and affected exports. Resolve each system checklist entry with a minimal evidence reference or a documented exception. Completion requires the reviewed decision, identity verification where applicable, a cleared hold and all system outcomes. Record completion or a documented exception and confirm the outcome to the requester within the applicable response period. If an action cannot be completed, record the reason, owner and follow-up. Keep a minimized record of the request and resolution for its justified retention period. Keep personal data, exports and request details in restricted DALAYON systems and out of GitHub, this repository and public QA fixtures.

#### Automatic retention checks and owner reminders

The **Automatic retention checks** card in **Global → Privacy & retention** shows the background check's configuration, latest run, alert delivery status and source coverage. The scheduled `privacy-retention-check` Netlify function runs daily at 8 AM Philippine time (00:00 UTC) when the feature has been enabled on the published deployment. It uses the same bounded, read-only review inventory and the restricted register to find newly flagged records and open cases whose review dates have arrived. It also flags records whose dates or eligibility need verification and changes in source availability. The dashboard's **Refresh data** still reads the latest inventory on demand.

The reminder uses the existing DALAYON Gmail send connection and delivers a branded, count-only summary to `dalayonwebsite@gmail.com`. Select **Review Records** to open Privacy & retention directly in the authenticated TinaCMS editor. The email includes a plain-text version and direct link for mail clients that cannot display the HTML design. Individual reminders are deduplicated by the record and its review date, even if a scan temporarily cannot read a source. A later review date can generate a new reminder when it becomes due. An incomplete source is a reason to verify coverage, not confirmation that all records have been checked. The daily checks and email do not approve, modify or delete any provider record, create privacy cases, or change existing case decisions. Approval, manual provider action and evidence recording follow the procedure above.

Before activating the daily checks, verify DALAYON Gmail send access, the required read-only provider connections and the status card. The owner-approved Netlify key `DALAYON_RETENTION_AUTOMATION_ENABLED` is `1` for **Production** and `0` for deploy previews, branches, agent runs and local development. On the existing plan the key is available to all scopes, including Functions. The dedicated `cms-updates` deployment excludes production scheduled functions and uses synthetic fixtures. Netlify executes schedules only on published deploys, so private Ready builds can be reviewed without starting the live timer. After separate publication approval, confirm the first real scheduled check and its delivery status in TinaCMS. For a failed or uncertain delivery, inspect the status and DALAYON Sent folder before attempting another message. To pause production reminders, set the Production value to `0` and apply the configuration to the next separately authorized deployment. [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)

To test an actual notification before launch, sign in to the private main editor as the DALAYON owner, open **Global → Privacy & retention → Open synthetic test mode**, and choose **Send sample notification**. Confirm the fixed fictional record and recipient. The test uses the same reminder-formatting and Gmail delivery path, labels the message as a test in the subject and body, and uses its own rate-limited test ledger. Its **Review Records** button opens the same authorized private preview in synthetic test mode. The owner approved a separate sample journal for the materially redesigned email so the earlier plain-text test is preserved and the redesigned format can be verified immediately. The branded sample continues to allow one attempt every 24 hours. The daily production schedule, customer records, privacy cases and delivery history are isolated from this test. Check the DALAYON mailbox after the result is shown. Local development and the dedicated update staging preview have no live sample-send access.

On the same owner-authorized private synthetic workspace, open **Sample app notification emails**, choose **Send app sample emails** and confirm. The available app samples each send one fictional [TEST] email to the DALAYON mailbox. **Review Inquiry**, **Review Bookings** and **Review Subscribers** open the matching app in that private build. The email uses the real owner notification formatting, with a clearly fictional test label and a separate per-app delivery status. Each type has its own 24-hour attempt limit and sample journal. Check the Gmail Inbox or Spam folder and use the action buttons after signing in. Keep the delivered sample preview origin authorized until the owner finishes testing its links. The production webhooks, normal alerts, real records and scheduled retention status remain separate.

#### Connected-system review and disposal

| System | Record discovery and approved action |
| --- | --- |
| **Netlify Forms** | **Apps → Netlify Forms** provides a read-only view, while **Apps → Inquiries** shows contact submissions. Check all relevant `contact`, `contact-*`, `newsletter` and `newsletter-*` forms, including Verified and Spam records. The authorized admin can delete the selected submission IDs from the Netlify Forms dashboard after capturing the required cross-system references. Preserve form definitions and unrelated submissions. Email copies, bookings and stored editor records need separate handling. [Netlify form submissions](https://docs.netlify.com/manage/forms/submissions/#delete-a-form-submission) |
| **Gmail** | Locate original form notification emails, linked conversations, sent replies and relevant attachments or files using the verified submission ID, address and thread. Editor **Archive** and **Move to Trash** are reversible mailbox/folder actions, and the original submission is retained. For approved erasure, remove the scoped mailbox messages and review Trash until deletion is permanent. Gmail ordinarily clears items from Trash after 30 days, with a per-message permanent-delete option. Preserve other clients' records when a thread is shared. [Gmail deletion controls](https://support.google.com/mail/answer/7401) |
| **Netlify Blobs** | Inspect the individual matched inquiry and newsletter records using the project Blobs UI or authorized SDK tooling. The exact store and key mapping is described below. Have an authorized developer remove the approved individual blob records and verify they stay absent after the relevant sync cycle. Do not erase an entire store or shared synchronization cursor. [Netlify Blobs API and UI](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |
| **Cal.com and Google Calendar / Meet** | Find the related booking using the UID and attendee details. **Apps → Bookings** can manage appointments, including cancellation. Handle stored booking data erasure separately from appointment cancellation. Where the Cal.com dashboard lacks a deletion control for the relevant record, coordinate with Cal.com's privacy/support channel for the identified booking and obtain confirmation. Check the DALAYON Calendar event, invitation copies and any associated meeting files or recordings that exist. Review Google Calendar Trash and any separately stored files as part of disposal. Preserve active appointments and their necessary data. [Cal.com privacy](https://cal.com/privacy), [Google Calendar deletion controls](https://support.google.com/calendar/answer/37113) |
| **Klaviyo** | In **Audience → Profiles**, verify the exact email address, subscription and suppression status and list membership. For regular cleanup, review the unconfirmed or inactive records against the approved schedule. Preserve the minimum necessary opt-out information and check that removal cannot inadvertently restore consent. For a valid erasure request, use the applicable individual profile privacy-deletion option after addressing any legally justified suppression record. Removing a profile from the list, suppression and profile erasure have different effects. Profile deletion is irreversible and new submissions can recreate a profile. Verify the result and associated Forms/Blobs copies separately. [Klaviyo profile deletion](https://help.klaviyo.com/hc/en-us/articles/115005073847), [Klaviyo consent controls](https://help.klaviyo.com/hc/en-us/articles/360037101072) |
| **Exports, logs and backups** | Check downloaded Forms CSVs, profile exports, local copies, relevant project/cloud storage and access-controlled backups. Record the applicable retention window and securely remove expired or approved copies. Where provider backups or logs cannot be directly edited, document the provider's confirmed deletion/expiry handling, access limits and follow-up. If backup data is restored, apply completed deletion and opt-out decisions before normal use. |

#### Netlify Blob records for targeted removal

The code uses SHA-256 hashes for keys, so searching solely for the visitor's email in the Blobs dashboard cannot identify every related record. Obtain the actual Netlify submission ID, its stored email, linked Gmail thread IDs and applicable newsletter list ID before changing the underlying records. In the table, `hash(...values)` means the `contactReplyKey` function in `src/editor/contact-reply-thread.ts`, which hashes the JSON array of its arguments using SHA-256.

| Store | Record identification and dependency |
| --- | --- |
| `contact-inquiry-conversations` | The record key is `hash(inquiryId, email)` and contains saved reply records and linked Gmail thread IDs. Identify those links before removing the scoped conversation record. |
| `contact-gmail-previews` | The key is `thread/<gmailThreadId>`. This is a cached thread preview. Check for other retained inquiries referencing the same thread first. The worker can regenerate a linked preview, so coordinate removal of the relevant source and conversation link before clearing the cache, and recheck after synchronization. The global `history` cursor is shared and should be preserved. |
| `contact-inquiry-archive` | The relevant keys are `<hash(siteId)>/<hash(inquiryId)>` and the scoped `trash/` and `action/` variants. Review folder state/locks with the source submission. |
| `contact-inquiry-read-receipts` | The related receipt keys share the prefix `<hash(siteId)>/<hash(inquiryId)>/`. Review and remove only the receipts for the approved inquiry. |
| `contact-inquiry-replies` | Legacy reply deduplication uses `hash(inquiryId, requestId)` and can contain a fingerprint. Locate associated request IDs from authorized records where available. A developer must investigate any legacy record whose association cannot be verified. |
| `newsletter-signup-requests` | The key hashes the list ID, a newline and the normalized address. Request metadata can include submission ID, attempt ID and start time. Review the 90-day unconfirmed case alongside the Forms events and Klaviyo profile, including subscription or suppression status, before deleting any deduplication record. A stale event must not resend a confirmation or overwrite an opt-out. Review the optional `NEWSLETTER_PREVIOUS_CONFIRMATIONS` legacy hashes when applicable. |
| `klaviyo-subscriber-views` | A per-editor/list watermark for unread counts, keyed by a hash of list ID and editor user ID. Manage this tracking record separately as administrator data. |
| `dalayon-branded-inquiry-notifications`, `dalayon-branded-booking-notifications`, `dalayon-branded-newsletter-notifications` | Minimal delivery-state ledgers, containing hashed event identifiers and the send status only. Inquiry uses SHA-256 of the submission ID. Bookings uses SHA-256 of the event name, event type ID and booking UID separated by newlines. Newsletter uses SHA-256 of the JSON array `[listId, profileId, joinedTime]`, using the provider join timestamp in ISO format. Locate only the corresponding approved record, review the need to retain its duplicate-prevention history and open the matching Gmail message by the shortened reference. Coordinate disposal with the source record and provider retry window so old events cannot send again. |
| `dalayon-privacy-register` / `dalayon-privacy-register-qa` | Each case is stored separately under `case/<UUID>`. Review minimized case notes and references under a documented case-specific retention period. If disposal is authorized after checking obligations and holds, a qualified administrator can remove the exact record key and verify its absence. Keep synthetic QA cases in the separate QA store. |

The private case register and read-only review inventory support the manual procedure above. The inventory provides bounded candidate discovery and flags incomplete or unavailable sources. Administrators must verify cross-system activity, identity and consent, and carry out each approved action in the relevant provider. There is no scheduled deletion worker or cross-system erasure API. Provider-specific disposal permissions, processing arrangements, log and backup retention, legacy-Blob mapping, and operator assignment still need confirmation. Use the dashboard’s synthetic test mode for rehearsal. Hosted test cases are stored separately from real cases, and staging uses isolated fixtures. Keep direct identifiers and request correspondence in the authorized provider systems, referenced by minimal case IDs.

## Create standalone pages

Open **Pages** in the editor menu and choose **Add File**. Enter a title and check the suggested filename, which sets the URL. For example, `about` opens at `/about/`. Use **+** to add sections and **Save** to create the page.

Use **Visibility** to find drafts or published documents in Pages, Blogs, and Case studies. Blogs and Case studies also have a **Category** filter. Use **Search** with either filter to narrow the results. Clear the filters to return to Tina’s standard file table and file actions.

Open the saved page from **Pages** to edit it with a live preview. **Content visibility** starts as **Draft**. Choose **Ready to publish** after approval and check Netlify for the deployment. Enable **Show in main navigation** to add the page to the site header after deployment.

## Edit case studies

Open **Case studies** in the editor menu. In **Page settings**, edit the title, summary, story, author, date, and cover. Choose or add a **Case study category** and open **Search engine listing** to preview the search title, description, and URL. Set **Content visibility** to **Ready to publish** when the project is ready for a production build. The Case studies list shows the saved **Category** and **Status**.

Use the three-dot menu beside a folder or in its breadcrumb to **Rename folder** or **Delete folder**. Enter a new folder name to review the case study URLs that will change. Copy any offered rules into `public/_redirects` before publishing the rename to Netlify. Deleting removes the folder and its contents after you confirm. Push local changes to sync the folders with TinaCloud. Hosted folder actions are available to the configured TinaCloud project owner and users whose sign-in response identifies them as project admins.

Open **Case study story → Layout** to set the content width and the desktop or mobile position of the story. Open **Typography** to set the text alignment for each device. **Show under Featured work** includes the published project in Featured work sections. The **Case study category** filter is available in **Featured work** and **Project listing**. In **Featured work → Layout**, choose **Grid** or **List** and set **Projects to show**. Grid offers separate column settings for desktop and mobile.

The example case study is a draft for trying the editor. Replace it with approved work before publishing.

## Edit blog posts

Open **Blogs** in the main menu and choose **Add File**. Enter a title, summary, and post content. You can also add an author, date, cover image, and SEO overrides. Use **Page settings** to edit the author, choose or add a **Blog category**, and preview the **Search engine listing**. Save the post to make a new category available in the other blog category selectors. Set **Content visibility** to **Ready to publish** when the post is ready for the public build. Use the **Category** and **Status** columns in the Blogs list to review saved posts. Published posts appear at `/blog/<slug>/` and in date order on `/blog/`.

The example blog post is a draft for trying the editor.

Open **Pages → Blog** to edit the index and its **Blog posts** section. Enable **Show in main navigation** there to add Blog to the global header.

In **Homepage → Blog posts**, use **Blog category** to show all categories or one category. The section only shows published posts, in the editor preview and on the live site.

To clear a category from one entry, choose **Uncategorized** and save it. To remove a shared category, choose **Manage categories** beside the category picker, open **Article categories** in Global Settings, select **Remove**, and save. Entries in a removed category appear as uncategorized, and sections using its filter show all published entries. Select **Restore** and save to bring back the category and its earlier assignments.

## Edit SEO metadata

In **Global Settings → SEO**, set the default meta description and social sharing image. On any page, case study, or blog post, open **Page settings → SEO** to override the title, description, or image. Clear a field to use its fallback. The SEO title updates the browser tab and metadata. It leaves the page heading and navigation label as entered. Case studies and blog posts fall back to their summary and cover before using the global defaults. If no sharing image or favicon is set, the site uses the current DALAYON mark as provisional branding. Approved assets can be uploaded through the existing Global Settings fields.

## Newsletter signups

In TinaCMS, turn off **Preview inspector** to test the signup arrow. The editor, saved preview, and local site show **Newsletter signup preview** after a valid test entry. To check email delivery, open a hosted page with an **Email signup** block.

Every published **Email signup** block uses the same Klaviyo Email List. The form stays on the page and shows a loading indicator while it submits the signup. After Netlify accepts the form, the visitor sees confirmation instructions. The Email List uses double opt-in, so the subscriber joins the list after clicking the confirmation link.

The public form uses the same acknowledgment for every valid email address. Subscription and consent status is available only in the signed-in Klaviyo screens. The verified Netlify submission triggers a server-side membership and consent check.

The server claims each confirmation request atomically in `newsletter-signup-requests`. Repeat submissions may create separate Forms entries, but accepted requests are deduplicated. A definite provider rejection can be retried immediately. If delivery is uncertain, a new verified submission after 30 minutes rechecks membership and may retry. Existing unsubscribe and suppression records are respected. A previously accepted but unrecorded request may produce a second confirmation after the cooldown.

`NEWSLETTER_PREVIOUS_CONFIRMATIONS` is an optional Netlify environment variable for older signups whose confirmation requests were accepted before the signup store was in use. Each value is the SHA-256 hex digest of the list ID, a newline, and the trimmed lowercase address. Separate multiple hashes with whitespace. Use only entries that can be matched to an accepted request in the submission logs.

1. Enable Netlify Forms detection before building. Set `KLAVIYO_LIST_ID` and save `KLAVIYO_PRIVATE_API_KEY` as a secret available to production Netlify Functions. The key needs read and write access to Lists, Profiles, and Subscriptions.
2. On a Ready deploy, check the markup and behavior for the homepage form and any additional **Email signup** blocks. Netlify uses `newsletter` for the first homepage form and a `newsletter-` prefix for other blocks. A Ready deploy can still trigger the currently published submission handler, so email delivery must be checked with the updated handler active.
3. With the updated handler published, use an approved test address to submit on a page with an additional **Email signup** block. Verify an entry under that form in **Netlify → Forms** and one opt-in email. Submit the same address from the homepage before clicking the link and confirm that only one confirmation email was requested. Click the link, find the address under **Klaviyo → Audience → Lists & segments → Email List → Members**, then submit again and verify the same neutral acknowledgment without another confirmation request. [Netlify Forms events](https://docs.netlify.com/build/functions/trigger-on-events/#form-events), [Klaviyo API consent](https://developers.klaviyo.com/en/docs/collect_email_and_sms_consent_via_api)

The **DALAYON newsletter subscriber alert** flow sends an internal email to `dalayonwebsite@gmail.com` when someone joins **Email List**. Website signups join after double opt-in. To change the recipient, edit **Send to** on the internal alert action and confirm the new address through the email Klaviyo sends. [Klaviyo alert flow](https://www.klaviyo.com/flow/TFzCPt/edit)

## Open Apps in TinaCMS

Open the navigation menu and choose **Apps → Klaviyo**. Use **Open homepage editor** to edit the **Email signup** section. Use the Klaviyo links to manage the newsletter audience, campaigns, and flows in Klaviyo.

In the signed-in editor, project owners and admins can open **Apps → Klaviyo → Newsletter Subscribers** to view confirmed, deliverable members of the configured list. The table uses the existing private key and requires **lists:read** and **profiles:read**. Manage subscription consent in Klaviyo. [Klaviyo list members API](https://developers.klaviyo.com/en/reference/get_profiles_for_list)

The number beside **Klaviyo** shows confirmed subscribers who joined the list since you last viewed **Newsletter Subscribers**. The first check establishes your starting point. The badge checks for new subscribers every 30 seconds while the editor is visible and clears when you open the subscriber list. Each admin has their own count.

Open the signed-in editor for a deploy that includes the dashboard and choose **Check list access** to confirm the expected list name. The check reads `KLAVIYO_LIST_ID` and `KLAVIYO_PRIVATE_API_KEY` from Netlify Functions and requires Klaviyo’s **lists:read** permission. Use the signup test to verify form delivery and double opt-in. [Newsletter signups](#newsletter-signups), [Klaviyo list API](https://developers.klaviyo.com/en/reference/get_list), [Netlify function environment variables](https://docs.netlify.com/build/functions/environment-variables/)

<a id="submissions"></a>

<a id="gmail"></a>

### Inquiries

In the hosted editor, sign in as the TinaCloud project owner or an admin and open **Apps → Inquiries**. **Inbox** lists verified messages from the shared Netlify **contact** form and additional `contact-` forms. Select an inquiry to view its submitted information, including the Shopify store URL when supplied, and open its conversation. Use **Reply → Send reply** to send a reply. The first reply starts the email conversation. For follow-ups, TinaCMS reads the message headers and continues the original Gmail thread. **Open in Gmail** shows the original email and attachments. [Netlify Forms submissions API](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/#get-verified-submissions)

Open **Spam** beside **Inbox** to review flagged contact messages. To reply to a legitimate inquiry from Spam, mark it as verified in Netlify Forms, then open it from Inbox. [Netlify form submissions](https://docs.netlify.com/manage/forms/submissions/)

The **Open Gmail** button at the top opens the DALAYON Gmail inbox in a separate tab.

Use **Search messages** to look for a sender name, email address, or text in an inquiry or its linked Gmail replies. Search runs in the selected folder and includes all of its pages. **Sort by** offers newest and oldest by last message date and sender names in either direction. **Clear search** keeps the selected sort order.

The inbox, open conversation, and unread badges check for updates every 15 seconds while Inquiries is visible. **Refresh** checks immediately. When you return after being idle, Inquiries reconnects through your TinaCMS session and keeps the current conversation and reply draft open. The Inquiries sidebar badge refreshes every 30 seconds elsewhere in the visible editor and totals unread **Inbox** and **Spam** conversations. Each row shows the latest message and timestamp, with the most recently active inquiries first. Replies sent from DALAYON Gmail appear in the same linked conversation and show **DALAYON:** in the preview. New customer replies make the inquiry unread again. Sent replies leave the count unchanged. A new email that is outside a linked Gmail conversation stays in Gmail.

Use the **⋯** beside an inquiry to **Archive**, **Move to Trash**, or **Mark as unread**. Archive and Trash are shared across the TinaCMS team. **Move to Inbox** restores an archived inbox inquiry, and **Restore from Trash** returns a trashed inquiry to its previous folder. The original Netlify form submission is retained. Archive and Trash do not contribute to the Inbox, Spam, or sidebar counts.

For a linked inquiry, these actions also update the DALAYON mailbox. **Mark as unread** marks the latest customer reply in the linked Gmail conversation. If the inquiry has no linked thread or no customer email to mark unread, the status identifies the action as TinaCMS-only. Changes made directly in Gmail do not change TinaCMS folders or read status.

For Inquiries, add `NETLIFY_FORMS_API_TOKEN` as a secret available to Netlify Functions. Use a token from a DALAYON account with access to the project’s form submissions. TinaCMS defaults to the DALAYON Netlify project. Set `NETLIFY_FORMS_SITE_ID` if the project changes. Include the token in the deploy context you intend to verify, then build again. Local TinaCMS shows a hosted-editor notice. [Netlify API authentication](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/#authentication)

#### Connect Gmail for contact replies

1. Sign in to Google Cloud as `dalayonwebsite@gmail.com`. Use **Personal mode** to create a DALAYON-owned project with a Web application OAuth client. That mode limits Google authorization to the account that created the project. Add `http://127.0.0.1:4391/oauth2callback` as the authorized redirect URI and enable the Gmail API. Download the OAuth client JSON to the setup computer. [Google Auth Platform Personal mode](https://support.google.com/cloud/answer/15544987?hl=en), [Gmail API authorization](https://developers.google.com/workspace/gmail/api/auth/web-server)
2. From the project root, run `node scripts/setup-contact-replies.mjs "C:\path\to\oauth-client.json"`, using the path to the download. Open the local URL printed by the helper in the DALAYON browser and choose **Authorize DALAYON Gmail**. Confirm `dalayonwebsite@gmail.com` and the permission to send email. After authorization, use the copy buttons to transfer the values to Netlify. The helper keeps the token in memory. Close the local helper and stop it with **Ctrl+C** when the keys are saved. [Gmail API scope reference](https://developers.google.com/workspace/gmail/api/auth/scopes)
3. Save the client ID, client secret, and refresh token as `GMAIL_CONTACT_CLIENT_ID`, `GMAIL_CONTACT_CLIENT_SECRET`, and `GMAIL_CONTACT_REFRESH_TOKEN` in Netlify **Keys and secrets**. Make the values available to Functions in the Production deploy context. Leave local development and regular previews without usable credentials. [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys), [Netlify Functions variables](https://docs.netlify.com/build/functions/environment-variables/)
4. Build a new **Ready** production deploy, sign in as a TinaCloud project owner or admin, and open an inquiry from a test address you control. Send a test reply from TinaCMS and confirm it arrives at that address. If TinaCMS cannot confirm a send, check DALAYON’s **Sent** folder before starting another attempt for the same message.

<a id="show-customer-replies-in-tinacms"></a>

#### Sync linked conversations in TinaCMS

1. Run `node scripts/setup-contact-replies.mjs --read "C:\path\to\oauth-client.json"` with the same OAuth client JSON used for sending. In the local helper, choose **Authorize DALAYON Gmail** and grant `dalayonwebsite@gmail.com` read-only Gmail access. Add the copied value as `GMAIL_CONTACT_READ_REFRESH_TOKEN` in Netlify, with the same Production Functions scope as the send token. Google classifies `gmail.readonly` as a restricted scope and may ask the mailbox owner to complete additional authorization steps. [Gmail API scope reference](https://developers.google.com/workspace/gmail/api/auth/scopes), [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)
2. On a new **Ready** production deploy, send a TinaCMS reply to a test inquiry from a separate email address you control. Return to **Apps → Inquiries → Inbox**, then reply from the test address in the same email conversation. Check that the Inbox and Inquiries badges increase automatically, the customer’s email appears in the existing conversation, and the badges clear for the opened inquiry. Send one more follow-up from TinaCMS and check that it lands in the same conversation in the recipient’s Gmail.
3. Reply directly from DALAYON Gmail in that thread. Check that TinaCMS shows the reply once and updates the preview without raising the unread count. If the conversation is open, type a draft and check that it remains in the reply box while messages refresh.

The `contact-gmail-sync` scheduled function checks Gmail history every minute on a published deploy and stores previews for linked conversations. It uses the same read-only connection and acts as a fallback for missed push notifications after publication. [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)

If DALAYON uses a second secret on the same OAuth client for read access, add `--separate-secret` to the helper command and use the JSON for that second secret. Save both copied values as Production Functions secrets. `GMAIL_CONTACT_READ_CLIENT_SECRET` selects the second secret for reading.

##### Set up Gmail push for background sync

Gmail publishes mailbox changes to Google Cloud Pub/Sub, typically within a few seconds. An authenticated Cloud Run worker updates previews for linked inquiries while TinaCMS is closed. TinaCMS reads those previews when it opens and continues refreshing in the background while visible. Netlify’s private project setting blocks third-party webhooks, so Pub/Sub calls Cloud Run. [Gmail push notifications](https://developers.google.com/workspace/gmail/api/guides/push), [Netlify project visibility](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/)

1. In the Google Cloud project that owns the Gmail read OAuth client, create a Pub/Sub topic. On that topic, grant `roles/pubsub.publisher` to `gmail-api-push@system.gserviceaccount.com`. Create an authenticated Pub/Sub push subscription for the Cloud Run service’s `/push` route. Use the base service URL as the token audience. [Authenticated Pub/Sub and Cloud Run setup](https://cloud.google.com/run/docs/tutorials/pubsub)
2. Run `npm run build:gmail-push` and deploy `.netlify/gmail-push-worker` as a Cloud Run service that requires authentication. Grant `roles/run.invoker` on this service only to the Pub/Sub push identity, the Scheduler identity, and any operator who needs to test it. Set the request timeout and Pub/Sub acknowledgement deadline to 60 seconds. Use zero minimum instances. Google Cloud requires a billing account for the service. [Cloud Run pricing](https://cloud.google.com/run/pricing)
3. Set `GMAIL_PUSH_TOPIC` and `GMAIL_PUSH_SUBSCRIPTION` to their full `projects/...` resource names. Set `NETLIFY_SITE_ID` to the DALAYON project ID. Use Secret Manager for `GMAIL_CONTACT_CLIENT_ID`, `GMAIL_CONTACT_READ_CLIENT_SECRET`, `GMAIL_CONTACT_READ_REFRESH_TOKEN`, and `NETLIFY_BLOBS_TOKEN`. Use Gmail read-only credentials and a Netlify identity whose project access is limited to DALAYON. Grant the worker’s runtime identity access only to its required secrets. [Cloud Run secrets](https://cloud.google.com/run/docs/configuring/services/secrets), [Netlify Blobs access](https://docs.netlify.com/build/data-and-storage/netlify-blobs/#getstore), [Netlify project roles](https://docs.netlify.com/manage/accounts-and-billing/team-management/roles-and-permissions/)
4. Create a daily Cloud Scheduler job that sends an authenticated `POST` to `/renew`, with the service’s base URL as the OIDC audience. Run the job once to start Gmail watching. `/renew` also reconciles Gmail history, so it can catch missed events on an unpublished deploy. [Cloud Scheduler OIDC authentication](https://cloud.google.com/scheduler/docs/http-target-auth)
5. With TinaCMS closed, reply to a linked test inquiry from the customer account. Check the successful `/push` request and the updated linked preview in Netlify Blobs before opening TinaCMS. Reopen the unpublished preview and verify the unread badge, updated inbox preview, and existing conversation. Close it again, reply in the same conversation from DALAYON Gmail, and verify the push updates the preview without marking the inquiry unread again. Confirm the Netlify project remains private and its live deploy is locked.

#### Sync inquiry actions to Gmail

1. Create a dedicated Web application OAuth client for mailbox changes in the same DALAYON Google Cloud project, with `http://127.0.0.1:4391/oauth2callback` as its authorized redirect URI. Run `node scripts/setup-contact-replies.mjs --modify "C:\path\to\oauth-client.json"` and authorize the DALAYON mailbox for `gmail.modify`. [Google Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
2. Use the helper’s copy buttons to save `GMAIL_CONTACT_MODIFY_CLIENT_ID`, `GMAIL_CONTACT_MODIFY_CLIENT_SECRET`, and `GMAIL_CONTACT_MODIFY_REFRESH_TOKEN` as secrets in Netlify. Use real values only in the Production deploy context. Limit access to Functions when the plan supports scope selection. Keep the send and read credentials in place. [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)
3. On a new **Ready** deploy, open a linked test inquiry with a customer reply. From the **⋯** menu, mark it unread and check the Gmail message, TinaCMS Inbox count, and sidebar badge. Archive the test inquiry and check that it leaves both inboxes. Restore it. Move it to Trash, verify both Trash views, then restore it again.

### Netlify Forms

Open **Apps → Netlify Forms** to review website submissions for the configured Netlify project. Choose **All forms** or a particular form, switch between **Verified** and **Spam**, and expand a message for its submitted details. **Open Netlify Forms** opens the project's Forms dashboard. The TinaCMS view is read-only and uses the same server-side `NETLIFY_FORMS_API_TOKEN` and project setting as Inquiries. [Netlify submissions API](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/#forms)

### Bookings

Edit **Pages → Book a Meeting → Booking** to change the introduction or Cal.com link on `/book/`. The homepage’s **Book a meeting** button links to this page. Customers choose a time and request a meeting. Cal.com sends the calendar invitation after a host approves the request. The direct calendar link below the widget is available if the embed fails. [Cal.com booking approval](https://cal.com/help/event-types/how-to-requires)

In the hosted editor, project owners and admins can open **Apps → Bookings**. It opens on **Upcoming**, followed by **Pending** and **Canceled**. Times are shown in Philippine time.

- In **Pending**, use **Approve** or **Decline**, then confirm. Approved bookings move to **Upcoming**. Cal.com can share an optional decline reason with the requester.
- In **Upcoming**, use **Reschedule**, pick a date, and choose **Show available times**. Select a time and choose **Confirm new time**. Use **Invite guest** to send a calendar invitation for the existing meeting through Cal.com. Each attendee needs a separate email address. Cal.com treats +aliases of an attendee’s address as the same inbox. [Cal.com guest invitations](https://cal.com/docs/api-reference/v2/bookings-guests/add-guests-to-an-existing-booking)
- In **Upcoming** or **Pending**, use **Cancel booking**, review the details, and choose **Confirm cancellation**. Cal.com can share an optional cancellation reason, and the app opens **Canceled** after confirmation.

Use **Refresh** to load changes made in Cal.com. Select a meeting title or **Open Cal.com** to open the provider dashboard. [Manage Cal.com bookings](https://cal.com/help/bookings/manage-a-booking)

The app reads `CALCOM_API_KEY` and `CALCOM_EVENT_TYPE_ID` from the server environment. Store the key as a Netlify secret for the production context and any approved preview branch. The current DALAYON key expires on **12 December 2027**. To replace it, create a new key in the DALAYON account, update the secret, deploy, verify the booking tabs, and revoke the old key. When changing the public booking link, update the event type ID as well. Find the numeric ID under **Links → ⋯ → Troubleshoot**. [Cal.com API keys](https://cal.com/help/api-keys) · [Find the Link ID](https://cal.com/help/event-types/link-id) · [DALAYON Keys and secrets](https://app.netlify.com/projects/dalayon-website-continuum/manage/keys)

## Contact form submissions

Add or edit **Contact form** in a page’s Template. Open **Form** to choose its width, show or hide the optional phone field, and style the submit button. The phone field starts with Philippines **+63**.

In TinaCMS, turn off **Preview inspector** to try **Send message**. The TinaCMS and local site previews validate the form and show a test confirmation. Use the hosted site to verify delivery to Netlify.

The contact form stays on the page and shows a loading indicator while it sends. A thank-you popup appears when Netlify accepts the message. If the request fails, the visitor can retry with their answers still in the form.

Netlify stores inquiries from the first homepage and Contact page forms under **DALAYON project → Forms → contact**. A hidden form definition registers their shared fields even when the homepage form is hidden. Other Contact form blocks have their own `contact-` names. Open a submission to read the visitor’s name, email, Shopify store URL if supplied, phone if supplied, and message. Use **Download as CSV** to export verified submissions. [Netlify form submissions](https://docs.netlify.com/manage/forms/submissions/)

When connecting the GitHub repository to the intended Netlify project:

1. Enable **Forms → Enable form detection** before deploying the approved build. [Netlify Forms setup](https://docs.netlify.com/manage/forms/setup/)
2. After deployment, send one clearly labeled test inquiry from the hosted `/contact/` page. Confirm the thank-you popup appears without changing the page, then check that the message and Shopify store URL are listed under **Forms → contact** and **Apps → Inquiries**.
3. DALAYON's `contact` notification sends email copies to `dalayonwebsite@gmail.com`. To change the recipient, open **Forms → Notifications**, edit the contact rule, and check delivery with a test inquiry. [Netlify notification settings](https://app.netlify.com/projects/dalayon-website-continuum/manage/forms/notifications), [Netlify form notifications](https://docs.netlify.com/manage/forms/notifications/)

The contact form supplies the notification subject as `Contact Inquiry (visitor@example.com)`. Its hidden `subject` field overrides the dashboard subject. Gmail applies the **Contact Inquiry** label to Netlify notifications whose subject contains **Contact Inquiry**. [Netlify subject settings](https://docs.netlify.com/manage/forms/notifications/#customize-the-email-subject-line)

## DALAYON email notifications

The website's branded emails use the forest green DALAYON header, pale background, lime action button, responsive email layout and plain-text fallback. Replies sent from **Apps → Inquiries** keep their Gmail conversation and use **Contact DALAYON** to open the public contact page. The recipient can reply in their email app to continue the conversation.

The prepared owner notifications all go to the DALAYON Gmail mailbox. **Review Inquiry**, **Review Bookings** and **Review Subscribers** open their matching authenticated TinaCMS apps. The messages contain only an event summary and a hashed notification reference. Detailed records remain in the authenticated apps. If TinaCMS opens Homepage on a fresh sign-in, reopen the email's action link after signing in.

Klaviyo's actual **Email List → Consent pages → Email confirmation → Opt-in email** has the DALAYON colors and the native **Confirm subscription** action. Its secure confirmation URL and double opt-in remain intact. The existing newsletter subscriber alert is live for the DALAYON inbox, with a bold **Review Subscribers** link. Klaviyo's basic internal alert editor supports formatted text and links. Cal.com's individual free plan controls the standard booking and guest emails, including provider-generated meeting, cancellation and rescheduling links. Paid customization is required for full native Cal.com email branding. [Klaviyo consent email](https://help.klaviyo.com/hc/en-us/articles/115005251848), [Cal.com plan options](https://website.cal.com/pricing)

### Owner email activation after launch approval

The three fully branded owner-notification handlers are disabled by default. They require the explicit production flag and the currently published production deploy, and share the existing DALAYON Gmail send credentials. Keep the existing Netlify, Cal.com and Klaviyo provider emails enabled until their corresponding replacement passes an approved real-delivery test. Never enable these flags for local development, previews or the `cms-updates` branch.

| Notification | Production configuration and verification |
| --- | --- |
| Inquiries | Set `DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED=1` for production Functions. The verified Netlify Forms event sends one branded notification per contact submission. After an approved controlled inquiry confirms delivery, direct TinaCMS navigation and record availability, adapt the Gmail Contact Inquiry filter to recognize the new DALAYON sender and subject, and retire only the superseded native contact email rule. |
| Bookings | Set `DALAYON_BRANDED_BOOKING_NOTIFICATIONS_ENABLED=1` and a unique random `CALCOM_BOOKING_WEBHOOK_SECRET` of at least 32 characters in production Functions. In Cal.com, configure the Discovery Call booking-link webhook for `BOOKING_REQUESTED`, `BOOKING_CREATED`, `BOOKING_RESCHEDULED`, `BOOKING_CANCELLED` and `BOOKING_REJECTED`; use the same secret, standard JSON payload and `https://dalayon-website-continuum.netlify.app/.netlify/functions/cal-booking-notification`. The existing `CALCOM_EVENT_TYPE_ID` restricts which event type can notify. Verify each supported lifecycle action before disabling its matching owner email in Cal.com Notification Preferences. Leave native reminders, guest invitations and other unsupported event types enabled. [Cal.com webhooks](https://cal.com/help/webhooks) |
| Newsletter | Set `DALAYON_BRANDED_NEWSLETTER_NOTIFICATIONS_ENABLED=1` and a unique random `DALAYON_KLAVIYO_WEBHOOK_SECRET` of at least 32 characters in production Functions. Keep `KLAVIYO_LIST_ID` and the existing scoped private key. In the existing DALAYON newsletter subscriber alert flow (`TFzCPt`), add and test a Webhook action using `https://dalayon-website-continuum.netlify.app/.netlify/functions/klaviyo-subscriber-notification`, header `X-Dalayon-Webhook-Secret` containing that secret, and JSON body `{"listId":"<configured Email List ID>","profileId":"{{ person.KlaviyoID\|escapejs }}"}`. The provider supplies `X-Klaviyo-Flow-ID`. The handler verifies list membership and active email consent. Keep the current no-re-entry rule. Once receipt and Review Subscribers navigation are confirmed for an approved test subscription, turn off only the superseded internal alert. Keep the native subscriber confirmation active. [Klaviyo flow webhooks](https://developers.klaviyo.com/en/docs/how_to_add_a_webhook_action_to_a_flow) |

The webhooks require a reachable production endpoint and are unavailable to external providers while the Netlify site is private. Store webhook secrets in Netlify and their matching provider settings. Never commit them or put them into client-side code. No record or appointment changes are made by an alert. Each handler reserves a hashed delivery key in Netlify Blobs before calling Gmail. A known rejection can retry, while a potentially accepted send requires manual Sent-folder review to avoid duplication. Review logs and the owner mailbox during cutover; if the replacement fails, restore the corresponding native owner alert and disable its branded production flag in the next authorized deployment.

## Build and publish

### Developer build checks

On a fresh clone, run `npm ci` and start `npm run dev` once to generate the Tina types. Use a second terminal in the repository for the checks below. Run `npm ci` again when `package-lock.json` changes.

~~~powershell
npm run astro -- check --config astro.editor.config.mjs
npm run build
npm run preview
~~~

The standard build writes the public static site to `dist/`. Local editor tools and draft content are excluded. The local TinaCMS editor saves edits under `src/content/` for review and commit through Git.

- For a Tina schema change, review and commit any resulting change to `tina/tina-lock.json`. Commit new images from `public/uploads/` alongside the content that uses them. Tina regenerates `tina/__generated__/` and `.tina-local/` locally.
- For TinaCMS navigation and Global Settings UI changes, reuse the shared menu styling and icon catalog in `tina/admin-menu-layout.ts` and `tina/admin-menu-icons.tsx`. Use 14 px primary labels, 20 px line height, 18 px outline icons, 34 px desktop and 38 px mobile navigation rows, the shared active/focus colors, and 12 px supporting text where needed. Preserve existing field controls and their responsive layout. Verify the same menu measurements and keyboard states in `scripts/qa-browser.mjs` when extending the sidebar.
- Netlify uses Node.js 24, runs `npm run build:netlify`, and publishes `dist/` as configured in `netlify.toml`. Check the hosted editor on the staged Netlify build when a change affects TinaCloud, server-rendered previews, or Netlify settings. [Netlify build configuration](https://docs.netlify.com/build/configure-builds/overview/)
- When handing a build to the client, include its Netlify permalink, the Git commit, the pages or settings that changed, and anything the client should confirm. Record verification and any open checks in [HANDOFF.md](HANDOFF.md#handoff-workflow).

### System Updates

Open **System → System Updates** while signed in as the DALAYON owner. Use the System Updates menu to choose **Overview**, **Manage updates**, **Update status**, **Needs review**, **Update All** or **Advanced tools**. Overview shows Ready to approve, Already approved and Needs review. Under Manage updates, open a technology and compare its installed and latest versions. Select **Update** or **Schedule update** to approve the displayed version. Once approved, the row shows the version you approved, even if another release becomes available. Checks run in the cloud and the update is applied when its waiting period and required tests are complete. Select **Cancel approval** before installation starts to withdraw the whole approval group. Use **Check for updates** to refresh. Needs review explains the reason each update requires more checks and links to details. Advanced tools contains technical checks, private staging, security and release details.

GitHub Actions checks the owner approval queue twice an hour while your computer is off. Eligible patch and minor updates run through isolated compatibility and security checks, private staging, a protected pull request and a final private build check. Each approval is limited to the displayed versions, expires after 30 days, and is rechecked against current main. Major upgrades, runtime changes, unavailable evidence and incompatible releases show a separate review step. Applying a verified update updates the repository. Website publication requires its own action.

Use **Update status** to see Scheduled, In progress, Needs attention or Implemented. Recently implemented groups show the completion date and results. Expand **View updated versions** to see exact version changes, and **Activity and emails** to review delivery and historical activity. The cloud sends one branded completion email to `dalayonwebsite@gmail.com` per exact approved group after application, final compatibility and security checks, and private deployment verification succeed. Select **Review update results** in the email to open its verified workflow run. Uncertain delivery is held for review. A completed cloud release still requires the signed-in private editor check before publication.

The **Owner-approved cloud updates** GitHub workflow runs on `main` using the `dalayon-cloud-updates` environment. Its release PR credential is scoped to this repository. The Netlify credential is used for deployment evidence through read-only requests only. Run the workflow on `main` with **Verify cloud connections and private deployment without processing approvals** selected to test the connections and locked publication against a Ready main build.

Cloud completion email is controlled by `DALAYON_CLOUD_EMAIL_ENABLED` in that main-only environment. Its three encrypted `DALAYON_CLOUD_EMAIL_CLIENT_ID`, `DALAYON_CLOUD_EMAIL_CLIENT_SECRET` and `DALAYON_CLOUD_EMAIL_REFRESH_TOKEN` secrets use the existing DALAYON Google OAuth application with only Gmail Send access. The verification dispatch checks the mail connection without sending. A separate owner-dispatched **Send notification sample** option sends one clearly labeled fictional completion email without processing the real approval queue. Scheduled runs never send sample email. To pause cloud completion mail, set the enable variable to `0`. The update queue and approval safeguards continue working.

After the separately approved website launch, verify the published site's access and private QA deployment access, set the environment variable `DALAYON_CLOUD_UPDATE_LIVE_VISIBILITY` to `public`, and rerun the connection check. Until launch, the default is `private`. Keep Netlify auto-publishing stopped and require private QA access in both modes.

The dashboard distinguishes the currently running editor build, current GitHub main and private staging. Review the exact package and resolved version, official release and cooldown dates, candidate commit, current-base test report and platform-specific review before approving any update. The explicit three-day cooldown applies to ordinary version updates. The security update process has its own review path. The automatic review also rechecks trusted completed candidate jobs, retries one recognized transient startup failure, and refreshes expired passing evidence. A genuine compatibility failure remains blocked until the candidate or its evidence changes.

Two main-branch GitHub rulesets protect the repository. **DALAYON protected main history** blocks force pushes and deletion even for privileged collaborators. **DALAYON technical update QA** requires up-to-date pull requests and the GitHub Actions **Compatibility and security** check. TinaCloud App and repository administrators have explicit direct-write exceptions for existing editor saves and folder actions. Preserve these authorized exceptions and use the guarded review workflow for technical updates. Do not use the editorial exceptions to skip technical QA.

1. Dependabot checks npm dependencies and GitHub Actions daily at 8 AM Philippine time and groups compatible patch and minor releases. Security update proposals and major release proposals remain visible for review. GitHub runs [System Updates QA](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/system-updates.yml) with no production credentials. It installs from the lockfile and verifies the security policy, Tina schema, visitor routes, responsive layouts, local editor saves, stage safety, and mocked integration behavior.
2. Review the exact passing Dependabot PR commit and any schema changes. From **Actions → Stage System Update → Run workflow**, select `main`, enter the PR number and full tested head SHA, and confirm the Tina lock review only if that file changed. The trusted workflow checks the current main revision and tested candidate, advances only `cms-updates` without force, and dispatches QA for the staged commit. It never merges or publishes an update.
3. Open the [private update preview](https://cms-updates--dalayon-website-continuum.netlify.app/) and its `/admin/index.html`. Review the matching staging commit and checks. The stage uses an exact TinaCloud Site URL and its own read-only `CMS_UPDATES_TINA_TOKEN` scoped to `cms-updates`. In Netlify, configure a branch-specific `TINA_FOLDER_OWNER_ID` for `cms-updates` using the existing verified project owner identifier. This is the same server-side identity check used by the main editor. Live contact/newsletter submissions, Cal.com booking, application integration actions and event/scheduled functions are isolated in staging. CI uses controlled provider fixtures.
4. If the candidate passes review, use the release preparation steps below. Keep auto-publishing off. The owner publishes only the explicitly approved Ready deployment.

#### Full technology stack

The **Technology stack** section inventories every directly declared npm package and its installed lockfile version, including TinaCMS, Astro, React, TypeScript, Netlify adapters, build tools and integration SDKs. It compares official stable releases, identifies patch, minor and major updates, and reports verified Node.js runtime and pinned GitHub Actions evidence. The dependency lock and security audit continue to cover transitive packages. Managed providers such as TinaCloud, Netlify hosting, Gmail, Klaviyo and Cal.com are maintained by their providers, with their integration behavior verified by the existing compatibility tests.

The **External provider compatibility** panel checks official public service feeds for supported providers and the Klaviyo API revision lifecycle. The verified owner can also check metadata-only connectivity for Netlify Forms, the configured Klaviyo list, the Cal.com event type and Gmail mailbox. No customer messages, submissions, bookings or subscriber profiles are read or altered by these probes. TinaCloud's authenticated editor session is shown separately from indexing and saving validation. Service status, connectivity and complete deployment compatibility are separate evidence. The daily [technology review](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/auto-review-technology.yml) checks public provider status and creates review warnings. The existing production-only reminder can report new provider status or API lifecycle warnings after launch. Cal.com and other managed APIs may need manual endpoint-specific review; their versions are never changed automatically from a status or lifecycle signal.

Before private staging or release, exact candidate QA and audit evidence must be current (within 72 hours), and changed lock artifacts must match official registry metadata. Full candidate QA includes local Chromium editor coverage and Chromium, Firefox and WebKit desktop/mobile visitor smoke checks, along with font asset/face rendering, runtime version evidence, and the existing policy, integration and security fixtures. A temporary accepted development security exception has a scheduled review checkpoint; new findings still follow the normal blocking policy.

- **Compatible updates.** The [Technology stack automatic review](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/auto-review-technology.yml) runs daily at 9:05 AM Philippine time, after a relevant main dependency or workflow change, and on owner-triggered scans. It checks the current request inventory and prepares a fresh combined candidate only when needed. An unchanged pending candidate and its exact test history are retained. A verified passing candidate with zero blockers creates one owner-assigned GitHub review issue. The existing branded System Updates production reminder also reports review-ready signals after launch.
- **Major npm updates.** Review each major independently. For supported dependency-only candidates, select `technology-major` in [Stage System Update](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/stage-system-update.yml) with the exact current PR number, tested SHA and reviewed migration confirmation. The trusted staging workflow verifies the stable registry artifacts and full QA before private staging. Major upgrades requiring code or schema changes need developer review and a dedicated tested migration. TinaCMS v4 and TypeScript 7 have their existing dedicated safeguards.
- **Node.js and GitHub Actions.** The daily review starts [Review Node.js Runtime](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/review-node-runtime.yml) for a newly observed supported LTS on current main, and starts [Review GitHub Actions Updates](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/review-github-actions.yml) for eligible current action PRs. Each tests in a read-only, credential-free candidate context. A passing Node baseline produces an exact runtime configuration proposal artifact for a scoped PR and separate review. Exact runtime or action PRs need the dedicated successful review before a separate owner-approved merge, deployment check and release. Provider-specific compatibility and actual hosting availability must be verified before changing the runtime used in production.

Every update is subject to exact compatibility checks and owner approval. The scheduler cannot stage, merge, release or publish a website. Failed tests and unverified or incompatible evidence stay visible for further review.

#### TypeScript 7 compatibility and migration

System Updates compares the installed compiler and Astro/Netlify dependency versions with their official latest stable npm releases and tracked upstream issues. The [TypeScript 7 compatibility monitor](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/monitor-typescript-7.yml) runs daily at 8:45 AM Philippine time and can also be dispatched manually before launch.

1. **Waiting for compatibility.** Continue using the installed, tested compiler. Missing or blocked upstream compatibility evidence prevents automatic migration preparation. The direct checker peer constraint and Netlify dependency analysis blocked the tested TypeScript 7.1.2 migration. [Netlify issue](https://github.com/netlify/cli/issues/13505) and [TypeScript API issue](https://github.com/typescript-eslint/ts-api-utils/issues/1051).
2. **Preparing and testing.** When official stable metadata supports a migration route, the [automatic migration workflow](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/auto-typescript-7.yml) checks the exact main revision, generates an isolated compiler/toolchain candidate with normal npm peer resolution, verifies the lock and runs the full credential-free compatibility and security QA against that exact candidate. The strict Astro diagnostic gate and deliberate type-error fixture remain required. Unapproved migration branches are excluded from Netlify builds.
3. **Ready for approval.** After matching QA passes and the current evidence is rechecked, the workflow creates a review issue assigned to the DALAYON repository owner. The dashboard shows the verified candidate, test results and owner review action. Published production uses the existing branded System Updates notification schedule at 9:30 AM Philippine time. The owner can open the automatic workflow on main to retry a failed preparation or test after review. Failed, stale or unverified candidates cannot be approved for staging.
4. **Review in private staging.** Approve the exact tested migration only when ready. The staging workflow independently checks the branch, official stable compiler evidence, protected paths and QA before advancing the private `cms-updates` preview. Review that editor and visitor preview. The guarded release and recovery process still requires a separate release decision. Website publication requires separate owner approval.

The [manual preparation workflow](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/prepare-typescript-7.yml) remains available for cases requiring developer changes. Its human-reviewed migration PR uses the same protected files and full QA requirements. If no supported automatic migration can pass, keep TypeScript 7 pending for further upstream or developer review.

The current Zod advisory `GHSA-mrhx-c7xc-m3w5` is a temporary exception confined to the eight existing TinaCMS development package findings. `npm run qa:audit` blocks all production findings, any new high or critical finding, or a changed exception path. A patched compatible TinaCMS release must pass the same QA before closing the exception. To run the compatibility suite locally, install Chromium with `npx playwright install chromium`, then run `npm run qa:update`. `npm run qa:update -- --simulate-failure` intentionally injects a broken link into a temporary fixture and must exit with failure. No production contact, newsletter or booking record is created by these tests.

#### Update All

Use **System → System Updates → Update All** to review the full dependency request inventory and test compatible dependency updates together. Major, runtime and automation requests stay visible with their individual review paths. The owner can select **Update All** directly in TinaCMS when the Actions connection is configured. The button starts the trusted GitHub workflow, then the dashboard shows preparation and test progress. The scheduled technology review starts preparation when a fresh eligible candidate is needed. If the connection is unavailable, open [Update All](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/update-all.yml) from `main` and run it as the DALAYON GitHub administrator.

When you select an update action, a spinner and a **Working…** notification indicate that the request is in progress. The dashboard checks the matching GitHub result and shows a **Success**, **Warning**, **Failed** or **Information** notification. An accepted request may still be testing; wait for its verified result before approving the next step. If the result is unavailable, review the linked workflow before trying again. The same action feedback is available for the custom Policies, Privacy & retention and Apps controls. Notifications can be dismissed using the close button.

Use **Prepare All** to discover and test eligible stable compatible releases alongside the existing update requests. In the Technology and TinaCMS package lists, **Prepare update** tests one package at a time after its cooldown and release evidence are verified. Under Security, **Fix security issue** checks an advisory against official npm data and attempts a compatible repair in an isolated candidate. **Retest** reruns compatibility QA for the exact eligible current main, private staging, combined candidate or request. If the package, candidate or current base has changed, prepare or review the current version first. These controls prepare and test updates for explicit owner approval before staging and release.

1. The workflow inventories the open update requests against the exact current `main`. It combines eligible, individually tested Dependabot npm updates and, when discovery is selected, compatible direct packages, monitored TinaCMS transitive packages and eligible security repairs within the existing dependency manifest and lockfile. An older tested proposal can be reapplied to current main only when its dependency baseline is identical; the combined candidate still requires fresh full QA. Direct major dependency upgrades, TinaCMS schema changes, v4 migrations and GitHub Actions updates use separate review. Changes to a stale request’s dependency baseline, failed or unverified checks, unsupported changes and conflicting updates prevent batch approval until resolved. Refresh affected pull requests and their QA before retrying.
2. Compatible manifest and lockfile changes are combined on the isolated `cms-update-all` branch. GitHub runs the full compatibility and security suite for that exact candidate, including website and responsive output, editor and schema, content and draft previews, policy approval and privacy workflows, System Updates, Inquiries, Gmail, Netlify Forms, Bookings and Klaviyo. Tests use synthetic records and provider fixtures. The combined branch is excluded from Netlify deploy previews and branch builds until approved for staging.
3. When the combined report shows successful verification, review the included, prepared, blocked and separate-review packages and requests and the exact candidate SHA. Choose **Approve tested batch** and explicitly confirm private staging. If the Actions connection is unavailable, open [Approve Update All](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/approve-update-all.yml) from `main`, enter the displayed exact SHA and confirm the approval. The trusted workflow rechecks current main, the combined candidate and exact QA before advancing only the private `cms-updates` staging branch. A new main commit, candidate change, failed or incomplete test requires fresh review.
4. Open the private staging editor and visitor website and review the matching staged commit and QA. Provider actions remain isolated. After approval of the tested updates, prepare the separate `main` release and verify its Netlify Ready deploy. Keep Auto publish off and retain the previous working deployment for rollback.

The Update All workflow provides combined QA and explicit approval for compatible dependency maintenance. The released TinaCMS v4 migration follows the major-version instructions below because the schema, editor and integration contracts must be migrated with the official tools. Resolve any failed or excluded requests through the individual update or migration review workflow.

#### Actions connection and update notifications

The owner-approved fine-grained GitHub access token **DALAYON System Updates Actions** is scoped only to `dalayonwebsite-continuum/company-portfolio` with **Actions → Read and write**, required metadata read access, and no expiration. Store it as the secret `DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN` in the DALAYON Netlify production context, including Functions. The token stays server-side and the same-origin editor endpoint requires the verified DALAYON owner ID. Only fixed trusted update preparation, compatibility retest, staging and release workflows on `main` can be dispatched. The credential also improves read-only workflow status requests. All other contexts use `disabled`, with an additional empty staging override. If the credential is revoked or replaced, rotate it in GitHub and Netlify, build a new private candidate and verify the connection. [GitHub workflow permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)

The daily **Security Advisory Monitor** records current production, accepted, blocking and other development findings against the exact main commit at 8:15 AM Philippine time and after main pushes. System Updates reads the exact trusted workflow attempt's sanitized Actions artifact through the existing Actions connection. The report remains tied to its commit and run even if public GitHub checks are temporarily unavailable. Review the temporary advisory exception and current audit date in System Updates before release. The daily owner notification function uses the existing DALAYON Gmail sender and a **Review System Updates** button at 9:30 AM Philippine time. The key `DALAYON_SYSTEM_UPDATE_NOTIFICATIONS_ENABLED` controls production delivery. Set it to `1` for Production and `0` in all other contexts. The schedule runs on the published production deploy after separate launch approval. Check its first scheduled result, delivery status, and duplicate suppression. Use the sidebar review count and the linked dashboard while awaiting launch.

#### Release preparation and recovery

1. Verify that the private staging commit includes current main and has matching successful QA and deployment evidence. Open the signed-in staging editor and visitor site, and review the tested scope before approving release preparation.
2. From **System Updates → Release and recovery**, open **Prepare System Release** on GitHub from `main`, enter the exact displayed staging SHA and the 24-character verified Ready Netlify deploy ID, and confirm the private release preparation. The trusted workflow records the staged tree, previous main, and approval evidence in a new isolated release candidate. It runs fresh QA and links to an owner-reviewed comparison. The workflow does not merge main or publish. Review the exact candidate and its tests before opening the release PR. A main change requires a new verified stage and release candidate.
3. Open the prepared release PR and wait for its exact current-main QA. Using **System Updates**, review its head, base, preparation receipt and private staging evidence. Select **Approve and apply to main** and confirm the exact release. The owner-only [Apply System Release](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/apply-system-release.yml) workflow independently verifies the current stage, current-main base, exact PR QA and active GitHub ruleset, then requests an expected-head merge preserving the release commit. It requests post-merge main compatibility and security checks and reports an unconfirmed or partial result explicitly. If the workflow cannot verify application, inspect the actual PR and main before retrying; never request the same merge again after it succeeded. An owner can use the trusted workflow directly if dashboard dispatch is unavailable. Check the new private Netlify Ready build. Keep the release and recovery candidate branches for the recorded history, and record the last working deploy and Git commit for recovery. Publication is a separate owner decision. The dashboard recognizes the applied release using its recorded staging tree, trusted workflow receipt and current main history. Exact included requests move to completed history while the recorded dependencies match. Future requests and separately reviewed major updates remain actionable. The retained staging branch is historical until a new batch is approved.
4. If recovery is needed, open **Prepare System Recovery** from `main`, enter the exact recorded release commit SHA, and confirm preparing the recovery candidate. The trusted workflow uses the recorded release baseline to reverse only the release changes that still match, preserving subsequent content. Conflicting changes block preparation for manual review. Check recovery QA and the comparison before applying the reviewed change. The prior known working Netlify deploy remains available in the deploy history.

#### TinaCMS v4 readiness and migration

**System → System Updates → TinaCMS v4 readiness** watches the current `tinacms` core package and the planned `@tinacms/tinacms` package. Only a verified official stable v4 `latest` release enables migration preparation. A missing package, prerelease or registry outage remains visible. The [scheduled release monitor](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/monitor-tinacms-v4.yml) independently checks for a release without installing packages or changing a branch. The v3 dependency maintenance workflow continues while v4 is in development. [Official TinaCMS v4 progress](https://tina.io/blog/tinacms-v4-progress)

1. When the dashboard detects an unambiguous official stable release and its cooldown ends, the trusted current-main technology review can automatically prepare an isolated branch. The owner can also open [Prepare TinaCMS v4 migration](https://github.com/dalayonwebsite-continuum/company-portfolio/actions/workflows/prepare-tinacms-v4.yml), select `main`, choose the reported core package and enter the exact reported stable version. The workflow rechecks npm and current main, then creates `cms-migration/v4-<version>` from that commit. Re-running preserves an existing migration branch. It does not install or execute the release. Migration branches and their PR deploys are blocked from Netlify until the controlled staging step.
2. Read the official release documentation and supported migration tool before changing the candidate. In the migration branch, preserve approved content and drafts, current URLs and routing, site and page layouts, theme and responsive controls, and the existing integration privacy rules. Record the baseline main commit, current lockfile and Ready deploy. Review all generated schema, config, package and plugin changes. The final v4 CLI, schema and plugin contracts are not known until the release is published. Adapt the trusted build and test adapters through separately reviewed changes if the published migration needs them; retain the existing compatibility assertions and staging security policy.
   The upstream v4 development scaffold currently describes an Astro runtime integration and a CLI focused on initialization and code generation, with development and build handled by the host framework. Inspect the final release before replacing the existing v3 CLI calls in the trusted `scripts/build-netlify.mjs` and `scripts/qa-update.mjs` adapters. Preserve the scoped staging token, generated-client secret handling, authenticated preview routing and full QA coverage. [Upstream v4 package architecture](https://github.com/tinacms/tinacms/blob/main/packages/v4/README.md)
3. Open a same-repository migration PR targeting current `main`. Require a clean locked dependency install and the exact PR's full System Updates QA. Check content loading, schema lock and draft visibility, public routes/SEO/responsiveness, page and section editing, saving/previewing shared settings, navigation, admin permissions, Policies, Privacy & retention and its hold/consent/isolated register, System Updates, Inquiries and Gmail sync, Netlify Forms, Bookings and Klaviyo. The candidate must preserve access controls, staging isolation and provider behavior. Resolve every regression and refresh QA whenever main or the candidate changes. Any required content or provider data conversion is a separate authorized operation with a verified recovery path.
4. When the migration PR is ready, its exact current-base QA has passed, and the changes have been reviewed, open **Stage System Update** from `main`. Select `tinacms-v4` as `candidate_type`, enter the PR number, exact tested head SHA, official core package and exact v4 version, and confirm the migration review. Confirm schema-lock review when required. The staging policy checks the official registry release, candidate manifest and lockfile, current-main ancestry, protected paths and required QA. It stages only through `cms-updates`, retaining the previous staged history. Test the exact private staging deploy using the DALAYON owner account. Provider actions remain isolated and the production release controls remain locked.
5. If the upgrade fails, retain the working v3 build and resolve the migration branch before retrying. A successful private preview still requires explicit owner review before merging the migration PR into main, and final verification of the new Ready build before any publication. Preserve the previous verified deploy and baseline commit for recovery. Any new advisory or unresolved migration test blocks promotion under the existing QA rules.

### Enable online editing on Netlify

1. In TinaCloud, connect the `company-portfolio` repository and add the deployed site's origin under **Configuration → Site URLs**. Use the origin without `/admin`. Create a read-only token for the branch being deployed.
2. In the Netlify project, add `NEXT_PUBLIC_TINA_CLIENT_ID` and `TINA_TOKEN` with Builds and Functions scopes. Use the public project Client ID and read-only token from TinaCloud. Store the read-only token as a secret in Netlify. The admin bundle uses the public Client ID, which is the only environment variable excluded from secret scanning in `netlify.toml`.
3. Keep **Auto publish** off under **Activity → Deploys**. Updates to the connected `main` branch queue builds for review. Netlify runs `npm run build:netlify` using the committed `tina/tina-lock.json`. With both variables set it includes the authenticated admin and preview routes. With neither set it builds the public static site. For hosted document search, add the TinaCloud Search token as the secret `TINA_SEARCH_TOKEN`. Enable Builds if your plan lets you choose scopes.
4. When the build shows **Ready** in Netlify, review it before publishing. The project owner uses **Publish deploy** when ready. Netlify supplies the branch for the deployment. Set `NEXT_PUBLIC_TINA_BRANCH` only if the editor should use a different branch.

Keep using `npm run dev` for local editing. TinaCloud saves are GitHub commits. If the repository is public, saved draft files are visible on GitHub, so keep private drafts local. Pull changes committed by the online editor before editing the same content locally. [TinaCloud deployment setup](https://tina.io/docs/tinacloud/overview)

To enable hosted Case studies folder actions, create a GitHub fine-grained access token for only `dalayonwebsite-continuum/company-portfolio` with **Contents → Read and write**. Add it to the DALAYON Netlify project as the secret `GITHUB_FOLDER_TOKEN` in the production deploy context. Set `TINA_FOLDER_OWNER_ID` to the verified TinaCloud user ID of the project owner so the server can recognize that account when TinaCloud omits its role. Enable Functions for these settings if your plan lets you choose scopes. Build again after updating the Netlify variables. Folder actions on the connected branch create one GitHub commit and queue a Netlify build for review. [GitHub fine-grained access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token)

For a production build, set `SITE_URL` to the final site origin. Netlify-hosted production builds use the project's custom primary domain (`URL`) when `SITE_URL` is unset. The default `*.netlify.app` project address is provisional and does not enable indexing unless it is explicitly selected through `SITE_URL`. For a manual production upload from PowerShell, set the origin before building:

```powershell
$env:SITE_URL = 'https://your-production-domain.example'
npm run build
```

With a production origin, Astro generates canonical URLs, absolute social sharing image URLs, and a sitemap of public pages linked in `robots.txt`. The sitemap excludes internal TinaCMS routes and the 404 page. Builds without a production origin (including the provisional Netlify address) and Netlify preview builds emit `noindex` and omit the sitemap. The 404 page and hosted TinaCMS admin also emit `noindex`. After the official domain becomes the custom primary domain, rebuild and verify the sitemap and canonical URLs before publishing. For a manual preview, build with `SITE_URL` unset.

### Review the online editor before publishing

Open the **Permalink** for the ready deploy in Netlify, then append `/admin/index.html` to that origin. For a private build, sign in to Netlify first. If TinaCloud needs permission for the staging URL, add that exact origin under **Configuration → Site URLs** and remove the entry after review.

Sign in to TinaCMS and check that Home loads with the Header, Template, and Footer controls. Compare the slideshow at desktop and mobile widths. Open a saved draft in a new tab and verify it is the right document. If Home still opens blank, switch to another page and back to Home.

### When an update needs attention

| What you see | What to check or send |
| --- | --- |
| The public site still shows the previous version | The site owner checks that the document is **Ready to publish** and compares the expected Git commit with **What’s live now** in Netlify. A newer **Ready** build still needs the owner’s **Publish deploy** click. |
| Netlify reports a build failure | Send the deploy link, commit, and first relevant error under **Build log** to the developer. The developer checks the failure before retrying. |
| Online `/admin/` is missing or sign-in fails | The developer checks that the deploy contains the hosted editor, the TinaCloud Client ID and content token are set, the branch is correct, and TinaCloud allows the exact site origin. The site owner confirms the editor has a TinaCloud project invitation. |
| A preview is wrong, blank, or missing media | Send the page or article name, editor or deploy URL, viewport, and whether you saw it in the embedded preview or a separate saved preview tab. Include a screenshot for layout issues. |
| A contact or newsletter form changed | The client confirms the intended recipient. After publishing, verify [form submission and delivery](#contact-form-submissions) with a test. |

## Transfer website ownership

Hand over the GitHub repository, TinaCloud project access, and the existing Netlify project together. The incoming owner should confirm local and online editing, replace the relevant credentials, and make the final **Publish deploy** click. Follow the [ownership transfer checklist](HANDOFF.md#transfer-ownership).
