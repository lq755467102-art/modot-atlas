import type { AtlasViewerLocation, AtlasViewerReceipt, AtlasViewerSource, AtlasViewerView } from "./atlas";

export interface LivingAtlasViewerOptions {
  root: ShadowRoot | HTMLElement;
  css?: string;
  view?: AtlasViewerView;
  initialPath?: string;
  loadFrame?: (request: {
    frameId: string;
    section: "architecture" | "symbols";
    signal: AbortSignal;
  }) => Promise<object>;
  loadSource?: (location: { frameId: string; symbolId: string; signal: AbortSignal }) => Promise<AtlasViewerSource>;
  onOpenSource?: (location: AtlasViewerLocation) => void | Promise<void>;
  onOpenDiff?: (location: AtlasViewerLocation) => void | Promise<void>;
  canOpenDiff?: (location: AtlasViewerLocation) => boolean;
  onOpenReceipt?: (location: { frameId: string; stepId: string; receipt: AtlasViewerReceipt }) => void | Promise<void>;
  onSwitchClassic?: () => void;
}

export interface LivingAtlasViewer {
  setView(view: AtlasViewerView): void;
  focusFile(path: string): void;
  setNotice(message: string, error?: boolean): void;
  destroy(): void;
}

export function mountLivingAtlasViewer(options: LivingAtlasViewerOptions): LivingAtlasViewer;
