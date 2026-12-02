import { ApiError, asyncApi } from "../realm";
import type { TabGroup } from "../types";
import type { Env, Namespace } from "./env";

function visibleGroup(group: TabGroup): Omit<TabGroup, "tabIds"> {
  return {
    id: group.id,
    windowId: group.windowId,
    ...(group.title !== undefined ? { title: group.title } : {}),
    color: group.color,
    collapsed: group.collapsed,
  };
}

export function createTabGroups(env: Env): Namespace {
  const { s, ctx } = env;
  const find = (id: number) => visibleGroup(s.getTabGroup(id));
  return {
    get: asyncApi(ctx, (id: number) => find(id)),
    query: asyncApi(ctx, (query: Partial<TabGroup> = {}) => {
      const matches = (value: unknown, expected: unknown) => expected === undefined || value === expected;
      return [...s.tabGroups.values()]
        .filter((g) => g.tabIds.some((id) => !!s.host.getTab(id)))
        .filter((g) =>
          matches(g.id, query.id) &&
          matches(g.windowId, query.windowId) &&
          matches(g.title, query.title) &&
          matches(g.color, query.color) &&
          matches(g.collapsed, query.collapsed) &&
          (!query.tabIds || query.tabIds.some((id) => g.tabIds.includes(id))),
        )
        .map(visibleGroup);
    }),
    update: asyncApi(ctx, (id: number, props: { title?: string; color?: string; collapsed?: boolean }) => {
      if (props?.color !== undefined && !/^(grey|blue|red|yellow|green|pink|purple|cyan|orange)$/.test(props.color)) {
        throw new ApiError("Invalid color.");
      }
      return visibleGroup(s.updateTabGroup(id, props));
    }),
    move: asyncApi(ctx, (id: number, options: { index: number }) => {
      if (!Number.isFinite(options?.index) || options.index < 0) throw new ApiError("Invalid index.");
      s.moveTabGroup(id, options.index);
    }),
    onCreated: ctx.events.api("tabGroups.onCreated"),
    onUpdated: ctx.events.api("tabGroups.onUpdated"),
    onMoved: ctx.events.api("tabGroups.onMoved"),
    onRemoved: ctx.events.api("tabGroups.onRemoved"),
    TAB_GROUP_ID_NONE: -1,
    Color: Object.fromEntries(["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"].map((c) => [c.toUpperCase(), c])),
  };
}
