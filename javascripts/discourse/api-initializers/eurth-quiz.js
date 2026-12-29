// Big Fat Quiz of Eurth: shows the quiz where a post contains [wrap=eurth-quiz][/wrap].
// The server checks the answers. This file never receives them before the end.
import { apiInitializer } from "discourse/lib/api";

const START = "eurth-quiz-start";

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

function remember(value) {
  try {
    if (value) {
      sessionStorage.setItem(START, "1");
      return true;
    }
    const was = sessionStorage.getItem(START) === "1";
    sessionStorage.removeItem(START);
    return was;
  } catch {
    return false;
  }
}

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

  // Draws one screen and moves the keyboard and the screen reader to its heading.
  show(focus, ...children) {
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
    if (remember(false) && this.signedIn && this.data.edition && !this.data.result) {
      this.play();
    } else {
      this.home();
    }
  }

  home(focus = false) {
    const { edition, result, me } = this.data;
    if (!edition) {
      this.show(focus, el("h3", {}, "Big Fat Quiz of Eurth"), el("p", {}, "There is no quiz at this moment. Come back soon."), this.staffLink(me));
      return;
    }
    const players = `${edition.count} questions · ${edition.players} ${edition.players === 1 ? "player" : "players"}`;
    const actions = el("div", { class: "eurth-quiz__actions" });
    let status = null;
    if (!this.signedIn) {
      status = el("p", {}, "Play with your forum account, so your score goes on the leaderboard.");
      actions.append(button(this.forumUser ? "Play" : "Sign in to play", () => this.signIn(), true));
    } else if (result) {
      status = el("p", { class: "eurth-quiz__score" }, `Your score: ${result.score} of ${result.total}`);
      actions.append(button("See my answers", () => this.review(result, "saved")), button("Practise again", () => this.play()));
    } else {
      status = el("p", {}, "Your first try counts for the leaderboard. After that, you can practise as often as you like.");
      actions.append(button("Start the quiz", () => this.play(), true));
    }
    actions.append(button("Leaderboard", () => this.board()));
    this.show(focus, el("h3", {}, edition.title), el("p", { class: "eurth-quiz__meta" }, players), edition.intro ? el("p", {}, edition.intro) : null, status, actions, this.staffLink(me));
  }

  staffLink(me) {
    return me?.staff && me.username === this.forumUser
      ? el("p", { class: "eurth-quiz__meta" }, el("a", { href: `${this.server}/staff` }, "Edit the quiz (staff)"))
      : null;
  }

  signIn() {
    remember(true);
    const back = window.location.href;
    window.location.assign(`${this.server}/login?return=${encodeURIComponent(back)}`);
  }

  play() {
    this.answers = this.data.questions.map(() => null);
    this.at = 0;
    this.question(true);
  }

  question(focus) {
    const { questions, result } = this.data;
    const q = questions[this.at];
    const last = this.at === questions.length - 1;
    const next = button(last ? "Finish" : "Next", () => (last ? this.finish() : this.go(1)), true);
    next.disabled = this.answers[this.at] === null;
    const options = q.options.map((text, i) =>
      el("label", { class: "eurth-quiz__option" },
        el("input", { type: "radio", name: "eurth-quiz-option", value: i, checked: this.answers[this.at] === i, onchange: () => { this.answers[this.at] = i; next.disabled = false; } }),
        el("span", {}, text))
    );
    this.show(focus,
      el("p", { class: "eurth-quiz__meta" }, `Question ${this.at + 1} of ${questions.length}${result ? " · practice" : ""}`),
      el("progress", { max: questions.length, value: this.at + 1, "aria-hidden": "true" }),
      el("h3", { id: "eurth-quiz-question" }, q.text),
      q.image ? el("img", { src: q.image.src, alt: q.image.alt, loading: "lazy" }) : null,
      el("div", { role: "radiogroup", "aria-labelledby": "eurth-quiz-question" }, options),
      el("div", { class: "eurth-quiz__actions" }, this.at > 0 ? button("Back", () => this.go(-1)) : null, next));
    this.next = next;
  }

  go(step) {
    this.at += step;
    this.question(true);
  }

  async finish() {
    this.next.disabled = true;
    this.root.querySelector(".eurth-quiz__error")?.remove();
    try {
      const result = await this.call("/api/submit", { edition: this.data.edition.id, answers: this.answers });
      if (result.ranked) {
        this.data.result = result;
        this.data.edition.players += 1;
      }
      this.review(result, result.ranked ? "new" : "practice");
    } catch (e) {
      this.next.disabled = false;
      const again = e.status === 401 ? button("Sign in", () => this.signIn()) : e.reload ? button("Load the new quiz", () => this.start()) : null;
      this.root.append(el("div", { class: "eurth-quiz__error", role: "alert" }, el("p", {}, e.shown ? e.message : "No connection. Your answers are still here. Try again."), again));
    }
  }

  review(result, kind) {
    const { questions, edition } = this.data;
    const message = {
      new: "Your score is saved. It is on the leaderboard.",
      saved: "This is your saved score.",
      practice: "This was practice. Your first score stays on the leaderboard.",
    }[kind];
    const list = result.review.map((r, i) => {
      const { text, options } = questions[i];
      return el("li", { class: r.right ? "is-right" : "is-wrong" },
        el("p", { class: "eurth-quiz__verdict" }, r.right ? "✓ Right" : "✗ Wrong"),
        el("p", { class: "eurth-quiz__asked" }, text),
        el("p", {}, `Your answer: ${options[r.yours]}`),
        r.right ? null : el("p", {}, "Correct answer: ", el("strong", {}, options[r.correct])),
        r.note ? el("p", { class: "eurth-quiz__meta" }, withLinks(r.note)) : null);
    });
    this.show(true,
      el("h3", {}, `${result.score} of ${result.total}`),
      el("p", {}, `${edition.title}. ${message}`),
      el("div", { class: "eurth-quiz__actions" }, button("Leaderboard", () => this.board(), true), button("Practise again", () => this.play()), button("Quiz home", () => this.home(true))),
      el("ol", { class: "eurth-quiz__review" }, list));
  }

  async board(id) {
    let data;
    try {
      data = await this.call(`/api/leaderboard${id ? `?edition=${id}` : ""}`);
    } catch {
      this.show(true, el("h3", {}, "Leaderboard"), el("p", {}, "The leaderboard is not available at this moment."), button("Quiz home", () => this.home(true)));
      return;
    }
    const you = this.signedIn ? data.you : null;
    const row = (r) =>
      el("tr", { class: you && r.username === you.username ? "is-you" : null },
        el("td", {}, String(r.place)),
        el("td", {}, el("a", { href: `/u/${encodeURIComponent(r.username)}`, "data-user-card": r.username }, r.username), you && r.username === you.username ? " (you)" : null),
        el("td", {}, `${r.score} of ${r.total}`));
    const rows = data.rows.map(row);
    if (you && !data.rows.some((r) => r.username === you.username)) {
      rows.push(el("tr", { "aria-hidden": "true" }, el("td", { colspan: "3" }, "…")), row(you));
    }
    const picker = data.editions.length > 1
      ? el("label", { class: "eurth-quiz__picker" }, "Edition ",
          el("select", { onchange: (e) => this.board(e.target.value) },
            data.editions.map((e) => el("option", { value: e.id, selected: e.id === data.edition }, `${e.title}${e.status === "live" ? " (now)" : ""}`))))
      : null;
    this.show(true,
      el("h3", {}, "Leaderboard"),
      picker,
      rows.length
        ? el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Place"), el("th", { scope: "col" }, "Member"), el("th", { scope: "col" }, "Score"))), el("tbody", {}, rows))
        : el("p", {}, "Nobody has a score yet. Be the first."),
      rows.length ? el("p", { class: "eurth-quiz__meta" }, "Same score? Then the member who finished first is higher.") : null,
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
