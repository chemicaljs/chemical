<script>
  import { getContext } from "svelte";
  import ExtensionScope from "./ExtensionScope.svelte";
  import ExtensionIcon from "./ExtensionIcon.svelte";
  import ExtensionBadge from "./ExtensionBadge.svelte";

  let {
    filter = undefined,
    children: content = undefined,
    onclick = undefined,
    ...restProps
  } = $props();

  const ctx = getContext("chemical:extensions");
  let items = $derived(filter ? ctx.list.filter(filter) : ctx.pinned);
</script>

{#each items as ext (ext.id)}
  {@const isOpen = ctx.openPopupId === ext.id}
  <button
    type="button"
    data-extension-action=""
    data-extension-id={ext.id}
    data-open={isOpen || undefined}
    aria-label={ext.title || ext.name}
    aria-expanded={ext.hasPopup ? isOpen : undefined}
    title={ext.title || ext.name}
    onclick={(e) => {
      ctx.triggerAction(ext, e.currentTarget);
      onclick?.(e, ext);
    }}
    {...restProps}
  >
    <ExtensionScope extension={ext}>
      {#snippet children(extension, actions)}
        {#if content}
          {@render content(extension, actions)}
        {:else}
          <ExtensionIcon />
          <ExtensionBadge />
        {/if}
      {/snippet}
    </ExtensionScope>
  </button>
{/each}

<style>
  button[data-extension-action] {
    position: relative;
  }
</style>