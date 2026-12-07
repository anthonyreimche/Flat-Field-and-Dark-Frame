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

export const MENU_ID = `${EXT_ID}.match`;

let controller: Controller | null = null;

export function matchedMessage({ applied, skipped, dark, flat }: MatchResult): string {
  const uses = applied === 1 ? "1 photo now uses" : `${applied} photos now use`;
  const DARK = "the best matching dark frame";
  const FLAT = "the best matching flat field";
  const done =
    applied === 0 ? "No photo was matched."
    : dark === applied && flat === applied ? `${uses} ${DARK} and flat field.`
    : flat === 0 ? `${uses} ${DARK}.`
    : dark === 0 ? `${uses} ${FLAT}.`
    : dark === applied ? `${uses} ${DARK}, and ${flat} of them ${FLAT}.`
    : flat === applied ? `${uses} ${FLAT}, and ${dark} of them ${DARK}.`
    : `${applied} photos were matched: ${dark === 1 ? "1 now uses" : `${dark} now use`} ${DARK}, and ${flat} ${FLAT}.`;
  if (!skipped) return done;
  return `${done} ${skipped === 1 ? "1 photo was" : `${skipped} photos were`} left alone: not a RAW, or no matching frame.`;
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
    label: (ids) => (ids.length > 1 ? `Match calibration frames (${ids.length})` : "Match calibration frames"),
    onClick: (ids) => {
      void active.applyTo(ids).then((result) => {
        host.ui.notify({ message: matchedMessage(result), tone: result.skipped > 0 ? "warning" : "success" });
      });
    },
  });
}

export function deactivate(): void {
  controller?.stop();
  controller = null;
}
