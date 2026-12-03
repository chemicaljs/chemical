<script>
  import { getContext } from "svelte";

  let { children = undefined, onclick = undefined, ...restProps } = $props();
  const extCtx = getContext("chemical:extension");
</script>

<button
  type="button"
  data-extension-pin=""
  data-pinned={extCtx.pinned || undefined}
  aria-pressed={extCtx.pinned}
  aria-label={extCtx.pinned ? "Unpin extension" : "Pin extension"}
  onclick={(e) => {
    e.stopPropagation();
    extCtx.togglePin();
    onclick?.(e);
  }}
  {...restProps}
>
  {@render children?.(extCtx.pinned)}
</button>