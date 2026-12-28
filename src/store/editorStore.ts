import { create } from "zustand";

import { Lang } from "../i18n";

export interface SvgTab {
  id: string;
  filePath: string | null;
  name: string;
  content: string;
  savedContent: string;
  history: string[];
  historyIndex: number;
  selectedPath: number[] | null;
  selectedPaths: number[][];
}

const DEFAULT_SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="256" y2="256" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3b82f6" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
  </defs>
  <rect id="backdrop" x="16" y="16" width="224" height="224" rx="48" fill="url(#bgGrad)" />
  <circle id="ring" cx="128" cy="128" r="68" stroke="#ffffff" stroke-width="12" stroke-opacity="0.9" />
  <path id="bolt" d="M138 72L96 134H128L118 184L160 122H128L138 72Z" fill="#ffffff" />
</svg>`;

function getFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || "untitled.svg";
}

function createTab(filePath: string | null, content: string, customName?: string): SvgTab {
  return {
    id: crypto.randomUUID(),
    filePath,
    name: customName ?? (filePath ? getFileName(filePath) : "untitled.svg"),
    content,
    savedContent: content,
    history: [content],
    historyIndex: 0,
    selectedPath: null,
    selectedPaths: [],
  };
}

interface EditorState {
  tabs: SvgTab[];
  activeTabId: string;
  theme: "dark" | "light";
  lang: Lang;
  showCode: boolean;
  zoom: number;
  pan: { x: number; y: number };
  statusMessage: string | null;
  highlightedPaths: number[][];

  openTab: (filePath: string | null, content: string, customName?: string) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateContent: (id: string, newContent: string) => void;
  markSaved: (id: string, filePath?: string) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  setSelectedPath: (id: string, path: number[] | null) => void;
  setSelectedPaths: (id: string, paths: number[][]) => void;
  setHighlightedPaths: (paths: number[][]) => void;
  setZoom: (zoom: number) => void;
  setPan: (pan: { x: number; y: number }) => void;
  resetView: () => void;
  toggleCode: () => void;
  toggleTheme: () => void;
  toggleLang: () => void;
  setStatusMessage: (msg: string | null) => void;
}

const initialTab = createTab(null, DEFAULT_SAMPLE_SVG);

export const useEditorStore = create<EditorState>((set) => ({
  tabs: [initialTab],
  activeTabId: initialTab.id,
  theme: "dark",
  lang: "zh",
  showCode: false,
  zoom: 1,
  pan: { x: 0, y: 0 },
  statusMessage: null,
  highlightedPaths: [],

  openTab: (filePath, content, customName) =>
    set((state) => {
      if (filePath) {
        const existing = state.tabs.find((t) => t.filePath === filePath);
        if (existing) {
          return {
            activeTabId: existing.id,
            tabs: state.tabs.map((t) =>
              t.id === existing.id
                ? { ...t, content, savedContent: content, history: [content], historyIndex: 0 }
                : t,
            ),
          };
        }
      }

      // Replace unmodified default sample tab when opening first real file
      const isOnlyUntouchedSample =
        state.tabs.length === 1 &&
        state.tabs[0].filePath === null &&
        state.tabs[0].content === DEFAULT_SAMPLE_SVG;

      const nextTab = createTab(filePath, content, customName);
      return {
        tabs: isOnlyUntouchedSample ? [nextTab] : [...state.tabs, nextTab],
        activeTabId: nextTab.id,
        zoom: 1,
        pan: { x: 0, y: 0 },
      };
    }),

  closeTab: (id) =>
    set((state) => {
      const remaining = state.tabs.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createTab(null, DEFAULT_SAMPLE_SVG);
        return { tabs: [fresh], activeTabId: fresh.id };
      }
      const nextActive =
        state.activeTabId === id ? remaining[remaining.length - 1].id : state.activeTabId;
      return { tabs: remaining, activeTabId: nextActive };
    }),

  setActiveTab: (id) => set({ activeTabId: id }),

  updateContent: (id, newContent) =>
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== id || t.content === newContent) return t;
        const sliced = t.history.slice(0, t.historyIndex + 1);
        const history = [...sliced, newContent].slice(-50);
        return {
          ...t,
          content: newContent,
          history,
          historyIndex: history.length - 1,
        };
      }),
    })),

  markSaved: (id, filePath) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id
          ? {
              ...t,
              filePath: filePath ?? t.filePath,
              name: filePath ? getFileName(filePath) : t.name,
              savedContent: t.content,
            }
          : t,
      ),
    })),

  undo: (id) =>
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== id || t.historyIndex <= 0) return t;
        const nextIndex = t.historyIndex - 1;
        return { ...t, historyIndex: nextIndex, content: t.history[nextIndex] };
      }),
    })),

  redo: (id) =>
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== id || t.historyIndex >= t.history.length - 1) return t;
        const nextIndex = t.historyIndex + 1;
        return { ...t, historyIndex: nextIndex, content: t.history[nextIndex] };
      }),
    })),

  setSelectedPath: (id, path) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, selectedPath: path, selectedPaths: path ? [path] : [] } : t,
      ),
    })),

  setSelectedPaths: (id, paths) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id
          ? {
              ...t,
              selectedPaths: paths,
              selectedPath: paths.length > 0 ? paths[paths.length - 1] : null,
            }
          : t,
      ),
    })),

  setHighlightedPaths: (highlightedPaths) => set({ highlightedPaths }),

  setZoom: (zoom) => set({ zoom: Math.min(16, Math.max(0.1, zoom)) }),
  setPan: (pan) => set({ pan }),
  resetView: () => set({ zoom: 1, pan: { x: 0, y: 0 } }),
  toggleCode: () => set((state) => ({ showCode: !state.showCode })),
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      return { theme: next };
    }),
  toggleLang: () => set((state) => ({ lang: state.lang === "zh" ? "en" : "zh" })),
  setStatusMessage: (statusMessage) => set({ statusMessage }),
}));
