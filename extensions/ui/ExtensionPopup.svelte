<script>
  import { flushSync, getContext } from "svelte";

  let {
    width = 400,
    height = 520,
    gap = 8,
    positioned = true,
    header = undefined,
    footer = undefined,
    ...restProps
  } = $props();

  const ctx = getContext("chemical:extensions");

  let active = $state(null);
  let popupEl = $state();
  let bodyEl = $state();

  function computeStyle(anchor, w, h) {
    if (!positioned) return "";
    const rect = anchor?.getBoundingClientRect?.();
    if (!rect) {
      return `position:fixed;top:12px;right:12px;width:${w}px;height:min(${h}px, calc(100vh - 24px));`;
    }
    const maxHeight = Math.max(180, window.innerHeight - rect.bottom - 16);
    const left = Math.round(
      Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
    );
    const top = Math.round(
      Math.min(
        rect.bottom + gap,
        window.innerHeight - Math.min(h, maxHeight) - 8,
      ),
    );
    return `position:fixed;top:${top}px;left:${left}px;width:${w}px;height:min(${h}px, ${maxHeight}px);`;
  }

  $effect(() =>
    ctx.registerPopupHost({
      mount(ext, iframe, options = {}) {
        const w = Number.parseInt(String(options.width ?? width), 10) || width;
        const h =
          Number.parseInt(String(options.height ?? height), 10) || height;
        const anchor = options.anchor ?? null;

        flushSync(() => {
          active = { ext, anchor, style: computeStyle(anchor, w, h) };
        });

        bodyEl?.appendChild(iframe);

        const onPointerDown = (e) => {
          if (popupEl?.contains(e.target) || anchor?.contains?.(e.target)) {
            return;
          }
          ctx.closePopup(ext.id);
        };
        const onKey = (e) => {
          if (e.key === "Escape") ctx.closePopup(ext.id);
        };
        const onBlur = () => {
          setTimeout(() => {
            if (!active || active.ext.id !== ext.id) return;
            const focused = document.activeElement;
            if (focused && popupEl?.contains(focused)) return;
            if (focused?.tagName === "IFRAME") ctx.closePopup(ext.id);
          }, 0);
        };

        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("blur", onBlur);

        return () => {
          document.removeEventListener("pointerdown", onPointerDown, true);
          document.removeEventListener("keydown", onKey, true);
          window.removeEventListener("blur", onBlur);
          iframe.remove();
          if (active?.ext.id === ext.id) active = null;
        };
      },
    }),
  );
</script>

{#if active}
  <div
    bind:this={popupEl}
    role="dialog"
    aria-label={`${active.ext.name || active.ext.id} popup`}
    data-extension-popup=""
    data-extension-id={active.ext.id}
    style={active.style || undefined}
    {...restProps}
  >
    {@render header?.({
      extension: active.ext,
      close: () => ctx.closePopup(active.ext.id),
    })}
    <div bind:this={bodyEl} data-extension-popup-body=""></div>
    {@render footer?.({
      extension: active.ext,
      close: () => ctx.closePopup(active.ext.id),
    })}
  </div>
{/if}

<style>
  div[data-extension-popup] {
    z-index: 2147483647;
    display: flex;
    flex-direction: column;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
  }

  div[data-extension-popup-body] {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
</style>