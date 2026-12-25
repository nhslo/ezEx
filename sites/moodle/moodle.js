/*
 * Moodle quiz attempt pages (mod/quiz/attempt.php, question preview).
 * Moodle runs on any domain, so this adapter detects the page by its markup:
 * <form id="responseform"> with ".que" blocks.
 *
 * Supported: multichoice (one / many), true-false, short answer, numerical,
 * calculated, essay (plain textarea, Atto, TinyMCE), matching, select-missing-
 * words (gapselect) and embedded answers (cloze) — every select, text field or
 * radio group becomes its own part. Drag-and-drop, ordering and file uploads
 * are reported as manual questions.
 */
(() => {
  "use strict";
  const E = globalThis.EzEx;
  const D = globalThis.EzExDom;
  if (!E || !D || !globalThis.EzExSites) return;
  const { text, normalize } = E;
  const UNSUPPORTED_TYPES = {
    ddwtos: "Перетаскивание в текст заполняется вручную",
    ddimageortext: "Перетаскивание на изображение заполняется вручную",
    ddmarker: "Перетаскивание маркеров заполняется вручную",
    ordering: "Упорядочивание заполняется вручную",
    gapfill: "Перетаскивание слов заполняется вручную",
    drawing: "Рисунок выполняется вручную",
  };
  const NUMERIC_TYPES =
    /\b(?:numerical|calculated|calculatedsimple|calculatedmulti)\b/;

  function form() {
    return (
      document.getElementById("responseform") ||
      document.querySelector('form[action*="/mod/quiz/processattempt.php"]')
    );
  }
  function detect(doc = document) {
    const responseForm =
      doc.getElementById("responseform") ||
      doc.querySelector('form[action*="/mod/quiz/processattempt.php"]');
    return Boolean(responseForm?.querySelector(".que"));
  }
  const roots = () => [...(form()?.querySelectorAll(".que") || [])];
  const rawId = (root) => text(root.id) || "";
  function qtextElement(root) {
    return root.querySelector(".qtext") || root.querySelector(".formulation");
  }
  /** Question text with every gap replaced by a numbered marker. */
  function questionText(root, gaps = []) {
    const source = qtextElement(root);
    if (!source) return "";
    const copy = source.cloneNode(true);
    const originals = [
      ...source.querySelectorAll("select, input:not([type=hidden]), textarea"),
    ];
    [
      ...copy.querySelectorAll("select, input:not([type=hidden]), textarea"),
    ].forEach((node, index) => {
      const gap = gaps.indexOf(originals[index]);
      node.replaceWith(
        document.createTextNode(gap >= 0 ? ` [${gap + 1}] ` : " ___ "),
      );
    });
    copy
      .querySelectorAll(
        ".accesshide, .sr-only, .visually-hidden, script, style",
      )
      .forEach((node) => node.remove());
    return text(copy.textContent)
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ");
  }
  const titleOf = (root) => questionText(root);
  function formTitle() {
    return (
      text(
        document.querySelector(".page-header-headings h1, #page-header h1, h1")
          ?.textContent,
      ) || document.title
    );
  }
  function qtype(root) {
    const known = [
      "multichoiceset",
      "multichoice",
      "truefalse",
      "shortanswer",
      "numerical",
      "calculatedsimple",
      "calculatedmulti",
      "calculated",
      "essay",
      "match",
      "randomsamatch",
      "gapselect",
      "multianswer",
      "description",
      ...Object.keys(UNSUPPORTED_TYPES),
    ];
    return known.find((type) => root.classList.contains(type)) || "";
  }
  function relevantControls(root) {
    const scope = root.querySelector(".formulation") || root;
    return [
      ...scope.querySelectorAll(
        'input[type="radio"], input[type="checkbox"], input[type="text"], input[type="number"], input:not([type]), select, textarea',
      ),
    ].filter(
      (el) =>
        !/:(?:sequencecheck|flagged|-submit)$/.test(el.name || "") &&
        !(el.type === "radio" && el.value === "-1") &&
        !el.closest(".im-controls, .submitbtns, .questionflag"),
    );
  }
  function optionLabel(input) {
    const pieces = [];
    for (const id of text(input.getAttribute("aria-labelledby")).split(/\s+/))
      if (id) pieces.push(document.getElementById(id));
    const byFor = input.id
      ? [...document.querySelectorAll("label")].find(
          (label) => label.htmlFor === input.id,
        )
      : null;
    const candidates = [
      ...pieces,
      byFor,
      input.closest("label"),
      input.closest(".r0, .r1, .option, .choice, li"),
    ].filter(Boolean);
    for (const element of candidates) {
      const copy = element.cloneNode(true);
      copy
        .querySelectorAll(
          ".answernumber, .accesshide, .sr-only, input, script, style",
        )
        .forEach((node) => node.remove());
      const value = text(copy.textContent).replace(/\u00a0/g, " ");
      if (value) return value;
      const img = element.querySelector("img");
      if (img) return text(img.alt) || "Изображение " + (input.value || "");
    }
    return text(input.getAttribute("aria-label") || input.value);
  }
  /** Splits a question into answerable parts (one group per field). */
  function groups(root) {
    const controls = relevantControls(root);
    const result = [];
    const byName = new Map();
    for (const control of controls) {
      if (control.type === "radio") {
        const key = "radio:" + control.name;
        if (!byName.has(key)) {
          const group = { kind: "single_choice", key, controls: [] };
          byName.set(key, group);
          result.push(group);
        }
        byName.get(key).controls.push(control);
      } else if (control.type === "checkbox") {
        // Checkboxes of one answer block form a single multiple-choice part.
        const block =
          control.closest(".answer, .subquestion, .formulation") || root;
        const key = "checkbox:" + (block.id || result.length);
        let group = [...byName.values()].find(
          (item) => item.block === block && item.kind === "multi_choice",
        );
        if (!group) {
          group = { kind: "multi_choice", key, block, controls: [] };
          byName.set(key + ":" + result.length, group);
          result.push(group);
        }
        group.controls.push(control);
      } else if (control.tagName === "SELECT") {
        result.push({
          kind: "single_choice",
          key: "select:" + control.name,
          controls: [control],
        });
      } else {
        result.push({
          kind: "text",
          key: "text:" + control.name,
          controls: [control],
        });
      }
    }
    return result;
  }
  function editorFor(root) {
    const atto = root.querySelector(
      '.editor_atto_content[contenteditable="true"], [contenteditable="true"][role="textbox"]',
    );
    if (atto) return atto;
    for (const frame of root.querySelectorAll("iframe")) {
      try {
        const body = frame.contentDocument?.body;
        if (body?.isContentEditable) return body;
      } catch {
        /* Cross-origin editors cannot be filled. */
      }
    }
    return null;
  }
  function images(root) {
    return [...root.querySelectorAll(".formulation img")]
      .filter((img) => {
        const src = img.currentSrc || img.src;
        return (
          /^https?:/.test(src) &&
          !img.closest(".questionflag, .im-controls") &&
          !/\/(?:theme|pix)\//.test(new URL(src, location.href).pathname) &&
          (img.naturalWidth || img.width || 16) > 15
        );
      })
      .map((img) => {
        const option = img.closest(
          ".r0, .r1, label, [data-region='answer-label']",
        );
        const control =
          option?.querySelector(
            'input[type="radio"], input[type="checkbox"]',
          ) ||
          (option?.id
            ? document.querySelector(
                `[aria-labelledby~="${CSS.escape(option.id)}"]`,
              )
            : null);
        return {
          url: img.currentSrc || img.src,
          altText: text(img.alt),
          choiceText: control ? optionLabel(control) : "",
          // Moodle files need the user's session: read them in the page.
          inPage: new URL(img.currentSrc || img.src).origin === location.origin,
        };
      });
  }
  function partTitle(root, group, index, gapControls) {
    const control = group.controls[0];
    const row = control.closest("tr");
    const rowText = row?.querySelector("td.text, th.text, .text");
    if (rowText) return text(rowText.textContent);
    const gap = gapControls.indexOf(control);
    if (gap >= 0) return "пропуск [" + (gap + 1) + "]";
    return "часть " + (index + 1);
  }
  function describe(root, order) {
    const type = qtype(root);
    const id = "moodle:" + (rawId(root) || "q" + order);
    const all = groups(root);
    const gapControls = [
      ...(qtextElement(root)?.querySelectorAll(
        "select, input:not([type=hidden]), textarea",
      ) || []),
    ];
    const baseTitle =
      questionText(root, gapControls) || "Вопрос " + (order + 1);
    const editor = type === "essay" ? editorFor(root) : null;
    const base = {
      subtitle: text(root.querySelector(".prompt")?.textContent),
      order,
      images: images(root),
      constraints: { moodleType: type || "unknown" },
    };
    if (UNSUPPORTED_TYPES[type] || root.querySelector('input[type="file"]'))
      return [
        {
          ...base,
          id,
          title: baseTitle,
          kind: "unsupported",
          choices: [],
          unsupportedReason:
            UNSUPPORTED_TYPES[type] || "Загрузка файла выполняется вручную",
        },
      ];
    if (type === "description" || (!all.length && !editor)) return [];
    if (editor || (type === "essay" && all.length))
      return [
        {
          ...base,
          id,
          title: baseTitle,
          kind: "text",
          choices: [],
          answerFormat: "",
          constraints: { ...base.constraints, essay: true },
        },
      ];
    const parts = all.map((group, index) => {
      const choices =
        group.kind === "text"
          ? []
          : group.controls[0].tagName === "SELECT"
            ? D.selectOptions(group.controls[0]).map((o) => text(o.textContent))
            : group.controls.map(optionLabel);
      let kind = group.kind;
      let reason = "";
      if (kind !== "text" && E.unique(choices).length !== choices.length) {
        kind = "unsupported";
        reason = "У вариантов одинаковые подписи";
      }
      if (
        kind !== "text" &&
        choices.length < 2 &&
        group.kind !== "multi_choice"
      ) {
        kind = "unsupported";
        reason = "Недостаточно вариантов ответа";
      }
      return {
        ...base,
        id: all.length > 1 ? id + ":" + group.key : id,
        title:
          all.length > 1
            ? baseTitle + " — " + partTitle(root, group, index, gapControls)
            : baseTitle,
        kind,
        choices: E.unique(choices),
        answerFormat:
          group.kind === "text" && NUMERIC_TYPES.test(type) ? "number" : "",
        unsupportedReason: reason,
        // Pictures belong to the whole question: attach them once.
        images: index === 0 ? base.images : [],
      };
    });
    return parts;
  }
  async function getSchema() {
    const questions = [];
    roots().forEach((root) => {
      for (const part of describe(root, questions.length)) questions.push(part);
    });
    const cmid = new URL(location.href).searchParams.get("cmid");
    const attempt = new URL(location.href).searchParams.get("attempt");
    return {
      formId:
        "moodle:" +
        location.host +
        ":" +
        (cmid || attempt || location.pathname) +
        ":" +
        (new URL(location.href).searchParams.get("page") || "0"),
      formTitle: formTitle(),
      locale: document.documentElement.lang || "ru",
      sourceUrl: location.href,
      questions,
    };
  }
  function locate(question) {
    const [, queId, ...rest] = question.id.split(":");
    const root = document.getElementById(queId);
    if (!root || !root.classList.contains("que")) return null;
    const key = rest.join(":");
    const all = groups(root);
    const group = key ? all.find((item) => item.key === key) : all[0];
    return { root, group, editor: editorFor(root) };
  }
  function rootFor(question) {
    return locate(question)?.root || null;
  }
  function alreadyFilled(question) {
    const found = locate(question);
    if (!found) return false;
    const { group, editor } = found;
    if (question.constraints?.essay)
      return Boolean(
        text(editor ? editor.textContent : group?.controls[0]?.value),
      );
    if (!group) return false;
    return group.controls.some((control) =>
      control.tagName === "SELECT"
        ? D.selectOptions(control).some((o) => o.value === control.value)
        : control.type === "radio" || control.type === "checkbox"
          ? control.checked
          : Boolean(text(control.value)),
    );
  }
  async function fill(question, answer) {
    const found = locate(question);
    if (!found) return false;
    const fresh = () => locate(question);
    if (question.kind === "text") {
      if (found.editor) {
        const ok = await D.fillTextControl(
          found.editor,
          answer.answerText,
          () => fresh()?.editor,
        );
        // Keep the hidden textarea in sync for editors that read it on submit.
        const hidden = found.root.querySelector("textarea");
        if (ok && hidden) D.setNativeValue(hidden, answer.answerText);
        return ok;
      }
      return D.fillTextControl(
        found.group?.controls[0],
        answer.answerText,
        () => fresh()?.group?.controls[0],
      );
    }
    const group = found.group;
    if (!group) return false;
    if (group.controls[0].tagName === "SELECT")
      return D.fillSelect(() => fresh()?.group?.controls[0], answer.choiceText);
    const controls = () => fresh()?.group?.controls || [];
    if (question.kind === "multi_choice")
      return D.fillCheckboxes(controls, answer.choiceTexts, optionLabel);
    return D.fillRadio(controls, answer.choiceText, optionLabel);
  }
  function matchesAnswer(question, answer) {
    const found = locate(question);
    if (!found?.group && !found?.editor) return false;
    if (question.kind === "text") {
      const value = found.editor
        ? found.editor.textContent
        : found.group.controls[0].value;
      return normalize(value) === normalize(answer.answerText);
    }
    const controls = found.group.controls;
    if (controls[0].tagName === "SELECT")
      return (
        normalize(controls[0].selectedOptions[0]?.textContent) ===
        normalize(answer.choiceText)
      );
    const wanted =
      question.kind === "multi_choice"
        ? answer.choiceTexts
        : [answer.choiceText];
    return controls.every(
      (control) =>
        control.checked ===
        wanted.some(
          (value) => normalize(value) === normalize(optionLabel(control)),
        ),
    );
  }

  EzExSites.register({
    id: "moodle",
    name: "Moodle",
    isForms: true,
    priority: 5,
    detect,
    roots,
    rawId,
    titleOf,
    formTitle,
    getSchema,
    rootFor,
    alreadyFilled,
    fill,
    matchesAnswer,
  });
})();
