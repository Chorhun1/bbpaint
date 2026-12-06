<script lang="ts">
  import ColorField from '../../ui/ColorField.svelte';
  // Adjustment layer settings: the canvas shows the change while the values move;
  // OK records one undo step, Cancel puts the old values back.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Select from '../../ui/Select.svelte';
  import { editor as ed } from '../state.svelte';
  import { ADJUST_DEFAULTS, ADJUST_TYPES, type AdjustParams, type AdjustType } from '../../model/adjust';
  import { toHex, parseHex } from '../../model/color';

  let { onclose }: { onclose: () => void } = $props();
  const node = ed.activeNode;
  const id = node?.id ?? '';
  const before: AdjustParams = node?.kind === 'adjust' ? { ...node.adjust } : { ...ADJUST_DEFAULTS.hsv };
  let p = $state<AdjustParams>({ ...before });

  function set(patch: Partial<AdjustParams>) {
    p = { ...p, ...patch };
    ed.previewAdjust(id, p);
  }
  function setType(type: AdjustType) {
    p = { ...ADJUST_DEFAULTS[type] };
    ed.previewAdjust(id, p);
  }
  function apply() {
    ed.commitAdjust(id, before, p);
    onclose();
  }
  function cancel() {
    ed.previewAdjust(id, before);
    onclose();
  }
  const tintHex = $derived(toHex([(p.a >> 16) & 255, (p.a >> 8) & 255, p.a & 255, 255]).slice(0, 7));
</script>

<Dialog title={t('adjust.title')} onclose={cancel} onapply={apply} width={420}>
  <div class="row">
    <span class="lbl">{t('adjust.type')}</span>
    <Select label={t('adjust.type')} options={ADJUST_TYPES.map((v) => ({ value: v, label: t(`adjust.${v}`) }))} value={p.type} onchange={(v) => setType(v as AdjustType)} />
  </div>
  {#key p.type}
    {#if p.type === 'hsv'}
      <div class="row"><span class="lbl">{t('adjust.hue')}</span><NumberField min={-180} max={180} width={80} value={p.a} onchange={(v) => set({ a: v })} /></div>
      <div class="row"><span class="lbl">{t('adjust.saturation')}</span><NumberField min={-100} max={100} width={80} value={p.b} onchange={(v) => set({ b: v })} /></div>
      <div class="row"><span class="lbl">{t('adjust.value')}</span><NumberField min={-100} max={100} width={80} value={p.c} onchange={(v) => set({ c: v })} /></div>
    {:else if p.type === 'brightness'}
      <div class="row"><span class="lbl">{t('adjust.brightnessValue')}</span><NumberField min={-100} max={100} width={80} value={p.a} onchange={(v) => set({ a: v })} /></div>
      <div class="row"><span class="lbl">{t('adjust.contrast')}</span><NumberField min={-100} max={100} width={80} value={p.b} onchange={(v) => set({ b: v })} /></div>
    {:else if p.type === 'posterize'}
      <div class="row"><span class="lbl">{t('adjust.levels')}</span><NumberField min={2} max={32} width={80} value={p.a} onchange={(v) => set({ a: v })} /></div>
    {:else if p.type === 'tint'}
      <div class="row">
        <span class="lbl">{t('adjust.color')}</span>
        <ColorField value={tintHex} label={t('adjust.color')} onchange={(h) => { const c = parseHex(h); if (c) set({ a: (c[0] << 16) | (c[1] << 8) | c[2] }); }} />
      </div>
      <div class="row"><span class="lbl">{t('adjust.strength')}</span><NumberField unit={t('units.percent')} min={0} max={100} width={80} value={p.b} onchange={(v) => set({ b: v })} /></div>
    {:else if p.type === 'threshold'}
      <div class="row"><span class="lbl">{t('adjust.threshold')}</span><NumberField min={0} max={255} width={80} value={p.a} onchange={(v) => set({ a: v })} /></div>
    {/if}
  {/key}
  <p class="note">{t('adjust.note')}</p>
</Dialog>
