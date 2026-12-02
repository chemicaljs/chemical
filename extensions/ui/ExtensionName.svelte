<script>
  import { getContext } from "svelte";

  let { ...restProps } = $props();
  const extCtx = getContext("chemical:extension");
</script>

<span data-extension-name="" {...restProps}>{extCtx.extension.name}</span>

<style>
  :where(span[data-extension-name]) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>