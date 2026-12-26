<script lang="ts">
  import { onMount } from 'svelte';
  // The one text input used everywhere (ARCHITECTURE 10). Korean IME rules:
  // - never read the value while a syllable is being composed
  // - Enter / Tab / Escape are ignored while composing
  // - on Enter, blur or close, the composed syllable is committed first, then the value is read
  let {
    value = $bindable(''),
    placeholder = '',
    width = 160,
    label = '',
    autofocus = false,
    oncommit,
    oncancel,
    ondone,
    escapeCommits = false
  }: {
    value?: string;
    placeholder?: string;
    width?: number;
    label?: string;
    autofocus?: boolean;
    oncommit?: (v: string) => void;
    oncancel?: () => void;
    /** editing ended (Enter, Escape or leaving the field), whether or not the text changed */
    ondone?: () => void;
    /** Escape keeps what was typed (like Enter) instead of putting the old text back */
    escapeCommits?: boolean;
  } = $props();

  let input: HTMLInputElement;
  onMount(() => {
    if (autofocus) {
      input.focus();
      input.select();
    }
  });
  let composing = false;
  let pendingCommit = false;
  let committedValue = value;

  let doneSent = false;
  function readAndCommit() {
    // Called only when no composition is active, so input.value holds the whole text.
    const v = input.value;
    if (v !== committedValue) {
      committedValue = v;
      value = v;
      oncommit?.(v);
    }
    if (ondone && !doneSent) {
      doneSent = true;
      ondone();
    }
  }

  let cancelled = false;
  function requestCommit() {
    if (cancelled) return;
    if (composing) {
      pendingCommit = true; // finish after compositionend
      return;
    }
    readAndCommit();
  }

  function onCompositionEnd() {
    composing = false;
    if (pendingCommit) {
      pendingCommit = false;
      // The browser fills in the final syllable after this event; read on the next frame.
      requestAnimationFrame(readAndCommit);
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing || composing) {
      if (e.key === 'Enter' || (e.key === 'Escape' && escapeCommits)) pendingCommit = true;
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      readAndCommit();
      input.blur();
    } else if (e.key === 'Escape' && escapeCommits) {
      e.preventDefault();
      readAndCommit();
      input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      input.value = committedValue;
      cancelled = true;
      oncancel?.();
      input.blur();
    }
  }

  export function flush(): void {
    // For dialogs: call before closing so a half-typed syllable is not lost.
    requestCommit();
  }

  /** Commits what is typed (a syllable being composed included) and resolves once the value is final. */
  export function settle(): Promise<void> {
    cancelled = false;
    requestCommit();
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }
</script>

<input
  bind:this={input}
  class="tf"
  type="text"
  style:width={width ? `${width}px` : undefined}
  class:grow={!width}
  {placeholder}
  aria-label={label || placeholder}
  spellcheck="false"
  autocomplete="off"
  value={value}
  oncompositionstart={() => (composing = true)}
  oncompositionend={onCompositionEnd}
  onkeydown={onKeydown}
  onblur={requestCommit} />

<style>
  .tf {
    height: var(--ui-control-h);
    padding: 0 8px;
    background: var(--ui-input-bg);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    outline: 0;
    line-height: 1;
    user-select: text;
  }
  .tf.grow {
    flex: 1;
    min-width: 40px;
  }
  .tf:focus {
    border-color: var(--ui-accent);
  }
  .tf::placeholder {
    color: var(--ui-text-dim);
  }
</style>
