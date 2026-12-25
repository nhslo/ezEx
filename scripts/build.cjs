const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
// Every folder shipped in the extension (sites/<site>/ included automatically).
const folders = ["core", "background", "content", "sites", "pages"];
function copyTree(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (/\.(?:js|html|css|json)$/.test(entry.name))
      fs.copyFileSync(from, to);
  }
}
for (const browser of ["chrome", "firefox"]) {
  const destination = path.join(root, "dist", browser);
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  for (const folder of folders)
    copyTree(path.join(root, folder), path.join(destination, folder));
  fs.copyFileSync(
    path.join(root, "manifest." + browser + ".json"),
    path.join(destination, "manifest.json"),
  );
  const iconDirectory = path.join(destination, "icons");
  fs.mkdirSync(iconDirectory, { recursive: true });
  for (const icon of fs.readdirSync(path.join(root, "icons")))
    if (/^icon(?:16|32|48|128)\.png$/.test(icon))
      fs.copyFileSync(
        path.join(root, "icons", icon),
        path.join(iconDirectory, icon),
      );
  console.log("Built: " + destination);
}

const releaseDirectory = path.join(root, "dist", "releases");
fs.mkdirSync(releaseDirectory, { recursive: true });
const version = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
).version;
const quotePowerShell = (value) => "'" + value.replaceAll("'", "''") + "'";
function archive(source, filename) {
  const destination = path.join(releaseDirectory, filename);
  if (process.platform === "win32") {
    const command =
      "Compress-Archive -Path " +
      quotePowerShell(path.join(source, "*")) +
      " -DestinationPath " +
      quotePowerShell(destination) +
      " -Force";
    execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
      stdio: "inherit",
    });
  } else {
    execFileSync("zip", ["-qr", destination, "."], { cwd: source });
  }
  console.log("Packaged: " + destination);
}

// Chromium browsers share the same Manifest V3 build.
archive(path.join(root, "dist", "chrome"), "ezEx-" + version + "-Chromium.zip");
// Firefox requires Mozilla signing for permanent installation.
archive(
  path.join(root, "dist", "firefox"),
  "ezEx-" + version + "-Firefox-unsigned.zip",
);
