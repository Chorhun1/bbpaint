<script lang="ts">
  // A colour swatch that opens the colour picker (Photoshop style) next to it: picker, OK, Cancel,
  // eyedropper and Preview. With Preview on, the colour changes live while picking; Cancel puts the
  // old one back. Replaces the browser's own colour input everywhere.
  import { t } from '../i18n';
  import ColorPicker from './ColorPicker.svelte';
  import Icon from './Icon.svelte';
  import { parseHex } from '../model/color';

  type RGB = [number, number, number];
  let {
    value,
    onchange,
    label,
    disabled = false,
    width = 34,
    height = 24
  }: {
    /** #rrggbb */
    value: string;
    onchange: (hex: string) => void;
    label: string;
    disabled?: boolean;
    width?: number;
    height?: number;
  } = $props();

  const toRgb = (h: string): RGB => {
    const c = parseHex(h) ?? [0, 0, 0, 255];
    return [c[0], c[1], c[2]];
  };
  const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

  let open = $state(false);
  let original = $state('');
  let work = $state<RGB>([0, 0, 0]);
  let preview = $state(true);
  let pos = $state({ x: 0, y: 0 });
  let btn: HTMLButtonElement;
  let pop: HTMLDivElement | undefined = $state();
  const canPick = typeof window !== 'undefined' && 'EyeDropper' in window;

  function show() {
    if (disabled) return;
    original = value;
    work = toRgb(value);
    const r = btn.getBoundingClientRect();
    const W = 470, H = 300;
    let x = r.left, y = r.bottom + 6;
    if (x + W > window.innerWidth - 8) x = window.innerWidth - W - 8;
    if (y + H > window.innerHeight - 8) y = Math.max(8, r.top - H - 6);
    pos = { x: Math.max(8, x), y };
    open = true;
    requestAnimationFrame(() => pop?.focus());
  }
  function pick(c: RGB) {
    work = c;
    if (preview) onchange(toHex(c));
  }
  function ok() {
    const h = toHex(work);
    if (h.toLowerCase() !== value.toLowerCase()) onchange(h);
    open = false;
    btn?.focus();
  }
  function cancel() {
    if (value.toLowerCase() !== original.toLowerCase()) onchange(original);
    open = false;
    btn?.focus();
  }
  async function eyedrop() {
    try {
      const r = await new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper().open();
      pick(toRgb(r.sRGBHex));
    } catch {
      /* cancelled */
    }
  }
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }
</script>

<button bind:this={btn} class="sw" style:width="{width}px" style:height="{height}px" style:background={value} {disabled} aria-label={label} title={label} onclick={show}></button>

{#if open}
  <div class="back cpop-back" use:portal role="presentation" onpointerdown={ok}></div>
  <div
    class="pop cpop"
    use:portal
    bind:this={pop}
    tabindex="-1"
    role="dialog"
    aria-label={label}
    style:left="{pos.x}px"
    style:top="{pos.y}px"
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'INPUT') {
        e.preventDefault();
        ok();
      }
    }}>
    <ColorPicker rgb={work} old={toRgb(original)} onchange={pick} />
    <div class="acts">
      <button class="btn primary" onclick={ok}>{t('colorPicker.ok')}</button>
      <button class="btn" onclick={cancel}>{t('colorPicker.cancel')}</button>
      {#if canPick}
        <button class="btn ico" title={t('colorPicker.eyedropper')} aria-label={t('colorPicker.eyedropper')} onclick={eyedrop}><Icon id="tool-eyedropper" size={16} /></button>
      {/if}
      <label class="pv"><input type="checkbox" bind:checked={preview} onchange={() => onchange(preview ? toHex(work) : original)} />{t('colorPicker.preview')}</label>
    </div>
  </div>
{/if}

<style>
  .sw {
    flex: none;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    cursor: pointer;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .sw:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .sw:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 1px;
  }
  .back {
    position: fixed;
    inset: 0;
    z-index: 1990;
  }
  .pop {
    position: fixed;
    z-index: 2000;
    display: flex;
    gap: 14px;
    padding: 14px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    background: var(--ui-panel);
    color: var(--ui-text);
    box-shadow: 0 16px 44px rgba(0, 0, 0, 0.45);
    font-family: var(--ui-font);
    font-size: var(--ui-font-size);
  }
  .pop:focus {
    outline: none;
  }
  .acts {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 92px;
  }
  .acts .btn {
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    color: var(--ui-text);
    cursor: pointer;
  }
  .acts .btn:hover {
    border-color: var(--ui-text-dim);
  }
  .acts .btn.primary {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
    color: #fff;
    font-weight: 600;
  }
  .ico {
    width: 34px;
    display: grid;
    place-items: center;
    padding: 0;
  }
  .pv {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
    cursor: pointer;
  }
</style>
