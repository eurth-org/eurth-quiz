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

// A Font Awesome Free icon from the forum's own icon set. about.json asks for the names used here.
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", `fa d-icon d-icon-${name} svg-icon fa-width-auto svg-string`);
  svg.setAttribute("aria-hidden", "true");
  svg.append(document.createElementNS("http://www.w3.org/2000/svg", "use"));
  svg.firstChild.setAttribute("href", `#${name}`);
  return svg;
}

const LEVEL_ICONS = { Easy: "seedling", Normal: "mountain", Medium: "mountain", Hard: "fire", overall: "layer-group" };

const button = (name, label, onclick, primary = false) =>
  el("button", { type: "button", class: `btn btn-icon-text ${primary ? "btn-primary" : "btn-default"}`, onclick }, icon(name), el("span", { class: "d-button-label" }, label));

// Blue, orange, yellow and pink: easy to tell apart for colour-blind members.
const CONFETTI = ["#0072b2", "#56b4e9", "#e69f00", "#f0e442", "#d55e00", "#cc79a7"];

// Confetti over the whole window. `share` is the part of the answers that is right, from 0 to 1.
// More right answers give more confetti. Everything right gives ten times as much, in waves and from above.
// Returns a function that stops it.
function confetti(share, root) {
  if (!(share > 0) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return () => {};
  }
  const perfect = share >= 1;
  const count = perfect ? 2500 : Math.ceil(250 * share);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const sharp = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = el("canvas", { class: "eurth-quiz-confetti", "aria-hidden": "true", width: width * sharp, height: height * sharp, "data-pieces": count });
  const pen = canvas.getContext("2d");
  const random = (from, to) => from + Math.random() * (to - from);
  const pick = (n) => Math.floor(Math.random() * n);
  let pieces = Array.from({ length: count }, (_, i) => {
    const look = { color: CONFETTI[pick(CONFETTI.length)], size: random(6, 12), angle: random(0, 6.3), turn: random(-6, 6), flip: random(0, 6.3), wait: random(0, 0.3) + (perfect ? pick(6) * 0.5 : 0) };
    if (perfect && i % 3 === 0) {
      return { ...look, x: random(0, width), y: -20, vx: random(-60, 60), vy: random(50, 250) }; // from above
    }
    const left = i % 2 === 0; // from the two lower corners, up and to the middle
    return { ...look, x: left ? -10 : width + 10, y: height * 0.9, vx: (left ? 1 : -1) * random(0.1, 1.3) * width, vy: -random(0.9, 2.3) * height };
  });
  let last = null;
  let frame;
  const stop = () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
  const draw = (now) => {
    const dt = Math.min((now - (last ?? now)) / 1000, 0.05);
    last = now;
    pieces = pieces.filter((p) => p.y < height + 20);
    if (!pieces.length || !root.isConnected) {
      stop();
      return;
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      if (p.wait > 0) {
        p.wait -= dt;
        continue;
      }
      const slow = Math.exp(-1.6 * dt); // the air
      p.vx *= slow;
      p.vy = (p.vy + 600 * dt) * slow;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.turn * dt;
      p.flip += 7 * dt;
      pen.setTransform(sharp, 0, 0, sharp, p.x * sharp, p.y * sharp);
      pen.rotate(p.angle);
      pen.scale(1, Math.cos(p.flip));
      pen.fillStyle = p.color;
      pen.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5);
    }
    frame = requestAnimationFrame(draw);
  };
  document.body.append(canvas);
  frame = requestAnimationFrame(draw);
  return stop;
}

class Quiz {
  constructor(root, server, forumUser) {
    this.root = root;
    this.server = server;
    this.forumUser = forumUser;
    root.addEventListener("keydown", (e) => this.key(e));
  }

  // 1 to 8 answers the current question and goes to the next one. Enter presses the blue button.
  // `code` is the place of the key, so the number keys also work without Shift on AZERTY.
  // Only when the focus is in the quiz; then the forum's own shortcuts do not see the key.
  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("select")) {
      return;
    }
    const digit = e.code?.match(/^(?:Digit|Numpad)([1-8])$/)?.[1];
    const questions = [...this.root.querySelectorAll(".eurth-quiz__question")];
    if (digit && questions.length) {
      e.preventDefault();
      e.stopPropagation();
      const open = (q) => !q.querySelector("input:checked");
      const current = e.target.closest(".eurth-quiz__question") ?? questions.find(open) ?? questions.at(-1);
      const option = current.querySelectorAll("input")[digit - 1];
      if (e.repeat || !option || option.matches(":disabled")) {
        return;
      }
      option.click();
      const after = questions.slice(questions.indexOf(current) + 1).find(open) ?? questions.find(open);
      const to = after ? after.querySelector("input") : this.root.querySelector(".btn-primary");
      to.focus({ preventScroll: true });
      (after ?? to).scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !e.target.closest("button, a")) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        this.root.querySelector(".btn-primary:not(:disabled)")?.click();
      }
    } else if (e.key === "Enter" && e.repeat) {
      e.preventDefault(); // a key that is held down must not run through the pages
    }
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
    this.root.replaceChildren(...children.flat().filter(Boolean));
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
      this.show(false, el("p", {}, "The quiz is not available at this moment."), button("rotate-right", "Try again", () => this.start()));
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
        actions = [button("list-check", "See my answers", () => this.saved(level)), button("rotate-right", "Practise", () => this.practise(level))];
      } else if (level.state === "started") {
        status = el("p", {}, `You answered ${level.position} of ${level.count}. The clock is running.`);
        actions = button("forward", "Continue", () => this.begin(level), true);
      } else {
        actions = button(LEVEL_ICONS[level.name] ?? "play", level.name ? `Play ${level.name}` : "Play", () => this.ready(level), true);
      }
      return el("li", {},
        level.name ? el("h4", {}, icon(LEVEL_ICONS[level.name]), " ", level.name) : null,
        el("p", { class: "eurth-quiz__meta" }, players), status,
        actions ? el("div", { class: "eurth-quiz__actions" }, actions) : null);
    });
    this.show(focus,
      el("h3", {}, edition.title),
      edition.intro ? el("p", {}, edition.intro) : null,
      this.signedIn ? el("p", {}, "You play as ", el("strong", {}, me.username), ".") : el("p", {}, "Play with your forum account, so your score goes on the leaderboard."),
      el("ul", { class: "eurth-quiz__levels" }, list),
      el("div", { class: "eurth-quiz__actions" },
        this.signedIn ? null : button("right-to-bracket", this.forumUser ? "Start" : "Sign in to play", () => this.signIn(), true),
        button("trophy", "Leaderboard", () => this.board())),
      this.staffLink(me));
  }

  staffLink(me) {
    return me?.staff && me.username === this.forumUser
      ? el("p", { class: "eurth-quiz__meta" }, el("a", { href: `${this.server}/staff` }, icon("pen-to-square"), " Edit the quiz (staff)"))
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
        el("li", {}, level.pages < level.count ? `You get ${level.count} questions on ${level.pages} pages, one page for each category. You cannot go back.` : `You get ${level.count} questions, one at a time. You cannot go back.`),
        el("li", {}, "The clock starts when you press Start. It does not stop when you close the page."),
        el("li", {}, "The most right answers win. With the same number, the shortest time wins."),
        el("li", {}, "You have one try for the leaderboard. After that, you can practise.")),
      el("div", { class: "eurth-quiz__actions" }, button("play", "Start", () => this.begin(level), true), button("xmark", "Not now", () => this.home(true))));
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
      const again = e.status === 401 ? button("right-to-bracket", "Sign in", () => this.signIn()) : e.reload ? button("rotate-right", "Load the new quiz", () => this.start()) : null;
      this.root.append(el("div", { class: "eurth-quiz__error", role: "alert" }, el("p", {}, e.shown ? e.message : "No connection. Try again."), again));
    }
  }

  begin(level) {
    this.level = level;
    return this.attempt(async () => this.next(await this.call("/api/start", { edition: this.data.edition.id, level: level.name })));
  }

  // Shows what the server says is next: a page, or the result.
  next(state) {
    if (state.done) {
      if (this.level.state !== "done") {
        this.level.players += 1;
      }
      Object.assign(this.level, { state: "done", score: state.score, ms: state.ms });
      this.review(state, "new");
      this.stopConfetti = confetti(state.score / state.total, this.root);
      return;
    }
    Object.assign(this.level, { state: "started", position: state.position });
    const from = performance.now() - state.elapsed;
    const time = el("span", {}, clock(state.elapsed));
    this.page(state.page, state.number, state.pages, el("span", { class: "eurth-quiz__clock" }, icon("stopwatch"), " ", time), (answers) =>
      this.attempt(async () =>
        this.next(await this.call("/api/answer", { edition: this.data.edition.id, level: this.level.name, position: state.position, answers }))));
    this.ticking = setInterval(() => (time.textContent = clock(performance.now() - from)), 500);
  }

  practise(level) {
    this.level = level;
    return this.attempt(async () => {
      const { pages } = await this.call(this.live("/api/practice"));
      const given = [];
      const ask = () =>
        this.page(pages[given.length], given.length + 1, pages.length, "practice", (answers) => {
          given.push(answers);
          if (given.length < pages.length) {
            ask();
            return;
          }
          this.attempt(async () => this.review(await this.call("/api/practice", { edition: this.data.edition.id, level: level.name, answers: given.flat() }), "practice"))
            .then(() => given.pop());
        });
      ask();
    });
  }

  // One page: the header picture, the category and its questions.
  page({ category, header, questions }, number, pages, aside, answered) {
    this.stopConfetti?.(); // not over the next questions
    const answers = questions.map(() => null);
    const next = button(number === pages ? "flag-checkered" : "arrow-right", number === pages ? "Finish" : "Next", () => answered([...answers]), true);
    next.disabled = true;
    const ask = (q, n) =>
      el("fieldset", { class: "eurth-quiz__question" },
        el("legend", {}, q.text),
        q.image ? el("img", { src: q.image.src, alt: q.image.alt }) : null,
        q.options.map((text, i) =>
          el("label", { class: "eurth-quiz__option" },
            el("input", { type: "radio", name: `eurth-quiz-${n}`, value: i, onchange: () => { answers[n] = i; next.disabled = answers.includes(null); } }),
            el("kbd", { "aria-hidden": "true" }, String(i + 1)),
            el("span", {}, text))));
    this.show(true,
      el("p", { class: "eurth-quiz__meta eurth-quiz__bar" }, el("span", {}, `${this.level.name ? `${this.level.name} · ` : ""}Page ${number} of ${pages}`), aside),
      el("progress", { max: pages, value: number, "aria-hidden": "true" }),
      header ? el("img", { class: "eurth-quiz__header", src: header.src, alt: header.alt }) : null,
      el("h3", { class: category ? "eurth-quiz__category" : "eurth-quiz__hidden" }, category || `Page ${number}`),
      questions.map(ask),
      el("div", { class: "eurth-quiz__actions" }, next),
      el("p", { class: "eurth-quiz__meta eurth-quiz__keys" }, `Keyboard: press 1 to ${Math.max(...questions.map((q) => q.options.length))} to answer, and Enter for the next page.`));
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
        el("p", { class: "eurth-quiz__verdict" }, icon(r.right ? "check" : "xmark"), ` ${r.right ? "Right" : "Wrong"}${r.category ? ` · ${r.category}` : ""}`),
        el("p", { class: "eurth-quiz__asked" }, r.text),
        el("p", {}, `Your answer: ${r.options[r.yours]}`),
        r.right ? null : el("p", {}, "Correct answer: ", el("strong", {}, r.options[r.correct])),
        r.note ? el("p", { class: "eurth-quiz__meta" }, withLinks(r.note)) : null));
    const { level } = this;
    this.show(true,
      el("h3", {}, `${level.name ? `${level.name}: ` : ""}${result.score} of ${result.total}${result.ms ? ` in ${clock(result.ms)}` : ""}`),
      el("p", {}, message),
      el("div", { class: "eurth-quiz__actions" },
        button("trophy", "Leaderboard", () => this.board(this.data.edition.id, level.name), true),
        button("rotate-right", "Practise", () => this.practise(level)),
        button("house", "Quiz home", () => this.home(true))),
      el("ol", { class: "eurth-quiz__review" }, list));
  }

  async board(id = "", level = "overall") {
    let data;
    try {
      data = await this.call(`/api/leaderboard?edition=${id}&level=${encodeURIComponent(level)}`);
    } catch {
      this.show(true, el("h3", {}, "Leaderboard"), el("p", {}, "The leaderboard is not available at this moment."), button("house", "Quiz home", () => this.home(true)));
      return;
    }
    const you = this.signedIn ? data.you : null;
    const overall = data.level === "overall";
    const tabs = data.levels.length > 1
      ? el("div", { class: "eurth-quiz__tabs", role: "group", "aria-label": "Level" },
          ["overall", ...data.levels].map((name) =>
            el("button", { type: "button", class: "btn btn-default", "aria-pressed": String(name === data.level), onclick: () => this.board(data.edition, name) }, icon(LEVEL_ICONS[name]), el("span", { class: "d-button-label" }, name === "overall" ? "Overall" : name))))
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
      el("div", { class: "eurth-quiz__actions" }, button("house", "Quiz home", () => this.home(true))));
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
