# Handoff: Big Fat Quiz of Eurth

For the Claude Code session that takes over this repo. Read `README.md` first: it has the rules of the game, the text format and the install steps. State on 29 December 2026.

## What is live

- **Server:** Worker `eurth-quiz` at `quiz.eurth.org`, D1 database `eurth-quiz`. Deploy by hand with `npx wrangler deploy` (first `export PATH="/opt/homebrew/bin:$PATH"` if your default Node is older than 22.19, which Wrangler needs).
- **Sign-in:** DiscourseConnect is on in the forum, with a secret for `quiz.eurth.org`. The Worker has the same secret as `DISCOURSE_CONNECT_SECRET`.
- **Component:** theme 74 on eurth.org, on the themes Foundation and Horizon. After a push, open `https://eurth.org/admin/customize/themes/74`, then "Check for updates" and "Update to latest".
- **Topic:** `https://eurth.org/t/the-big-fat-quiz-of-eurth/18494`, staff only for now.
- **Questions:** 84, 28 per level. They are not in this repo, because it is public.

## Decisions

- Everybody, old and new, can play all year. A new edition means a new scored try for everybody.
- Rank by right answers, then by time. A leaderboard per level and an overall one.
- Right answers stay on the server until the player finishes a level.
- One page per category with a header picture, like the old Google Form: intro, category pages, results, leaderboard.
- Playable with the keyboard. Font Awesome Free icons on the buttons.
- On and off in the admin panel, without a rebuild of Discourse.
- Safe for colour-blind players: never use only red and green to show a difference. Right and wrong have an icon, a word, and blue or orange.

## How the parts work together

- `src/parse.js` reads the text format and has the rules for levels and pages. It is pure and has unit tests (`npm test`).
- `src/auth.js` has the sign-in and the signed cookie. The cookie works from the topic because both hosts are on eurth.org.
- `src/worker.js` has the API. The clock is `started_at` in `attempts`; `ms` is set with the last page. `position` in the UPDATE stops double answers.
- The browser gets a page only after the page before it is saved. Keep it so: it is the anti-cheat rule.
- `staff/` is the quiz editor, built from `@eurth/style`. Import its parts, write no styles. `src/worker.js` decides who gets the page.
- `about.json` lists the icons. A new icon name must be added there, or it stays empty.
- The table `scores` in D1 is from the first version. It is empty and not used. Ask the forum admin before you delete it.

## To do

1. **Header pictures** for the seven categories: Geography, History, Politics, Economy, Demographics, Culture, OOC. done on 29 December 2026 with pictures that were already on the forum. To replace one, upload it to the forum, change its line above question 1 and choose "Correct the live quiz": `Geography: ![Map of Eurth](https://...)`.
2. **Badges**: done and live, see "Badges" in the README. The first badge arrived on 29 December 2026. The plan was:
   - The forum admin makes the badges in Admin > Badges, and an API key with only the scope `badges: assign badge to user`. The key goes in the Worker as a secret, for example `DISCOURSE_BADGE_KEY`.
   - After the last page of a level: `POST https://eurth.org/user_badges.json` with `username` and `badge_id`, in `ctx.waitUntil`, so a slow forum never delays the result. Log failures, and make it possible to try again.
   - Practice must never award a badge.
   - Agree on the list with the forum admin first. Ideas: finished Easy, Normal or Hard; all right in a level; finished all three levels; first place when an edition ends.
3. **Test on the real forum** as a normal member, on a phone, and with the theme Horizon.
4. **Replace the old link** `bit.ly/bfq-eurth`: the Google Form behind it is gone. It is in two posts: `/t/18341/1` and `/t/6122/70`.

## Browser test

`local-test/` is not in git. Run `bash local-test/run2.sh` (about 40 seconds; needs Google Chrome and uv). It starts a stand-in for the forum (`forum.mjs`) and a local Worker. Then it runs the browser test (`e2e2.py`, 58 checks) and the badge test (`badges.test.mjs`, 11 checks). `bash local-test/staff.sh` checks the editor: accessibility in both themes, buttons, windows, headers. Run them one after the other, they use the same ports.
