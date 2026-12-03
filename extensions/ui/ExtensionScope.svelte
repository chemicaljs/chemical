<script>
  import { getContext, setContext } from "svelte";

  let { extension, children } = $props();
  const ctx = getContext("chemical:extensions");

  const actions = {
    get extension() {
      return extension;
    },
    get pinned() {
      return ctx.isPinned(extension.id);
    },
    get enabled() {
      return Boolean(extension.enabled);
    },
    get popupOpen() {
      return ctx.openPopupId === extension.id;
    },
    trigger: (anchor, options) => ctx.triggerAction(extension, anchor, options),
    closePopup: () => ctx.closePopup(extension.id),
    pin: () => ctx.pin(extension.id),
    unpin: () => ctx.unpin(extension.id),
    togglePin: () => ctx.togglePin(extension.id),
    enable: () => ctx.setEnabled(extension.id, true),
    disable: () => ctx.setEnabled(extension.id, false),
    toggleEnabled: () => ctx.toggleEnabled(extension),
    uninstall: () => ctx.uninstall(extension.id),
    reload: () => ctx.reload(extension.id),
  };

  setContext("chemical:extension", actions);
</script>

{@render children?.(extension, actions)}