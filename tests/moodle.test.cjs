const { test } = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const fs = require("node:fs");
const path = require("node:path");
const E = require("../core/shared.js");
const read = (file) =>
  fs.readFileSync(path.join(__dirname, "..", file), "utf8");

// Markup follows Moodle 4.x quiz attempt pages (mod/quiz/attempt.php).
const radio = (q, i, text, extra = "") =>
  `<div class="r${i % 2}"><input type="radio" name="${q}_answer" value="${i}" id="${q}_answer${i}" aria-labelledby="${q}_answer${i}_label" ${extra}><div class="d-flex w-auto" id="${q}_answer${i}_label" data-region="answer-label"><span class="answernumber">${"abcd"[i]}. </span><div class="flex-fill ms-1">${text}</div></div></div>`;
const check = (q, i, text) =>
  `<div class="r${i % 2}"><input type="hidden" name="${q}_choice${i}" value="0"><input type="checkbox" name="${q}_choice${i}" value="1" id="${q}_choice${i}" aria-labelledby="${q}_choice${i}_label"><div class="d-flex w-auto" id="${q}_choice${i}_label" data-region="answer-label"><span class="answernumber">${"abcd"[i]}. </span><div class="flex-fill ms-1">${text}</div></div></div>`;
const que = (id, type, qtext, answer) =>
  `<div id="question-7-${id}" class="que ${type} deferredfeedback notyetanswered"><div class="info"><h3 class="no">Вопрос <span class="qno">${id}</span></h3></div><div class="content"><div class="formulation clearfix"><h4 class="accesshide">Текст вопроса</h4><input type="hidden" name="q7:${id}_:sequencecheck" value="1"><div class="qtext">${qtext}</div>${answer}</div></div></div>`;
const html = `<div class="page-header-headings"><h1>Итоговый тест</h1></div>
<form id="responseform" action="https://moodle.example.edu/mod/quiz/processattempt.php?cmid=5" method="post">
${que(
  1,
  "multichoice",
  "<p>Столица Франции?</p>",
  `<div class="ablock"><div class="prompt">Выберите один ответ:</div><div class="answer">${radio("q7:1", 0, "Лион")}${radio("q7:1", 1, "Париж")}${radio("q7:1", 2, "Марсель")}</div><div><input type="radio" name="q7:1_answer" value="-1" class="sr-only"></div></div>`,
)}
${que(
  2,
  "multichoice",
  "<p>Простые числа</p>",
  `<div class="ablock"><div class="answer">${check("q7:2", 0, "2")}${check("q7:2", 1, "4")}${check("q7:2", 2, "5")}</div></div>`,
)}
${que(
  3,
  "truefalse",
  "<p>Земля круглая</p>",
  `<div class="ablock"><div class="answer">${radio("q7:3", 0, "Верно")}${radio("q7:3", 1, "Неверно")}</div></div>`,
)}
${que(
  4,
  "numerical",
  "<p>2 + 2 = ?</p>",
  `<div class="ablock"><label for="q7:4_answer">Ответ:</label><span class="answer"><input type="text" name="q7:4_answer" id="q7:4_answer" size="30"></span></div>`,
)}
${que(
  5,
  "match",
  "<p>Сопоставьте</p>",
  `<table class="answer"><tbody><tr class="r0"><td class="text"><p>Кошка</p></td><td class="control"><select name="q7:5_sub0" id="menuq7:5_sub0"><option value="0">Выбрать...</option><option value="1">Мяу</option><option value="2">Гав</option></select></td></tr><tr class="r1"><td class="text"><p>Собака</p></td><td class="control"><select name="q7:5_sub1" id="menuq7:5_sub1"><option value="0">Выбрать...</option><option value="1">Мяу</option><option value="2">Гав</option></select></td></tr></tbody></table>`,
)}
${que(
  6,
  "ddwtos",
  "<p>Перетащите</p>",
  `<input type="hidden" name="q7:6_p1" value="0">`,
)}
${que(
  7,
  "essay",
  '<p>Опишите <img src="https://moodle.example.edu/pluginfile.php/1/question/questiontext/pic.png" alt="схема" width="200"></p>',
  `<div class="ablock"><div class="answer"><textarea name="q7:7_answer" id="q7:7_answer"></textarea></div></div>`,
)}
${que(8, "description", "<p>Просто текст</p>", "")}
</form>`;

function fixture(settings = {}, cached = null) {
  const dom = new JSDOM(html, {
    url: "https://moodle.example.edu/mod/quiz/attempt.php?attempt=12&cmid=5",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  let listener;
  const requests = [];
  w.HTMLElement.prototype.getClientRects = function () {
    return this.closest("[hidden]") ? [] : [{ width: 100, height: 20 }];
  };
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.CSS = { escape: (value) => value.replace(/[^\w-]/g, "\\$&") };
  w.Response = Response;
  w.TextEncoder = TextEncoder;
  w.fetch = async () =>
    new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "content-type": "image/png" },
    });
  const answers = (schema) =>
    schema.questions.map((q) => {
      const pick = {
        "Столица Франции?": { choiceText: "Париж" },
        "Простые числа": { choiceTexts: ["2", "5"] },
        "Земля круглая": { choiceText: "Верно" },
        "2 + 2 = ?": { answerText: "4" },
        "Сопоставьте — Кошка": { choiceText: "Мяу" },
        "Сопоставьте — Собака": { choiceText: "Гав" },
      }[q.title] || { answerText: "Эссе про схему" };
      return {
        id: q.id,
        answerText: "",
        choiceText: "",
        choiceTexts: [],
        ...pick,
      };
    });
  let saved = cached;
  w.chrome = {
    runtime: {
      onMessage: {
        addListener(fn) {
          listener = fn;
        },
      },
      async sendMessage(message) {
        requests.push(message);
        if (message.type === "GET_CONFIG")
          return {
            ok: true,
            data: { ...E.DEFAULTS, ...settings, hasApiKey: true },
          };
        if (message.type === "GET_FORM_CACHE") return { ok: true, data: saved };
        if (message.type === "GENERATE_ANSWERS") {
          saved = { answers: answers(message.payload.schema), model: "m" };
          return {
            ok: true,
            data: { ...saved, requestCount: 1, cached: false },
          };
        }
        return { ok: true, data: true };
      },
    },
    storage: { onChanged: { addListener() {} } },
  };
  for (const file of [
    "core/shared.js",
    "core/locale.js",
    "core/theme.js",
    "content/dom.js",
    "content/registry.js",
    "sites/microsoft-forms/microsoft-forms.js",
    "sites/google-forms/google-forms.js",
    "sites/moodle/moodle.js",
    "content/content.js",
  ])
    w.eval(read(file));
  const send = (type, payload = {}) =>
    new Promise((resolve, reject) => {
      const keep = listener({ type, payload }, {}, (response) =>
        response.ok
          ? resolve(response.data)
          : reject(new Error(response.error)),
      );
      if (!keep) resolve(undefined);
    });
  return { w, send, requests };
}

test("Moodle is detected on any domain and every question type is read", async (t) => {
  const f = fixture();
  t.after(() => f.w.close());
  const probe = await f.send("FRAME_PROBE");
  assert.equal(probe.site, "moodle");
  assert.equal(probe.title, "Итоговый тест");
  const schema = await f.w.EzExSites.detect().getSchema();
  const byTitle = Object.fromEntries(schema.questions.map((q) => [q.title, q]));
  assert.deepEqual(
    [...byTitle["Столица Франции?"].choices],
    ["Лион", "Париж", "Марсель"],
  );
  assert.equal(byTitle["Столица Франции?"].kind, "single_choice");
  assert.equal(byTitle["Простые числа"].kind, "multi_choice");
  assert.equal(byTitle["2 + 2 = ?"].answerFormat, "number");
  assert.deepEqual([...byTitle["Сопоставьте — Кошка"].choices], ["Мяу", "Гав"]);
  assert.equal(byTitle["Перетащите"].kind, "unsupported");
  assert.equal(byTitle["Опишите"].kind, "text");
  assert.equal(byTitle["Опишите"].images[0].inPage, true);
  assert.equal(
    schema.questions.some((q) => q.title === "Просто текст"),
    false,
  );
});

test("Moodle run fills radios, checkboxes, numbers, matching and essays", async (t) => {
  const f = fixture();
  t.after(() => f.w.close());
  const result = await f.send("FRAME_ACTION", { action: "run" });
  const doc = f.w.document;
  assert.equal(result.stats.filled, 7);
  assert.equal(result.unsupportedCount, 1);
  assert.equal(doc.getElementById("q7:1_answer1").checked, true);
  assert.deepEqual(
    [0, 1, 2].map((i) => doc.getElementById("q7:2_choice" + i).checked),
    [true, false, true],
  );
  assert.equal(doc.getElementById("q7:3_answer0").checked, true);
  assert.equal(doc.getElementById("q7:4_answer").value, "4");
  assert.equal(doc.getElementById("menuq7:5_sub0").value, "1");
  assert.equal(doc.getElementById("menuq7:5_sub1").value, "2");
  assert.equal(doc.getElementById("q7:7_answer").value, "Эссе про схему");
  // The picture is read with the page session and sent as data.
  const generate = f.requests.find((m) => m.type === "GENERATE_ANSWERS");
  const essay = generate.payload.schema.questions.find(
    (q) => q.title === "Опишите",
  );
  assert.equal(essay.images[0].mimeType, "image/png");
  assert.ok(essay.images[0].data.length > 0);
});

test("sequential mode prepares answers first, then inserts one per press", async (t) => {
  const f = fixture({ answerMode: "sequential" });
  t.after(() => f.w.close());
  const prepared = await f.send("FRAME_ACTION", { action: "run" });
  assert.equal(prepared.stats, null);
  assert.equal(f.w.document.getElementById("q7:1_answer1").checked, false);
  const first = await f.send("FRAME_ACTION", { action: "next" });
  assert.equal(first.stats.filled, 1);
  assert.equal(f.w.document.getElementById("q7:1_answer1").checked, true);
  assert.equal(f.w.document.getElementById("q7:4_answer").value, "");
  const second = await f.send("FRAME_ACTION", { action: "next" });
  assert.equal(second.stats.filled, 1);
  assert.equal(second.stats.skipped, 1);
});

test("images can be switched off: only their description is sent", async (t) => {
  const f = fixture({ sendImages: false });
  t.after(() => f.w.close());
  await f.send("FRAME_ACTION", { action: "generate" });
  const generate = f.requests.find((m) => m.type === "GENERATE_ANSWERS");
  const essay = generate.payload.schema.questions.find(
    (q) => q.title === "Опишите",
  );
  assert.equal(essay.images.length, 0);
  assert.match(essay.subtitle, /схема/);
});

test("page shortcuts: Ctrl+Alt works despite AltGr, bare keys wait for free focus", async (t) => {
  const f = fixture({
    shortcuts: {
      ...E.DEFAULT_SHORTCUTS,
      pause: "Ctrl+Alt+KeyP",
      indicator: "F8",
    },
  });
  t.after(() => f.w.close());
  await f.send("FRAME_PROBE");
  await new Promise((resolve) => setTimeout(resolve, 10));
  const press = (target, init) => {
    const event = new f.w.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    event.getModifierState = (key) =>
      key === "AltGraph" && init.ctrlKey && init.altKey;
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const body = f.w.document.body;
  assert.equal(
    press(body, { code: "KeyP", key: "p", ctrlKey: true, altKey: true }),
    true,
  );
  assert.ok(f.requests.some((m) => m.type === "TOGGLE_ENABLED"));
  const field = f.w.document.getElementById("q7:4_answer");
  assert.equal(press(field, { code: "F8", key: "F8" }), false);
  assert.equal(press(body, { code: "F8", key: "F8" }), true);
  assert.ok(f.requests.some((m) => m.type === "TOGGLE_INDICATOR"));
});

test("any key can be bound with a modifier; F-keys and numpad alone", () => {
  const ev = (code, mods = {}) => E.shortcutFromEvent({ code, ...mods });
  assert.equal(ev("Delete", { ctrlKey: true }), "Ctrl+Delete");
  assert.equal(ev("Backspace", { altKey: true }), "Alt+Backspace");
  assert.equal(ev("BracketLeft", { ctrlKey: true }), "Ctrl+BracketLeft");
  assert.equal(ev("F8"), "F8");
  assert.equal(ev("F2", { shiftKey: true }), "Shift+F2");
  assert.equal(ev("NumpadAdd"), "NumpadAdd");
  assert.equal(ev("KeyQ"), "");
  assert.equal(ev("KeyQ", { shiftKey: true }), "");
  assert.equal(E.shortcutLabel("Ctrl+BracketLeft"), "Ctrl + [");
  assert.equal(E.shortcutLabel("Ctrl+Shift+KeyY"), "Ctrl + Shift + Y");
  assert.equal(
    E.shortcutProblem({ key: "Shift", code: "ShiftLeft" }),
    "modifier",
  );
  assert.equal(E.shortcutProblem({ key: "q", code: "KeyQ" }), "modifiers");
  assert.equal(E.shortcutReserved("Alt+Shift+KeyI"), true);
  // Old default that opens the browser feedback dialog is migrated.
  assert.equal(
    E.sanitizeConfig({ shortcuts: { indicator: "Alt+Shift+KeyI" } }).shortcuts
      .indicator,
    "Alt+Shift+KeyH",
  );
  assert.deepEqual(
    E.sanitizeSites(["moodle.example.edu", "https://a.b/x?y", "bad"]),
    ["https://moodle.example.edu", "https://a.b"],
  );
});
