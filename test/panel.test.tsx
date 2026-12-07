// The Develop panel against the fake API, and the GPU cost of the stage.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HELPERS, INLINE_GLSL, PASS_GLSL } from "../src/glsl";
import { masterLabel } from "../src/library";
import { makePanel } from "../src/Panel";
import { onMainThread, type FlatMaker } from "../src/flat-maker";
import { CHOICE_KEYS, UNIFORM_KEYS, VARIANT_KEYS } from "../src/params";
import { flatVariant } from "../src/resolve";
import { initRuntime } from "../src/rt";
import { correctionStage } from "../src/stage";
import { fetches } from "./fetch-budget";
import { fakeApi, memoryStore, photo } from "./support/fake-api";
import { controllerOn, file, io, settle, withFile } from "./support/calibration";

async function mounted(bag: Record<string, unknown> = {}, photos = [photo()]) {
  const rig = fakeApi(bag, photos);
  initRuntime(rig.api);
  const c = controllerOn(rig.api, { io: { info: async () => Promise.reject(new Error("no file")), frames: () => ({ read: () => Promise.reject(new Error("no")), dispose: () => undefined }) } });
  await c.start();
  const Panel = makePanel(c);
  const view = render(<Panel />);
  return { rig, c, view };
}

afterEach(cleanup);

describe("panel", () => {
  it("turns each correction on as one undo step", async () => {
    const { rig, view } = await mounted();
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Dark frame on or off")));
    expect(rig.develop.getState().paramBag[UNIFORM_KEYS.darkOn]).toBe(1);
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Flat field on or off")));
    expect(rig.develop.getState().paramBag[UNIFORM_KEYS.flatOn]).toBe(1);
    expect(rig.commits).toEqual(["Dark frame on", "Flat field on"]);
    expect(rig.details).toEqual(["On", "On"]);
  });

  it("turns each correction off as one undo step", async () => {
    const { rig, view } = await mounted({ [UNIFORM_KEYS.darkOn]: 1, [UNIFORM_KEYS.flatOn]: 1 });
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Dark frame on or off")));
    expect(rig.develop.getState().paramBag[UNIFORM_KEYS.darkOn]).toBe(0);
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Flat field on or off")));
    expect(rig.develop.getState().paramBag[UNIFORM_KEYS.flatOn]).toBe(0);
    expect(rig.commits).toEqual(["Dark frame off", "Flat field off"]);
    expect(rig.details).toEqual(["Off", "Off"]);
  });

  it("hides each correction's controls while it is off, and only its own", async () => {
    const { view } = await mounted({ [UNIFORM_KEYS.darkOn]: 1 });
    expect(view.queryByLabelText("Dark frame master")).not.toBeNull();
    expect(view.queryByLabelText("Flat field master")).toBeNull();
    expect(view.queryByLabelText("Blur type")).toBeNull();
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Flat field on or off")));
    expect(view.queryByLabelText("Flat field master")).not.toBeNull();
    expect(view.queryByLabelText("Blur type")).not.toBeNull();
    await act(async () => void fireEvent.click(view.getByLabelText("Turn Dark frame on or off")));
    expect(view.queryByLabelText("Dark frame master")).toBeNull();
  });

  it("explains the blur radius and the clip control in tooltips, not panel text", async () => {
    const { view } = await mounted({ [UNIFORM_KEYS.flatOn]: 1 });
    expect(view.container.textContent).not.toMatch(/dust spots/);
    expect(view.getByText(/^Blur radius/).getAttribute("title")).toMatch(/takes out dust spots/);
    expect(view.getByText(/^Clip control/).getAttribute("title")).toMatch(/past white/);
    expect(view.container.querySelectorAll("div[title]:not([data-slider])")).toHaveLength(0);
  });

  it("writes its notes in core's small muted text, with no type of its own", async () => {
    const { view } = await mounted({ [UNIFORM_KEYS.darkOn]: 1 }, [photo({ mimeType: "image/jpeg" })]);
    const note = view.getByText(/RAW photos only/);
    expect(note.getAttribute("data-text-tone")).toBe("muted");
    expect(note.getAttribute("data-text-size")).toBe("xs");
    expect(view.container.querySelector("[style*='font-size']")).toBeNull();
  });

  it("shows the wait for the photo's sensor details as a status line", async () => {
    const rig = fakeApi({ [UNIFORM_KEYS.darkOn]: 1 }, [withFile()]);
    initRuntime(rig.api);
    const c = controllerOn(rig.api, { io: { info: () => new Promise(() => undefined), frames: () => ({ read: () => Promise.reject(new Error("no")), dispose: () => undefined }) } });
    void c.start();
    await settle();
    const view = render(React.createElement(makePanel(c)));
    const status = view.getByRole("status");
    expect(status.textContent).toBe("Reading the photo's sensor details…");
    expect(status.getAttribute("data-text-tone")).toBe("muted");
  });

  it("sits as far in from the dock's edge as core's panels", async () => {
    const { view } = await mounted();
    expect((view.container.firstElementChild as HTMLElement).style.padding).toBe("12px");
  });

  it("keeps the automatic pick short, with the master in full in its tooltip", async () => {
    const rig = fakeApi({ [UNIFORM_KEYS.darkOn]: 1 }, [withFile()]);
    initRuntime(rig.api);
    const c = controllerOn(rig.api, { io: io("dark") });
    await c.start();
    await c.addMaster("dark", [file("d.nef")]);
    await settle();
    expect(c.status.dark.state).toBe("matched");
    const m = c.masters[0];
    const view = render(React.createElement(makePanel(c)));
    const pick = view.getByLabelText("Dark frame master") as HTMLSelectElement;
    expect(pick.selectedOptions[0].textContent).toBe(`Automatic (${masterLabel(m).replace(/^Dark · /, "")})`);
    expect(pick.getAttribute("title")).toBe(`Automatic: ${masterLabel(m)} · ${m.shot.model}`);
    expect([...pick.options].map((o) => o.textContent)).toContain(`${masterLabel(m).replace(/^Dark · /, "")} · ${m.shot.model}`);
  });

  it("says why a photo can't be corrected", async () => {
    const { view } = await mounted({ [UNIFORM_KEYS.darkOn]: 1 }, [photo({ mimeType: "image/jpeg" })]);
    expect(view.container.textContent).toMatch(/RAW photos only/);
  });

  it("sets the blur and commits a radius drag when it ends", async () => {
    const { rig, view } = await mounted({ [UNIFORM_KEYS.flatOn]: 1 });
    await act(async () => void fireEvent.change(view.getByLabelText("Blur type"), { target: { value: "vertical" } }));
    expect(rig.develop.getState().paramBag[CHOICE_KEYS.blur]).toBe("vertical");
    const radius = rig.sliders(view.container).find((s) => s.label === "Blur radius");
    act(() => radius?.onChange(17.4));
    expect(rig.develop.getState().paramBag[CHOICE_KEYS.radius]).toBe(17);
    await act(async () => radius?.onCommit?.());
    expect(rig.commits.at(-1)).toBe("Flat field blur radius");
    expect(rig.details).toEqual(["Vertical", "17"]);
  });

  it("commits a blur radius drag at once, the edit naming the variant the radius makes while it is still being made", async () => {
    const rig = fakeApi({ [UNIFORM_KEYS.flatOn]: 1 }, [withFile()]);
    initRuntime(rig.api);
    const c = controllerOn(rig.api, { io: io("flat"), store: memoryStore() });
    await c.start();
    await c.addMaster("flat", [file("f.nef")]);
    await settle();
    const view = render(React.createElement(makePanel(c)));
    const radius = rig.sliders(view.container).find((s) => s.label === "Blur radius");
    act(() => radius?.onChange(40));
    const bag = rig.develop.getState().paramBag;
    expect(bag[CHOICE_KEYS.radius]).toBe(40);
    expect(bag[VARIANT_KEYS.flat]).toBe(flatVariant(c.masters[0].id, "area", 40));
    act(() => radius?.onCommit?.());
    expect(rig.commits).toEqual(["Flat field blur radius"]);
    expect(rig.details).toEqual(["40"]);
  });

  it("says why the photo can't be corrected with these settings when their texture can't be made", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const rig = fakeApi({ [UNIFORM_KEYS.flatOn]: 1 }, [withFile()]);
    initRuntime(rig.api);
    const flats: FlatMaker = {
      ...onMainThread,
      make: async (need, load) => {
        if (need.blur === "vertical") throw new Error("the worker ran out of memory");
        return onMainThread.make(need, load);
      },
    };
    const c = controllerOn(rig.api, { io: io("flat"), flats, store: memoryStore() });
    await c.start();
    await c.addMaster("flat", [file("f.nef")]);
    await settle();
    const view = render(React.createElement(makePanel(c)));
    await act(async () => {
      fireEvent.change(view.getByLabelText("Blur type"), { target: { value: "vertical" } });
      await settle();
    });
    expect(view.container.textContent).toMatch(/flat field for these settings couldn't be made \(the worker ran out of memory\)/);
    vi.restoreAllMocks();
  });

  it("keeps clip control a fraction of 0 to 1", async () => {
    const { rig, view } = await mounted({ [UNIFORM_KEYS.flatOn]: 1 });
    act(() => rig.sliders(view.container).find((s) => s.label === "Clip control")?.onChange(40));
    expect(rig.develop.getState().paramBag[UNIFORM_KEYS.clip]).toBeCloseTo(0.4, 12);
  });
});

describe("GPU cost", () => {
  it("keeps the inline under 25 texture reads a pixel, hot pixel loop included", () => {
    const n = fetches(INLINE_GLSL, HELPERS, 1);
    expect(n).toBeLessThanOrEqual(25);
    expect(n).toBeGreaterThanOrEqual(20);
  });

  it("keeps the pass to its eight ring taps", () => {
    expect(fetches(PASS_GLSL, HELPERS, 1)).toBe(9);
  });

  it("draws its one pass only while a correction is on", () => {
    const pass = correctionStage().passes?.[0];
    expect(pass?.iterations).toEqual({ key: "pass", max: 1 });
  });
});
