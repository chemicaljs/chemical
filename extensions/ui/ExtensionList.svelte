<script>
  import { getContext } from "svelte";
  import ExtensionScope from "./ExtensionScope.svelte";

  let {
    filter = undefined,
    empty = undefined,
    children = undefined,
    ...restProps
  } = $props();

  const ctx = getContext("chemical:extensions");
  const inMenu = Boolean(getContext("chemical:extensions-menu"));

  let items = $derived(filter ? ctx.list.filter(filter) : ctx.list);
</script>

{#if items.length === 0}
  {@render empty?.()}
{:else}
  {#each items as ext (ext.id)}
    {@const pinned = ctx.isPinned(ext.id)}
    {@const popupOpen = ctx.openPopupId === ext.id}
    <div
      role={inMenu ? "menuitem" : undefined}
      data-extension-item=""
      data-extension-id={ext.id}
      data-enabled={ext.enabled || undefined}
      data-pinned={pinned || undefined}
      data-open={popupOpen || undefined}
      {...restProps}
    >
      <ExtensionScope extension={ext} {children} />
    </div>
  {/each}
{/if}