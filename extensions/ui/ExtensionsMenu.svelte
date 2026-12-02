<script>
  import { getContext, setContext } from "svelte";

  let {
    children = undefined,
    dropInstall = true,
    ondrop = undefined,
    ...restProps
  } = $props();

  const ctx = getContext("chemical:extensions");
  setContext("chemical:extensions-menu", true);

  let el = $state();
  let dragOver = $state(false);

  $effect(() => (ctx.open && el ? ctx.registerBoundary(el) : undefined));

  async function handleDrop(e) {
    if (dropInstall) {
      e.preventDefault();
      dragOver = false;
      const files = [...(e.dataTransfer?.files ?? [])].filter((f) =>
        /\.(crx|zip)$/i.test(f.name),
      );
      for (const file of files) {
        await ctx.installFile(file);
      }
    }
    ondrop?.(e);
  }
</script>

{#if ctx.open}
  <div
    bind:this={el}
    role="menu"
    aria-label="Extensions"
    data-extensions-menu=""
    data-dragover={dragOver || undefined}
    ondragover={(e) => {
      if (!dropInstall) return;
      e.preventDefault();
      dragOver = true;
    }}
    ondragleave={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) dragOver = false;
    }}
    ondrop={handleDrop}
    {...restProps}
  >
    {@render children?.()}
  </div>
{/if}
