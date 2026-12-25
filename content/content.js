/*
 * Content engine shared by all sites. It reads questions through the site
 * adapter that recognises the page (sites/<site>/<site>.js), asks the
 * background for answers, fills them in, shows the status indicator and
 * handles in-page shortcuts. Site-specific code never lives here.
 */
(() => {
  "use strict";
  if (globalThis.__ezexLoaded) return;
  globalThis.__ezexLoaded = true;
  const E = EzEx;
  const D = EzExDom;
  const { text, api } = E;
  let currentAction = null;
  let config = { ...E.DEFAULTS };
  let indicatorTimer;
  let indicatorActive = false;
  let lastIndicator = null;
  let indicatorHost = null;
  let autoTimer;
  let intersectsViewport = true;
  const attemptedAuto = new Set();
  const site = () => EzExSites.detect(document, location);
  if (window !== window.top && typeof IntersectionObserver === "function") {
    const visibility = new IntersectionObserver((entries) => {
      intersectsViewport = entries.some((entry) => entry.isIntersecting);
    });
    visibility.observe(document.documentElement);
  }

  E.listen((message) => {
    if (message.type === "FRAME_PROBE") return probe();
    if (message.type === "FRAME_ACTION") {
      if (!currentAction) {
        currentAction = performAction(message.payload?.action || "run").finally(
          () => {
            currentAction = null;
          },
        );
      }
      return currentAction;
    }
    if (message.type === "FRAME_INDICATOR") {
      showIndicator(text(message.payload?.message), message.payload?.state);
      return true;
    }
    return undefined;
  });
  const roots = () => site()?.roots() || [];
  const isVisible = D.isVisible;
  function signature() {
    const adapter = site();
    return D.shortHash(
      location.href +
        "|" +
        roots()
          .filter(isVisible)
          .map((r) => adapter.rawId(r) || adapter.titleOf(r))
          .join("|"),
    );
  }
  function probe() {
    const adapter = site();
    const items = roots().filter(isVisible);
    return {
      questionCount: items.length,
      visible:
        document.visibilityState !== "hidden" &&
        intersectsViewport &&
        items.length > 0,
      isForms: Boolean(adapter?.isForms),
      site: adapter?.id || "",
      siteName: adapter?.name || "",
      title: adapter ? adapter.formTitle() : document.title,
      host: location.hostname,
      signature: adapter ? signature() : "",
    };
  }
  /** Pictures that need the page's own session (Moodle files) are read here. */
  async function inlineImages(questions) {
    const cache = new Map();
    for (const question of questions)
      for (const image of question.images || []) {
        if (!image?.inPage || image.data) continue;
        if (!config.sendImages) continue;
        if (!cache.has(image.url))
          cache.set(
            image.url,
            (async () => {
              const response = await E.fetchTimed(
                image.url,
                { credentials: "include" },
                15000,
              );
              if (!response.ok) throw new Error("HTTP " + response.status);
              const mimeType = text(response.headers.get("content-type")).split(
                ";",
              )[0];
              const bytes = new Uint8Array(await response.arrayBuffer());
              if (!bytes.length || bytes.length > 15 * 1024 * 1024)
                throw new Error("size");
              let binary = "";
              for (let i = 0; i < bytes.length; i += 32768)
                binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
              return { mimeType, data: btoa(binary) };
            })().catch((error) => {
              if (config.debugLogs)
                console.debug("[ezEx] Изображение:", error.message);
              return null;
            }),
          );
        const loaded = await cache.get(image.url);
        if (loaded) Object.assign(image, loaded);
      }
  }
  async function buildSchema() {
    const adapter = site();
    if (!adapter)
      throw new Error("Вопросы не найдены. Откройте страницу самого теста.");
    const schema = await adapter.getSchema({ debug: config.debugLogs });
    const unsupported = schema.questions.filter(
      (q) =>
        q.kind === "unsupported" || (q.kind !== "text" && !q.choices.length),
    );
    const questions = schema.questions.filter((q) => !unsupported.includes(q));
    if (!config.sendImages)
      for (const q of questions) {
        // Keep the description of the picture, never its bytes.
        const described = E.questionImages(q)
          .map((image) => text(image.altText))
          .filter(Boolean);
        if (described.length)
          q.subtitle = text(
            q.subtitle + " (изображение: " + described.join("; ") + ")",
          );
        q.images = [];
        q.image = null;
      }
    else await inlineImages(questions);
    return {
      ...schema,
      site: adapter.id,
      unsupportedCount: unsupported.length,
      manualQuestions: unsupported.map((q) => ({
        title: q.title,
        reason: q.unsupportedReason || "Тип вопроса не поддерживается",
      })),
      totalQuestionCount: schema.questions.length,
      questions,
    };
  }
  async function cachedAnswers(schema) {
    const cached = await E.request("GET_FORM_CACHE", { schema });
    const validated = E.validateAnswers(
      { answers: cached?.answers || [] },
      schema.questions,
    );
    return { cached, answers: validated.answers };
  }
  async function performAction(action) {
    try {
      config = await E.request("GET_CONFIG");
      if (config.enabled === false) throw new Error("ezEx на паузе.");
      showIndicator("Читаю вопросы…", "running");
      const schema = await buildSchema();
      if (!schema.questions.length)
        throw new Error(
          schema.unsupportedCount
            ? "Требуется ручное заполнение: " +
                schema.manualQuestions
                  .map((q) => q.title + " — " + q.reason)
                  .slice(0, 3)
                  .join("; ")
            : "Вопросы не найдены. Откройте страницу самого теста.",
        );
      if (action === "schema") {
        const result = {
          action,
          title: schema.formTitle,
          questionCount: schema.questions.length,
          unsupportedCount: schema.unsupportedCount,
          manualQuestions: schema.manualQuestions,
          requestCount: 0,
          signature: signature(),
        };
        showIndicator("Найдено вопросов: " + schema.questions.length, "done");
        return result;
      }
      // Sequential mode: the run shortcut only prepares answers; "next" inserts one.
      const sequential = config.answerMode === "sequential";
      let result;
      if (action === "apply" || action === "next") {
        const { cached, answers } = await cachedAnswers(schema);
        if (!answers.length)
          throw new Error(
            "Для этого теста ещё нет сохранённых ответов. Нажмите «Заполнить тест».",
          );
        result = {
          answers,
          model: cached.model,
          cached: true,
          requestCount: 0,
        };
      } else {
        showIndicator("Получаю ответы…", "running");
        result = await E.request("GENERATE_ANSWERS", {
          schema,
          force: action === "regenerate",
        });
      }
      let stats = null;
      const insert =
        action === "apply" ||
        action === "next" ||
        (action === "run" && !sequential);
      if (insert) {
        config = await E.request("GET_CONFIG");
        if (config.enabled === false)
          throw new Error(
            "ezEx на паузе. Ответы сохранены, вставка остановлена.",
          );
        showIndicator(
          result.cached ? "Вставляю сохранённые ответы…" : "Заполняю форму…",
          "running",
        );
        stats = await applyAnswers(
          schema,
          result.answers,
          action === "apply"
            ? false
            : action === "next" || config.respectExistingAnswers,
          action === "next" ? 1 : Infinity,
        );
      }
      const summary = {
        action,
        title: schema.formTitle,
        questionCount: schema.questions.length,
        answersCount: result.answers.length,
        unsupportedCount: schema.unsupportedCount,
        manualQuestions: schema.manualQuestions,
        requestCount: result.requestCount,
        model: result.model,
        cached: result.cached,
        completed: result.answers.length,
        total: schema.questions.length,
        stats,
        signature: signature(),
      };
      showIndicator(
        action === "next"
          ? stats.filled
            ? "Вставлен ответ. Осталось: " + stats.remaining
            : "Все подготовленные ответы уже вставлены."
          : stats
            ? "Заполнено: " +
              stats.filled +
              ". Уже заполнено: " +
              stats.skipped +
              ". Не вставлено: " +
              stats.missing +
              (schema.unsupportedCount
                ? ". Вручную: " + schema.unsupportedCount
                : "")
            : sequential && action === "run"
              ? "Ответы готовы: " +
                result.answers.length +
                ". Вставляйте их клавишей «Следующий ответ»."
              : "Ответы сохранены: " + result.answers.length,
        "done",
      );
      return summary;
    } catch (error) {
      showIndicator(error.message, "error");
      throw error;
    }
  }
  async function applyAnswers(
    schema,
    items,
    respectExisting,
    limit = Infinity,
  ) {
    const adapter = site();
    const answers = new Map(
      E.validateAnswers({ answers: items }, schema.questions).answers.map(
        (a) => [a.id, a],
      ),
    );
    const stats = {
      filled: 0,
      skipped: 0,
      missing: 0,
      offPage: 0,
      remaining: 0,
      failedIds: [],
    };
    const inserted = [];
    for (const q of schema.questions) {
      if (config.enabled === false)
        throw new Error("ezEx на паузе. Дальнейшая вставка остановлена.");
      const root = adapter.rootFor(q);
      const answer = answers.get(q.id);
      if (!root || !isVisible(root)) {
        stats.offPage++;
        stats.missing++;
        continue;
      }
      if (respectExisting && adapter.alreadyFilled(q, root)) {
        stats.skipped++;
        continue;
      }
      if (!answer) {
        stats.missing++;
        stats.failedIds.push(q.id);
        continue;
      }
      if (stats.filled >= limit) {
        stats.remaining++;
        continue;
      }
      let ok = false;
      try {
        ok = await adapter.fill(q, answer, () => config.enabled !== false);
      } catch (error) {
        if (config.debugLogs)
          console.debug(
            "[ezEx] Не удалось вставить ответ:",
            q.id,
            error.message,
          );
      }
      if (ok) {
        stats.filled++;
        inserted.push(q);
        if (limit === 1) root.scrollIntoView?.({ block: "center" });
      } else {
        stats.missing++;
        stats.failedIds.push(q.id);
      }
      if (stats.filled % 10 === 0)
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    // A later answer may reset an earlier one (dependent fields): check again.
    if (adapter.matchesAnswer)
      for (const q of inserted) {
        if (!adapter.matchesAnswer(q, answers.get(q.id))) {
          stats.filled--;
          stats.missing++;
          stats.failedIds.push(q.id);
        }
      }
    return stats;
  }
  function showIndicator(message, state) {
    clearTimeout(indicatorTimer);
    lastIndicator = { message, state };
    indicatorActive = true;
    renderIndicator();
    if (state !== "running")
      indicatorTimer = setTimeout(
        () => {
          indicatorActive = false;
          indicatorHost?.remove();
          indicatorHost = null;
        },
        state === "error" ? 14000 : 7000,
      );
  }
  function renderIndicator() {
    let host = indicatorHost?.isConnected ? indicatorHost : null;
    if (config.enabled === false) {
      indicatorActive = false;
      lastIndicator = null;
    }
    if (
      !indicatorActive ||
      !lastIndicator ||
      config.indicatorMode === "off" ||
      config.enabled === false
    ) {
      host?.remove();
      indicatorHost = null;
      return;
    }
    const { state } = lastIndicator;
    const message = EzExLocale.translate(
      lastIndicator.message,
      config.uiLanguage === "auto"
        ? EzExLocale.browserLanguage()
        : config.uiLanguage,
    );
    if (!host) {
      host = document.createElement("div");
      indicatorHost = host;
      host.id = "ezex-status";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent =
        ':host{all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483647;pointer-events:none}div{max-width:360px;padding:12px 16px;border-radius:14px;background:#172a36;color:#f4fbff;box-shadow:0 8px 32px #14233030;font:500 13px/1.5 Segoe UI,sans-serif;white-space:pre-wrap;border-left:4px solid #65c7c0}div[data-state="error"]{border-color:#f08578}div[data-state="running"]::before{content:"";display:inline-block;width:8px;height:8px;margin-right:8px;border:2px solid #ffffff40;border-top-color:#fff;border-radius:50%;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){div[data-state="running"]::before{animation:none}}';
      style.textContent += ":host([hidden]){display:none}";
      style.textContent +=
        ':host([data-theme="light"]) div{background:#f6faf8;color:#18313b;border-color:#126b68}:host([data-theme="light"]) div[data-state="error"]{border-color:#a93c34}:host([data-theme="light"]) div[data-state="running"]::before{border-color:#18313b30;border-top-color:#126b68}';
      style.textContent +=
        ':host([data-mode="compact"]){bottom:10px;right:10px;opacity:.6}:host([data-mode="compact"]) div{display:grid;place-items:center;width:20px;height:20px;padding:0;border:1px solid #c3cdcc;border-radius:50%;background:#f1f5f4;color:#50615e;box-shadow:none;font:600 11px/1 Segoe UI,sans-serif}:host([data-mode="compact"]) div::before{display:none}';
      style.textContent +=
        ':host([data-mode="compact"][data-theme="dark"]) div{background:#222c31;color:#c3d9d3;border-color:#526b66}';
      const label = document.createElement("div");
      label.setAttribute("role", "status");
      label.setAttribute("aria-live", "polite");
      shadow.append(style, label);
      document.documentElement.append(host);
    }
    host.hidden = false;
    host.dataset.mode = config.indicatorMode || "normal";
    host.dataset.theme = EzExTheme.current();
    const label = host.shadowRoot.querySelector("div");
    label.dataset.state = state;
    label.setAttribute("aria-label", message);
    label.textContent =
      config.indicatorMode === "compact"
        ? state === "running"
          ? "···"
          : state === "error"
            ? "!"
            : "✓"
        : message;
  }
  const ACTION_MESSAGES = {
    run: ["ROUTE_ACTION", { action: "run" }],
    next: ["ROUTE_ACTION", { action: "next" }],
    settings: ["OPEN_OPTIONS", {}],
    indicator: ["TOGGLE_INDICATOR", {}],
    pause: ["TOGGLE_ENABLED", {}],
    uninstall: ["REQUEST_UNINSTALL", {}],
  };
  // Window capture runs before page handlers that stop propagation on document.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.repeat || event.isComposing) return;
      const editable = event.target?.closest?.(
        'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="combobox"]',
      );
      // On Windows Ctrl+Alt is reported as AltGr; only text typing is excluded.
      if (event.getModifierState?.("AltGraph") && editable) return;
      const shortcuts = { ...E.DEFAULT_SHORTCUTS, ...config.shortcuts };
      const combo = E.shortcutFromEvent(event);
      let action = combo
        ? Object.keys(shortcuts).find((key) => shortcuts[key] === combo)
        : undefined;
      if (
        !action &&
        !editable &&
        config.numpadHotkey !== false &&
        event.code === "Numpad5" &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey
      )
        action = "run";
      if (!action && !editable && config.legacyCtrlA && combo === "Ctrl+KeyA")
        action = "run";
      if (!action || !ACTION_MESSAGES[action]) return;
      if (editable && E.shortcutNeedsFreeFocus(combo)) return;
      if (
        ["run", "next"].includes(action) &&
        (editable || config.enabled === false)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const [type, payload] = ACTION_MESSAGES[action];
      E.request(type, payload)
        .then((saved) => {
          if (action === "pause" || action === "indicator") {
            config = saved;
            if (action === "pause" && saved.enabled)
              showIndicator("ezEx снова работает.", "done");
            else if (action === "indicator" && saved.indicatorMode !== "off")
              showIndicator("Индикатор включён.", "done");
            else renderIndicator();
            scheduleAuto();
          }
        })
        .catch((error) => showIndicator(error.message, "error"));
    },
    true,
  );
  function scheduleAuto() {
    clearTimeout(autoTimer);
    if (
      config.enabled === false ||
      !config.autoRun ||
      document.visibilityState === "hidden"
    )
      return;
    const before = signature();
    autoTimer = setTimeout(async () => {
      if (signature() !== before) {
        scheduleAuto();
        return;
      }
      if (
        !roots().some(isVisible) ||
        attemptedAuto.has(before) ||
        currentAction
      )
        return;
      attemptedAuto.add(before);
      try {
        await E.request("ROUTE_ACTION", { action: "run" });
      } catch (error) {
        showIndicator(error.message, "error");
      }
    }, 1500);
  }
  E.request("GET_CONFIG")
    .then((saved) => {
      config = saved;
      EzExTheme.apply(config.uiTheme || "auto");
      EzExLocale.apply(config.uiLanguage || "auto");
      scheduleAuto();
    })
    .catch(() => {});
  api.storage.onChanged.addListener((changes, area) => {
    if (
      area !== "local" ||
      !Object.keys(changes).some((key) => key in E.DEFAULTS)
    )
      return;
    E.request("GET_CONFIG")
      .then((saved) => {
        config = saved;
        EzExTheme.apply(config.uiTheme || "auto");
        EzExLocale.apply(config.uiLanguage || "auto");
        renderIndicator();
        scheduleAuto();
      })
      .catch(() => {});
  });
  EzExTheme.subscribe(renderIndicator);
  if (site() || location.hostname === "res.cdn.office.net") {
    const observer = new MutationObserver((records) => {
      if (records.some((record) => !record.target.closest?.("#ezex-status")))
        scheduleAuto();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    document.addEventListener("visibilitychange", scheduleAuto);
  }
})();
