// Flat Field and Dark Frame, a Safelight extension (GPL-3.0-or-later).
//
// Dark frame subtraction and flat-field correction for RAW photos, from
// calibration frames kept in a library and matched to each photo. The
// behaviour follows RawTherapee's dark frame and flat field tools
// (© the RawTherapee developers, GPL-3.0-or-later).

import { Controller, type MatchResult } from "./controller";
import { makeLibraryWindow } from "./LibraryWindow";
import { makePanel } from "./Panel";
import { ALL_KEYS, EXT_ID, LIBRARY_ID, PANEL_ID } from "./params";
import { initRuntime } from "./rt";
import type { SafelightAPI } from "./safelight";
import { english, type Translate } from "./text";

export const MENU_ID = `${EXT_ID}.match`;

let controller: Controller | null = null;

export function matchedMessage({ applied, skipped, dark, flat }: MatchResult, t: Translate = english): string {
  const done =
    applied === 0 ? t("No photo was matched.")
    : dark === applied && flat === applied ? t("{count} photos now use the best matching dark frame and flat field.", { count: applied })
    : flat === 0 ? t("{count} photos now use the best matching dark frame.", { count: applied })
    : dark === 0 ? t("{count} photos now use the best matching flat field.", { count: applied })
    : dark === applied ? t("{count} photos now use the best matching dark frame, and {flat} of them the best matching flat field.", { count: applied, flat })
    : flat === applied ? t("{count} photos now use the best matching flat field, and {dark} of them the best matching dark frame.", { count: applied, dark })
    : t("{applied} photos were matched: {count} now use the best matching dark frame, and {flat} the best matching flat field.", { applied, count: dark, flat });
  if (!skipped) return done;
  return t("{matched} {count} photos were left alone: not a RAW, or no matching frame.", { matched: done, count: skipped });
}

export function activate(host: SafelightAPI): void {
  initRuntime(host);
  const active = new Controller(host);
  controller = active;
  void active.start();
  host.registerPanel({
    id: PANEL_ID,
    title: "Flat Field & Dark Frame",
    component: makePanel(active),
    defaultDock: { module: "develop", direction: "right", width: 268 },
    modules: ["develop"],
    onReset: () => {
      const develop = host.stores.useDevelopStore.getState();
      develop.setDynParams(Object.fromEntries(ALL_KEYS.map((k) => [k, undefined])));
      void develop.commitEdit("Flat field and dark frame reset", { detail: "All settings" });
    },
  });
  host.registerWindow({ id: LIBRARY_ID, title: "Calibration library", component: makeLibraryWindow(active) });
  host.registerGridMenuItem({
    id: MENU_ID,
    label: (ids) => (ids.length > 1 ? host.i18n.t("Match calibration frames ({count})", { count: ids.length }) : host.i18n.t("Match calibration frames")),
    onClick: (ids) => {
      void active.applyTo(ids).then((result) => {
        host.ui.notify({ message: matchedMessage(result, host.i18n.t), tone: result.skipped > 0 ? "warning" : "success" });
      });
    },
  });
}

export function deactivate(): void {
  controller?.stop();
  controller = null;
}
