<script lang="ts">
  import { getContext, onDestroy, onMount, tick, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import {
    type Camp,
    rank,
    suit,
    suits,
    sprites,
    finds,
    charms,
    patterns,
    trial,
    blazeFactor,
    cardLimit,
    gildCost,
    rerollCost,
    gild,
    reroll,
    rewardSparks,
    phase,
    play,
    goal,
    evaluate,
    choose,
    offers,
    start,
  } from '../../../../games/kindlewood';
  import Icon from './Icon.svelte';
  import './camp.css';

  let { puzzle, state: s, update, ctx }: GameProps<number, Camp> = $props();
  let selected = $state<number[]>([]);
  const standalone = getContext<boolean>('standalone');
  let modal = $state<
    '' | 'guide' | 'menu' | 'reset' | 'deck' | 'charms' | 'journal' | 'forge' | 'blaze' | 'wildfire' | 'math'
  >('');
  let dialog: HTMLDialogElement;
  let music: HTMLAudioElement;
  let audio: AudioContext | undefined;
  let effectsUnavailable = false;
  let stage: HTMLElement;
  let message = $state('');
  let armed = $state(false);
  let big = $state(false);
  let detail = $state('');
  let triggers = $state<number[]>([]);
  let flashing = $state(false);
  let nudge = $state('');
  function hint(text: string) {
    nudge = text;
    ctx.haptic('err');
  }
  function showHint(node: HTMLElement) {
    const animation = node.animate([{ opacity: 1, offset: 0.85 }, { opacity: motion() ? 0 : 1 }], { duration: 1800 });
    animation.onfinish = () => (nudge = '');
    return { destroy: () => animation.cancel() };
  }
  // A newer Arcade save can replace the deal while cards are selected. Sorting and
  // sound settings leave the underlying deal unchanged, so they preserve the picks.
  const dealKey = $derived([s.run, s.night, s.moves, ...s.hand].join('/'));
  $effect.pre(() => {
    void dealKey;
    armed = false;
    // Only a replacement deal should dismiss an open breakdown.
    if (untrack(() => modal === 'math' || modal === 'forge')) modal = '';
    selected = [];
    nudge = '';
  });
  const hand = $derived(s.sorted ? s.hand.slice().sort((a, b) => rank(a) - rank(b) || a - b) : s.hand);
  const over = $derived(selected.length > cardLimit(s));
  const score = $derived(evaluate(s, selected, armed));
  const opener = $derived(s.run === 1 && !s.moves && s.hand.includes(8) && s.hand.includes(35));
  const advice = $derived(
    opener
      ? 'Play both 9s to fill Blaze'
      : s.night === 6 && s.lastPattern >= 0
        ? 'Frost · ' + patterns[s.lastPattern]![0] + ' scores half'
        : trial(s.night) ||
          (armed
            ? s.run === 1 && s.night === 1 && [2, 12, 22, 32, 6].every((c) => s.hand.includes(c))
              ? 'Play 3 through 7 for ×2'
              : 'Blaze on · Double warmth'
            : s.charge === 3
              ? 'Tap Blaze for ×2 warmth'
              : 'Select up to 5 cards'),
  );
  const mode = $derived(phase(s));
  const panel = $derived(modal || (!flashing && mode !== 'play' ? mode : ''));
  const pct = $derived(Math.min(100, (100 * s.warmth) / goal(s)));
  const preview = $derived(Math.min(100, (100 * (s.warmth + (over ? 0 : score.points))) / goal(s)));
  const motion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  $effect(() => {
    if (panel) {
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    } else if (dialog.open) dialog.close();
  });
  function close() {
    modal = modal === 'reset' ? 'menu' : '';
  }
  // Audio can be unavailable in a mobile web view. Neither channel should block a move.
  async function startMusic() {
    if (!music.paused) return;
    try {
      music.volume = 0.28;
      await music.play();
    } catch {
      // Playback can resume on a later user gesture.
    }
  }
  function wake(enabled = s.sound) {
    if (!enabled || document.hidden) return;
    void startMusic();
    if (!window.AudioContext || effectsUnavailable) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
    } catch {
      effectsUnavailable = true;
    }
  }
  function tone(from: number, to: number, duration = 0.09, delay = 0) {
    if (!audio || !s.sound || effectsUnavailable || audio.state !== 'running') return;
    try {
      const t = audio.currentTime + delay,
        osc = audio.createOscillator(),
        amp = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(from, t);
      osc.frequency.exponentialRampToValueAtTime(to, t + duration);
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.exponentialRampToValueAtTime(0.13, t + 0.008);
      amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(amp).connect(audio.destination);
      osc.start(t);
      osc.stop(t + duration);
    } catch {
      effectsUnavailable = true;
    }
  }
  // Safari asks for audio in byte ranges and gives up on a plain answer, which is all the offline cache can send.
  // So the track is fetched whole and played from memory, the same way in every browser.
  onMount(() => {
    let url = '';
    let gone = false;
    void fetch('/kindlewood/dusk.mp3')
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('no music'))))
      .then((track) => {
        if (gone) return;
        url = URL.createObjectURL(track);
        music.src = url;
      })
      .catch(() => {
        // The game plays on without music.
      });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  });
  onDestroy(() => {
    music?.pause();
    void audio?.close().catch(() => {});
  });
  let resume = false;
  function visibility() {
    if (document.hidden) {
      resume = !music.paused;
      music.pause();
    } else if (resume) wake();
  }
  function toggleAudio() {
    if (s.sound) music.pause();
    else {
      effectsUnavailable = false;
      wake(true);
    }
    update({ ...s, sound: !s.sound });
  }
  function pick(id: number) {
    if (mode !== 'play' || flashing) return;
    nudge = '';
    wake();
    if (selected.includes(id)) {
      selected = selected.filter((c) => c !== id);
      tone(410, 190);
    } else if (selected.length < 5) {
      selected = [...selected, id];
      tone(240 + selected.length * 45, 550 + selected.length * 52);
    } else {
      hint('5 cards max');
      tone(130, 80);
      return;
    }
    ctx.haptic('tap');
  }
  function toggleBlaze() {
    if (flashing || mode !== 'play') return;
    if (s.charge !== 3) {
      modal = 'blaze';
      return;
    }
    armed = !armed;
    wake();
    tone(armed ? 240 : 900, armed ? 1100 : 240, 0.24);
    ctx.haptic('tap');
  }
  function buy(index?: number) {
    const next = index === undefined ? reroll(s) : gild(s, index);
    if (next === s) return;
    wake();
    tone(550, 1350, 0.22);
    ctx.haptic('ok');
    update(next);
    modal = '';
  }
  function submit(discard: boolean) {
    if (flashing || mode !== 'play') return;
    if (discard && !s.discards) return hint('No discards left');
    if (!selected.length) return hint('Tap a card to select it');
    nudge = '';
    wake();
    if (over && !discard) return hint('Gale · Play up to 4 cards');
    const next = play(s, selected, discard, armed);
    triggers = discard ? s.charms.filter((c) => c === 14 && s.charge < 3) : score.active;
    big = !discard && (score.blazing || score.points > goal(s) * 0.65);
    detail = discard
      ? next.charge > s.charge
        ? 'Firebird +' + (next.charge - s.charge)
        : ''
      : [
          score.blazing ? 'Blaze ×' + blazeFactor(s) : score.chargeGain ? 'Blaze +' + score.chargeGain : '',
          score.active.length === 1
            ? charms[score.active[0]!]![0]
            : score.active.length
              ? score.active.length + ' charms'
              : '',
          score.points > s.best && s.best ? 'New best!' : '',
        ]
          .filter(Boolean)
          .join(' · ');
    if (big) {
      tone(100, 45, 0.45);
      tone(670, 1760, 0.3, 0.18);
    }
    const bounds = stage.getBoundingClientRect();
    if (motion()) {
      for (const card of stage.querySelectorAll('.kw-card.chosen')) {
        const r = card.getBoundingClientRect();
        const ghost = card.cloneNode(true) as HTMLElement;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.tabIndex = -1;
        ghost.style.setProperty('--card', card.clientWidth + 'px');
        ghost.style.cssText +=
          ';position:absolute;z-index:20;pointer-events:none;left:' +
          (r.left - bounds.left) +
          'px;top:' +
          (r.top - bounds.top) +
          'px;';
        stage.appendChild(ghost);
        ghost
          .animate(
            [
              { transform: 'none', opacity: 1 },
              {
                transform:
                  'translate(' +
                  (discard ? bounds.width - r.left : bounds.width * 0.5 - r.left - r.width / 2) +
                  'px,' +
                  (discard ? 90 : bounds.height * 0.37 - r.top) +
                  'px) rotate(' +
                  (discard ? 25 : -10) +
                  'deg) scale(.2)',
                opacity: 0,
              },
            ],
            { duration: 380, easing: 'ease-in' },
          )
          .finished.then(() => ghost.remove());
      }
    }
    if (discard) tone(360, 80, 0.16);
    else {
      tone(155, 65, 0.24);
      tone(430, 850, 0.24, 0.09);
      if (phase(next) === 'choose' || phase(next) === 'won') {
        tone(810, 1200, 0.4, 0.21);
        ctx.haptic('win');
      } else ctx.haptic('ok');
    }
    message = discard
      ? 'Drew ' + selected.length + (selected.length === 1 ? ' card' : ' cards')
      : score.name + '   +' + score.points;
    flashing = true;
    update(next);
    void tick().then(async () => {
      if (motion()) {
        for (const [i, icon] of (stage?.querySelectorAll('.trinkets .trigger') ?? []).entries()) {
          icon.animate(
            [
              { transform: 'none' },
              {
                transform: 'translateY(-12%) scale(1.32)',
                filter: 'brightness(1.6) drop-shadow(0 0 7px orange)',
                offset: 0.4,
              },
              { transform: 'none' },
            ],
            { duration: 280, delay: 45 * i },
          );
        }
      }
      const badge = stage?.querySelector('.kw-burst');
      if (badge)
        await badge
          .animate(
            [
              { opacity: 0, transform: 'translateY(12px)' },
              { offset: 0.23, opacity: 1, transform: 'none' },
              { offset: 0.75, opacity: 1 },
              { opacity: 0, transform: 'translateY(-16px)' },
            ],
            { duration: motion() ? (phase(next) === 'play' ? 580 : 1000) : 140 },
          )
          .finished.catch(() => {});
      flashing = false;
    });
  }
  function advance(id: number) {
    wake();
    tone(330, 980, 0.28);
    update(choose(s, id));
  }
  function restart(keepsake?: number) {
    update(start(puzzle, s, keepsake));
    modal = '';
    wake();
  }
  function keys(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || panel || flashing) return;
    if (/^[1-8]$/.test(e.key)) pick(hand[Number(e.key) - 1]!);
    if (e.key === 'Escape') {
      selected = [];
      armed = false;
      nudge = '';
    }
    if (e.key.toLowerCase() === 'b') toggleBlaze();
    if (e.key.toLowerCase() === 'd') submit(true);
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLAnchorElement))
      submit(false);
  }
</script>

<svelte:window onkeydown={keys} />
<svelte:document onvisibilitychange={visibility} />
<audio bind:this={music} loop></audio>

{#snippet sprite(n: number)}
  <i class="kw-sprite" style:background-position={(n % 3) * 50 + '% ' + Math.floor(n / 3) * 50 + '%'}></i>
{/snippet}
{#snippet relic(n: number)}
  <i class="kw-sprite relic" style:background-position={(n % 6) * 20 + '% ' + Math.floor(n / 6) * 50 + '%'}></i>
{/snippet}
<div class="kw" class:wildfire={s.wildfire} class:armed bind:this={stage}>
  <div
    class="land"
    aria-hidden="true"
    style:filter={'hue-rotate(' + [0, -9, 9, 17, -15, 13, -7, 5][s.night - 1] + 'deg)'}
  ></div>
  <div class="blaze" class:brighter={flashing || armed} aria-hidden="true">
    {#each Array(18) as _, i}
      <i
        style={'--x:' +
          (((i * 17) % 39) - 19) +
          'px;--drift:' +
          (((i * 37) % 85) - 42) +
          'px;--delay:-' +
          i * 0.51 +
          's;--time:' +
          (2 + (i % 5) * 0.45) +
          's'}
      ></i>
    {/each}
  </div>
  <div class="frame">
    <header>
      <div class="brand">
        <h1><Icon name="star" />Kindlewood<Icon name="star" /></h1>
        <div class="night"><Icon name="night" /> {s.wildfire ? 'Wildfire' : 'Night'} {s.night} <span>/ 8</span></div>
      </div>
      <div class="hud box">
        <div class="warm">
          <div><Icon name="fire" />Warmth <strong>{s.warmth}</strong><span>/ {goal(s)}</span></div>
          <div class="meter"><i style:width={preview + '%'}></i><b style:width={pct + '%'}></b></div>
        </div>
        <div class="stats">
          <div><Icon name="cards" />Hands <strong>{s.hands}</strong></div>
          <div><Icon name="discard" />Discards <strong>{s.discards}</strong></div>
        </div>
      </div>
      <nav>
        {#if !standalone}<a href="/" class="box square" aria-label="Back to Arcade" title="Arcade">
            <Icon name="home" />
          </a>{/if}
        <button
          class="box square"
          class:audio={!standalone}
          aria-label={s.sound ? 'Mute sound' : 'Enable sound'}
          onclick={toggleAudio}
        >
          <Icon name={s.sound ? 'sound' : 'silent'} />
        </button>
        <button class="box square" aria-label="Options" onclick={() => (modal = 'menu')}><Icon name="gear" /></button>
      </nav>
      {#if s.charms.length}
        <button class="trinkets box" onclick={() => (modal = 'charms')} aria-label="View charms">
          {#each s.charms as c}<span
              class:trigger={flashing && triggers.includes(c)}
              class:active={score.active.includes(c) && selected.length > 0}
            >
              {@render relic(c)}
            </span>{/each}
        </button>
      {/if}
    </header>
    <button
      class="kindle box"
      class:ready={s.charge === 3}
      aria-label={'Blaze ×' + blazeFactor(s) + ', ' + s.charge + ' of 3 charges'}
      aria-pressed={armed}
      onclick={toggleBlaze}
    >
      <span><Icon name="fire" />{armed ? 'On' : 'Blaze'} ×{blazeFactor(s)}</span>
      <span class="pips">
        {#each [1, 2, 3] as pip}<i
            class:lit={pip <= s.charge}
            class:pending={!over && pip > s.charge && pip <= s.charge + score.chargeGain}
          ></i>{/each}
      </span>
    </button>
    {#if flashing}<div class="kw-burst" class:big role="status">
        {message}
        {#if detail}<small>{detail}</small>{/if}
        {#if big}{#each Array(18) as _, i}<i
              style={'--angle:' + i * 20 + 'deg;--distance:' + (2 + (i % 4)) * 0.85 + 'em'}
            ></i>{/each}{/if}
      </div>{/if}
    <div class="prompt" aria-live="polite">
      {#if over}<div class="tip">Gale · Discard 5 or play up to 4</div>
      {:else if selected.length}
        <button
          class="formula box"
          class:frozen={score.frozen}
          aria-label={'How ' + score.name + ' scores ' + score.points + ' warmth'}
          onclick={() => (modal = 'math')}
        >
          <b>{score.name}</b><span>{score.base} × {score.mult}{score.frozen ? ' ÷2' : ''}</span><strong>
            <Icon name="fire" />+{score.points}
          </strong>
        </button>
        {#if nudge}
          {#key nudge}<span class="limit" use:showHint>{nudge}</span>{/key}
        {/if}
      {:else if nudge}
        <div class="tip" use:showHint>{nudge}</div>
      {:else}
        <div class="tip"><Icon name="star" />{advice}<Icon name="star" /></div>
      {/if}
    </div>
    <div class="rack">
      {#each hand as id, i (id)}
        {@const n = rank(id)}
        {@const suitName = suits[suit(id)]!}
        <button
          class="kw-card"
          class:gilded={s.gilded[n - 1]}
          class:chosen={selected.includes(id)}
          style={'--i:' + i + ';--angle:' + (i - 3.5) * 2.6 + 'deg;--arc:' + Math.pow((i - 3.5) / 3.5, 2)}
          aria-label={n +
            ' ' +
            finds[n - 1] +
            ', ' +
            suitName +
            (s.gilded[n - 1] ? ', gilded +' + 9 * s.gilded[n - 1]! : '')}
          aria-pressed={selected.includes(id)}
          onclick={() => pick(id)}
        >
          <span class="paper">
            <span class="rank">{n}</span>
            <span class="suit"><Icon name={suitName} /></span>
            {@render sprite(sprites[n - 1]!)}
            {#if s.gilded[n - 1]}<span class="stamp">+{s.gilded[n - 1]! * 9}</span>{/if}
            <span class="caption">{finds[n - 1]}</span>
          </span>
        </button>
      {/each}
    </div>
    <footer>
      <button class="guide utility" aria-label="Hand guide" onclick={() => (modal = 'guide')}>
        <Icon name="book" />Hand guide
      </button>
      <button
        class="action discard"
        aria-disabled={!selected.length || !s.discards || flashing}
        onclick={() => submit(true)}
      >
        <Icon name="discard" />{s.discards ? 'Discard' : 'None left'}
      </button>
      <button class="action play" aria-disabled={!selected.length || flashing || over} onclick={() => submit(false)}>
        <Icon name="fire" />{armed ? 'Play ×' + blazeFactor(s) : 'Play hand'}
      </button>
      <button
        class="deck utility"
        aria-label={'View deck, ' + s.pile.length + ' cards remaining'}
        onclick={() => (modal = 'deck')}
      >
        <i class="back"><Icon name="star" /></i>{s.pile.length} / 36
      </button>
    </footer>
  </div>

  <dialog
    bind:this={dialog}
    oncancel={(e) => {
      e.preventDefault();
      close();
    }}
    aria-labelledby="kw-heading"
  >
    {#if panel}
      {#if modal}<button class="close" aria-label="Close" onclick={close}>×</button>{/if}
      {#if panel === 'blaze' || panel === 'guide'}
        <h2 id="kw-heading">{panel === 'guide' ? 'Hand guide' : 'Blaze ×' + blazeFactor(s)}</h2>
        {#if trial(s.night)}<p><b>{trial(s.night)}</b></p>{/if}
        {#if panel === 'blaze' && opener}<p>
            Play both <b>9s</b>. Tap Blaze, then play <b>3, 4, 5, 6, 7</b> for 300 warmth.
          </p>{/if}
        <p>
          Match a pattern in 2–4 cards to earn <b>+6</b> and one Blaze charge per empty slot. A pair alone fills all three.
        </p>
        <p>
          Tap a full Blaze to multiply your next play by <b>{blazeFactor(s)}</b>. That hand earns no charge. Unused
          charge carries over to the next night.
        </p>
      {/if}
      {#if panel === 'blaze'}
        <button class="choice" onclick={close}>Back to camp <Icon name="fire" /></button>
      {:else if panel === 'math'}
        <h2 id="kw-heading">{score.name}</h2>
        <div class="breakdown">
          <div>Card numbers <b>{score.numbers}</b></div>
          {#if score.spare}<div>
              {score.spare} empty {score.spare === 1 ? 'slot' : 'slots'} <b>+{6 * score.spare}</b>
            </div>{/if}
          {#if score.gold}<div>Gilding <b>+{score.gold}</b></div>{/if}
          <div>{score.name} <b>×{patterns[score.pattern]![2]}</b></div>
          {#each score.bonuses as bonus}
            <div>
              {@render relic(bonus.id)}{charms[bonus.id]![0]}
              <b>{bonus.base ? '+' + bonus.base : bonus.mult ? '+' + bonus.mult + ' mult' : '×' + bonus.factor}</b>
            </div>
          {/each}
          {#if score.blazing}<div>Blaze <b>×{blazeFactor(s)}</b></div>{/if}
          {#if score.frozen}<div>Frost <b>÷2</b></div>{/if}
          <div>Warmth <b>+{score.points}</b></div>
        </div>
        {#if score.chargeGain}<p>Blaze gains <b>{score.chargeGain}</b> of 3 charges.</p>{/if}
        <button class="choice" onclick={close}>Back to hand <Icon name="cards" /></button>
      {:else if panel === 'guide'}
        <p>
          Reach <b>{goal(s)} warmth</b> before your hands run out. Tap 1–{cardLimit(s)} cards, then Play hand. Discard replaces
          cards without spending a hand.
        </p>
        <p>
          Add every selected number, then multiply by the best matching pattern. Order doesn’t matter. A suit is the
          small symbol at the top right. Tap the score preview to see how each bonus adds up.
        </p>
        <div class="rules">
          {#each patterns as row, i}<div>
              <strong class:found={s.patternsFound.includes(i)}>{row[0]}</strong><span>{row[1]}</span><b>×{row[2]}</b>
            </div>{/each}
        </div>
        <p>
          Each clear earns 2 sparks plus 1 per unused hand. Gild a number or reroll before picking a free charm. Sparks,
          upgrades and charm bonuses stack until the run ends. Survive eight nights to win.
        </p>
      {:else if panel === 'menu'}
        <h2 id="kw-heading">Camp options</h2>
        <p>
          Run {s.run} · {s.wins} wins · Best hand {s.best}{#if s.wildfire}<br />Wildfire wins {s.wildWins}{/if}
        </p>
        <button class="choice" onclick={toggleAudio}>Sound <b>{s.sound ? 'On' : 'Off'}</b></button>
        <button
          class="choice"
          onclick={() => {
            update({ ...s, sorted: !s.sorted });
            close();
          }}
        >
          Card order <b>{s.sorted ? 'By number' : 'As dealt'}</b>
        </button>
        <button class="choice" onclick={() => (modal = 'guide')}>How to play <Icon name="book" /></button>
        <button class="choice" onclick={() => (modal = 'journal')}>
          Camp journal <b>{s.journal.length} / {charms.length}</b>
        </button>
        {#if s.charms.length}<button class="choice" onclick={() => (modal = 'charms')}>
            My charms <b>{s.charms.length}</b>
          </button>{/if}
        <button class="choice" onclick={() => (modal = 'reset')}>Start a new run</button>
        {#if !standalone}<a class="choice" href="/">Back to Arcade <Icon name="home" /></a>{/if}
      {:else if panel === 'journal'}
        <h2 id="kw-heading">Camp journal</h2>
        <p>Collect a charm to unlock Wildfire runs. Bring one back and take on higher goals.</p>
        <p>Charms collected <b>{s.journal.length} / {charms.length}</b></p>
        <p>Hands discovered <b>{s.patternsFound.length} / {patterns.length}</b></p>
        <button class="choice" onclick={() => (modal = 'guide')}>
          See discovered hands in green <Icon name="book" />
        </button>
        {#each charms as item, i}
          <div class="pile">
            {#if s.journal.includes(i)}{@render relic(i)}<strong>{item[0]}</strong><span></span>
            {:else}<b>?</b><span>Undiscovered</span>{/if}
          </div>
        {/each}
      {:else if panel === 'wildfire'}
        <h2 id="kw-heading">Wildfire</h2>
        <p>
          Choose a charm from your journal to begin a new run. Goals start <b>60% higher</b> and climb to <b>×2.3</b> on night
          eight.
        </p>
        <p>Wildfire wins <b>{s.wildWins}</b></p>
        {#each s.journal as c}
          <button class="choice charm" onclick={() => restart(c)}>
            {@render relic(c)}<span><b>{charms[c]![0]}</b>{charms[c]![1]}</span>
          </button>
        {/each}
      {:else if panel === 'reset'}
        <h2 id="kw-heading">Leave camp?</h2>
        <p>
          Starting over ends this run and clears its charms, sparks and gilding. Your best hand and wins stay saved.
        </p>
        <button class="choice" onclick={() => restart()}>Start a new run</button>
        {#if s.journal.length}<button class="choice wild" onclick={() => (modal = 'wildfire')}>
            Wildfire run <Icon name="fire" />
          </button>{/if}
        <button class="choice" onclick={() => (modal = '')}>Keep playing</button>
      {:else if panel === 'deck'}
        <h2 id="kw-heading">Draw pile</h2>
        <p>
          {s.pile.length} of 36 cards left. Faded symbols are out of the pile. Used cards shuffle back in when needed.
        </p>
        {#each finds as f, i}
          <div class="pile">
            {@render sprite(sprites[i]!)}{i + 1} · {f}<span>{s.gilded[i] ? '+' + 9 * s.gilded[i]! : ''}</span>
            {#each suits as name, j}<i class:gone={!s.pile.includes(i + j * 9)}><Icon {name} /></i>{/each}
          </div>
        {/each}
      {:else if panel === 'forge'}
        <h2 id="kw-heading">Gild a find</h2>
        <p>
          Spend <b>{gildCost} sparks</b> to add <b>+9</b> to all four cards of one number for this run. Stack up to three
          times.
        </p>
        <div class="forge">
          {#each finds as f, i}
            <button disabled={s.gilded[i] === 3 || s.sparks < gildCost} class="choice" onclick={() => buy(i)}>
              {@render sprite(sprites[i]!)}{i + 1} · {f}
              <b>{s.gilded[i] === 3 ? 'Max +27' : '+' + 9 * s.gilded[i]! + ' → +' + 9 * (1 + s.gilded[i]!)}</b>
            </button>
          {/each}
        </div>
        <button class="choice" onclick={close}>Back to charms <b>{s.sparks} sparks</b></button>
      {:else if panel === 'choose' || panel === 'charms'}
        {@const reward = panel === 'choose'}
        <h2 id="kw-heading">{reward ? 'Night ' + s.night + ' cleared!' : 'Your charms'}</h2>
        {#if reward}
          <div class="earn"><Icon name="star" /> {s.sparks} sparks <span>+{rewardSparks(s)} earned</span></div>
          <div class="shop">
            <button class="choice" disabled={s.sparks < gildCost} onclick={() => (modal = 'forge')}>
              Gild a find <b><Icon name="star" />{gildCost}</b>
            </button>
            <button class="choice" disabled={s.sparks < rerollCost} onclick={() => buy()}>
              Reroll <b><Icon name="star" />{rerollCost}</b>
            </button>
          </div>
          <p class="next">
            Night {s.night + 1} · <b>{goal(s, s.night + 1)} warmth</b>{#if trial(s.night + 1)}<br />{trial(
                s.night + 1,
              )}{/if}
          </p>
          <h3>Pick a free charm to continue</h3>
        {:else}
          <p>{s.sparks} sparks saved · Bonuses stack this run</p>
        {/if}
        {#each reward ? offers(s) : s.charms as c}
          <button class="choice charm" disabled={!reward} onclick={() => advance(c)}>
            {@render relic(c)}
            <span>
              <b>
                {charms[c]![0]}{reward && s.charms.includes(c)
                  ? ' ×' + (1 + s.charms.filter((id) => id === c).length)
                  : reward && !s.journal.includes(c)
                    ? ' · New'
                    : ''}
              </b>{charms[c]![1]}{#if c === 12 && selected.length}
                Now +{Math.min(6, s.history[score.pattern]!)}.{/if}
            </span>
          </button>
        {/each}
      {:else}
        <div class="trophy">{@render sprite(panel === 'won' ? 8 : 4)}</div>
        <h2 id="kw-heading">{panel === 'won' ? 'Eight nights aglow!' : 'The fire faded'}</h2>
        <p>
          {panel === 'won'
            ? 'The sun rises over Kindlewood.'
            : 'Night ' + s.night + ' ended ' + (goal(s) - s.warmth) + ' warmth short.'}
        </p>
        <p>Run warmth <b>{s.total}</b> · Top hand <b>{s.peak}</b></p>
        <button class="action play" onclick={() => restart()}>New run</button>
        {#if s.journal.length}
          <button class="choice wild" onclick={() => (modal = 'wildfire')}>Wildfire run <Icon name="fire" /></button>
          <p>Bring one charm back for harder nights.</p>
        {/if}
        {#if !standalone}<a class="choice" href="/">Back to Arcade <Icon name="home" /></a>{/if}
      {/if}
    {/if}
  </dialog>
</div>
