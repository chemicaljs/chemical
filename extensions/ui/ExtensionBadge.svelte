<script>
  import { getContext } from "svelte";

  let { children = undefined, ...restProps } = $props();
  const extCtx = getContext("chemical:extension");
</script>

{#if extCtx.extension.badgeText}
  <span
    data-extension-badge=""
    style:background-color={extCtx.extension.badgeColor || undefined}
    style:color={extCtx.extension.badgeTextColor || undefined}
    {...restProps}
  >
    {#if children}
      {@render children(extCtx.extension.badgeText)}
    {:else}
      {extCtx.extension.badgeText}
    {/if}
  </span>
{/if}