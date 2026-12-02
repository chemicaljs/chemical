<script>
  import { getContext } from "svelte";

  let { children = undefined, onclick = undefined, ...restProps } = $props();
  const ctx = getContext("chemical:extensions");

  let el = $state();

  $effect(() => ctx.registerBoundary(el));
</script>

<button
  bind:this={el}
  type="button"
  data-extensions-trigger=""
  data-open={ctx.open || undefined}
  aria-label="Extensions"
  aria-expanded={ctx.open}
  onclick={(e) => {
    ctx.toggleMenu();
    onclick?.(e);
  }}
  {...restProps}
>
  {@render children?.(ctx.open)}
</button>