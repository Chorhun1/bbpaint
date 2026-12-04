<script lang="ts">
  // Vertical tool bar (SPEC 4.14-1): square icon buttons, left-button tool marked on the left
  // edge, right-button tool on the right edge. Click = left, right-click = right.
  import Icon from '../ui/Icon.svelte';
  import { t } from '../i18n';
  import { editor as ed, TOOLS, type ToolDef, type ToolId } from './editor.svelte';

  let { iconVersion = 0 }: { iconVersion?: number } = $props();

  const SHAPE_ICON = {
    line: 'tool-shape-line',
    rect: 'tool-shape-rect',
    ellipse: 'tool-shape-ellipse',
    polygon: 'tool-shape-polygon',
    star: 'tool-shape-star'
  } as const;

  const ICON: Record<ToolId, string> = {
    brush: 'tool-brush',
    eraser: 'tool-eraser',
    bucket: 'tool-bucket',
    shape: 'tool-shape-rect',
    shading: 'tool-shading',
    gradient: 'tool-gradient',
    eyedropper: 'tool-eyedropper',
    wand: 'tool-wand-contiguous',
    select: 'tool-select-rect',
    lasso: 'tool-lasso',
    move: 'tool-move',
    hand: 'tool-hand',
    text: 'tool-text'
  };
  const iconOf = (id: ToolId) => (id === 'shape' ? SHAPE_ICON[ed.shapeKind] : ICON[id]);
  const GROUP_BREAK = new Set<ToolId>(['eyedropper', 'move']);

  const tip = (tool: ToolDef) => {
    const name = t(`tools.${tool.id}`);
    const base = tool.key ? t('tools.tooltip', { name, key: tool.key }) : t('tools.tooltipNoKey', { name });
    return tool.ready ? base : base + ' ' + t('tools.notReadySuffix');
  };
</script>

<div class="bar" role="toolbar" aria-orientation="vertical" aria-label={t('tools.barLabel')}>
  {#each TOOLS as tool (tool.id)}
    {#if GROUP_BREAK.has(tool.id)}<span class="sep"></span>{/if}
    <button
      class="tb"
      class:left={ed.leftTool === tool.id}
      class:right={ed.rightTool === tool.id}
      class:off={!tool.ready}
      title={tip(tool)}
      aria-label={tip(tool)}
      aria-pressed={ed.leftTool === tool.id}
      onclick={() => ed.setTool(tool.id, 'left')}
      oncontextmenu={(e) => {
        e.preventDefault();
        ed.setTool(tool.id, 'right');
      }}>
      <Icon id={iconOf(tool.id)} size={18} version={iconVersion} />
    </button>
  {/each}
  <div class="swatches" title={t('color.swatchesTip')}>
    <button class="sw l" style:background="rgba({ed.leftColor[0]},{ed.leftColor[1]},{ed.leftColor[2]},{ed.leftColor[3] / 255})" aria-label={t('color.left')} onclick={() => (ed.pickerTarget = 'left')}></button>
    <button class="sw r" style:background="rgba({ed.rightColor[0]},{ed.rightColor[1]},{ed.rightColor[2]},{ed.rightColor[3] / 255})" aria-label={t('color.right')} onclick={() => (ed.pickerTarget = 'right')}></button>
  </div>
</div>

<style>
  .bar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 4px 3px;
    height: 100%;
    background: var(--ui-panel);
    border-right: 1px solid var(--ui-border);
    overflow-y: auto;
  }
  .sep {
    height: 1px;
    width: 22px;
    margin: 3px 0;
    background: var(--ui-border);
    flex: none;
  }
  .tb {
    position: relative;
    flex: none;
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
  .tb.off {
    opacity: 0.38;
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
  .swatches {
    position: relative;
    flex: none;
    width: 32px;
    height: 32px;
    margin-top: auto;
  }
  .sw {
    position: absolute;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 1px solid #000;
    box-shadow: 0 0 0 1px var(--ui-border);
    border-radius: 2px;
    cursor: pointer;
  }
  .sw.l {
    left: 0;
    top: 0;
    z-index: 1;
    box-shadow: 0 0 0 2px var(--ui-tool-left);
  }
  .sw.r {
    right: 0;
    bottom: 0;
    box-shadow: 0 0 0 2px var(--ui-tool-right);
  }
</style>
