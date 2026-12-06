<script lang="ts" module>
  // kept while the panel is closed or moved
  const saved = $state<{ bases: [number, number, number][]; pick: number; warmth: number }>({ bases: [], pick: 0, warmth: 100 });
</script>

<script lang="ts">
  // Colour Shading (like PyxelEdit): suggestions around a base colour. "Get" takes the left and
  // right colours as two bases; click a base to work from it. In the rows: click = left colour,
  // right-click = right colour, middle-click = make it the base.
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';
  import { shadingRows, type RGB } from '../../model/colorShading';
  import Slider from '../../ui/Slider.svelte';

  const rgbOf = (c: readonly number[]): RGB => [c[0], c[1], c[2]];
  if (!saved.bases.length) saved.bases = [rgbOf(ed.leftColor), rgbOf(ed.rightColor)];

  const base = $derived(saved.bases[Math.min(saved.pick, saved.bases.length - 1)]);
  const rows = $derived(shadingRows(base, saved.warmth / 100));
  const css = (c: RGB) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
  const hex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

  function get() {
    saved.bases = [rgbOf(ed.leftColor), rgbOf(ed.rightColor)];
    saved.pick = 0;
  }
  function use(e: MouseEvent, c: RGB) {
    e.preventDefault();
    if (e.button === 1) {
      // middle click: work from this colour
      saved.bases = [c, ...saved.bases.filter((_, i) => i !== saved.pick)].slice(0, 2);
      saved.pick = 0;
      return;
    }
    ed.setColor(e.button === 2 ? 'right' : 'left', [c[0], c[1], c[2], 255]);
    ed.rememberColor([c[0], c[1], c[2], 255]);
  }
  const ROWS = ['shade', 'light', 'sat', 'hue'] as const;
</script>

<div class="cs">
  <div class="row">
    <span class="lbl">{t('colorShading.base')}</span>
    <div class="bases">
      {#each saved.bases as b, i (i)}
        <button class="sw big" class:on={i === saved.pick} style:background={css(b)} title={hex(b)} aria-label={t('colorShading.baseN', { n: i + 1 })} onclick={() => (saved.pick = i)}></button>
      {/each}
    </div>
  </div>
  <button class="get" title={t('colorShading.getTip')} onclick={get}>{t('colorShading.get')}</button>
  {#each ROWS as r (r)}
    <div class="row">
      <span class="lbl">{t(`colorShading.${r}`)}</span>
      <div class="strip">
        {#each rows[r] as c, i (i)}
          <button
            class="sw"
            style:background={css(c)}
            title={`${hex(c)}  ${t('colorShading.clickTip')}`}
            aria-label={hex(c)}
            onmousedown={(e) => e.button === 1 && e.preventDefault()}
            onmouseup={(e) => use(e, c)}
            oncontextmenu={(e) => e.preventDefault()}></button>
        {/each}
      </div>
    </div>
  {/each}
  <div class="row warm">
    <span class="lbl">{t('colorShading.warmth')}</span>
    <Slider min={0} max={200} step={5} reset={100} value={saved.warmth} label={t('colorShading.warmth')} onchange={(v) => (saved.warmth = v)} />
    <span class="val">{saved.warmth}%</span>
  </div>
</div>

<style>
  /* Each colour line has a dark inner outline and a light outer one, both taken from the theme. */
  .cs {
    --cs-in: color-mix(in srgb, var(--ui-bg) 60%, #000);
    --cs-out: color-mix(in srgb, var(--ui-text) 30%, var(--ui-panel));
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 9px 10px;
    overflow: auto;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .lbl {
    flex: 0 0 48px;
    color: var(--ui-text-dim);
  }
  .bases,
  .strip,
  .get {
    border: 1px solid var(--cs-in);
    box-shadow: 0 0 0 1px var(--cs-out);
  }
  .bases,
  .strip {
    flex: 1;
    display: flex;
    height: 20px;
    margin: 1px;
  }
  .sw {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    cursor: pointer;
  }
  .sw:hover {
    box-shadow: inset 0 0 0 1px var(--cs-in), inset 0 0 0 2px var(--cs-out);
  }
  .sw.big.on {
    box-shadow: inset 0 0 0 1px var(--cs-in), inset 0 0 0 2px var(--ui-text);
  }
  .get {
    height: 22px;
    margin: 1px 1px 1px 57px;
    border-radius: 0;
    background: var(--ui-panel-head);
    color: var(--ui-text);
    cursor: pointer;
  }
  .get:hover {
    background: var(--ui-input-bg);
  }
  .warm .val {
    flex: 0 0 38px;
    text-align: right;
    color: var(--ui-text-dim);
  }
</style>
