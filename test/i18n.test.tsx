// Flat Field & Dark Frame in the interface's language (Safelight 3.2.11, #326).
// Its text is keyed by the English: the panel and the library window read it
// through api.i18n, the controller words the photo's status with api.i18n.t,
// and what it registers (the panel's and the window's titles) Safelight
// translates under the same keys. Every locale file translates every key the
// extension shows; en.json holds only the English plural forms.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BLUR_LABELS } from "../src/controller";
import { UNSUPPORTED } from "../src/frame";
import { activate, deactivate, matchedMessage } from "../src/index";
import { makeLibraryWindow } from "../src/LibraryWindow";
import { NOTES } from "../src/library";
import { makePanel } from "../src/Panel";
import { choicePatch } from "../src/params";
import { NOT_RAW } from "../src/resolve";
import { initRuntime } from "../src/rt";
import { BLOCKED_NOTE } from "../src/storage";
import manifest from "../safelight.json";
import { fakeApi, memoryStore, type Message } from "./support/fake-api";
import { controllerOn, file, io, settle, withFile } from "./support/calibration";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = join(ROOT, "locales");
const locale = (code: string): Record<string, Message> => JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const forms = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message).filter((f): f is string => typeof f === "string"));
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

afterEach(cleanup);

/** The literal keys the source passes to a translator: t("…"), this.t("…"), host.i18n.t("…"). */
function literalKeys(): string[] {
  const src = join(ROOT, "src");
  return readdirSync(src)
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts"))
    .flatMap((f) => [...readFileSync(join(src, f), "utf8").matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string));
}

/** Every key the extension shows: what it registers, the text it keeps in
 *  English and translates where it is shown, every literal key, and what the
 *  panel and the window ask for with a master in the library. */
async function shownKeys(): Promise<Set<string>> {
  const keys = new Set<string>([manifest.name, ...literalKeys(), NOT_RAW, BLOCKED_NOTE, ...Object.values(NOTES), ...Object.values(UNSUPPORTED), ...Object.values(BLUR_LABELS)]);
  const registered = fakeApi();
  activate(registered.api);
  await settle();
  for (const p of registered.panels) keys.add(p.title);
  for (const w of registered.windows) keys.add(w.title);
  for (const m of registered.menus) {
    if (typeof m.label === "string") keys.add(m.label);
    else for (const ids of [["a"], ["a", "b"]]) m.label(ids);
  }
  for (const k of registered.keys) keys.add(k);
  deactivate();

  const rig = fakeApi(choicePatch({ dark: true, flat: true }), [withFile()]);
  initRuntime(rig.api);
  const c = controllerOn(rig.api, { io: io("dark"), store: memoryStore() });
  await c.start();
  await c.addMaster("dark", [file("d1.nef"), file("d2.nef")]);
  await settle();
  render(React.createElement(makePanel(c)));
  render(React.createElement(makeLibraryWindow(c)));
  c.stop();
  for (const k of rig.keys) keys.add(k);
  return keys;
}

describe("Flat Field & Dark Frame in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", async () => {
    const keys = [...(await shownKeys())].sort();
    for (const code of manifest.languages.available.filter((c) => c !== "en")) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) for (const form of forms(table[k])) expect(placeholders(form), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("gives English only the plural forms of keys it shows", async () => {
    const keys = await shownKeys();
    for (const [k, message] of Object.entries(locale("en"))) {
      expect(keys.has(k), k).toBe(true);
      expect(typeof message, k).toBe("object");
      for (const form of forms(message)) expect(placeholders(form), k).toEqual(placeholders(k));
    }
  });

  it("words the panel and the photo's status in the language in use, and keeps Undo's step names in English", async () => {
    const fr = locale("fr");
    const rig = fakeApi(choicePatch({ dark: true, flat: true }), [withFile()], { language: "fr", messages: fr });
    initRuntime(rig.api);
    const c = controllerOn(rig.api, { io: io("dark"), store: memoryStore() });
    await c.start();
    const view = render(React.createElement(makePanel(c)));
    expect(view.getByText(String(fr["Dark frame"]))).toBeTruthy();
    expect(view.getByText(String(fr["Flat field"]))).toBeTruthy();
    expect(view.container.textContent).toContain(String(fr["No dark frame from the {camera} yet."]).replace("{camera}", "Z 6_2"));
    expect(rig.sliders(view.container).map((s) => s.label)).toContain(fr["Blur radius"]);
    expect(view.queryByText("Dark frame")).toBeNull();
    await act(async () => void rig.sliders(view.container).find((s) => s.label === fr["Blur radius"])?.onCommit?.());
    expect(rig.commits.at(-1)).toBe("Flat field blur radius");
    c.stop();
  });

  it("words the library window in the language in use, counting frames with the language's plural", async () => {
    const de = locale("de");
    const rig = fakeApi({}, undefined, { language: "de", messages: de });
    initRuntime(rig.api);
    const c = controllerOn(rig.api, { io: io("dark"), store: memoryStore() });
    await c.start();
    await c.addMaster("dark", [file("d1.nef")]);
    await settle();
    const view = render(React.createElement(makeLibraryWindow(c)));
    expect(view.getByText(String(de["Add dark frames…"]))).toBeTruthy();
    expect(view.container.textContent).toContain("1 Aufnahme, Datum nicht erfasst");
    expect(view.container.textContent).toContain("1 Hotpixel repariert");
    expect(view.queryByText("None yet.")).toBeNull();
    expect(view.getAllByText(String(de["None yet."]))).toHaveLength(1);
    c.stop();
  });

  it("words the Library menu item's result as whole sentences in each language", () => {
    const zh = locale("zh-Hans");
    const t = fakeApi({}, undefined, { language: "zh-Hans", messages: zh }).api.i18n.t;
    expect(matchedMessage({ applied: 3, skipped: 1, dark: 3, flat: 3 }, t)).not.toMatch(/[a-z]{3}/);
    const fr = locale("fr");
    const tf = fakeApi({}, undefined, { language: "fr", messages: fr }).api.i18n.t;
    expect(matchedMessage({ applied: 1, skipped: 0, dark: 1, flat: 0 }, tf)).toMatch(/^1 photo /);
    expect(matchedMessage({ applied: 2, skipped: 0, dark: 2, flat: 0 }, tf)).toMatch(/^2 photos /);
  });
});
