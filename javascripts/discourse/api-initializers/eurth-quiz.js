// Big Fat Quiz of Eurth: shows the quiz where a post contains [wrap=eurth-quiz][/wrap].
// The server checks the answers. This file never receives them before the end.
import { apiInitializer } from "discourse/lib/api";

// 125000 milliseconds is "2:05"; more than an hour is "1:02:05".
function clock(ms) {
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, "0");
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) {
      node.addEventListener(key.slice(2), value);
    } else if (value !== null && value !== undefined && value !== false) {
      node.setAttribute(key, value === true ? "" : value);
    }
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined));
  return node;
}

// Text with its https addresses as links. Everything else stays plain text.
const withLinks = (text) =>
  text.split(/(https:\/\/[^\s<>"]*[^\s<>".,;:!?)])/).map((part, i) =>
    i % 2 ? el("a", { href: part, target: "_blank", rel: "noopener" }, part.replace("https://", "")) : part
  );

const button = (label, onclick, primary = false) =>
  el("button", { type: "button", class: `btn ${primary ? "btn-primary" : "btn-default"}`, onclick }, label);

class Quiz {
  constructor(root, server, forumUser) {
    this.root = root;
    this.server = server;
    this.forumUser = forumUser;
  }

  async call(path, body) {
    const response = await fetch(this.server + path, {
      credentials: "include",
      ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(data.error), { shown: true, status: response.status, reload: data.reload });
    }
    return data;
  }

  live(path) {
    return `${path}?level=${encodeURIComponent(this.level.name)}`;
  }

  // Draws one screen and moves the keyboard and the screen reader to its heading.
  show(focus, ...children) {
    clearInterval(this.ticking);
    this.root.replaceChildren(...children.filter(Boolean));
    if (focus) {
      const heading = this.root.querySelector("h3");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
      if (this.root.getBoundingClientRect().top < 0) {
        this.root.scrollIntoView({ block: "start" });
      }
    }
  }

  async start() {
    this.show(false, el("p", {}, "The quiz loads…"));
    try {
      this.data = await this.call("/api/quiz");
    } catch {
      this.show(false, el("p", {}, "The quiz is not available at this moment."), button("Try again", () => this.start()));
      return;
    }
    // Someone else signed in to the forum on this computer: do not use the old quiz session.
    this.signedIn = !!this.data.me && this.data.me.username === this.forumUser;
    this.home();
  }

  home(focus = false) {
    const { edition, levels, me } = this.data;
    if (!edition) {
      this.show(focus, el("h3", {}, "Big Fat Quiz of Eurth"), el("p", {}, "There is no quiz at this moment. Come back soon."), this.staffLink(me));
      return;
    }
    const list = levels.map((level) => {
      const players = `${level.count} questions · ${level.players} ${level.players === 1 ? "player" : "players"}`;
      let status = null;
      let actions;
      if (!this.signedIn) {
        actions = null;
      } else if (level.state === "done") {
        status = el("p", { class: "eurth-quiz__score" }, `${level.score} of ${level.count} in ${clock(level.ms)}`);
        actions = [button("See my answers", () => this.saved(level)), button("Practise", () => this.practise(level))];
      } else if (level.state === "started") {
        status = el("p", {}, `You are at question ${level.position + 1}. The clock is running.`);
        actions = button("Continue", () => this.begin(level), true);
      } else {
        actions = button(level.name ? `Play ${level.name}` : "Play", () => this.ready(level), true);
      }
      return el("li", {},
        level.name ? el("h4", {}, level.name) : null,
        el("p", { class: "eurth-quiz__meta" }, players), status,
        actions ? el("div", { class: "eurth-quiz__actions" }, actions) : null);
    });
    this.show(focus,
      el("h3", {}, edition.title),
      edition.intro ? el("p", {}, edition.intro) : null,
      this.signedIn ? null : el("p", {}, "Play with your forum account, so your score goes on the leaderboard."),
      el("ul", { class: "eurth-quiz__levels" }, list),
      el("div", { class: "eurth-quiz__actions" },
        this.signedIn ? null : button(this.forumUser ? "Start" : "Sign in to play", () => this.signIn(), true),
        button("Leaderboard", () => this.board())),
      this.staffLink(me));
  }

  staffLink(me) {
    return me?.staff && me.username === this.forumUser
      ? el("p", { class: "eurth-quiz__meta" }, el("a", { href: `${this.server}/staff` }, "Edit the quiz (staff)"))
      : null;
  }

  signIn() {
    const back = window.location.href;
    window.location.assign(`${this.server}/login?return=${encodeURIComponent(back)}`);
  }

  // Before the clock starts: the rules.
  ready(level) {
    this.show(true,
      el("h3", {}, level.name ? `${level.name}: ready?` : "Ready?"),
      el("ul", { class: "eurth-quiz__rules" },
        el("li", {}, `You get ${level.count} questions, one at a time. You cannot go back.`),
        el("li", {}, "The clock starts when you press Start. It does not stop when you close the page."),
        el("li", {}, "The most right answers win. With the same number, the shortest time wins."),
        el("li", {}, "You have one try for the leaderboard. After that, you can practise.")),
      el("div", { class: "eurth-quiz__actions" }, button("Start", () => this.begin(level), true), button("Not now", () => this.home(true))));
  }

  // Runs one request from a button. Keeps the screen when it fails, so nothing is lost.
  async attempt(work) {
    const buttons = [...this.root.querySelectorAll("button")].filter((b) => !b.disabled);
    buttons.forEach((b) => (b.disabled = true));
    this.root.querySelector(".eurth-quiz__error")?.remove();
    try {
      await work();
    } catch (e) {
      buttons.forEach((b) => (b.disabled = false));
      const again = e.status === 401 ? button("Sign in", () => this.signIn()) : e.reload ? button("Load the new quiz", () => this.start()) : null;
      this.root.append(el("div", { class: "eurth-quiz__error", role: "alert" }, el("p", {}, e.shown ? e.message : "No connection. Try again."), again));
    }
  }

  begin(level) {
    this.level = level;
    return this.attempt(async () => this.next(await this.call("/api/start", { edition: this.data.edition.id, level: level.name })));
  }

  // Shows what the server says is next: a question, or the result.
  next(state) {
    if (state.done) {
      if (this.level.state !== "done") {
        this.level.players += 1;
      }
      Object.assign(this.level, { state: "done", score: state.score, ms: state.ms });
      this.review(state, "new");
      return;
    }
    Object.assign(this.level, { state: "started", position: state.position });
    const from = performance.now() - state.elapsed;
    const time = el("span", { class: "eurth-quiz__clock" }, clock(state.elapsed));
    this.question(state.question, state.position, state.total, time, (answer) =>
      this.attempt(async () =>
        this.next(await this.call("/api/answer", { edition: this.data.edition.id, level: this.level.name, position: state.position, answer }))));
    this.ticking = setInterval(() => (time.textContent = clock(performance.now() - from)), 500);
  }

  practise(level) {
    this.level = level;
    return this.attempt(async () => {
      const { questions } = await this.call(this.live("/api/practice"));
      const answers = [];
      const ask = () =>
        this.question(questions[answers.length], answers.length, questions.length, "practice", (answer) => {
          answers.push(answer);
          if (answers.length < questions.length) {
            ask();
            return;
          }
          this.attempt(async () => this.review(await this.call("/api/practice", { edition: this.data.edition.id, level: level.name, answers }), "practice"))
            .then(() => answers.pop());
        });
      ask();
    });
  }

  question(q, at, total, aside, answered) {
    let answer = null;
    const next = button(at === total - 1 ? "Finish" : "Next", () => answered(answer), true);
    next.disabled = true;
    const options = q.options.map((text, i) =>
      el("label", { class: "eurth-quiz__option" },
        el("input", { type: "radio", name: "eurth-quiz-option", value: i, onchange: () => { answer = i; next.disabled = false; } }),
        el("span", {}, text))
    );
    const place = [this.level.name, q.category].filter(Boolean).join(" · ");
    this.show(true,
      el("p", { class: "eurth-quiz__meta eurth-quiz__bar" }, el("span", {}, `Question ${at + 1} of ${total}${place ? ` · ${place}` : ""}`), aside),
      el("progress", { max: total, value: at + 1, "aria-hidden": "true" }),
      el("h3", { id: "eurth-quiz-question" }, q.text),
      q.image ? el("img", { src: q.image.src, alt: q.image.alt }) : null,
      el("div", { role: "radiogroup", "aria-labelledby": "eurth-quiz-question" }, options),
      el("div", { class: "eurth-quiz__actions" }, next));
  }

  saved(level) {
    this.level = level;
    return this.attempt(async () => this.review(await this.call(this.live("/api/review")), "saved"));
  }

  review(result, kind) {
    const message = {
      new: "Your score is saved. It is on the leaderboard.",
      saved: "This is your saved score.",
      practice: "This was practice. Your first score stays on the leaderboard.",
    }[kind];
    const list = result.review.map((r) =>
      el("li", { class: r.right ? "is-right" : "is-wrong" },
        el("p", { class: "eurth-quiz__verdict" }, r.right ? "✓ Right" : "✗ Wrong"),
        el("p", { class: "eurth-quiz__asked" }, r.text),
        el("p", {}, `Your answer: ${r.options[r.yours]}`),
        r.right ? null : el("p", {}, "Correct answer: ", el("strong", {}, r.options[r.correct])),
        r.note ? el("p", { class: "eurth-quiz__meta" }, withLinks(r.note)) : null));
    const { level } = this;
    this.show(true,
      el("h3", {}, `${level.name ? `${level.name}: ` : ""}${result.score} of ${result.total}${result.ms ? ` in ${clock(result.ms)}` : ""}`),
      el("p", {}, message),
      el("div", { class: "eurth-quiz__actions" },
        button("Leaderboard", () => this.board(this.data.edition.id, level.name), true),
        button("Practise", () => this.practise(level)),
        button("Quiz home", () => this.home(true))),
      el("ol", { class: "eurth-quiz__review" }, list));
  }

  async board(id = "", level = "overall") {
    let data;
    try {
      data = await this.call(`/api/leaderboard?edition=${id}&level=${encodeURIComponent(level)}`);
    } catch {
      this.show(true, el("h3", {}, "Leaderboard"), el("p", {}, "The leaderboard is not available at this moment."), button("Quiz home", () => this.home(true)));
      return;
    }
    const you = this.signedIn ? data.you : null;
    const overall = data.level === "overall";
    const tabs = data.levels.length > 1
      ? el("div", { class: "eurth-quiz__tabs", role: "group", "aria-label": "Level" },
          ["overall", ...data.levels].map((name) =>
            el("button", { type: "button", class: "btn btn-default", "aria-pressed": String(name === data.level), onclick: () => this.board(data.edition, name) }, name === "overall" ? "Overall" : name)))
      : null;
    const row = (r) =>
      el("tr", { class: you && r.username === you.username ? "is-you" : null },
        el("td", {}, String(r.place)),
        el("td", {}, el("a", { href: `/u/${encodeURIComponent(r.username)}`, "data-user-card": r.username }, r.username), you && r.username === you.username ? " (you)" : null),
        el("td", {}, `${r.score} of ${data.total}`),
        el("td", {}, clock(r.ms)),
        overall ? el("td", {}, `${r.played} of ${data.levels.length}`) : null);
    const rows = data.rows.map(row);
    if (you && !data.rows.some((r) => r.username === you.username)) {
      rows.push(el("tr", { "aria-hidden": "true" }, el("td", { colspan: "5" }, "…")), row(you));
    }
    const picker = data.editions.length > 1
      ? el("label", { class: "eurth-quiz__picker" }, "Edition ",
          el("select", { onchange: (e) => this.board(e.target.value, data.level ?? "overall") },
            data.editions.map((e) => el("option", { value: e.id, selected: e.id === data.edition }, `${e.title}${e.status === "live" ? " (now)" : ""}`))))
      : null;
    this.show(true,
      el("h3", {}, "Leaderboard"),
      picker,
      tabs,
      rows.length
        ? el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Place"), el("th", { scope: "col" }, "Member"), el("th", { scope: "col" }, "Right"), el("th", { scope: "col" }, "Time"), overall ? el("th", { scope: "col" }, "Levels") : null)), el("tbody", {}, rows))
        : el("p", {}, "Nobody has a score yet. Be the first."),
      rows.length ? el("p", { class: "eurth-quiz__meta" }, "The most right answers win. Same number? Then the shortest time wins.") : null,
      el("div", { class: "eurth-quiz__actions" }, button("Quiz home", () => this.home(true))));
  }
}

export default apiInitializer((api) => {
  const configured = typeof settings === "undefined" ? null : settings.quiz_server;
  const server = (configured || "https://quiz.eurth.org").replace(/\/+$/, "");
  api.decorateCookedElement(
    (cooked) => {
      const place = cooked.querySelector('.d-wrap[data-wrap="eurth-quiz"]');
      if (!place) {
        return;
      }
      const root = el("section", { class: "eurth-quiz", "aria-label": "Quiz" });
      place.replaceChildren(root);
      new Quiz(root, server, api.getCurrentUser()?.username ?? null).start();
    },
    { id: "eurth-quiz", onlyStream: true }
  );
});
