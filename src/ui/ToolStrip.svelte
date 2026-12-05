<script lang="ts">
  // Compact tool bar (SPEC 4.14-1): square icon buttons, no text, left/right tool
  // marked by a colour tab on the left or right edge.
  import Icon from './Icon.svelte';
  import { t } from '../i18n';

  type ToolDef = { id: string; icon: string; key: string } | 'sep';

  let { iconVersion = 0 }: { iconVersion?: number } = $props();

  const TOOLS: ToolDef[] = [
    { id: 'brush', icon: 'tool-brush', key: 'B' },
    { id: 'eraser', icon: 'tool-eraser', key: 'E' },
    { id: 'bucket', icon: 'tool-bucket', key: 'G' },
    { id: 'shape', icon: 'tool-shape-star', key: 'S' },
    { id: 'shading', icon: 'tool-shading', key: 'U' },
    { id: 'gradient', icon: 'tool-gradient', key: '' },
    'sep',
    { id: 'eyedropper', icon: 'tool-eyedropper', key: 'O' },
    { id: 'wand', icon: 'tool-wand-contiguous', key: 'Q' },
    { id: 'select', icon: 'tool-select-rect', key: 'R' },
    { id: 'lasso', icon: 'tool-lasso', key: 'F' },
    'sep',
    { id: 'move', icon: 'tool-move', key: 'M' },
    { id: 'hand', icon: 'tool-hand', key: 'H' },
    { id: 'text', icon: 'tool-text', key: 'T' }
  ];

  let left = $state('brush');
  let right = $state('eraser');

  const tip = (tool: Exclude<ToolDef, 'sep'>) => {
    const name = t(`tools.${tool.id}`);
    return tool.key ? t('tools.tooltip', { name, key: tool.key }) : t('tools.tooltipNoKey', { name });
  };
</script>

<div class="strip" role="toolbar" aria-orientation="horizontal">
  {#each TOOLS as tool, i (i)}
    {#if tool === 'sep'}
      <span class="sep"></span>
    {:else}
      <button
        class="tb"
        class:left={left === tool.id}
        class:right={right === tool.id}
        title={tip(tool)}
        aria-label={tip(tool)}
        aria-pressed={left === tool.id}
        onclick={() => (left = tool.id)}
        oncontextmenu={(e) => {
          e.preventDefault();
          right = tool.id;
        }}>
        <Icon id={tool.icon} size={26} version={iconVersion} />
      </button>
    {/if}
  {/each}
</div>

<style>
  .strip {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    width: max-content;
  }
  .sep {
    width: 1px;
    align-self: stretch;
    margin: 4px 3px;
    background: var(--ui-border);
  }
  .tb {
    position: relative;
    width: var(--ui-tool-size);
    height: var(--ui-tool-size);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .tb:hover {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .tb.left,
  .tb.right {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .tb.left::before,
  .tb.right::after {
    content: '';
    position: absolute;
    top: 3px;
    bottom: 3px;
    width: 3px;
    border-radius: 2px;
  }
  .tb.left::before {
    left: 0;
    background: var(--ui-tool-left);
  }
  .tb.right::after {
    right: 0;
    background: var(--ui-tool-right);
  }
</style>
