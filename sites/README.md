# Сайты (адаптеры)

Каждая папка здесь — один сайт. Ядро (`content/content.js`) ничего не знает о вёрстке
конкретного сайта: оно спрашивает реестр (`content/registry.js`), какой адаптер подходит
странице, и работает через него.

| Папка              | Сайт                                     | Как распознаётся                                         |
| ------------------ | ---------------------------------------- | -------------------------------------------------------- |
| `microsoft-forms/` | Microsoft Forms, Teams (задания, iframe) | по адресу (`forms.office.com`, `teams.microsoft.com`, …) |
| `google-forms/`    | Google Forms                             | по адресу `docs.google.com/forms/.../viewform`           |
| `moodle/`          | Moodle (любой домен)                     | по разметке: `<form id="responseform">` с блоками `.que` |

## Как добавить новый сайт

1. Создайте папку `sites/<имя>/` и файл `sites/<имя>/<имя>.js`.
2. Зарегистрируйте адаптер:

```js
(() => {
  "use strict";
  const E = globalThis.EzEx; // общие функции (core/shared.js)
  const D = globalThis.EzExDom; // помощники DOM (content/dom.js)
  if (!E || !D || !globalThis.EzExSites) return;

  EzExSites.register({
    id: "my-site",
    name: "Мой сайт",
    isForms: true, // страница с тестом (выше приоритет при выборе фрейма)
    priority: 5, // чем больше, тем раньше проверяется detect
    detect: (doc, loc) => loc.hostname === "quiz.example.com",
    roots: () => [...document.querySelectorAll(".question")], // блоки вопросов
    rawId: (root) => root.id, // стабильный id блока
    titleOf: (root) => root.querySelector("h3")?.textContent || "",
    formTitle: () => document.title,
    // Схема: { formId, formTitle, locale, sourceUrl, questions: [...] }
    // Вопрос: { id, title, subtitle, kind, choices, order, images,
    //           answerFormat, constraints, unsupportedReason }
    // kind: "single_choice" | "multi_choice" | "text" | "unsupported"
    // images: [{ url, altText, choiceText, inPage }] — inPage: true, если
    //          картинку можно скачать только с cookies сайта.
    async getSchema() {
      /* ... */
    },
    rootFor: (question) => document.getElementById(/* ... */),
    alreadyFilled: (question, root) => false,
    // answer: { answerText, choiceText, choiceTexts } — true, если вставлено
    async fill(question, answer, shouldContinue) {
      /* ... */
    },
    // Необязательно: повторная проверка после вставки всех ответов.
    matchesAnswer: (question, answer) => true,
  });
})();
```

3. Добавьте файл в список `content_scripts[0].js` во **всех трёх** манифестах
   (`manifest.json`, `manifest.chrome.json`, `manifest.firefox.json`) — перед
   `content/content.js` — и в `CONTENT_FILES` в `background/background.js`.
   `npm run check` проверит, что списки совпадают.
4. Если у сайта постоянный адрес, добавьте его в `matches` и `host_permissions`.
   Если адрес у каждой организации свой (как у Moodle), ничего добавлять не нужно:
   пользователь добавит адрес в настройках («Свои сайты»), либо ezEx внедрится по
   браузерной клавише «Заполнить тест» или из меню.
5. Напишите тест в `tests/` с фрагментом реальной разметки (см. `tests/moodle.test.cjs`).

Готовые помощники в `content/dom.js`: `fillRadio`, `fillCheckboxes`, `fillSelect`,
`fillTextControl`, `matchingControl`, `selectOptions`, `isVisible`, `visibleText`.
Варианты сопоставляются только точно (с нормализацией пробелов и регистра) —
никаких догадок.
