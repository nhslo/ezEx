/*
 * Site registry. Each folder in sites/ registers one adapter here; the content
 * engine (content/content.js) asks the registry which adapter fits the page.
 * See sites/README.md for the adapter contract and how to add a new site.
 */
(() => {
  "use strict";
  if (globalThis.EzExSites) return;
  const adapters = [];
  const REQUIRED = [
    "id",
    "name",
    "detect",
    "roots",
    "rawId",
    "titleOf",
    "formTitle",
    "getSchema",
    "rootFor",
    "alreadyFilled",
    "fill",
  ];
  function register(adapter) {
    const missing = REQUIRED.filter((key) => adapter?.[key] == null);
    if (missing.length)
      throw new Error("ezEx site adapter is incomplete: " + missing.join(", "));
    if (adapters.some((item) => item.id === adapter.id)) return;
    adapters.push(adapter);
    adapters.sort((a, b) => (b.priority || 0) - (a.priority || 0));
  }
  /** The first adapter that recognises this document, or null. */
  function detect(doc = document, loc = location) {
    for (const adapter of adapters) {
      try {
        if (adapter.detect(doc, loc)) return adapter;
      } catch {
        /* A broken adapter must not stop the others. */
      }
    }
    return null;
  }
  globalThis.EzExSites = Object.freeze({
    register,
    detect,
    all: () => [...adapters],
  });
})();
