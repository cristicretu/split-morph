export type SplitDir = 'row' | 'col';
export type DropSide = 'left' | 'right' | 'top' | 'bottom' | 'center';
export type DragPhase = 'idle' | 'press' | 'lifted' | 'out' | 'settling';

export interface SplitLeaf { id: string; w: number; }
export interface SplitBranch { dir: SplitDir; kids: SplitNode[]; w: number; }
export type SplitNode = SplitLeaf | SplitBranch;
export type SplitTree = SplitNode | null;

export interface Rect { x: number; y: number; w: number; h: number; }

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

export interface SolvedLayout { rects: Record<string, Rect>; seams: Seam[]; panes: string[]; }
export interface MiniMapRect { id: string; x: number; y: number; w: number; h: number; focused: boolean; }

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
}

export interface DropHit { home: boolean; tree: SplitTree; side: DropSide | null; }
export interface Spring { v: number; t: number; vel: number; }

export interface DragState {
  phase: DragPhase;
  id: string | null;
  morph: number;
  cardW: number;
  cardH: number;
  cardRect: Rect;
  unsplit: boolean;
  hit: DropHit | null;
}

export interface PaneRenderState {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  bodyW: number;
  moving: boolean;
  landing: boolean;
}

export interface SplitWorkspaceState {
  items: string[];
  tree: SplitTree;
  shownTree: SplitTree;
  focusedId: string;
  gap: number;
  panes: PaneRenderState[];
  seams: Seam[];
  hole: Rect | null;
  drag: DragState;
  rowShift: Record<string, number>;
  activeSeam: number;
  canUndo: boolean;
}

export interface SplitControllerOptions {
  items: string[];
  initialTree?: SplitTree;
  focusedId?: string;
  maxPanes?: number;
  reducedMotion?: boolean;
  manualClock?: boolean;
}
