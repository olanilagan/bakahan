# Bakahan farm tracker

The private day-to-day tracker for the farm, at https://farm.bakahan.com. It records cattle, weights, treatments, pens, feeds and silage stock, feed scoring (leftover feed from the last fill), and money. It also has a calendar, messages from admins, and phone notifications. It's separate from the public site: it has its own Worker (`farm`), its own D1 database (`farm`) and its own Cloudflare Access application.

## Who can get in
The app checks two things before letting anyone in:
1. **Cloudflare Access** (Zero Trust → Access → Applications → the farm.bakahan.com app) asks for a one-time code sent to the person's email. Only the emails in its policy get a code.
2. **The Worker** verifies the Access token on every request, then looks the email up in the `members` table. The `FIRST_ADMIN_EMAIL` secret only seeds the first admin when the list is empty. After that, every person is added on the More screen in the app.

To add someone, add their email in both places: the Access policy, and More → People in the app.

| Role | Can do |
|---|---|
| Admin | Everything: money, prices, deleting entries, and managing the people list. All admins are equal; nobody can change their own entry, so a second admin can always fix mistakes. |
| Staff | Record and edit cattle, weights, treatments, pens and feeds. Can add and edit calendar dates. Can't see money, buying or selling prices, or feed costs, can't post messages, and can't delete. |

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
| `FIRST_ADMIN_EMAIL` | Worker secret, only used while the people list is empty: `npx wrangler secret put FIRST_ADMIN_EMAIL --config ./wrangler.jsonc` |
| `VAPID_PUBLIC_KEY` | `vars` in `wrangler.jsonc`. Identifies the app to Apple's and Google's notification services. |
| `VAPID_PRIVATE_KEY` | Worker secret that goes with it. If either key changes, everyone has to turn notifications on again. |

If you lose the Access application's Audience tag, run `curl -sI https://farm.bakahan.com`. It's the `kid=` value in the redirect to the Access login.

## Notifications
Each person turns them on under More → Notifications, once per phone. On an iPhone this only works when the app is opened from a Home Screen icon (iOS 16.4 or later). Each calendar entry sets its own reminder day and time (Manila time). A cron trigger in `wrangler.jsonc` checks every 5 minutes for any that are due. `src/push.js` encrypts and sends them.

## Local development
```bash
npx wrangler d1 migrations apply farm --local --config ./wrangler.jsonc
npx wrangler dev --config ./wrangler.jsonc --local --var DEV_ALLOW_NO_ACCESS:1 --var FIRST_ADMIN_EMAIL:admin@test.local
# Send requests with the header  x-dev-email: admin@test.local  (the bypass only works on localhost over http)
```
Never set `DEV_ALLOW_NO_ACCESS` in production.
