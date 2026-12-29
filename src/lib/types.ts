export type SplitDir = 'row' | 'col';
export type DropSide = 'left' | 'right' | 'top' | 'bottom' | 'center' | 'tab';
export type CenterAction = 'swap' | 'tab';
export type DragPhase = 'idle' | 'press' | 'lifted' | 'out' | 'settling';
export type FocusDir = 'left' | 'right' | 'up' | 'down';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PaneConstraints {
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  snap?: boolean;
  visible?: boolean;
  fixed?: boolean;
}

export interface SplitLeaf {
  id: string;
  w: number;
  tabs?: string[];
  active?: string;
}

export interface SplitBranch {
  dir: SplitDir;
  kids: SplitNode[];
  w: number;
}

export type SplitNode = SplitLeaf | SplitBranch;
export type SplitTree = SplitNode | null;

export interface Seam {
  path: number[];
  index: number;
  dir: SplitDir;
  pos: number;
  a: number;
  b: number;
  from: number;
  total: number;
  sizes: number[];
}

export interface SolvedLayout {
  rects: Record<string, Rect>;
  seams: Seam[];
  panes: string[];
  leaves: Record<string, SplitLeaf>;
  folded: string[];
}

export interface MiniMapRect extends Rect {
  id: string;
  focused: boolean;
}

export interface DropAim {
  w: number;
  h: number;
  id: string;
  inTree: boolean;
  orig: SplitTree;
  rest: SplitTree;
  oL: SolvedLayout;
  rL: SolvedLayout;
  armed: boolean;
  centerAction: CenterAction;
  rtl?: boolean;
  dragTabs?: string[];
  dragActive?: string;
}

export interface DropHit {
  home: boolean;
  tree: SplitTree;
  side: DropSide | null;
  targetId?: string;
  tabIndex?: number;
}

export interface Spring {
  v: number;
  t: number;
  vel: number;
}

export interface DragState {
  phase: DragPhase;
  id: string | null;
  kind: 'row' | 'pane' | 'tab' | 'external' | null;
  morph: number;
  cardW: number;
  cardH: number;
  cardRect: Rect;
  unsplit: boolean;
  hit: DropHit | null;
}

export interface PaneRenderState {
  id: string;
  tabs: string[];
  activeTab: string;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  opacity: number;
  bodyW: number;
  bodyH: number;
  moving: boolean;
  landing: boolean;
  exiting: boolean;
  maximized: boolean;
  folded: boolean;
  resizing: boolean;
}

export interface SplitSnapshot {
  v: 1;
  items: string[];
  tree: SplitTree;
  focusedId: string;
  maximizedId: string | null;
  constraints: Record<string, PaneConstraints>;
  pinned?: string[];
  floating?: Record<string, Rect>;
}

export interface SplitWorkspaceState {
  items: string[];
  tree: SplitTree;
  shownTree: SplitTree;
  focusedId: string;
  maximizedId: string | null;
  pinned: string[];
  mountedTabs: string[];
  floating: Record<string, Rect>;
  announcement: string;
  rtl: boolean;
  gap: number;
  panes: PaneRenderState[];
  seams: Seam[];
  hole: Rect | null;
  holeOpacity: number;
  drag: DragState;
  rowShift: Record<string, number>;
  activeSeam: number;
  canUndo: boolean;
  constraints: Record<string, PaneConstraints>;
}

export interface SplitControllerOptions {
  items: string[];
  initialTree?: SplitTree;
  focusedId?: string;
  pinned?: string[];
  maxPanes?: number;
  maxMountedTabs?: number;
  centerAction?: CenterAction;
  constraints?: Record<string, PaneConstraints>;
  storageKey?: string;
  migrate?: (raw: unknown) => SplitSnapshot | null;
  pruneStaleIds?: boolean;
  ssr?: boolean;
  rtl?: boolean;
  reducedMotion?: boolean;
  manualClock?: boolean;
  onLayoutChange?: (snapshot: SplitSnapshot) => void;
  onFocusChange?: (id: string) => void;
  onBeforeClose?: (id: string) => boolean;
  onClose?: (id: string) => void;
  onTabEvict?: (id: string) => void;
  onResizeEnd?: (rects: Record<string, Rect>) => void;
}
