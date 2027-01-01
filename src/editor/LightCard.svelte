<script lang="ts">
  // Settings of the active lighting layer, in a card over the canvas (not a window: the picture
  // and the handles stay usable). Every change shows at once; a pause makes one undo step.
  //   setup     ready-made rigs (one light, 3-point, backlit, sunset, moonlight, lamp)
  //   lights    up to four lights (key, fill, rim); the chosen one is edited below
  //   area      where the light falls: centre, radius, soft edge, fit to the picture
  //   colour    how colours change: shadow colour and depth, saturation, light colour, temperature
  //   shape     steps, round or faceted (with presets), strength, faces, bevel, outlines
  //   mask      how much direct light each pixel takes, guessed from the picture
  //   hand      correct directions and the light mask on the selection; show the maps
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import { findNode, type LightLayer, type LayerNode } from '../model/doc';
  import { flattenNodes } from '../model/blend';
  import { LIGHT_DEFAULTS, LIGHT_PRESETS, LIGHT_RIGS, MAX_LIGHTS, ROLE_DEFAULTS, SHAPE_PRESETS, copyLight, lightRamp, type Light, type LightParams, type LightRole, type LightView } from '../model/light';
  import NormalSphere from './NormalSphere.svelte';
  import { toHex, parseHex } from '../model/color';
  import Icon from '../ui/Icon.svelte';
  import Slider from '../ui/Slider.svelte';
  import NumberField from '../ui/NumberField.svelte';
  import Seg from '../ui/Seg.svelte';
  import Check from '../ui/Check.svelte';
  import ColorField from '../ui/ColorField.svelte';
  import Select from '../ui/Select.svelte';

  const node = $derived((ed.rev, ed.activeNode?.kind === 'light' ? (ed.activeNode as LightLayer) : null));
  const L = $derived((ed.rev, node ? node.light : null));
  const sel = $derived(L ? Math.max(0, Math.min(L.lights.length - 1, ed.lightSel)) : 0);
  const cur = $derived(L ? L.lights[sel] : null);

  const set = (p: Partial<LightParams>) => node && ed.setLight(node.id, p);
  const setOne = (patch: Partial<Light>) => L && set({ lights: L.lights.map((l, j) => (j === sel ? { ...l, ...patch } : l)) });
  const hex = (c: number) => toHex([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255]).slice(0, 7);
  const num = (h: string) => {
    const c = parseHex(h);
    return c ? (c[0] << 16) | (c[1] << 8) | c[2] : null;
  };

  let open = $state({ area: false, colour: true, shape: false, mask: false, hand: false });

  // hand corrections: the direction to put on the selection, and the light mask value
  let pick = $state<[number, number, number]>([-0.45, 0.45, Math.sqrt(1 - 0.405)]);
  let maskMode = $state<'fixed' | 'relative'>('fixed');
  let maskValue = $state(50);
  const pickText = $derived.by(() => {
    const ang = Math.round(((Math.atan2(pick[1], pick[0]) * 180) / Math.PI + 360) % 360);
    const tilt = Math.round((Math.acos(Math.max(-1, Math.min(1, pick[2]))) * 180) / Math.PI);
    return t('light.hand.dirText', { angle: ang, tilt });
  });
  const counts = $derived((ed.rev, ed.histRev, node ? ed.lightHandCount(node) : { normal: 0, mask: 0 }));
  const viewOpts = $derived([
    { value: 'final' as LightView, label: t('light.view.final') },
    { value: 'normal' as LightView, label: t('light.view.normal') },
    { value: 'mask' as LightView, label: t('light.view.mask') }
  ]);
  function applyPreset(id: string) {
    const q = SHAPE_PRESETS.find((x) => x.id === id);
    if (q) set({ ...q.set, preset: id });
  }

  function addLight(role: LightRole) {
    if (!L || L.lights.length >= MAX_LIGHTS) return;
    const base = { ...ROLE_DEFAULTS[role] };
    // a new light starts across from the key light
    const key = L.lights.find((l) => l.role === 'key');
    if (key && role !== 'key') base.angle = (key.angle + (role === 'fill' ? 160 : 200)) % 360;
    if (L.fr > 0) Object.assign(base, { x: Math.round(L.fx + L.fr * 0.6), y: Math.round(L.fy - L.fr * 0.6), radius: Math.round(L.fr * 1.6) });
    set({ lights: [...L.lights.map((l) => ({ ...l })), base] });
    ed.lightSel = L.lights.length;
  }
  function removeLight() {
    if (!L || L.lights.length <= 1) return;
    set({ lights: L.lights.filter((_, j) => j !== sel) });
    ed.lightSel = Math.max(0, sel - 1);
  }
  function applyRig(id: string) {
    const rig = LIGHT_RIGS.find((r) => r.id === id);
    if (!rig || !L) return;
    const made = rig.make(ed.doc.width, ed.doc.height);
    // a rig's lamps are placed around this layer's area
    if (L.fr > 0 && made.lights)
      made.lights = made.lights.map((l) => (l.kind === 'point' ? { ...l, x: Math.round(L.fx - L.fr * 0.6), y: Math.round(L.fy - L.fr * 0.6), radius: Math.round(L.fr * 1.6) } : l));
    set({ ...copyLight({ ...LIGHT_DEFAULTS, fx: L.fx, fy: L.fy, fr: L.fr, feather: L.feather, steps: L.steps, bulge: L.bulge, keepOutline: L.keepOutline }), ...made });
    ed.lightSel = 0;
  }
  const isPreset = (id: string) => {
    const p = LIGHT_PRESETS.find((q) => q.id === id)!;
    return !!cur && cur.kind === 'dir' && Math.round(cur.angle) === p.angle && Math.round(cur.height) === p.height;
  };

  // colours of what the light falls on (most used first), for the ramps
  const samples = $derived.by(() => {
    void ed.histRev;
    if (!node) return [] as [number, number, number][];
    const f = findNode(ed.doc, node.id);
    if (!f) return [];
    const noLights = (n: LayerNode[]): LayerNode[] => n.filter((c) => c.kind !== 'light').map((c) => (c.kind === 'group' ? { ...c, children: noLights(c.children) } : c));
    const buf = flattenNodes(ed.doc, noLights(f.parent.children.slice(0, f.index)));
    const count = new Map<number, number>();
    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i + 3] < 128) continue;
      if (0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2] < 34) continue;
      const k = (buf[i] << 16) | (buf[i + 1] << 8) | buf[i + 2];
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    return [...count.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255] as [number, number, number]);
  });
  const ramps = $derived(L ? samples.map((c) => lightRamp(L, c)) : []);
  const css = (c: [number, number, number]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

  const roleOpts = $derived([
    { value: 'key' as LightRole, label: t('light.role.key') },
    { value: 'fill' as LightRole, label: t('light.role.fill') },
    { value: 'rim' as LightRole, label: t('light.role.rim') }
  ]);
  const presetIcon: Record<string, string> = { topLeft: '↘', top: '↓', topRight: '↙', front: '◎', back: '○', bottom: '↑' };
  const stepOpts = [
    { value: '0', label: t('light.smooth') },
    { value: '2', label: '2' },
    { value: '3', label: '3' },
    { value: '4', label: '4' },
    { value: '5', label: '5' }
  ];
</script>

{#snippet row(label: string, value: number, min: number, max: number, reset: number, unit: string, onchange: (v: number) => void, tip = '')}
  <div class="r" title={tip}>
    <span class="l">{label}</span>
    <Slider {label} {min} {max} value={Math.round(value)} {reset} {onchange} />
    <NumberField {min} {max} width={58} {unit} value={Math.round(value)} {onchange} />
  </div>
{/snippet}

{#snippet head(key: 'area' | 'colour' | 'shape' | 'mask' | 'hand', label: string)}
  <button class="sec" aria-expanded={open[key]} onclick={() => (open = { ...open, [key]: !open[key] })}>
    <span class="arrow" class:on={open[key]}>›</span>{label}
  </button>
{/snippet}

{#if node && L}
  <div class="lc" class:closed={!ed.lightCardOpen} role="group" aria-label={t('light.title')} onpointerdown={(e) => e.stopPropagation()} onwheel={(e) => e.stopPropagation()}>
    <div class="hd">
      <Icon id="layer-light" size={16} />
      <b title={node.name}>{node.name}</b>
      <span class="sp"></span>
      <button class="ib" title={t(node.visible ? 'light.off' : 'light.on')} aria-label={t(node.visible ? 'light.off' : 'light.on')} onclick={() => ed.toggleVisible(node.id)}>
        <Icon id={node.visible ? 'layer-visible' : 'layer-hidden'} size={16} />
      </button>
      <button class="ib" title={t(ed.lightCardOpen ? 'light.fold' : 'light.unfold')} aria-label={t(ed.lightCardOpen ? 'light.fold' : 'light.unfold')} onclick={() => (ed.lightCardOpen = !ed.lightCardOpen)}>
        <Icon id={ed.lightCardOpen ? 'panel-collapse' : 'panel-expand'} size={16} />
      </button>
    </div>
    {#if ed.lightCardOpen}
      <div class="bd">
        <div class="r">
          <span class="l">{t('light.rig')}</span>
          <Select label={t('light.rig')} options={[{ value: '', label: t('light.rigPick') }, ...LIGHT_RIGS.map((r) => ({ value: r.id, label: t(`light.rigs.${r.id}`) }))]} value="" onchange={(v) => v && applyRig(v)} />
        </div>

        <div class="chips" role="tablist" aria-label={t('light.lights')}>
          {#each L.lights as l, i (i)}
            <button role="tab" class="chip" class:on={i === sel} class:off={!l.on} aria-selected={i === sel} onclick={() => (ed.lightSel = i)} title={t(`light.role.${l.role}`)}>
              <span class="dot" style:background={hex(l.color)}></span>{t(`light.role.${l.role}`)}
            </button>
          {/each}
          {#if L.lights.length < MAX_LIGHTS}
            <button class="add" title={t('light.addFill')} onclick={() => addLight('fill')}>+ {t('light.roleShort.fill')}</button>
            <button class="add" title={t('light.addRim')} onclick={() => addLight('rim')}>+ {t('light.roleShort.rim')}</button>
          {/if}
        </div>

        {#if cur}
          <div class="light">
            <div class="r">
              <Check label={t('light.lightOn')} checked={cur.on} onchange={(v) => setOne({ on: v })} />
              <span class="sp"></span>
              {#if L.lights.length > 1}<button class="link" onclick={removeLight}>{t('light.remove')}</button>{/if}
            </div>
            <Seg label={t('light.roleLabel')} options={roleOpts} value={cur.role} onchange={(v) => setOne({ role: v, spread: v === 'rim' ? 1 : ROLE_DEFAULTS[v].spread })} />
            <Seg
              label={t('light.kind')}
              options={[
                { value: 'dir', label: t('light.sun') },
                { value: 'point', label: t('light.lamp') }
              ]}
              value={cur.kind}
              onchange={(v) => setOne({ kind: v })} />
            {#if cur.kind === 'dir'}
              <div class="presets" role="group" aria-label={t('light.presets')}>
                {#each LIGHT_PRESETS as p (p.id)}
                  <button class:on={isPreset(p.id)} title={t(`light.preset.${p.id}`)} aria-label={t(`light.preset.${p.id}`)} onclick={() => setOne({ angle: p.angle, height: p.height })}>{presetIcon[p.id]}</button>
                {/each}
              </div>
              {@render row(t('light.angle'), cur.angle, 0, 359, 135, '°', (v) => setOne({ angle: v }))}
              {@render row(t('light.height'), cur.height, 10, 90, 40, '°', (v) => setOne({ height: v }))}
            {:else}
              <div class="r">
                <span class="l">{t('light.position')}</span>
                <NumberField label="X" min={-9999} max={99999} width={70} unit="X" value={Math.round(cur.x)} onchange={(v) => setOne({ x: v })} />
                <NumberField label="Y" min={-9999} max={99999} width={70} unit="Y" value={Math.round(cur.y)} onchange={(v) => setOne({ y: v })} />
              </div>
              {@render row(t('light.reach'), cur.radius, 4, Math.max(64, Math.max(ed.doc.width, ed.doc.height) * 2), 48, t('units.px'), (v) => setOne({ radius: v }))}
            {/if}
            {@render row(t('light.power'), cur.power, 0, 200, ROLE_DEFAULTS[cur.role].power, '%', (v) => setOne({ power: v }))}
            {#if cur.role === 'rim'}
              {@render row(t('light.rimWidth'), cur.spread, 1, 4, 1, t('units.px'), (v) => setOne({ spread: v }))}
            {:else}
              {@render row(t('light.wrap'), cur.spread, 0, 100, ROLE_DEFAULTS[cur.role].spread, '%', (v) => setOne({ spread: v }), t('light.wrapTip'))}
            {/if}
            <div class="r"><span class="l">{t('light.color')}</span><ColorField value={hex(cur.color)} label={t('light.color')} onchange={(h) => { const c = num(h); if (c !== null) setOne({ color: c }); }} /></div>
          </div>
        {/if}

        {@render head('area', t('light.area'))}
        {#if open.area}
          <div class="r">
            <span class="l">{t('light.centre')}</span>
            <NumberField label="X" min={-9999} max={99999} width={70} unit="X" value={Math.round(L.fr ? L.fx : ed.doc.width / 2)} onchange={(v) => set({ fx: v, fy: L.fr ? L.fy : Math.round(ed.doc.height / 2), fr: L.fr || Math.round(Math.max(ed.doc.width, ed.doc.height) / 2) })} />
            <NumberField label="Y" min={-9999} max={99999} width={70} unit="Y" value={Math.round(L.fr ? L.fy : ed.doc.height / 2)} onchange={(v) => set({ fy: v, fx: L.fr ? L.fx : Math.round(ed.doc.width / 2), fr: L.fr || Math.round(Math.max(ed.doc.width, ed.doc.height) / 2) })} />
          </div>
          {@render row(t('light.size'), L.fr || Math.max(ed.doc.width, ed.doc.height) / 2, 2, Math.max(ed.doc.width, ed.doc.height), Math.max(ed.doc.width, ed.doc.height) / 2, t('units.px'), (v) => set({ fr: v, fx: L.fr ? L.fx : Math.round(ed.doc.width / 2), fy: L.fr ? L.fy : Math.round(ed.doc.height / 2) }))}
          {@render row(t('light.feather'), L.feather, 0, 100, LIGHT_DEFAULTS.feather, '%', (v) => set({ feather: v }))}
          <div class="r">
            <button class="btn" onclick={() => ed.fitLight(node.id)}>{t('light.fit')}</button>
            <button class="btn" onclick={() => set({ fr: 0 })}>{t('light.whole')}</button>
          </div>
        {/if}

        {@render head('colour', t('light.colourShading'))}
        {#if open.colour}
          {#if ramps.length}
            <div class="ramps" title={t('light.rampTip')}>
              {#each ramps as ramp, i (i)}
                <div class="ramp">{#each ramp as c, j (j)}<span style:background={css(c)}></span>{/each}</div>
              {/each}
            </div>
          {/if}
          {@render row(t('light.depth'), L.depth, 0, 100, LIGHT_DEFAULTS.depth, '%', (v) => set({ depth: v }))}
          <div class="r">
            <span class="l">{t('light.shadowColor')}</span>
            <ColorField value={hex(L.shadowColor)} label={t('light.shadowColor')} onchange={(h) => { const c = num(h); if (c !== null) set({ shadowColor: c }); }} />
            <Slider label={t('light.shadowHue')} min={0} max={100} value={Math.round(L.shadowHue)} reset={LIGHT_DEFAULTS.shadowHue} onchange={(v) => set({ shadowHue: v })} />
            <NumberField label={t('light.shadowHue')} min={0} max={100} width={58} unit="%" value={Math.round(L.shadowHue)} onchange={(v) => set({ shadowHue: v })} />
          </div>
          {@render row(t('light.shadowSat'), L.shadowSat, -100, 100, LIGHT_DEFAULTS.shadowSat, '%', (v) => set({ shadowSat: v }))}
          {@render row(t('light.lightHue'), L.lightHue, 0, 100, LIGHT_DEFAULTS.lightHue, '%', (v) => set({ lightHue: v }), t('light.lightHueTip'))}
          {@render row(t('light.lightSat'), L.lightSat, -100, 100, LIGHT_DEFAULTS.lightSat, '%', (v) => set({ lightSat: v }))}
          {@render row(t('light.temperature'), L.temperature, -100, 100, LIGHT_DEFAULTS.temperature, '', (v) => set({ temperature: v }), t('light.temperatureTip'))}
        {/if}

        {@render head('shape', t('light.shape'))}
        <div class="r"><span class="l">{t('light.steps')}</span><Seg label={t('light.steps')} options={stepOpts} value={String(L.steps)} onchange={(v) => set({ steps: Number(v) })} /></div>
        <div class="r">
          <span class="l">{t('light.shapeMode')}</span>
          <Seg
            label={t('light.shapeMode')}
            options={[
              { value: 'round', label: t('light.round') },
              { value: 'facet', label: t('light.facet') }
            ]}
            value={L.shapeMode}
            onchange={(v) => set({ shapeMode: v as 'round' | 'facet', preset: '' })} />
        </div>
        {#if L.shapeMode === 'facet'}
          <div class="presets shapes" role="group" aria-label={t('light.shapePresets')}>
            {#each SHAPE_PRESETS as q (q.id)}
              <button class:on={L.preset === q.id} title={t(`light.shapePreset.${q.id}Tip`)} onclick={() => applyPreset(q.id)}>{t(`light.shapePreset.${q.id}`)}</button>
            {/each}
          </div>
        {/if}
        {#if open.shape}
          {@render row(L.shapeMode === 'facet' ? t('light.strength') : t('light.bulge'), L.bulge, 0, 100, LIGHT_DEFAULTS.bulge, '%', (v) => set({ bulge: v, preset: '' }))}
          {#if L.shapeMode === 'facet'}
            {@render row(t('light.facets'), L.facets, 0, 100, LIGHT_DEFAULTS.facets, '%', (v) => set({ facets: v, preset: '' }), t('light.facetsTip'))}
            {@render row(t('light.edge'), L.edge, 0, 4, LIGHT_DEFAULTS.edge, t('units.px'), (v) => set({ edge: v, preset: '' }), t('light.edgeTip'))}
            <div class="r"><Check label={t('light.mergeOutline')} checked={L.mergeOutline} onchange={(v) => set({ mergeOutline: v, preset: '' })} /></div>
          {/if}
          <div class="r"><Check label={t('light.keepOutline')} checked={L.keepOutline} onchange={(v) => set({ keepOutline: v })} /></div>
        {/if}

        {@render head('mask', t('light.mask'))}
        {#if open.mask}
          {@render row(t('light.maskAuto'), L.maskAuto, 0, 100, 0, '%', (v) => set({ maskAuto: v, preset: '' }), t('light.maskAutoTip'))}
          {@render row(t('light.cavity'), L.cavity, 0, 100, 0, '%', (v) => set({ cavity: v, preset: '' }), t('light.cavityTip'))}
        {/if}

        {@render head('hand', t('light.hand.title'))}
        {#if open.hand}
          <div class="r"><span class="l">{t('light.view.label')}</span><Seg label={t('light.view.label')} options={viewOpts} value={ed.lightView} onchange={(v) => ed.setLightView(v as LightView)} /></div>
          <p class="tip">{t('light.hand.how')}</p>
          <div class="hand">
            <NormalSphere value={pick} label={t('light.hand.sphere')} onchange={(v) => (pick = v)} />
            <div class="hcol">
              <span class="dim">{pickText}</span>
              <button class="btn" onclick={() => ed.lightHandNormal(node.id, 'set', pick)}>{t('light.hand.apply')}</button>
              <button class="btn" title={t('light.hand.averageTip')} onclick={() => ed.lightHandNormal(node.id, 'average')}>{t('light.hand.average')}</button>
              <button class="btn" onclick={() => ed.lightHandNormal(node.id, 'clear')}>{t('light.hand.reset')}</button>
            </div>
          </div>
          <div class="r">
            <span class="l">{t('light.hand.maskLabel')}</span>
            <Seg
              label={t('light.hand.maskLabel')}
              options={[
                { value: 'fixed', label: t('light.hand.fixed') },
                { value: 'relative', label: t('light.hand.relative') }
              ]}
              value={maskMode}
              onchange={(v) => {
                maskMode = v as 'fixed' | 'relative';
                maskValue = maskMode === 'fixed' ? 50 : 0;
              }} />
          </div>
          {@render row(t(maskMode === 'fixed' ? 'light.hand.maskValue' : 'light.hand.maskChange'), maskValue, maskMode === 'fixed' ? 0 : -100, 100, maskMode === 'fixed' ? 50 : 0, '%', (v) => (maskValue = v))}
          <div class="r">
            <button class="btn" onclick={() => ed.lightHandMask(node.id, maskMode, maskValue)}>{t('light.hand.maskApply')}</button>
            <button class="btn" onclick={() => ed.lightHandMask(node.id, 'clear')}>{t('light.hand.reset')}</button>
          </div>
          {#if counts.normal || counts.mask}<p class="tip">{t('light.hand.count', { n: counts.normal, m: counts.mask })}</p>{/if}
        {/if}
        <p class="tip">{t('light.cardTip')}</p>
      </div>
    {/if}
  </div>
{/if}

<style>
  .lc {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 300px;
    max-height: calc(100% - 20px);
    overflow: auto;
    background: var(--ui-panel);
    color: var(--ui-text);
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    font-size: 12px;
    z-index: 3;
  }
  .lc.closed {
    width: auto;
  }
  .hd {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 6px 6px 10px;
    background: var(--ui-panel);
  }
  .hd b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 170px;
  }
  .sp {
    flex: 1;
  }
  .ib {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--ui-text);
    cursor: pointer;
  }
  .ib:hover {
    background: color-mix(in srgb, var(--ui-text) 12%, transparent);
  }
  .bd {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px 10px 10px;
    border-top: 1px solid var(--ui-border);
  }
  .bd :global(.seg) {
    display: flex;
    flex: 1;
  }
  .bd :global(.seg button) {
    flex: 1;
    padding: 0 2px;
  }
  .hand {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .hcol {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 4px;
  }
  .hcol .btn {
    width: 100%;
  }
  .dim {
    color: var(--ui-text-dim);
    font-size: 11px;
  }
  .presets.shapes {
    grid-template-columns: repeat(4, 1fr);
  }
  .presets.shapes button {
    padding: 0 2px;
    font-size: 12px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip,
  .add {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 12px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    font-size: 12px;
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 22%, var(--ui-input-bg));
  }
  .chip.off {
    opacity: 0.55;
  }
  .add {
    border-style: dashed;
    color: var(--ui-text-dim);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.5);
  }
  .light {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    background: color-mix(in srgb, var(--ui-text) 4%, transparent);
  }
  .presets {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }
  .presets button {
    height: 24px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    font-size: 14px;
    cursor: pointer;
  }
  .presets button.on {
    border-color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 25%, var(--ui-input-bg));
  }
  .r {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
  }
  .l {
    width: 66px;
    flex: none;
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .r :global(select) {
    flex: 1;
    min-width: 0;
  }
  .sec {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
    padding: 6px 0 2px;
    border: 0;
    border-top: 1px solid var(--ui-border);
    background: none;
    color: var(--ui-text);
    font-weight: 600;
    font-size: 12px;
    cursor: pointer;
    text-align: left;
  }
  .arrow {
    display: inline-block;
    width: 10px;
    transition: transform 0.12s;
  }
  .arrow.on {
    transform: rotate(90deg);
  }
  .ramps {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .ramp {
    display: flex;
    height: 14px;
    border-radius: 3px;
    overflow: hidden;
    border: 1px solid var(--ui-border);
  }
  .ramp span {
    flex: 1;
  }
  .btn {
    flex: 1;
    height: 24px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    cursor: pointer;
    font-size: 12px;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--ui-accent);
    cursor: pointer;
    font-size: 12px;
  }
  .tip {
    margin: 0;
    color: var(--ui-text-dim);
    font-size: 11px;
    line-height: 1.4;
  }
</style>
