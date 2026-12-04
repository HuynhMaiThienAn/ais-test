import type {
  AnalyticsResponse,
  AtonItem,
  FilterState,
  HistoryViewResponse,
  LiveFrameResponse,
  MlPredictionResponse,
  PcsMeta,
  PortBoardResponse,
  PortZone,
  VesselDetail,
} from '../types';

export interface TimedResult<T> {
  data: T;
  ms: number;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<TimedResult<T>> {
  const t0 = performance.now();
  const res = await fetch(url, { cache: 'no-store', signal });
  if (!res.ok) {
    throw new Error(`BFF request failed: ${res.status} ${url}`);
  }
  const data = (await res.json()) as T;
  return { data, ms: Math.max(1, Math.round(performance.now() - t0)) };
}

function buildFilterParams(f: FilterState, date?: string): URLSearchParams {
  const p = new URLSearchParams();
  if (date) p.set('date', date);
  p.set('filt', f.filt);
  p.set('dir', f.dir);
  p.set('corr', f.corr);
  p.set('zone', f.zone);
  p.set('cargo', f.cargo);
  p.set('anom', f.anom);
  if (f.speedMin.trim() !== '') p.set('speed_min', f.speedMin.trim());
  if (f.speedMax.trim() !== '') p.set('speed_max', f.speedMax.trim());
  if (f.search.trim() !== '') p.set('search', f.search.trim());
  p.set('sort', f.sort);
  return p;
}

export const bffApi = {
  bootstrap: (signal?: AbortSignal) =>
    getJson<{ ok: boolean; meta: PcsMeta; zones: PortZone[]; atons: AtonItem[] }>('/api/v1/bootstrap', signal),

  liveFrame: (t: number, date: string, filters: FilterState, signal?: AbortSignal) => {
    const p = buildFilterParams(filters, date);
    p.set('t', t.toFixed(1));
    return getJson<LiveFrameResponse>(`/api/v1/live-frame?${p.toString()}`, signal);
  },

  historyPaths: (
    windowRange: 'all' | 'am' | 'pm' | 'custom',
    date: string,
    filters: FilterState,
    signal?: AbortSignal,
    startMin?: number,
    endMin?: number
  ) => {
    const p = buildFilterParams(filters, date);
    p.set('window', windowRange);
    if (windowRange === 'custom') {
      if (startMin !== undefined) p.set('start_min', String(startMin));
      if (endMin !== undefined) p.set('end_min', String(endMin));
    }
    return getJson<HistoryViewResponse>(`/api/v1/history/paths?${p.toString()}`, signal);
  },

  vesselDetail: (callId: number, t?: number, signal?: AbortSignal) => {
    const q = t !== undefined ? `?t=${t.toFixed(1)}` : '';
    return getJson<{ ok: boolean; vessel: VesselDetail }>(`/api/v1/vessels/${callId}${q}`, signal);
  },

  portBoard: (
    zone: string,
    mode: 'live' | 'history',
    t: number,
    windowRange: 'all' | 'am' | 'pm',
    date: string,
    signal?: AbortSignal
  ) => {
    const p = new URLSearchParams({ zone, mode, t: t.toFixed(1), window: windowRange, date });
    return getJson<PortBoardResponse>(`/api/v1/ports/board?${p.toString()}`, signal);
  },

  analytics: (
    mode: 'live' | 'history',
    t: number,
    windowRange: 'all' | 'am' | 'pm',
    date: string,
    signal?: AbortSignal
  ) => {
    const p = new URLSearchParams({ mode, t: t.toFixed(1), window: windowRange, date });
    return getJson<AnalyticsResponse>(`/api/v1/analytics/summary?${p.toString()}`, signal);
  },

  mlPredict: (
    zone: string,
    corr: string,
    loa: number,
    hour: number,
    anchQueue: number,
    date: string,
    signal?: AbortSignal
  ) => {
    const p = new URLSearchParams({
      zone,
      corr,
      loa: String(loa),
      hour: String(hour),
      anch_queue: String(anchQueue),
      date,
    });
    return getJson<MlPredictionResponse>(`/api/v1/ml/predict?${p.toString()}`, signal);
  },
};
