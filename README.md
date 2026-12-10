# Quiz Results — Miqyas ul Adab

A small web app that turns Facebook comments on daily quiz posts into a competition result: who took part, who answered correctly, who answered every question correctly, and a lucky draw among them. Works on mobile and desktop (installable via "Add to Home screen"). The interface can be switched between Urdu and English.

اردو ہدایات: [SETUP-urdu.md](SETUP-urdu.md)

## Features

- **Multiple competitions** — each with its own questions, comments and results.
- **Add questions** by typing them, importing a JSON file, or reading them from the Page's Facebook posts (the caption's `❓` line and `الف) ب) ج)` options).
- **Comments from Facebook** via the Graph API (token stays on the server), or by **copy-paste** from the post.
- **Automatic answer checking** — understands full answers, partial answers, Urdu/English digits and number words, and ignores honorifics and diacritics. Unclear answers are flagged for a one-tap manual decision. Only a person's first comment counts.
- **Results** — ranking, everyone with all answers correct, lucky draw, a ready-to-post announcement, CSV export, and merging of the same person under two names.
- **Backup / restore** as a JSON file.

## Files

| File | Purpose |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `match.js` | Answer checking and comment-paste parsing |
| `questions.js` | Seed questions for the first competition (generated) |
| `api/fb.js` | Vercel serverless function that calls the Facebook Graph API |
| `scripts/build-data.js` | Regenerates `questions.js` from `../post-images/questions.built.json` |

## Facebook token (one time)

1. At **developers.facebook.com**, log in with an admin account of the Page and create an app (type: Business). Leave it in Development mode.
2. In **Graph API Explorer**, select the app, choose **Get User Access Token** and grant `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`.
3. In **Access Token Debugger**, paste the token and click **Extend Access Token**.
4. Back in Graph API Explorer, with the long-lived token, request `me/accounts`. Copy the Page's `id` and `access_token` (this Page token normally does not expire).
5. Test: `{page-id}/posts?fields=message,comments{from,message}`. If commenters' names appear under `from`, automatic mode will work. If not, use copy-paste.

Keep the Page token secret. Put it only in Vercel's settings.

## Deploy on Vercel

1. On **vercel.com**, sign in with GitHub, choose **Add New → Project** and import this repository.
2. Under **Environment Variables** add:

   | Name | Value |
   |---|---|
   | `FB_PAGE_ID` | Page id |
   | `FB_PAGE_TOKEN` | Page access token |
   | `APP_PASSWORD` | A password of your choice, entered in the app's Settings |
   | `FB_API_VERSION` | Optional, e.g. `v24.0` |

3. Click **Deploy**. Every push to `main` redeploys automatically. After changing environment variables, use **Redeploy**.

Without a token the app still works in copy-paste mode. Opening `index.html` directly in a browser also works for copy-paste.

## Daily use

1. **Settings** → enter the password → **Save and test connection**.
2. **Link Page posts** — the app finds which post belongs to which question by its text.
3. **Fetch comments for all linked posts**.
4. In **Questions**, review the yellow **?** comments and tap the badge to decide (correct → wrong → ignore → automatic).
5. In **Results**, merge duplicate names, run the lucky draw and copy the announcement.

## Notes

- Data is stored in the browser (localStorage), separately on each device. Facebook comments can be fetched again on another device; use the backup file to carry manual decisions and pasted data.
- Facebook does not expose whether someone follows the Page, so check the winner by hand.
