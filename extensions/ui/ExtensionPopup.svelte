<script>
  import { flushSync, getContext } from "svelte";

  let {
    width = undefined,
    height = undefined,
    minWidth = 160,
    minHeight = 60,
    maxWidth = 800,
    maxHeight = 600,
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

  function getChromeSize() {
    if (!popupEl || !bodyEl) return { w: 0, h: 0 };
    return {
      w: Math.max(0, popupEl.offsetWidth - bodyEl.offsetWidth),
      h: Math.max(0, popupEl.offsetHeight - bodyEl.offsetHeight),
    };
  }

  function getAnchorRect(anchor) {
    if (
      !anchor?.isConnected ||
      typeof anchor.getBoundingClientRect !== "function"
    ) {
      return null;
    }
    const rect = anchor.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 ? rect : null;
  }

  function getBounds(anchor, fixedWidth, fixedHeight) {
    const rect = getAnchorRect(anchor);
    const chrome = getChromeSize();
    const availW = Math.min(maxWidth, window.innerWidth - 16 - chrome.w);
    const availBelow = rect
      ? window.innerHeight - rect.bottom - gap - 8
      : window.innerHeight - 24;
    const availAbove = rect ? rect.top - gap - 8 : 0;
    const availH = Math.min(
      maxHeight,
      Math.max(minHeight, Math.max(availBelow, availAbove) - chrome.h),
    );
    return {
      fixedWidth,
      fixedHeight,
      minWidth,
      minHeight,
      maxWidth: Math.max(minWidth, availW),
      maxHeight: Math.max(minHeight, availH),
    };
  }

  function computeStyle(anchor, contentW, contentH) {
    const chrome = getChromeSize();
    const w = contentW + chrome.w;
    const h = contentH + chrome.h;

    if (!positioned) {
      return `width:${w}px;height:${h}px;`;
    }
    const rect = getAnchorRect(anchor);
    if (!rect) {
      return `position:fixed;top:12px;right:12px;width:${w}px;height:min(${h}px, calc(100vh - 24px));`;
    }
    const availBelow = window.innerHeight - rect.bottom - gap - 8;
    const availAbove = rect.top - gap - 8;
    const openAbove = availBelow < h && availAbove > availBelow;
    const clampedH = Math.min(
      h,
      Math.max(minHeight, openAbove ? availAbove : availBelow),
    );
    const left = Math.round(
      Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
    );
    const top = Math.round(
      openAbove
        ? Math.max(8, rect.top - gap - clampedH)
        : Math.min(rect.bottom + gap, window.innerHeight - clampedH - 8),
    );
    return `position:fixed;top:${top}px;left:${left}px;width:${w}px;height:${clampedH}px;`;
  }

  $effect(() =>
    ctx.registerPopupHost({
      mount(ext, iframe, options = {}) {
        const fixedWidth = options.width ?? width ?? null;
        const fixedHeight = options.height ?? height ?? null;
        const anchor = options.anchor ?? null;
        const hasFixedSize = Boolean(fixedWidth && fixedHeight);
        const initialBounds = getBounds(anchor, fixedWidth, fixedHeight);

        const initialW = fixedWidth ?? initialBounds.maxWidth;
        const initialH = fixedHeight ?? minHeight;

        flushSync(() => {
          active = {
            ext,
            anchor,
            ready: hasFixedSize,
            style: computeStyle(anchor, initialW, initialH),
          };
        });

        bodyEl?.appendChild(iframe);

        let stopObserve = null;
        let revealTimer = 0;
        let revealed = hasFixedSize;

        const reveal = () => {
          if (revealed || active?.ext.id !== ext.id) return;
          revealed = true;
          active.ready = true;
          try {
            iframe.contentWindow?.focus?.();
          } catch {}
        };

        if (!revealed && ctx.manager?.observePopupSize) {
          revealTimer = setTimeout(() => {
            if (active?.ext.id !== ext.id) return;
            active.style = computeStyle(
              anchor,
              fixedWidth ?? 360,
              fixedHeight ?? 480,
            );
            reveal();
          }, 2000);

          stopObserve = ctx.manager.observePopupSize(
            iframe,
            ({ width: w, height: h }) => {
              if (active?.ext.id !== ext.id) return;
              clearTimeout(revealTimer);
              active.style = computeStyle(anchor, w, h);
              reveal();
            },
            () => getBounds(anchor, fixedWidth, fixedHeight),
          );
        }

        const onPointerDown = (e) => {
          if (
            popupEl?.contains(e.target) ||
            (anchor?.isConnected && anchor.contains?.(e.target))
          ) {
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
          clearTimeout(revealTimer);
          stopObserve?.();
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
    data-ready={active.ready || undefined}
    style={active.style || undefined}
    style:visibility={active.ready ? undefined : "hidden"}
    style:pointer-events={active.ready ? undefined : "none"}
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
