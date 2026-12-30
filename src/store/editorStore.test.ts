import { beforeEach, describe, expect, it } from "vitest";

import { useEditorStore } from "./editorStore";

const SVG_A = `<svg xmlns="http://www.w3.org/2000/svg"><rect id="a" /></svg>`;
const SVG_B = `<svg xmlns="http://www.w3.org/2000/svg"><circle id="b" /></svg>`;

describe("useEditorStore", () => {
  beforeEach(() => {
    // Reset store to a fresh default tab before each test
    const state = useEditorStore.getState();
    for (const tab of [...state.tabs]) {
      useEditorStore.getState().closeTab(tab.id);
    }
    useEditorStore.setState({
      theme: "dark",
      lang: "zh",
      showCode: false,
      zoom: 1,
      pan: { x: 0, y: 0 },
      statusMessage: null,
      highlightedPaths: [],
    });
  });

  it("replaces untouched default sample tab on first openTab and reuses existing filePath", () => {
    const store = useEditorStore.getState();
    expect(store.tabs.length).toBe(1);
    expect(store.tabs[0].filePath).toBeNull();

    store.openTab("/work/a.svg", SVG_A);
    let next = useEditorStore.getState();
    expect(next.tabs.length).toBe(1);
    expect(next.tabs[0].name).toBe("a.svg");
    expect(next.tabs[0].filePath).toBe("/work/a.svg");

    store.openTab("C:\\icons\\b.svg", SVG_B);
    next = useEditorStore.getState();
    expect(next.tabs.length).toBe(2);
    expect(next.tabs[1].name).toBe("b.svg");
    expect(next.activeTabId).toBe(next.tabs[1].id);

    // Re-opening same filePath activates and refreshes that tab instead of duplicating
    const updatedA = `<svg xmlns="http://www.w3.org/2000/svg"><rect id="a2" /></svg>`;
    store.openTab("/work/a.svg", updatedA);
    next = useEditorStore.getState();
    expect(next.tabs.length).toBe(2);
    expect(next.activeTabId).toBe(next.tabs[0].id);
    expect(next.tabs[0].content).toBe(updatedA);
  });

  it("manages undo/redo history stack with 50-entry cap and branching truncation", () => {
    const store = useEditorStore.getState();
    store.openTab("/work/a.svg", SVG_A);
    const id = useEditorStore.getState().activeTabId;

    store.updateContent(id, "<svg>v2</svg>");
    store.updateContent(id, "<svg>v3</svg>");
    // Duplicate content update is a no-op
    store.updateContent(id, "<svg>v3</svg>");
    expect(useEditorStore.getState().tabs[0].history.length).toBe(3);

    store.undo(id);
    expect(useEditorStore.getState().tabs[0].content).toBe("<svg>v2</svg>");
    store.undo(id);
    expect(useEditorStore.getState().tabs[0].content).toBe(SVG_A);
    // Extra undo at index 0 stays at 0
    store.undo(id);
    expect(useEditorStore.getState().tabs[0].historyIndex).toBe(0);

    store.redo(id);
    expect(useEditorStore.getState().tabs[0].content).toBe("<svg>v2</svg>");

    // Editing after undo drops redo branch
    store.updateContent(id, "<svg>branch</svg>");
    expect(useEditorStore.getState().tabs[0].history).toEqual([
      SVG_A,
      "<svg>v2</svg>",
      "<svg>branch</svg>",
    ]);

    // Cap at 50 entries
    for (let i = 0; i < 60; i++) {
      store.updateContent(id, `<svg>step-${i}</svg>`);
    }
    expect(useEditorStore.getState().tabs[0].history.length).toBe(50);
  });

  it("marks saved, closes tabs safely, and updates selection & viewport state", () => {
    const store = useEditorStore.getState();
    store.openTab(null, SVG_A, "draft.svg");
    const id = useEditorStore.getState().activeTabId;

    store.updateContent(id, SVG_B);
    store.markSaved(id, "/saved/final.svg");
    let tab = useEditorStore.getState().tabs[0];
    expect(tab.savedContent).toBe(SVG_B);
    expect(tab.filePath).toBe("/saved/final.svg");
    expect(tab.name).toBe("final.svg");

    store.setSelectedPath(id, [0, 1]);
    tab = useEditorStore.getState().tabs[0];
    expect(tab.selectedPath).toEqual([0, 1]);
    expect(tab.selectedPaths).toEqual([[0, 1]]);

    store.setSelectedPaths(id, [[0], [1]]);
    tab = useEditorStore.getState().tabs[0];
    expect(tab.selectedPath).toEqual([1]);
    expect(tab.selectedPaths).toEqual([[0], [1]]);

    // Zoom clamping & view reset
    store.setZoom(100);
    expect(useEditorStore.getState().zoom).toBe(16);
    store.setZoom(0.001);
    expect(useEditorStore.getState().zoom).toBe(0.1);
    store.setPan({ x: 40, y: -20 });
    store.resetView();
    expect(useEditorStore.getState().zoom).toBe(1);
    expect(useEditorStore.getState().pan).toEqual({ x: 0, y: 0 });

    // Toggles
    store.toggleCode();
    store.toggleLang();
    store.toggleTheme();
    expect(useEditorStore.getState().showCode).toBe(true);
    expect(useEditorStore.getState().lang).toBe("en");
    expect(useEditorStore.getState().theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Closing the last tab creates a fresh sample tab
    store.closeTab(id);
    expect(useEditorStore.getState().tabs.length).toBe(1);
    expect(useEditorStore.getState().tabs[0].id).not.toBe(id);
  });
});
