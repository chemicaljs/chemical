<script>
  import { getContext } from "svelte";

  let { children = undefined, onclick = undefined, ...restProps } = $props();
  const extCtx = getContext("chemical:extension");
</script>

<button
  type="button"
  role="switch"
  data-extension-toggle=""
  data-enabled={extCtx.enabled || undefined}
  aria-checked={extCtx.enabled}
  aria-label={extCtx.enabled ? "Disable extension" : "Enable extension"}
  onclick={(e) => {
    e.stopPropagation();
    extCtx.toggleEnabled();
    onclick?.(e);
  }}
  {...restProps}
>
  {@render children?.(extCtx.enabled)}
</button>
