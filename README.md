# Big Fat Quiz of Eurth

A quiz inside a topic on [eurth.org](https://eurth.org). It has three parts:

1. **The component** (`about.json`, `settings.yml`, `common/`, `javascripts/`) shows the quiz in the topic. You switch it on or off in the Discourse admin panel. No rebuild.
2. **The server** (`src/`, `schema.sql`, `wrangler.jsonc`) is a Cloudflare Worker at `quiz.eurth.org` with a D1 database. It keeps the right answers secret, checks the answers and saves the scores.
3. **The staff pages** (`staff/`) are the quiz editor at `quiz.eurth.org/staff`, built with Astro and Svelte from [eurth-style](https://github.com/eurth-org/eurth-style).

## Rules of the game

- Members play with their forum account. The server knows them through DiscourseConnect.
- A quiz can have three levels: Easy, Normal (or Medium) and Hard. Each level has its own leaderboard. The overall leaderboard adds them up.
- A member has one scored try per level, per edition. After that, they can practise. Practice is not saved.
- The most right answers win. With the same number, the shortest time wins.
- The server keeps the time, from Start to the last answer. The clock does not stop when a player closes the page.
- Questions of the same category share one page, with the header picture of that category on top.
- Players can use the keyboard: 1 to 4 answers a question, Enter goes to the next page.
- The server sends one page at a time. Nobody can read ahead, go back or change an answer.
- Players see right, wrong and the correct answers only after they finish a level.
- A new edition gives everybody a new scored try. Old leaderboards stay.
- A finished level can give a badge on the forum. Practice never does.
- A finished level gives confetti: the more right answers, the more confetti, and an overload when everything is right. Not for practice, not for 0 right, and not for members who switched off animations on their device.

Known limit: a member with a second forum account can look at the answers first.

## Put it live

1. **Database.** Wrangler needs Node 22.19 or later. If your default Node is older and you have a newer one from Homebrew, the first line below selects it for this terminal only. In this folder:
   ```sh
   export PATH="/opt/homebrew/bin:$PATH"
   npm install
   npx wrangler d1 create eurth-quiz
   ```
   Put the `database_id` from the answer in `wrangler.jsonc`. Then:
   ```sh
   npx wrangler d1 execute eurth-quiz --remote --file schema.sql
   npx wrangler deploy
   ```
2. **Secret.** Make one, and copy it:
   ```sh
   openssl rand -hex 32
   npx wrangler secret put DISCOURSE_CONNECT_SECRET
   ```
   Paste the secret when the command asks for it. Do not put it in this repo or in a chat.
3. **Forum.** Admin > Settings, search for `discourse connect provider`:
   - `enable discourse connect provider`: on.
   - `discourse connect provider secrets`: **add** a line with `quiz.eurth.org` and the same secret. Keep any lines that are already there: another site can need them.
4. **Component.** Push this folder to `github.com/eurth-org/eurth-quiz`. Then Admin > Appearance > Themes & components > Components > Install > From a git repository. Add the component to your theme.
5. **Topic.** Put this in a post (first in a staff-only topic):
   ```
   [wrap=eurth-quiz]
   The quiz is closed at this moment.
   [/wrap]
   ```
   Members see the text in the middle only when the component is off.
6. **Quiz.** Open `https://quiz.eurth.org/staff`, paste the quiz text and publish it.
7. **Badges** (optional). See [Badges](#badges).

**Never put a quiz text in this repo.** It contains the right answers, and members can read a public repo. `.gitignore` keeps out files named `quiz-*.md`.

## Write a quiz

```
# Big Fat Quiz of Eurth 2027
A short introduction.

Geography: ![Map of Eurth](https://eurth.org/uploads/.../geography.jpg)

1. Easy · OOC: In which year did our community start?
- 2002
+ 2004
- 2009
> An explanation, shown after the quiz.
```

`+` is the right answer, `-` is a wrong answer. Start each question with its level, a middle dot and its category. Use a level on every question or on none. A picture for one question goes on its own line under the question: `![What it shows](https://...)`. A header picture for a category goes above the first question, after the name of the category. Upload the pictures to the forum and use their full address.

- **Publish as a new edition:** new questions, new leaderboard.
- **Correct the live quiz:** repairs a mistake and counts all saved scores again.
- **Remove my own scores:** for staff who tested the live quiz.

## The staff pages

They follow the [handbook of eurth-style](https://github.com/eurth-org/eurth-style/blob/main/HANDBOOK.md). The header, the footer, the layout and the buttons are imported from `@eurth/style`, never copied, and there are no styles in `staff/`: a new look arrives with the next deploy.

- `npm run build` makes `staff/dist`. Wrangler does this by itself before `dev` and `deploy`.
- `npm run check` checks the types. `npm run images` makes the icons and the sharing image again.
- The server opens the editor only for staff who signed in during the last 24 hours. Everybody else gets the sign-in or the page "Staff only".
- Two differences from the public tools: the preview may show pictures from the forum, and no other site may frame the page.

## Badges

The server awards badges on the forum after the last page of a level. The player does not wait for it. If the forum does not answer, the server tries again every 15 minutes. The staff page shows how many badges are given, how many failed, and the error.

Live since 29 December 2026, in the badge group "Quiz": The Quizzer (152, bronze, Easy), The Quiz Whiz (153, silver, Normal) and The Big Fat Brain (154, gold, Hard). All use the icon `circle-question`; Discourse colours it by badge type. To set up badges again:

1. Make the badges in Admin > Badges. Leave "can be granted multiple times" **off**, or a second try gives the badge twice.
2. Admin > API > New API key: user level "Single user", user `system`, scope `badges: assign badge to user` only. Leave the field for the username empty.
3. Add the new table, set the key and put the badge numbers in `wrangler.jsonc`. The number is in the address of the badge: `/admin/badges/101`.
   ```sh
   npx wrangler d1 execute eurth-quiz --remote --file schema.sql
   npx wrangler secret put DISCOURSE_BADGE_KEY
   ```
   ```jsonc
   "BADGES": { "Easy": 101, "Normal": 102, "Hard": 103, "perfect": 104, "all": 105 }
   ```
4. `npx wrangler deploy`. Run `schema.sql` before this step, or the staff page does not work.

| Name | The member gets the badge for |
|---|---|
| `Easy`, `Normal`, `Medium`, `Hard` | finishing that level |
| `perfect` | every answer right in a level |
| `all` | finishing every level |

Leave a name out, and it gives no badge. Members who finished before you made a badge get it later, as long as that edition is live. The server never takes a badge away. For a badge per year, make new badges and change the numbers when you publish the new edition.

## What is saved

Per member, edition and level: member number, username, answers, score, start time and the time of each page. No e-mail address. Per badge: member number, badge number, time and the last error. One session cookie on `quiz.eurth.org`, for 30 days.

To delete one member: `npx wrangler d1 execute eurth-quiz --remote --command "DELETE FROM attempts WHERE user_id = 123; DELETE FROM awards WHERE user_id = 123"`.

## Test

`npm run build`, then `npm test`: it checks the reader, the scoring and the rules for the badges, and the style rules of the staff pages (contrast, security headers, nothing stored in the browser).

## Release

1. Update [roadmap.md](roadmap.md) in the same commit as the change.
2. `npm run build`, `npm run check` and `npm test`.
3. Changed `schema.sql`? Run it on the live database first.
4. `npm run deploy` for the server and the staff pages. It takes the newest `@eurth/style` 1.x first; commit `package-lock.json` if it changed. For the component: raise `theme_version` in `about.json`, push, and update it in the admin panel.
