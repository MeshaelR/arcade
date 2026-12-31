<script lang="ts">
  import { designs, stats, trackError, colors, money, type Node, type Lot } from '../../../../games/cove';
  import { untrack } from 'svelte';
  let { initial, finish }: { initial: Lot; finish: (l: Lot) => void } = $props();
  let points = $state<Node[]>(untrack(() => initial.track.map((n) => [...n] as Node)));
  let title = $state(untrack(() => initial.name));
  let color = $state(untrack(() => initial.color));
  let roll = $state(untrack(() => !!initial.roll));
  let active = $state(0);
  const metrics = $derived(stats(points, roll));
  const error = $derived(trackError(points));
  const selected = $derived(points[active]!);
  const price = $derived(
    initial.id ? Math.max(0, metrics.cost - stats(initial.track, initial.roll).cost) : metrics.cost,
  );
  function preset(key: string) {
    title = key;
    roll = key === 'Wildfire';
    points = designs[key]?.map((n) => [...n] as Node) ?? [[3, 4, 3]];
    active = 0;
  }
  function point(x: number, z: number) {
    const i = points.findIndex((n) => n[0] === x && n[1] === z);
    if (i !== -1) active = i;
    else {
      points.push([x, z, 8]);
      active = points.length - 1;
    }
  }
  function save() {
    if (!error) finish({ ...initial, track: $state.snapshot(points), name: title.trim() || 'Coaster', color, roll });
  }
</script>

<div class="presets">
  {#each [...Object.keys(designs), 'Custom'] as key}
    <button class:chosen={title === key} onclick={() => preset(key)}>{key}</button>
  {/each}
</div>
<div class="blueprint">
  <svg viewBox="0 0 280 200" aria-hidden="true">
    <polyline
      points={points
        .concat([points[0]!])
        .map(([x, z]) => [20 + 40 * x, 20 + 40 * z].join(','))
        .join(' ')}
      fill="none"
      stroke={colors[color]}
      stroke-width="6"
      stroke-linejoin="round"
    />
  </svg>
  {#each Array(35) as _, i}
    {@const x = i % 7}
    {@const z = Math.floor(i / 7)}
    {@const n = points.findIndex((a) => a[0] === x && a[1] === z)}
    <button
      class:node={n >= 0}
      class:current={n === active}
      aria-label={n < 0 ? 'Add point ' + x + ', ' + z : 'Point ' + (n + 1)}
      onclick={() => point(x, z)}
    >
      <span>{n === 0 ? 'S' : n < 0 ? '·' : n + 1}</span>
    </button>
  {/each}
</div>
<div class="line">
  <strong>{active === 0 ? 'Station' : 'Point ' + (active + 1)} · {selected[2]} m</strong>
  <button
    disabled={!active}
    onclick={() => {
      points.splice(active, 1);
      active = Math.max(0, active - 1);
    }}
  >
    Delete point
  </button>
</div>
<input
  aria-label="Height in metres"
  type="range"
  min="3"
  max="30"
  step="1"
  disabled={!active}
  value={selected[2]}
  oninput={(e) => (points[active]![2] = e.currentTarget.valueAsNumber)}
/>
<p>{error || 'Tap a point to set height or a dot to extend. The track returns to S.'}</p>
<label><input type="checkbox" bind:checked={roll} /> 360° barrel roll · $240</label>
<div class="line">
  <input aria-label="Coaster name" maxlength="20" bind:value={title} />
  {#each colors as c, i}
    <button
      aria-label={['Red', 'Blue', 'Purple', 'Orange', 'Green'][i]}
      class="paint"
      class:chosen={color === i}
      style:background={c}
      onclick={() => (color = i)}
    ></button>
  {/each}
</div>
<div class="metrics">
  <span><b>{metrics.length} m</b>Length</span>
  <span><b>{metrics.drop} m</b>Drop</span>
  <span><b>{metrics.thrill}/10</b>Intensity</span>
</div>
<button class="primary" disabled={!!error} onclick={save}>
  {initial.id ? 'Apply design' : 'Place coaster'}
  {price > 0 ? ' · ' + money(price) : ''}
</button>

<style>
  label {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
  }
  label input {
    accent-color: #007970;
    width: 21px;
    height: 21px;
  }
  .presets {
    display: flex;
    gap: 4px;
  }
  .presets button {
    padding: 0 3px;
    flex: 1;
    font-size: clamp(11px, 3.3vw, 14px);
  }
  .blueprint {
    margin: 10px auto;
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    position: relative;
    background: #17476a;
    border-radius: 14px;
    max-width: 350px;
    aspect-ratio: 7/5;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .blueprint button {
    position: relative;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    box-shadow: none;
    background: none;
    min-height: 0;
    color: #85b0c4;
    font-size: 28px;
  }
  .node span {
    display: grid;
    place-items: center;
    background: white;
    border-radius: 50%;
    color: #16314b;
    width: 25px;
    height: 25px;
    font-size: 13px;
  }
  .current span {
    background: #ffcb49;
    outline: 3px solid #ffffff;
  }
  input[type='range'] {
    width: 100%;
    accent-color: #147772;
    height: 32px;
  }
  .line input {
    flex: 1;
    min-width: 0;
    height: 40px;
    border-radius: 9px;
    padding: 6px;
    background: white;
    border: 2px solid #ced9d7;
  }
  .line button.paint {
    border: 2px solid white;
    width: clamp(23px, 7vw, 34px);
    min-height: 30px;
    padding: 0;
    box-shadow: none;
  }
  .line button.paint.chosen {
    outline: 2px solid #173d58;
  }
</style>
