# ezEx

AI-assisted form filling for Microsoft Teams, Microsoft Forms, Google Forms and Moodle.

Supports Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, Mistral, Together AI, Fireworks, Cerebras, SambaNova, Ollama and compatible APIs (including local Ollama).

Question pictures are sent to every provider that accepts images (Gemini, OpenAI, Claude, OpenRouter, vision models in Ollama); they can be switched off in settings.

## Project layout

```
core/        shared settings, shortcuts, locale, theme, UI helpers
background/  service worker: AI requests, cache, injection, browser shortcuts
content/     content engine (dom.js, registry.js, content.js) — site independent
sites/       one folder per website: microsoft-forms/, google-forms/, moodle/
pages/       popup/ and options/ pages
```

To support another website add a folder to `sites/` — see [sites/README.md](sites/README.md).

## Moodle

Moodle runs on every university's own domain. Either press the browser shortcut **Fill test** (default `Alt+Shift+Y`, change it at `chrome://extensions/shortcuts`) or click **Fill test** in the ezEx menu on the quiz page — the browser grants access to that tab. To make in-page shortcuts and auto-run work permanently, add the site address in settings → **Own sites · Moodle**.

## Shortcuts

In-page shortcuts accept any key with Ctrl, Alt or ⌘ (letters, digits, Delete, Backspace, arrows, punctuation); F1–F24, numpad keys, Insert, Home, End, PgUp, PgDn work alone too. Browser shortcuts (`run-fill`, `next-answer`, `toggle-pause`, `toggle-indicator`) work on every site, even while a text field is focused.

## Install (Chrome, Edge, Brave, Vivaldi, Opera)

**No Node.js or terminal required.**

1. Open [Releases](https://github.com/nhslo/ezEx/releases) and download the latest `ezEx-*-Chromium.zip`. (If no release is published yet, the maintainer must publish one first.)
2. Extract the ZIP into a permanent folder. Keep the extracted files there after installation.
3. Open `chrome://extensions` (Edge: `edge://extensions`), enable **Developer mode**, then select **Load unpacked**.
4. Choose the extracted folder containing `manifest.json`.

> For now updates are manual: download the new archive, replace the extracted files, and click Reload on the extensions page.

## Firefox

Firefox requires a **Mozilla-signed** add-on for regular installation. The `Firefox-unsigned.zip` release archive is for testing or submitting to [addons.mozilla.org](https://addons.mozilla.org/developers/), **not** a one-click install package.

For temporary testing: unzip the Firefox archive, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the extracted `manifest.json`. Temporary add-ons are removed when Firefox restarts.

## Configure

Open ezEx settings, select your AI provider and model, and enter its API key. Ollama runs locally without an API key. Other providers may charge for API usage.

## Build from source (developers)

Requires Node.js and npm.

```sh
npm ci
npm run check
npm test
npm run build
```

Build folders are `dist/chrome` and `dist/firefox`; distributable ZIPs are in `dist/releases`.

## Releases (maintainers)

Push a tag matching the version in `package.json`, e.g. `v2.5.0`. GitHub Actions validates the project, builds packages and attaches two ZIPs to a GitHub Release. You can also trigger the workflow manually to download build artifacts without publishing a release.
