# Design decisions

A short record of the choices made while building bakahan.com, what the alternatives were, and why. Newest at the bottom.

### 1. Cloudflare Workers, not Cloudflare Pages
Cloudflare now points new projects at Workers with Static Assets. Pages is in maintenance mode for new apps. Workers gives one place for static files and server code, plus direct access to D1, KV, R2 and the rest.

### 2. Astro as the framework
Alternatives: Next.js, SvelteKit, plain HTML + a Hono API.

Astro is built for content-heavy sites and sends almost no JavaScript by default, which matters for farmers on prepaid mobile data. It can pre-render the guides and server-render the member pages in the same project. Markdown guides are validated against a schema at build time (`src/content.config.ts`).

### 3. Plain HTML forms, no client-side app
Every form posts back to its own page and works with JavaScript turned off. This means:
- less code
- nothing for a slow connection to break halfway
- built-in browser features (validation, autofill, the back button) keep working

The trade-off is a full page reload on submit. That's acceptable here.

### 4. Language in the URL (`/en/`, `/fil/`)
Alternatives: a cookie-only toggle, or the same URL serving both languages.

URL prefixes make each language its own page. Each can be shared in Messenger, bookmarked, cached, and indexed by search engines separately. The cookie only decides where `bakahan.com/` sends you.

### 5. Our own login instead of a login service
Alternatives: Cloudflare Access (free for 50 users, but meant for staff, not public sign-ups), Auth0/Clerk (third-party dependency, limits on free plans), or "log in with Facebook" (common in the Philippines, but needs a Meta app review).

Email and password with sessions in D1 has no outside dependencies. It also shows clearly how login actually works.

Known gap: password reset needs email, which is a paid Workers feature. Until then, an admin resets passwords by hand.

### 6. Sessions in D1, not Astro's KV sessions
KV is "eventually consistent": a logout can take up to 60 seconds to reach other regions. D1 is consistent, already in use, and lets us delete all of a user's sessions with one query.

### 7. Members-only contact details and price data
Hiding seller phone numbers from logged-out visitors reduces scraping and spam, and gives people a reason to join. Price data is the main membership benefit, so it's checked on the server, not just hidden in the page.

### 8. Directory entries need approval; listings don't
Listings expire after 60 days and are low-stakes. A directory entry looks like an endorsement, so an admin approves each one.

### 9. No photos on listings (yet)
Photos need R2 object storage. R2's free tier is generous, but enabling it requires a payment method on the Cloudflare account. This is deferred until the owner decides; the schema will get a `listing_photos` table in a new migration.

### 10. Light theme only, system-like fonts, no emoji icons
The site is used outdoors on phones, so it uses a high-contrast light theme. After the first version, the owner found the design looked machine-generated: emoji icons, numbered badges, slogan-style headings. Version 0.2 follows agriculture news and agency sites instead, with plain headings, text labels, lists separated by rules, and real content on the home page.

### 11. Weight estimation from photos: planned, not built
This will likely use Workers AI. It needs photos (R2) first, and a dataset of real weighed animals to check its accuracy before farmers rely on it.

### 12. Photos from Wikimedia Commons, colour-graded
Stock photo sites (Unsplash, Pexels) block automated search, and their Philippine cattle coverage is thin. Wikimedia Commons provides each file's license and author through its API, so every photo can be checked and credited. The photos used are CC0, public domain, CC BY or CC BY-SA.

Each photo gets the same gentle grade: green-tinted shadows and warm highlights, so they look like one set and match the palette. Because the photos are modified, the CC BY-SA ones remain under CC BY-SA. They are credited under each photo and on `/credits/`.

Photos are served as 800px and 1600px WebP files via `srcset`, so phones download the smaller one.

### 12b. Our own farm photos come first (December 2026)
Once the farm had photos, they replaced most stock photos. `scripts/photos/own.py` crops, grades and writes them without camera metadata, because phone photos carry the farm's GPS position. Crops leave out faces and number plates, and the site doesn't name the town. The Our farm page is a dated story and only states what the photos and their dates show.

Guides are now photo tiles with topic links (`?cat=`), and phones get a tab bar for the five main sections.

### 13. Email: Cloudflare Email Routing plus a contact form
Email Routing only forwards mail; it does not host mailboxes. `inquiries@` and `invest@` forward to the owner's Gmail. Replying "as" those addresses (Gmail "Send mail as", Zoho or Google Workspace) is deferred.

The contact form saves each message in D1 first, then emails it through the `send_email` binding. On the free plan the binding can only send to verified destination addresses, and that's exactly the owner's inbox. The address is kept in the `CONTACT_TO` Worker secret, not in this public repo. Spam protection for now is a hidden "honeypot" field plus the rate limiter; Turnstile is the next step.

### 14. Turnstile bot check on public forms
Signup, contact and the app waitlist are open to anyone, so they're what bots target. Each of these forms embeds a Cloudflare Turnstile widget. It's invisible for most visitors, so there are no image puzzles. The server verifies the token with Cloudflare (`src/lib/turnstile.ts`) and requires three things: success, the right form (`action`), and our own hostname.

- The site key is public and lives in `wrangler.jsonc`.
- The secret is the `TURNSTILE_SECRET` Worker secret.
- Local development uses Cloudflare's official always-pass test keys from `.dev.vars`.

Member-only forms (listings, directory) are not checked; login and rate limiting already protect them.

### 15. Earning: direct sponsorships first, AdSense ready but off
Selling placements directly to agri businesses (feeds, vets, trucking, breeders) pays more per visitor than AdSense in the Philippines, and the ads are useful to the audience. Three kinds of placement are managed on the admin page, all clearly labelled:
- featured directory listings, which show first for 30 days (`businesses.featured_until`)
- "Sponsored by" lines on the home page, guides and marketplace (`sponsors` table)
- the sponsor line on static guide pages is a server island, so a new sponsor appears without a redeploy

AdSense needs a publisher ID after Google approves the site. Until then `ADSENSE_CLIENT` in `src/lib/site.ts` is empty, ad slots render nothing, and `/ads.txt` says no ads are sold. The About, Privacy (Data Privacy Act, RA 10173) and Terms pages exist partly because AdSense expects them, and partly because a marketplace needs them anyway.

### 16. Article dates stay honest
Each guide shows the date it was actually written or last updated. Backdating would mislead readers and search engines. New guides are dated when they are published, and revisions update the date.

### Lesson: always deploy with `npm run deploy`
On 2026-11-12 a production migration failed (Cloudflare API error), but a separately-run `wrangler deploy` went ahead. The new code expected a missing column, and the directory page returned errors for about a minute. `npm run deploy` chains build → migrate → deploy with `&&`, so a failed step stops the deploy.

### 17. Scheduled publishing without rebuilds
Each guide has a `publishDate`. The guide list, guide pages, home page "latest guides" (a server island) and sitemap are rendered on request and hide anything dated later than today in Philippine time (`src/lib/guides.ts`). A queued guide therefore goes live on its morning without a rebuild or deploy. The trade-off is that guide pages run in the Worker instead of being pre-built files. That's cheap here, since the Markdown is already compiled into the bundle.

The admin page shows the upcoming calendar. All guides follow one voice, defined in `docs/style-guide.md`. Each new batch is edited against it before it is queued.
