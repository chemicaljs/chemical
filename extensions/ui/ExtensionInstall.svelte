<script>
  import { getContext } from "svelte";

  let {
    children = undefined,
    dropInstall = true,
    onclick = undefined,
    ondrop = undefined,
    ...restProps
  } = $props();

  const ctx = getContext("chemical:extensions");
  let dragOver = $state(false);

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

<button
  type="button"
  data-extension-install=""
  data-installing={ctx.installing || undefined}
  data-dragover={dragOver || undefined}
  disabled={ctx.installing}
  onclick={(e) => {
    ctx.openFilePicker();
    onclick?.(e);
  }}
  ondragover={(e) => {
    if (!dropInstall) return;
    e.preventDefault();
    dragOver = true;
  }}
  ondragleave={() => (dragOver = false)}
  ondrop={handleDrop}
  {...restProps}
>
  {@render children?.(ctx.installing)}
</button>
