# Bakahan farm tracker

The private day-to-day tracker for the farm, at https://farm.bakahan.com. It records cattle, weights, treatments, pens, feeds and silage stock, and money. It's separate from the public site: it has its own Worker (`farm`), its own D1 database (`farm`) and its own Cloudflare Access application.

## Who can get in
The app checks two things before letting anyone in:
1. **Cloudflare Access** (Zero Trust → Access → Applications → the farm.bakahan.com app) asks for a one-time code sent to the person's email. Only the emails in its policy get a code.
2. **The Worker** verifies the Access token on every request, then looks the email up in the `members` table. The owner comes from the `OWNER_EMAIL` secret. Everyone else is added on the More screen in the app.

To add someone, add their email in both places: the Access policy, and More → People in the app.

| Role | Can do |
|---|---|
| Admin | Everything: money, prices, deleting entries, and managing the people list. The owner (`OWNER_EMAIL`) is always an admin and can't be removed. |
| Staff | Record and edit cattle, weights, treatments, pens and feeds. Can't see money, buying or selling prices, or feed costs, and can't delete. |

## Deploy
From this folder:

```bash
npx wrangler d1 migrations apply farm --remote --config ./wrangler.jsonc && npx wrangler deploy --config ./wrangler.jsonc
```

`--config` is needed because the main site's build leaves a `.wrangler/deploy/config.json` in the repo root, and Wrangler would otherwise pick that up. Pushing to GitHub does **not** deploy this app. Workers Builds only builds the main site.

## Settings
| Setting | Where |
|---|---|
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | `vars` in `wrangler.jsonc`. If `ACCESS_AUD` is empty, the app refuses everyone. |
| `OWNER_EMAIL` | Worker secret: `npx wrangler secret put OWNER_EMAIL --config ./wrangler.jsonc` |

If you lose the Access application's Audience tag, run `curl -sI https://farm.bakahan.com`. It's the `kid=` value in the redirect to the Access login.

## Local development
```bash
npx wrangler d1 migrations apply farm --local --config ./wrangler.jsonc
npx wrangler dev --config ./wrangler.jsonc --local --var DEV_ALLOW_NO_ACCESS:1 --var OWNER_EMAIL:owner@test.local
# Send requests with the header  x-dev-email: owner@test.local  (the bypass only works on localhost over http)
```
Never set `DEV_ALLOW_NO_ACCESS` in production.
