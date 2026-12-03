importScripts("./controller/controller.sw.js", "./chemical-extensions-sw.js");

addEventListener("fetch", (e) => {
  if (globalThis.$chemicalExtensionsRouter?.shouldRoute(e)) {
    e.respondWith(globalThis.$chemicalExtensionsRouter.route(e));
    return;
  }
  if ($scramjetController.shouldRoute(e)) {
    e.respondWith($scramjetController.route(e));
  }
});
