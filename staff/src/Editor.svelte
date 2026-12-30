<script lang="ts">
  /*
   * The quiz editor: the text on one side, the preview on the other. Layout, cards, buttons and
   * windows are the suite's (@eurth/style); this file has no <style> and must not get one.
   * The server checks the text (/api/staff); the preview groups it into the pages players see.
   */
  import {
    faArrowRotateLeft, faBullhorn, faCheck, faChevronDown, faCircleQuestion, faCloudArrowDown, faEye, faFloppyDisk,
    faImage, faLayerGroup, faPenToSquare, faTowerBroadcast, faTriangleExclamation, faWrench,
  } from '@fortawesome/free-solid-svg-icons';
  import { toast } from '@eurth/style';
  import Icon from '@eurth/style/components/Icon.svelte';
  import MakerLayout from '@eurth/style/components/MakerLayout.svelte';
  import Section from '@eurth/style/components/Section.svelte';
  import { onMount } from 'svelte';
  import { atLevel, levelsOf, pagesOf } from '../../src/parse.js';

  type Picture = { src: string; alt: string };
  type Question = { level: string; category: string; text: string; image: Picture | null; options: string[]; answer: number; note: string };
  type Quiz = { title: string; intro: string; headers: Record<string, Picture>; questions: Question[] };
  type Edition = { id: number; title: string; source: string; published_at: string };
  type State = { live: Edition | null; draft: Edition | null; players: number; badges: { on: boolean; given: number; failed: number; error: string | null } };
  type Action = 'draft' | 'publish' | 'correct' | 'reset';
  type Problem = { error?: string; errors?: string[] };
  type Ask = { title: string; text: string; yes: string; no: string; danger?: boolean; go: () => void };

  const NO_CONNECTION = 'There is no connection. Your text is still here: try again in a moment.';
  const EXAMPLE = `# Big Fat Quiz of Eurth 2027
A short introduction.

Geography: ![Map of Eurth](https://eurth.org/…/geography.jpg)

1. Easy · OOC: In which year did our community start?
- 2002
+ 2004
- 2009
> The forum opened in May 2004.

2. Hard · Geography: A question with a picture
![What the picture shows](https://eurth.org/…/picture.png)
- A wrong answer
+ The right answer`;

  let source = $state('');
  let kept = $state(''); // the text as it was last loaded or saved
  let status = $state<State | null>(null);
  let quiz = $state<Quiz | null>(null);
  let problems = $state<string[]>([]);
  let valid = $state(false);
  let busy = $state(false);
  let asking = $state<Ask | null>(null);
  let dialog: HTMLDialogElement | undefined = $state();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let round = 0;

  const live = $derived(status?.live ?? null);
  const changed = $derived(source !== kept);
  const levels = $derived(quiz ? (levelsOf(quiz) as string[]).map((name) => {
    const questions = atLevel(quiz, name) as Question[];
    let first = 1;
    const pages = (pagesOf(questions) as Question[][]).map((page) => {
      const { category } = page[0]!;
      const shown = { first, category, header: quiz?.headers[category], questions: page };
      first += page.length;
      return shown;
    });
    return { name, questions, pages };
  }) : []);
  const count = $derived(quiz ? `${quiz.questions.length} questions. ${levels.map((l) => `${l.name || 'No level'}: ${l.questions.length}`).join(', ')}` : '');
  const without = $derived(quiz ? [...new Set(quiz.questions.map((q) => q.category).filter(Boolean))].filter((name) => !quiz?.headers[name]) : []);
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  async function call<T>(body?: object): Promise<T> {
    const response = await fetch('/api/staff', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await response.json();
    if (!response.ok) throw data;
    return data;
  }
  // What the server said, or, when it could not be reached, what to do.
  const said = (e: unknown) => { const { error, errors } = e as Problem; return errors?.length ? errors : [error || NO_CONNECTION]; };

  async function check() {
    const mine = (round += 1);
    try {
      const answer = await call<{ quiz: Quiz; errors: string[] }>({ action: 'check', source });
      if (mine !== round) return; // the text changed while the server was reading it
      quiz = answer.quiz;
      valid = !answer.errors.length;
      problems = source.trim() ? answer.errors : [];
    } catch (e) {
      if (mine === round) problems = said(e);
    }
  }

  function typed() {
    valid = false;
    round += 1;
    clearTimeout(timer);
    timer = setTimeout(check, 400);
  }

  async function save(action: Action, done: string) {
    if (busy) return;
    busy = true;
    const sent = source;
    try {
      status = await call<State>({ action, source: sent, live: live?.id ?? null });
      if (action !== 'reset') kept = sent;
      if (action !== 'draft') problems = [];
      toast(done);
    } catch (e) {
      problems = said(e);
    }
    busy = false;
  }

  function ask(question: Ask) {
    asking = question;
    dialog?.showModal();
  }
  function yes() {
    dialog?.close();
    asking?.go();
  }

  function load() {
    source = kept = live?.source ?? '';
    check();
  }

  const askLoad = () => (source.trim() && source !== live?.source
    ? ask({ title: 'Load the live quiz?', text: 'It replaces the text you have now. Save a draft first if you want to keep it.', yes: 'Replace my text', no: 'Keep my text', danger: true, go: load })
    : load());
  const askPublish = () => ask({ title: 'Publish as a new edition?', text: 'Everybody can then play for a score again. The old leaderboard stays.', yes: 'Publish', no: 'Not yet', go: () => save('publish', 'The new edition is live.') });
  const askCorrect = () => ask({ title: 'Correct the live quiz?', text: 'Players see the corrected text at once, and all saved scores are counted again.', yes: 'Correct it', no: 'Not yet', go: () => save('correct', 'The live quiz is corrected.') });
  const askReset = () => ask({ title: 'Remove your own scores?', text: 'Your scores go from the live quiz, and you can play it again as a new player. Badges you have stay.', yes: 'Remove my scores', no: 'Keep my scores', danger: true, go: () => save('reset', 'Your own scores are removed.') });

  // The header and the menu lead away from here: ask before unsaved text is lost.
  function leaving(event: BeforeUnloadEvent) {
    if (changed) event.preventDefault();
  }

  onMount(async () => {
    try {
      status = await call<State>();
      source = kept = (status.draft || status.live)?.source ?? '';
      await check();
    } catch (e) {
      problems = said(e);
    }
  });
</script>

<svelte:window onbeforeunload={leaving} />

{#snippet picture(image: Picture)}
  <figure class="eu-figure">
    <div class="eu-figure-art"><img src={image.src} alt={image.alt} loading="lazy" /></div>
    <figcaption>{image.alt || 'This picture has no description yet.'}</figcaption>
  </figure>
{/snippet}

<MakerLayout settingsFirst resultWidth={1} resultLabel="The live quiz and the preview">
  {#snippet toolbar()}
    <button type="button" class="eu-btn" id="draft" data-click="bounce" disabled={busy || !status} onclick={() => save('draft', 'The draft is saved. Players cannot see it.')}>
      <Icon icon={faFloppyDisk} /> Save draft
    </button>
    <button type="button" class="eu-btn eu-btn--risky" id="load" data-click="bounce" data-tip="Replaces your text" data-tip-align="start" disabled={busy || !live} onclick={askLoad}>
      <Icon icon={faCloudArrowDown} /> Load the live quiz text
    </button>
  {/snippet}

  {#snippet settings()}
    <Section title="Quiz text" icon={faPenToSquare}>
      <div class="eu-field">
        <label class="eu-label" for="source">The whole quiz, as text</label>
        <textarea
          class="eu-textarea eu-input--data" id="source" rows="26" spellcheck="true" bind:value={source} oninput={typed}
          aria-invalid={problems.length > 0} aria-describedby="source-help errors"
        ></textarea>
        <span class="eu-help" id="source-help">The preview follows while you type. Nothing is saved until you press a button.</span>
      </div>
      <div id="errors" class="eu-stack" role="alert">
        {#each problems as problem, i (i)}
          <p class="eu-error"><Icon icon={faTriangleExclamation} label="Mistake:" /> {problem}</p>
        {/each}
      </div>
    </Section>

    <Section title="Publish" icon={faBullhorn}>
      <p><strong>New edition:</strong> everybody can play for a score again, and the old leaderboard stays.</p>
      <p><strong>Correct:</strong> repairs a mistake in the live quiz and counts the saved scores again.</p>
      <div class="eu-row">
        <button type="button" class="eu-btn eu-btn--primary" id="publish" disabled={busy || !valid || !status} onclick={askPublish}>
          <Icon icon={faBullhorn} /> Publish as a new edition
        </button>
        <button type="button" class="eu-btn" id="correct" disabled={busy || !valid || !live} onclick={askCorrect}>
          <Icon icon={faWrench} /> Correct the live quiz
        </button>
      </div>
    </Section>

    <Section title="How to write a quiz" icon={faCircleQuestion}>
      <!-- A box that scrolls must be reachable with the keyboard. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <pre class="eu-scroll" role="region" aria-label="An example quiz" tabindex="0">{EXAMPLE}</pre>
      <div class="eu-prose">
        <ul>
          <li>Start the right answer with + and a wrong answer with -.</li>
          <li>Text after &gt; is shown after the quiz.</li>
          <li>Put an empty line between questions.</li>
          <li>Start each question with its level (Easy, Normal or Medium, and Hard), a middle dot (·) and its category. Each level gets its own leaderboard.</li>
          <li>Questions of the same category that follow each other share one page.</li>
          <li>For a header picture, write the category, a colon and the picture, above the first question. It is shown on top of every page of that category.</li>
        </ul>
      </div>
    </Section>
  {/snippet}

  {#snippet result()}
    <Section title="Live quiz" icon={faTowerBroadcast}>
      <p id="state">
        {#if !status}Loading…{:else if live}<strong>{live.title}</strong>, published on {day(live.published_at)}, with {status.players} {status.players === 1 ? 'player' : 'players'}.{:else}There is no live quiz yet.{/if}
      </p>
      {#if status}
        <p id="badges" class="eu-muted">
          {#if !status.badges.on}Badges are off.{:else}Badges: {status.badges.given} given, {status.badges.failed} failed.{#if status.badges.failed}{' '}The server tries again every 15 minutes. The error: {status.badges.error}{/if}{/if}
        </p>
      {/if}
      <div class="eu-row">
        <button type="button" class="eu-btn eu-btn--risky" id="reset" data-click="spin" data-tip="Removes your scores from the live quiz" data-tip-align="start" disabled={busy || !live} onclick={askReset}>
          <Icon icon={faArrowRotateLeft} /> Remove my own scores
        </button>
      </div>
    </Section>

    <div id="preview" class="eu-stack">
      <Section title="Preview" icon={faEye}>
        {#if quiz?.questions.length}
          <h3>{quiz.title || 'No title yet'}</h3>
          {#if quiz.intro}<p>{quiz.intro}</p>{/if}
          <p>{count}</p>
          {#if without.length}
            <p class="eu-muted"><Icon icon={faImage} /> No header picture: {without.join(', ')}.</p>
          {/if}
        {:else}
          <p class="eu-muted">Your questions appear here, page by page, as players see them.</p>
        {/if}
      </Section>

      {#each levels as level (level.name)}
        <Section title={level.name || 'Questions'} icon={faLayerGroup} count={level.questions.length} help="Open a page to check it.">
          {#each level.pages as page (page.first)}
            <details class="eu-prose">
              <summary class="eu-btn">{page.category || `Question ${page.first}`} <span class="eu-count">{page.questions.length}</span> <Icon icon={faChevronDown} /></summary>
              <div class="eu-prose">
                {#if page.header}{@render picture(page.header)}{/if}
                {#each page.questions as question, i (i)}
                  <h3>{page.first + i}. {question.text}</h3>
                  {#if question.image}{@render picture(question.image)}{/if}
                  <ul>
                    {#each question.options as option, o (o)}
                      <li>{#if o === question.answer}<span class="eu-verdict eu-verdict--good"><Icon icon={faCheck} /> Right:</span>{' '}<strong>{option}</strong>{:else}{option}{/if}</li>
                    {/each}
                  </ul>
                  {#if question.note}<p class="eu-muted">{question.note}</p>{/if}
                {/each}
              </div>
            </details>
          {/each}
        </Section>
      {/each}
    </div>
  {/snippet}
</MakerLayout>

<dialog bind:this={dialog} class="eu-dialog" aria-labelledby="ask-title" aria-describedby="ask-text">
  <div class="eu-stack">
    <h2 id="ask-title">{asking?.title}</h2>
    <p id="ask-text">{asking?.text}</p>
    <div class="eu-row">
      <button type="button" id="yes" class={['eu-btn', asking?.danger ? 'eu-btn--danger' : 'eu-btn--primary']} onclick={yes}>{asking?.yes}</button>
      <button type="button" id="no" class="eu-btn" onclick={() => dialog?.close()}>{asking?.no}</button>
    </div>
  </div>
</dialog>
