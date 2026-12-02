<script>
  import { getContext } from "svelte";

  let { children = undefined, ...restProps } = $props();
  const extCtx = getContext("chemical:extension");

  let failed = $state(false);

  $effect(() => {
    extCtx.extension.iconUrl;
    failed = false;
  });
</script>

{#if extCtx.extension.iconUrl && !failed}
  <img
    data-extension-icon=""
    src={extCtx.extension.iconUrl}
    alt=""
    draggable="false"
    onerror={() => (failed = true)}
    {...restProps}
  />
{:else if children}
  <span data-extension-icon="" {...restProps}>{@render children()}</span>
{/if}

<style>
  :where(img[data-extension-icon], span[data-extension-icon]) {
    flex-shrink: 0;
  }

  :where(img[data-extension-icon]) {
    display: block;
    object-fit: contain;
  }
</style>