const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const allowed = new Set([
  "pages/popup/popup.html",
  "pages/options/options.html",
  "pages/popup/popup.css",
  "pages/options/options.css",
  "pages/popup/popup.js",
  "pages/options/options.js",
  "core/shared.js",
  "core/ui.js",
  "core/locale.js",
  "core/theme.js",
  "core/theme.css",
  "icons/icon48.png",
]);
const types = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".png": "image/png",
};
const server = http.createServer((req, res) => {
  const name =
    new URL(req.url, "http://localhost").pathname.slice(1) ||
    "pages/popup/popup.html";
  if (!allowed.has(name) && name !== "preview-api.js") {
    res.writeHead(404);
    res.end();
    return;
  }
  const file = name === "preview-api.js" ? "tests/preview-api.js" : name;
  let body = fs.readFileSync(path.join(root, file));
  if (name.endsWith(".html"))
    body = String(body).replace(
      '<script src="../../core/shared.js">',
      '<script src="/preview-api.js"></script><script src="../../core/shared.js">',
    );
  res.writeHead(200, {
    "Content-Type":
      (types[path.extname(name)] || "text/plain") + "; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
});
server.listen(4173, "127.0.0.1", () =>
  console.log(
    "Local preview: http://127.0.0.1:4173/pages/popup/popup.html (mock data, no external API requests)",
  ),
);
