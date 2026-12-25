/*
 * Microsoft Forms, including forms opened inside Microsoft Teams
 * (assignments, iframes on res.cdn.office.net).
 */
(() => {
  "use strict";
  const E = globalThis.EzEx;
  const D = globalThis.EzExDom;
  if (!E || !D || !globalThis.EzExSites) return;
  const { text, normalize } = E;
  const ROOT = '[data-automation-id="questionItem"]';
  const TEXT_INPUT =
    'textarea, input[data-automation-id="textInput"], input[type="text"], input[type="number"], input[type="email"], input[type="url"], input[type="tel"], input[type="date"], input:not([type]), [contenteditable="true"][role="textbox"]';
  const MS_HOSTS = new Set([
    "teams.cloud.microsoft",
    "teams.microsoft.com",
    "assignments.edu.cloud.microsoft",
    "forms.office.com",
    "forms.cloud.microsoft",
    "forms.microsoft.com",
    "res.cdn.office.net",
  ]);
  let schemaMemo = null;

  const roots = () => [...document.querySelectorAll(ROOT)];
  function titleOf(root) {
    const el = root.querySelector(
      '[data-automation-id="questionTitle"] .text-format-content, [data-automation-id="questionTitle"]',
    );
    return text(el?.textContent).replace(/\s*\*\s*$/, "");
  }
  function rawId(root) {
    const id = root.id?.startsWith("QuestionId_")
      ? root.id
      : root.querySelector('[id^="QuestionId_"]')?.id;
    return (
      text(id).replace(/^QuestionId_/, "") ||
      text(root.getAttribute("data-question-id"))
    );
  }
  function formTitle() {
    return (
      text(
        document.querySelector('[data-automation-id="formTitle"]')?.textContent,
      ) || document.title
    );
  }
  function inputLabel(input) {
    const labelled = text(input.getAttribute("aria-labelledby"))
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent || "")
      .join(" ");
    if (text(labelled)) return text(labelled);
    const label = input.labels?.[0] || input.closest("label");
    if (label)
      return text(
        label.querySelector(".text-format-content")?.textContent ||
          label.textContent,
      );
    const choice = input.closest('[data-automation-id="choiceItem"]');
    return text(
      input.getAttribute("aria-label") ||
        choice?.querySelector(".text-format-content")?.textContent ||
        input.textContent ||
        input.value,
    );
  }
  function images(root) {
    return [...root.querySelectorAll("img")]
      .filter((img) => /^https:/.test(img.currentSrc || img.src))
      .filter((img) => img.naturalWidth !== 1 && D.isVisible(img))
      .map((img) => {
        const choice = img.closest('[data-automation-id="choiceItem"]');
        const control = choice?.querySelector(
          'input, [role="radio"], [role="checkbox"]',
        );
        return {
          url: img.currentSrc || img.src,
          altText: text(img.alt),
          choiceText: control ? inputLabel(control) : "",
        };
      });
  }
  function getDomSchema() {
    const used = new Set();
    const questions = roots()
      .map((root, order) => {
        const radios = [
          ...root.querySelectorAll('input[type="radio"], [role="radio"]'),
        ];
        const checks = [
          ...root.querySelectorAll('input[type="checkbox"], [role="checkbox"]'),
        ];
        const select = root.querySelector("select");
        const combo = root.querySelector('[role="combobox"]');
        const inputs = [...root.querySelectorAll(TEXT_INPUT)].filter(
          D.isVisible,
        );
        let kind = checks.length
          ? "multi_choice"
          : radios.length || select || combo
            ? "single_choice"
            : inputs.length
              ? "text"
              : "unsupported";
        let reason = "";
        if (
          root.querySelector(
            'input[type="file"], [data-automation-id="fileUpload"]',
          )
        ) {
          kind = "unsupported";
          reason = "Загрузка файла выполняется вручную";
        } else if (kind === "text" && inputs.length > 1) {
          kind = "unsupported";
          reason = "Несколько текстовых полей требуют ручного заполнения";
        } else if (
          new Set(radios.filter((el) => el.name).map((el) => el.name)).size > 1
        ) {
          kind = "unsupported";
          reason = "Таблица (Likert) заполняется вручную";
        }
        let choices = select
          ? D.selectOptions(select).map((o) => text(o.textContent))
          : [
              ...root.querySelectorAll(
                '[data-automation-id="choiceItem"] .text-format-content, [role="option"]',
              ),
            ].map((el) => text(el.textContent));
        if (!choices.length)
          choices = (checks.length ? checks : radios).map(inputLabel);
        const title = titleOf(root);
        let id =
          rawId(root) ||
          "dom_" + D.shortHash(title + E.unique(choices).sort().join("|"));
        if (used.has(id)) id += "_" + order;
        used.add(id);
        const type = inputs[0]?.type;
        return {
          id,
          title,
          subtitle: text(
            root.querySelector('[data-automation-id="questionSubtitle"]')
              ?.textContent,
          ),
          kind,
          order,
          choices: E.unique(choices),
          answerFormat:
            kind === "text"
              ? type === "number"
                ? "number"
                : type === "date"
                  ? "YYYY-MM-DD"
                  : ""
              : "",
          images: images(root),
          unsupportedReason: reason,
        };
      })
      .filter((q) => q.title);
    return {
      formId: new URL(location.href).searchParams.get("id") || "",
      formTitle: formTitle(),
      locale: document.documentElement.lang || "ru",
      sourceUrl: location.href,
      questions,
    };
  }
  function extractForm(data) {
    if (!data || typeof data !== "object") return null;
    const candidates = [
      data,
      data.form,
      data.data,
      data.data?.form,
      data.assignment?.form,
      data.data?.assignment?.form,
      data.value,
    ];
    return (
      candidates.find((value) => value && Array.isArray(value.questions)) ||
      null
    );
  }
  function json(value) {
    if (value && typeof value === "object") return value;
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  function normalizeForm(form) {
    const localeInfo = json(form.localeInfo);
    const questions = form.questions
      .filter((q) => !/section/i.test(q.type))
      .map((q, index) => {
        const info = json(q.questionInfo || q.deserializedQuestionInfo);
        const choices = [...(info.Choices || []), ...(q.choices || [])].map(
          (c) =>
            D.plain(
              typeof c === "string"
                ? c
                : c.Description || c.description || c.title || c.value,
            ),
        );
        const type = text(q.type).toLowerCase();
        const kind = type.includes("choice")
          ? Number(info.ChoiceType) === 2 || q.allowMultipleValues === true
            ? "multi_choice"
            : "single_choice"
          : /textfield|text$/.test(type)
            ? "text"
            : "unsupported";
        const image = q.image?.resourceUrl || q.image?.url;
        return {
          id: text(q.id),
          title: D.plain(q.title),
          subtitle: D.plain(q.subtitle),
          kind,
          order: Number.isFinite(q.order) ? q.order : index,
          choices: E.unique(choices),
          image: image
            ? {
                url: image,
                mimeType: q.image.contentType,
                resourceId: q.image.resourceId,
                altText: D.plain(q.image.altText),
              }
            : null,
        };
      })
      .filter((q) => q.id && q.title);
    return {
      formId: text(form.id),
      formTitle: D.plain(form.title) || formTitle(),
      locale: text(localeInfo.Locale) || document.documentElement.lang || "ru",
      sourceUrl: location.href,
      questions,
    };
  }
  async function networkSchema(dom, debug) {
    if (!E.formsUrl(location.href)) return null;
    const matchesDom = (schema) =>
      dom.questions.every((q) =>
        schema.questions.some(
          (s) =>
            normalize(s.title) === normalize(q.title) &&
            (q.id.startsWith("dom_") || s.id === q.id) &&
            (!q.choices.length ||
              !s.choices.length ||
              JSON.stringify(q.choices.map(normalize).sort()) ===
                JSON.stringify(s.choices.map(normalize).sort())),
        ),
      );
    if (
      schemaMemo?.url === location.href &&
      Date.now() - schemaMemo.at < 30000 &&
      matchesDom(schemaMemo.schema)
    )
      return JSON.parse(JSON.stringify(schemaMemo.schema));
    const current = new URL(location.href);
    const endpoints = [];
    const resources = (performance.getEntriesByType?.("resource") || []).filter(
      (r) => {
        try {
          const url = new URL(r.name);
          return (
            url.origin === location.origin &&
            /\/runtimeForms\(/i.test(url.pathname) &&
            (!r.responseStatus || r.responseStatus < 400)
          );
        } catch {
          return false;
        }
      },
    );
    if (resources.length) endpoints.push(resources.at(-1).name);
    if (current.searchParams.has("id")) {
      const endpoint = new URL(
        /Assignments/i.test(current.pathname)
          ? "/handlers/AssignmentsResponsePageStartup.ashx"
          : "/handlers/ResponsePageStartup.ashx",
        location.origin,
      );
      for (const key of ["id", "tid", "groupId", "origin", "channel", "mobile"])
        if (current.searchParams.has(key))
          endpoint.searchParams.set(key, current.searchParams.get(key));
      endpoints.push(endpoint.href);
    }
    for (const endpoint of endpoints) {
      try {
        const response = await E.fetchTimed(
          endpoint,
          { credentials: "include", headers: { Accept: "application/json" } },
          6000,
        );
        const data = await response.json();
        if (!response.ok) {
          if (
            response.status === 403 &&
            /one response/i.test(text(data.error?.message))
          )
            throw new Error(
              "Forms: разрешён только один ответ на человека. Вы уже отправляли этот тест.",
            );
          continue;
        }
        const form = extractForm(data);
        if (!form) continue;
        const schema = normalizeForm(form);
        // A SPA can retain resources for an earlier assignment: never use that form.
        if (!matchesDom(schema)) continue;
        schemaMemo = { url: location.href, at: Date.now(), schema };
        return JSON.parse(JSON.stringify(schema));
      } catch (error) {
        if (error.message.startsWith("Forms:")) throw error;
        if (debug) console.debug("[ezEx] Извлечение формы:", error.message);
      }
    }
    return null;
  }
  async function getSchema(context = {}) {
    const dom = getDomSchema();
    const schema = (await networkSchema(dom, context.debug)) || dom;
    for (const q of schema.questions) {
      const visible = dom.questions.find(
        (d) => d.id === q.id || normalize(d.title) === normalize(q.title),
      );
      if (!visible) continue;
      // The DOM knows about uploads, tables and option pictures the API hides.
      if (visible.kind === "unsupported" && visible.unsupportedReason)
        Object.assign(q, {
          kind: "unsupported",
          unsupportedReason: visible.unsupportedReason,
        });
      else if (q.kind === "unsupported" && visible.kind !== "unsupported")
        Object.assign(q, { kind: visible.kind, choices: visible.choices });
      if (!q.answerFormat && visible.answerFormat)
        q.answerFormat = visible.answerFormat;
      const known = E.questionImages(q).map((image) => image.url);
      const extra = (visible.images || []).filter(
        (image) => !known.includes(image.url),
      );
      if (extra.length) q.images = [...(q.images || []), ...extra];
    }
    return schema;
  }
  function rootFor(question) {
    const byId = document.getElementById("QuestionId_" + question.id);
    if (byId?.closest(ROOT)) return byId.closest(ROOT);
    const byAttribute = roots().find((r) => rawId(r) === question.id);
    if (byAttribute) return byAttribute;
    const matching = roots().filter(
      (r) => normalize(titleOf(r)) === normalize(question.title),
    );
    return matching.length === 1 ? matching[0] : null;
  }
  function liveRoot(root, question) {
    if (root.isConnected) return root;
    return rootFor(question);
  }
  function alreadyFilled(question, root = rootFor(question)) {
    if (!root) return false;
    if (question.kind === "text") {
      const el = root.querySelector(TEXT_INPUT);
      return Boolean(text(el?.value ?? el?.textContent));
    }
    if (root.querySelector('input:checked, [aria-checked="true"]')) return true;
    const select = root.querySelector("select");
    if (select)
      return (
        select.value !== "" &&
        D.selectOptions(select).some((o) => o.value === select.value)
      );
    const combo = root.querySelector('[role="combobox"]');
    return combo
      ? Boolean(combo.getAttribute("aria-valuetext")) ||
          question.choices.some(
            (choice) =>
              normalize(choice) === normalize(combo.value || combo.textContent),
          )
      : false;
  }
  async function fillCombo(root, value) {
    const combo = root.querySelector('[role="combobox"]');
    if (!combo || D.disabled(combo)) return false;
    combo.click();
    await D.settle();
    const ownedId =
      combo.getAttribute("aria-controls") || combo.getAttribute("aria-owns");
    const owned = ownedId ? document.getElementById(ownedId) : null;
    const listboxes = owned
      ? [owned]
      : [...document.querySelectorAll('[role="listbox"]')].filter(D.isVisible);
    if (listboxes.length !== 1) return false;
    const options = [...listboxes[0].querySelectorAll('[role="option"]')];
    let matching = options.filter((el) => text(el.textContent) === text(value));
    if (!matching.length)
      matching = options.filter(
        (el) => normalize(el.textContent) === normalize(value),
      );
    if (matching.length !== 1 || D.disabled(matching[0])) {
      combo.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      return false;
    }
    matching[0].click();
    await D.settle();
    return (
      normalize(
        combo.getAttribute("aria-valuetext") ||
          combo.value ||
          combo.textContent,
      ) === normalize(value) ||
      matching[0].getAttribute("aria-selected") === "true"
    );
  }
  async function fill(question, answer) {
    const root = rootFor(question);
    if (!root) return false;
    const live = () => liveRoot(root, question);
    if (question.kind === "text")
      return D.fillTextControl(
        root.querySelector(TEXT_INPUT),
        answer.answerText,
        () => live()?.querySelector(TEXT_INPUT),
      );
    const controlsOf = (type) => () => {
      const fresh = live();
      if (!fresh) return [];
      const native = [...fresh.querySelectorAll(`input[type="${type}"]`)];
      return native.length
        ? native
        : [...fresh.querySelectorAll(`[role="${type}"]`)];
    };
    if (question.kind === "multi_choice")
      return D.fillCheckboxes(
        controlsOf("checkbox"),
        answer.choiceTexts,
        inputLabel,
      );
    if (controlsOf("radio")().length)
      return D.fillRadio(controlsOf("radio"), answer.choiceText, inputLabel);
    if (root.querySelector("select"))
      return D.fillSelect(
        () => live()?.querySelector("select"),
        answer.choiceText,
      );
    return fillCombo(root, answer.choiceText);
  }

  EzExSites.register({
    id: "microsoft-forms",
    name: "Microsoft Forms / Teams",
    isForms: true,
    priority: 10,
    detect: (_doc, loc) =>
      loc.protocol === "https:" && MS_HOSTS.has(loc.hostname),
    roots,
    rawId,
    titleOf,
    formTitle,
    getSchema,
    rootFor,
    alreadyFilled,
    fill,
  });
})();
