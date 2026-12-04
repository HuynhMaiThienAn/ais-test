import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, BarChart3, Calendar, Clock, Compass, Filter, LayoutGrid, Settings, TrendingUp } from 'lucide-react';
import { bffApi } from './api/client';
import { MapStage } from './components/MapStage';
import { VesselDrawer } from './components/VesselDrawer';
import { ShipInfoCard } from './components/ShipInfoCard';
import { AnalyticsPage, MlPredictPage, PortBoardPage } from './components/SubPages';
import type {
  AtonItem,
  FilterState,
  FleetVessel,
  HistoryViewResponse,
  LiveFrameResponse,
  PcsMeta,
  PortStat,
  PortZone,
  VesselDetail,
} from './types';

type PageKey = 'live' | 'history' | 'portboard' | 'analytics' | 'ml';

const INITIAL_FILTERS: FilterState = {
  filt: 'all',
  dir: 'all',
  corr: 'all',
  zone: 'all',
  cargo: 'all',
  anom: 'all',
  speedMin: '',
  speedMax: '',
  search: '',
  sort: 'id',
};

export const App: React.FC = () => {
  const [meta, setMeta] = useState<PcsMeta | null>(null);
  const [zones, setZones] = useState<PortZone[]>([]);
  const [atons, setAtons] = useState<AtonItem[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('2026-11-09');

  const [page, setPage] = useState<PageKey>('live');
  const [histWindow, setHistWindow] = useState<'all' | 'custom'>('all');
  const [customStartHr, setCustomStartHr] = useState(0);
  const [customEndHr, setCustomEndHr] = useState(24);
  const [drawerTab, setDrawerTab] = useState<'vessels' | 'ports'>('vessels');
  const [drawerHidden, setDrawerHidden] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [playing, setPlaying] = useState(true);
  const [tMin, setTMin] = useState(731);
  const [rate, setRate] = useState(1);

  const [showPorts, setShowPorts] = useState(true);
  const [showPortBorders, setShowPortBorders] = useState(true);
  const [showAtons, setShowAtons] = useState(false);
  const [showInfra, setShowInfra] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [satellite, setSatellite] = useState(false);

  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [liveData, setLiveData] = useState<LiveFrameResponse | null>(null);
  const [histData, setHistData] = useState<HistoryViewResponse | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedVessel, setSelectedVessel] = useState<VesselDetail | null>(null);
  const [selectedPort, setSelectedPort] = useState<string | null>(null);
  const [focusReq, setFocusReq] = useState<{
    seq: number;
    kind: 'fitAll' | 'panShip' | 'fitTrack' | 'fitPort';
    zoneName?: string;
  } | null>(null);

  const [apiOnline, setApiOnline] = useState(true);
  const [apiStat, setApiStat] = useState({ label: 'BFF INIT', ms: 0, calls: 0 });
  const focusSeqRef = useRef(0);
  const liveInFlightRef = useRef(false);
  const liveCtrlRef = useRef<AbortController | null>(null);

  const recordApi = useCallback((label: string, ms: number) => {
    setApiStat((prev) => ({ label, ms, calls: prev.calls + 1 }));
  }, []);

  // 1. Bootstrap static zones + AtoNs + availableDates once
  useEffect(() => {
    bffApi
      .bootstrap()
      .then(({ data, ms }) => {
        setMeta(data.meta);
        setZones(data.zones);
        setAtons(data.atons);
        setSelectedDate(data.meta.defaultDate || data.meta.date);
        setTMin(data.meta.peakMin);
        recordApi('BFF BOOT', ms);
      })
      .catch(() => setApiOnline(false));
  }, [recordApi]);

  const availableDates = meta?.availableDates || [];
  const dateIdx = useMemo(
    () => availableDates.findIndex((d) => d.date === selectedDate),
    [availableDates, selectedDate]
  );

  const currentDateMeta = useMemo(() => {
    return availableDates[dateIdx] || null;
  }, [availableDates, dateIdx]);

  const maxMin = (currentDateMeta?.durationMin || meta?.durationMin || 1440) - 1;

  const handleDateChange = (rawDate: string) => {
    if (!rawDate || !availableDates.length) return;
    let target = availableDates.find((d) => d.date === rawDate);
    if (!target) {
      // Snap to nearest available archive date if user picks one of the missing gap days
      target = availableDates.reduce((best, cur) =>
        Math.abs(Date.parse(cur.date) - Date.parse(rawDate)) < Math.abs(Date.parse(best.date) - Date.parse(rawDate))
          ? cur
          : best
      );
    }
    setSelectedDate(target.date);
    setSelectedId(null);
    setTMin(target.peakMin);
  };

  // 2. Advance simulation clock smoothly every second when playing in Live mode
  useEffect(() => {
    if (!playing || page !== 'live' || !apiOnline) return;
    const id = window.setInterval(() => {
      setTMin((prev) => {
        const next = prev + rate;
        return next > maxMin ? 0 : next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, page, rate, maxMin, apiOnline]);

  // 3. Cancel any in-flight live-frame ONLY when date, filters, or page changes
  useEffect(() => {
    liveCtrlRef.current?.abort();
    liveInFlightRef.current = false;
  }, [selectedDate, filters, page]);

  // 4. Poll /api/v1/live-frame without aborting on slow network responses
  useEffect(() => {
    if (!apiOnline || page === 'history' || liveInFlightRef.current) return;
    const ctrl = new AbortController();
    liveCtrlRef.current = ctrl;
    liveInFlightRef.current = true;
    bffApi
      .liveFrame(tMin, selectedDate, filters, ctrl.signal)
      .then(({ data, ms }) => {
        setLiveData(data);
        recordApi('BFF LIVE', ms);
      })
      .catch(() => {})
      .finally(() => {
        if (liveCtrlRef.current === ctrl) {
          liveInFlightRef.current = false;
        }
      });
  }, [tMin, selectedDate, filters, page, apiOnline, recordApi]);

  // 4. Fetch /api/v1/history/paths when on History tab
  useEffect(() => {
    if (!apiOnline || page !== 'history') return;
    const ctrl = new AbortController();
    bffApi
      .historyPaths(histWindow, selectedDate, filters, ctrl.signal, customStartHr * 60, customEndHr * 60)
      .then(({ data, ms }) => {
        setHistData(data);
        recordApi('BFF HIST', ms);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [page, histWindow, customStartHr, customEndHr, selectedDate, filters, apiOnline, recordApi]);

  // 5. Fetch selected vessel full details & trajectory from BFF
  useEffect(() => {
    if (selectedId === null) {
      setSelectedVessel(null);
      return;
    }
    const ctrl = new AbortController();
    bffApi
      .vesselDetail(selectedId, page === 'live' ? tMin : undefined, ctrl.signal)
      .then(({ data, ms }) => {
        setSelectedVessel(data.vessel);
        recordApi('BFF SHIP', ms);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [selectedId, page === 'live' ? Math.floor(tMin) : -1, page, recordApi]);

  const mode: 'live' | 'history' = page === 'history' ? 'history' : 'live';
  const activeVessels: FleetVessel[] = mode === 'history' ? histData?.vessels || [] : liveData?.vessels || [];
  const activePorts: PortStat[] = mode === 'history' ? histData?.ports || [] : liveData?.ports || [];
  const activeCounts =
    mode === 'history'
      ? histData?.counts || { all: 0, in: 0, wait8: 0, wait48: 0 }
      : liveData?.counts || { all: 0, in: 0, wait8: 0, wait48: 0 };

  const activeFilterBadge = useMemo(() => {
    let n = 0;
    if (filters.filt !== 'all') n++;
    if (filters.dir !== 'all') n++;
    if (filters.corr !== 'all') n++;
    if (filters.zone !== 'all') n++;
    if (filters.cargo !== 'all') n++;
    if (filters.anom !== 'all') n++;
    if (filters.speedMin.trim() || filters.speedMax.trim()) n++;
    return n;
  }, [filters]);

  const triggerFocus = (kind: 'fitAll' | 'panShip' | 'fitTrack' | 'fitPort', zoneName?: string) => {
    focusSeqRef.current += 1;
    setFocusReq({ seq: focusSeqRef.current, kind, zoneName });
  };

  const handleSelectVessel = (id: number | null, pan = true) => {
    setSelectedId(id);
    if (id !== null && pan) {
      if (page !== 'live' && page !== 'history') setPage('live');
      setTimeout(() => triggerFocus('panShip'), 60);
    }
  };

  const handleSelectPort = (zoneName: string | null) => {
    setSelectedPort(zoneName);
    if (zoneName) {
      setSelectedId(null);
      setDrawerHidden(false);
      triggerFocus('fitPort', zoneName);
    }
  };

  const selIdx = selectedId !== null ? activeVessels.findIndex((v) => v.id === selectedId) : -1;
  const isMapView = page === 'live' || page === 'history';

  return (
    <div className="shell">
      <header className="topbar">
        <div className="logo">
          <Anchor size={18} />
          <span>Ho Chi Minh City - Port Community System</span>
        </div>

        <div className="top-actions">
          {availableDates.length > 0 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button
                className="btn-ghost"
                style={{ padding: '4px 7px' }}
                disabled={dateIdx <= 0}
                onClick={() => dateIdx > 0 && handleDateChange(availableDates[dateIdx - 1].date)}
                title="Previous available date"
              >
                ◀
              </button>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Calendar size={14} style={{ color: 'var(--teal)' }} />
                <input
                  type="date"
                  className="clean mono"
                  style={{ fontWeight: 600, fontSize: 11.5, padding: '3px 7px' }}
                  min={availableDates[0].date}
                  max={availableDates[availableDates.length - 1].date}
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  aria-label="Select AIS Date"
                />
              </div>
              <button
                className="btn-ghost"
                style={{ padding: '4px 7px' }}
                disabled={dateIdx < 0 || dateIdx >= availableDates.length - 1}
                onClick={() =>
                  dateIdx >= 0 &&
                  dateIdx < availableDates.length - 1 &&
                  handleDateChange(availableDates[dateIdx + 1].date)
                }
                title="Next available date"
              >
                ▶
              </button>
            </div>
          )}

          <span className="utc-clock">{liveData?.tsShort || selectedDate}</span>

          {isMapView && (
            <button
              className={`btn-ghost ${!drawerHidden ? 'active' : ''}`}
              onClick={() => setDrawerHidden((v) => !v)}
            >
              {drawerHidden ? `Ships (${activeVessels.length})` : 'Hide List'}
            </button>
          )}
        </div>
      </header>

      <main className="workspace">
        <nav className="left-nav" aria-label="Primary Navigation">
          <button className={`nav-item ${page === 'live' ? 'current' : ''}`} onClick={() => setPage('live')}>
            <Compass size={18} />
            <span>Live Map</span>
          </button>
          <button className={`nav-item ${page === 'history' ? 'current' : ''}`} onClick={() => setPage('history')}>
            <Clock size={18} />
            <span>History</span>
          </button>
          <button className={`nav-item ${page === 'portboard' ? 'current' : ''}`} onClick={() => setPage('portboard')}>
            <LayoutGrid size={18} />
            <span>Port Board</span>
          </button>
          <button className={`nav-item ${page === 'analytics' ? 'current' : ''}`} onClick={() => setPage('analytics')}>
            <BarChart3 size={18} />
            <span>Analytics</span>
          </button>
          <button className={`nav-item ${page === 'ml' ? 'current' : ''}`} onClick={() => setPage('ml')}>
            <TrendingUp size={18} />
            <span>ML Predict</span>
          </button>

          <div className="nav-spacer" />

          <button
            className={`nav-item ${settingsOpen ? 'current' : ''}`}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <Settings size={18} />
            <span>Settings</span>
          </button>
        </nav>

        {settingsOpen && (
          <div className="settings-pop">
            <div className="phead">
              <span>Map Layers</span>
              <button
                style={{ border: 0, background: 'transparent', color: 'var(--muted)' }}
                onClick={() => setSettingsOpen(false)}
              >
                ×
              </button>
            </div>
            <label className="chk-row">
              <input type="checkbox" checked={showPorts} onChange={(e) => setShowPorts(e.target.checked)} />
              Live Port &amp; Terminal Status
            </label>
            <label className="chk-row">
              <input type="checkbox" checked={showPortBorders} onChange={(e) => setShowPortBorders(e.target.checked)} />
              Port Boundary Borders
            </label>
            <label className="chk-row">
              <input type="checkbox" checked={showInfra} onChange={(e) => setShowInfra(e.target.checked)} />
              Pilot Boarding &amp; Turning Basins
            </label>
            <label className="chk-row">
              <input type="checkbox" checked={showAtons} onChange={(e) => setShowAtons(e.target.checked)} />
              AtoN Buoys &amp; Base Stations
            </label>
            <label className="chk-row">
              <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
              Vessel Name &amp; Speed Labels
            </label>
            <label className="chk-row">
              <input type="checkbox" checked={satellite} onChange={(e) => setSatellite(e.target.checked)} />
              Google Satellite Imagery
            </label>

            <div className="phead">
              <span>Playback</span>
              <span className="mono">{liveData?.tsShort || ''}</span>
            </div>
            <div className="set-row">
              <button className="btn-ghost" onClick={() => setPlaying((v) => !v)}>
                {playing ? 'Pause' : 'Play'}
              </button>
              <select className="clean" value={rate} onChange={(e) => setRate(+e.target.value)} style={{ flex: 1 }}>
                <option value={1}>1 min/s</option>
                <option value={2}>2 min/s</option>
                <option value={10}>10 min/s</option>
                <option value={30}>30 min/s</option>
              </select>
              <button
                className="btn-ghost"
                onClick={() => {
                  if (currentDateMeta) setTMin(currentDateMeta.peakMin);
                }}
              >
                ⚡ Peak
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={maxMin}
              value={Math.round(tMin)}
              onChange={(e) => setTMin(+e.target.value)}
            />
          </div>
        )}

        {isMapView && (
          <>
            <section className="map-stage">
              <div className="top-left-map">
                <button
                  className={`map-filter-btn ${activeFilterBadge > 0 || filtersOpen ? 'active' : ''}`}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  <Filter size={14} />
                  <span>Filters</span>
                  {activeFilterBadge > 0 && <span className="f-badge">{activeFilterBadge}</span>}
                </button>

                {page === 'history' && (
                  <>
                    <div className="review-lens">
                      <button
                        className={histWindow === 'all' ? 'active' : ''}
                        onClick={() => setHistWindow('all')}
                      >
                        24h
                      </button>
                      <button
                        className={histWindow === 'custom' ? 'active' : ''}
                        onClick={() => setHistWindow('custom')}
                      >
                        Custom
                      </button>
                    </div>
                    {histWindow === 'custom' && (
                      <div
                        className="pm-pill"
                        style={{ padding: '4px 8px', gap: 6, fontSize: 11.5 }}
                      >
                        <select
                          className="clean mono"
                          style={{ padding: '2px 6px', fontSize: 11 }}
                          value={customStartHr}
                          onChange={(e) => {
                            const v = +e.target.value;
                            setCustomStartHr(v);
                            if (v >= customEndHr) setCustomEndHr(Math.min(24, v + 1));
                          }}
                        >
                          {Array.from({ length: 24 }, (_, h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00
                            </option>
                          ))}
                        </select>
                        <span>-</span>
                        <select
                          className="clean mono"
                          style={{ padding: '2px 6px', fontSize: 11 }}
                          value={customEndHr}
                          onChange={(e) => {
                            const v = +e.target.value;
                            setCustomEndHr(v);
                            if (v <= customStartHr) setCustomStartHr(Math.max(0, v - 1));
                          }}
                        >
                          {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}
              </div>

              {filtersOpen && (
                <div className="filters-tray">
                  <div className="phead">
                    <span>Map Vessel Filters</span>
                    <button
                      style={{ border: 0, background: 'transparent', color: 'var(--muted)' }}
                      onClick={() => setFiltersOpen(false)}
                    >
                      ×
                    </button>
                  </div>

                  <div className="f-field">
                    <label>Direction</label>
                    <select
                      className="clean"
                      value={filters.dir}
                      onChange={(e) => setFilters((f) => ({ ...f, dir: e.target.value as FilterState['dir'] }))}
                    >
                      <option value="all">All Directions</option>
                      <option value="in">Inbound</option>
                      <option value="out">Outbound</option>
                    </select>
                  </div>

                  <div className="f-field">
                    <label>River Corridor</label>
                    <select
                      className="clean"
                      value={filters.corr}
                      onChange={(e) => setFilters((f) => ({ ...f, corr: e.target.value }))}
                    >
                      <option value="all">All Corridors</option>
                      <option value="Lòng Tàu">Lòng Tàu</option>
                      <option value="Soài Rạp">Soài Rạp</option>
                      <option value="Thị Vải">Thị Vải</option>
                      <option value="Offshore">Offshore</option>
                    </select>
                  </div>

                  <div className="f-field">
                    <label>Port / Zone</label>
                    <select
                      className="clean"
                      value={filters.zone}
                      onChange={(e) => setFilters((f) => ({ ...f, zone: e.target.value }))}
                    >
                      <option value="all">All Ports &amp; Zones</option>
                      {zones.map((z) => (
                        <option key={z.code} value={z.name}>
                          {z.code} · {z.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="f-field">
                    <label>Cargo Subtype</label>
                    <select
                      className="clean"
                      value={filters.cargo}
                      onChange={(e) => setFilters((f) => ({ ...f, cargo: e.target.value }))}
                    >
                      <option value="all">All Cargo (70–79)</option>
                      <option value="gen">General Cargo</option>
                      <option value="cont">Cargo / Container</option>
                      <option value="haz">Hazmat Cargo</option>
                      <option value="spec">Special Cargo</option>
                    </select>
                  </div>

                  <button className="btn-ghost" onClick={() => setFilters(INITIAL_FILTERS)}>
                    Reset Filters
                  </button>
                </div>
              )}

              <MapStage
                mode={mode}
                zones={zones}
                atons={atons}
                ports={activePorts}
                vessels={activeVessels}
                historyPolylines={histData?.polylines || []}
                selectedVessel={selectedVessel}
                selectedId={selectedId}
                onSelectVessel={(id) => handleSelectVessel(id, false)}
                onSelectPort={(zName) => handleSelectPort(zName)}
                showPorts={showPorts}
                showPortBorders={showPortBorders}
                showAtons={showAtons}
                showInfra={showInfra}
                showLabels={showLabels}
                satellite={satellite}
                focusReq={focusReq}
              />

              {selectedVessel && (
                <ShipInfoCard
                  vessel={selectedVessel}
                  mode={mode}
                  onClose={() => setSelectedId(null)}
                  onCenter={() => triggerFocus('panShip')}
                  onFitTrack={() => triggerFocus('fitTrack')}
                />
              )}
            </section>

            {!drawerHidden && (
              <VesselDrawer
                tab={drawerTab}
                onTabChange={setDrawerTab}
                vessels={activeVessels}
                counts={activeCounts}
                ports={activePorts}
                selectedId={selectedId}
                selectedPort={selectedPort}
                onSelectVessel={(id) => handleSelectVessel(id, true)}
                onSelectPort={handleSelectPort}
                filters={filters}
                onFilterChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
              />
            )}
          </>
        )}

        {page === 'portboard' && (
          <PortBoardPage
            zones={zones}
            mode={mode}
            tMin={tMin}
            histWindow={histWindow === 'custom' ? 'all' : histWindow}
            selectedDate={selectedDate}
            onInspectShip={(id) => handleSelectVessel(id, true)}
            onApiStat={recordApi}
          />
        )}

        {page === 'analytics' && (
          <AnalyticsPage
            mode={mode}
            tMin={tMin}
            histWindow={histWindow === 'custom' ? 'all' : histWindow}
            selectedDate={selectedDate}
            onInspectShip={(id) => handleSelectVessel(id, true)}
            onApiStat={recordApi}
          />
        )}

        {page === 'ml' && <MlPredictPage zones={zones} selectedDate={selectedDate} onApiStat={recordApi} />}
      </main>
    </div>
  );
};
