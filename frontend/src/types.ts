export interface AvailableDateInfo {
  date: string;
  baseUtcSec: number;
  durationMin: number;
  peakMin: number;
  peakCount: number;
  calls: number;
  wait8: number;
  wait48: number;
}

export interface PcsMeta {
  defaultDate: string;
  date: string;
  period: string;
  durationMin: number;
  baseUtcSec: number;
  peakMin: number;
  peakCount: number;
  vessels: number;
  portCalls: number;
  trackPoints: number;
  atons: number;
  zones: number;
  availableDates: AvailableDateInfo[];
}

export interface PortZone {
  code: string;
  name: string;
  short: string;
  kind: 'terminal' | 'anchorage';
  terminals: string[];
  col: string;
  bounds: [[number, number], [number, number]];
  center: [number, number];
  poly: [number, number][] | [number, number][][];
}

export interface AtonItem {
  kind: string;
  mmsi: string;
  name: string;
  desc: string;
  virtual: boolean;
  offPos: number;
  lat: number;
  lon: number;
}

export interface LivePosition {
  lat: number;
  lon: number;
  sog: number;
  rad: number;
  hdg: number;
  moving: boolean;
  isAnch: boolean;
  segIdx: number;
  ptIdx: number;
}

export interface FleetVessel {
  id: number;
  rank: number;
  code: string;
  mmsi: string;
  imo: string | null;
  name: string;
  flag: { emoji: string; code: string; name: string };
  cargoType: number;
  cargoLabel: string;
  dir: 'in' | 'out' | 'stay';
  zone: string;
  corr: string;
  anchH: number;
  berthH: number;
  transitH: number | null;
  avgKn: number;
  tone: 'ok' | 'warn' | 'crit';
  dotColor: string;
  hint: string;
  pos: LivePosition | null;
}

export interface PortStat {
  code: string;
  name: string;
  short: string;
  kind: string;
  col: string;
  terminals: string[];
  center: [number, number];
  bounds: [[number, number], [number, number]];
  total: number;
  berthed: number;
  anchored: number;
  inbound: number;
  outbound: number;
  wait8: number;
  wait48: number;
  medWait: number;
  status: 'Normal' | 'Busy' | 'Congested';
  ships: FleetVessel[];
}

export interface LiveFrameResponse {
  ok: boolean;
  date: string;
  durationMin: number;
  peakMin: number;
  simMin: number;
  tsShort: string;
  tsClock: string;
  counts: { all: number; in: number; wait8: number; wait48: number };
  summary: {
    active: number;
    moving: number;
    berthed: number;
    anchored: number;
    w8: number;
    w48: number;
  };
  ports: PortStat[];
  vessels: FleetVessel[];
}

export interface HistoryViewResponse {
  ok: boolean;
  date: string;
  window: 'all' | 'am' | 'pm';
  counts: { all: number; in: number; wait8: number; wait48: number };
  summary: { total: number; w8: number; w48: number; topZone: string };
  ports: PortStat[];
  vessels: FleetVessel[];
  polylines: [number, number][][];
}

export interface VesselDetail extends FleetVessel {
  callDate: string;
  loa: number | null;
  beam: number | null;
  maxKn: number;
  m0: number;
  m1: number;
  windowStr: string;
  gaps: number;
  lastLatLon: [number, number];
  photoUrl: string | null;
  segs: [number, number, number, number][][];
}

export interface PortBoardRow extends FleetVessel {
  refMin: number;
  utc: string;
  local: string;
}

export interface PortBoardResponse {
  ok: boolean;
  date: string;
  zone: string;
  mode: 'live' | 'history';
  rangeLabel: string;
  arrivals: PortBoardRow[];
  inPort: PortBoardRow[];
  departures: PortBoardRow[];
}

export interface AnalyticsResponse {
  ok: boolean;
  date: string;
  rangeLabel: string;
  kpis: {
    total: number;
    wait8: number;
    wait48: number;
    medianTransitH: number | null;
  };
  byZone: { zone: string; count: number }[];
  waitBins: { label: string; count: number; color: string }[];
  topDelayed: FleetVessel[];
}

export interface MlPredictionResponse {
  ok: boolean;
  zone: string;
  corridor: string;
  cohortSize: number;
  p50WaitH: number;
  p85WaitH: number;
  expectedTransitH: number;
  probGt8h: number;
  probGt48h: number;
  risk: 'Low' | 'Moderate' | 'High';
  recommendation: string;
}

export interface FilterState {
  filt: 'all' | 'in' | 'wait8' | 'wait48';
  dir: 'all' | 'in' | 'out';
  corr: string;
  zone: string;
  cargo: string;
  anom: string;
  speedMin: string;
  speedMax: string;
  search: string;
  sort: 'id' | 'az' | 'wait' | 'speed';
}
