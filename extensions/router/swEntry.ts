
import { shouldRoute, route } from "./ExtensionsRouter";

declare const self: ServiceWorkerGlobalScope;

(self as unknown as { $chemicalExtensionsRouter: { shouldRoute: typeof shouldRoute; route: typeof route } }).$chemicalExtensionsRouter = {
  shouldRoute,
  route,
};
