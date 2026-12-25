/*
 * DOM helpers shared by every site adapter (sites/<site>/<site>.js).
 * Nothing here knows about a particular website.
 */
(() => {
  "use strict";
  if (globalThis.EzExDom) return;
  const E = globalThis.EzEx;
  const { text, normalize } = E;

  function isVisible(element) {
    return (
      Boolean(element?.getClientRects().length) &&
      getComputedStyle(element).visibility !== "hidden"
    );
  }
  function plain(value) {
    const doc = new DOMParser().parseFromString(text(value), "text/html");
    return text(doc.body.textContent).replace(/\u00a0/g, " ");
  }
  function shortHash(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++)
      hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(36);
  }
  function checked(input) {
    return (
      input.checked === true || input.getAttribute("aria-checked") === "true"
    );
  }
  function disabled(input) {
    return (
      !input ||
      input.disabled ||
      input.getAttribute("aria-disabled") === "true" ||
      Boolean(input.closest?.("fieldset[disabled], [inert]"))
    );
  }
  const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Visible text of an element without screen-reader-only helper text. */
  function visibleText(element) {
    if (!element) return "";
    const copy = element.cloneNode(true);
    copy
      .querySelectorAll(
        ".accesshide, .sr-only, .visually-hidden, script, style, input, select, textarea",
      )
      .forEach((node) => node.remove());
    return text(copy.textContent).replace(/\u00a0/g, " ");
  }

  function setNativeValue(input, value) {
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : input instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  /** Puts text into an input, textarea or contenteditable and verifies it. */
  async function fillTextControl(input, value, fresh = () => input) {
    if (!input || disabled(input) || input.readOnly || !text(value))
      return false;
    if (input.isContentEditable) {
      input.focus?.();
      input.textContent = value;
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: value,
        }),
      );
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } else setNativeValue(input, value);
    await settle();
    const current = fresh();
    if (!current) return false;
    const actual = current.isContentEditable
      ? current.textContent
      : current.value;
    return (
      text(actual) === text(value) &&
      (!current.checkValidity || current.checkValidity())
    );
  }

  /** Exactly one control whose label equals the value; never a fuzzy guess. */
  function matchingControl(controls, value, labelOf) {
    const target = normalize(value);
    if (!target) return null;
    const exact = controls.filter(
      (input) => text(labelOf(input)) === text(value),
    );
    if (exact.length === 1) return exact[0];
    const matches = controls.filter(
      (input) => normalize(labelOf(input)) === target,
    );
    if (matches.length === 1) return matches[0];
    const byValue = controls.filter(
      (input) => text(input.value) && normalize(input.value) === target,
    );
    return byValue.length === 1 ? byValue[0] : null;
  }

  async function fillRadio(getControls, value, labelOf) {
    const controls = getControls();
    if (!controls.length) return false;
    const target = matchingControl(controls, value, labelOf);
    if (!target || disabled(target)) return false;
    if (!checked(target)) target.click();
    await settle();
    const current = matchingControl(getControls(), value, labelOf);
    return Boolean(current) && checked(current);
  }

  async function fillCheckboxes(getControls, values, labelOf) {
    const controls = getControls();
    const targets = values.map((value) =>
      matchingControl(controls, value, labelOf),
    );
    if (!targets.length || targets.some((c) => !c || disabled(c))) return false;
    const desired = new Set(targets);
    if (controls.some((c) => disabled(c) && checked(c) !== desired.has(c)))
      return false;
    for (const original of controls) {
      const current = getControls();
      const control = matchingControl(current, labelOf(original), labelOf);
      if (!control) return false;
      const shouldSelect = values.some(
        (value) => matchingControl(current, value, labelOf) === control,
      );
      if (checked(control) !== shouldSelect) {
        if (disabled(control)) return false;
        control.click();
        await settle();
      }
    }
    const fresh = getControls();
    return (
      fresh.length > 0 &&
      fresh.every(
        (control) =>
          checked(control) ===
          values.some(
            (value) => matchingControl(fresh, value, labelOf) === control,
          ),
      )
    );
  }

  /** Real options of a <select>: placeholders such as "Choose…" are skipped. */
  function selectOptions(select) {
    return [...select.options].filter(
      (option, index) =>
        !option.disabled &&
        option.value !== "" &&
        !(index === 0 && option.value === "0" && select.options.length > 1),
    );
  }

  async function fillSelect(getSelect, value) {
    const select = getSelect();
    if (!select || disabled(select)) return false;
    const options = selectOptions(select);
    let matches = options.filter((o) => text(o.textContent) === text(value));
    if (!matches.length)
      matches = options.filter(
        (o) => normalize(o.textContent) === normalize(value),
      );
    if (matches.length !== 1) return false;
    setNativeValue(select, matches[0].value);
    await settle();
    return getSelect()?.value === matches[0].value;
  }

  globalThis.EzExDom = Object.freeze({
    isVisible,
    plain,
    shortHash,
    checked,
    disabled,
    settle,
    visibleText,
    setNativeValue,
    fillTextControl,
    matchingControl,
    fillRadio,
    fillCheckboxes,
    selectOptions,
    fillSelect,
  });
})();
