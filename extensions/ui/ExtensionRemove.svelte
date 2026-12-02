<script>
  import { getContext } from "svelte";

  let { children = undefined, onclick = undefined, ...restProps } = $props();
  const extCtx = getContext("chemical:extension");
</script>

<button
  type="button"
  data-extension-remove=""
  aria-label={`Remove ${extCtx.extension.name}`}
  onclick={(e) => {
    e.stopPropagation();
    extCtx.uninstall();
    onclick?.(e);
  }}
  {...restProps}
>
  {@render children?.()}
</button>