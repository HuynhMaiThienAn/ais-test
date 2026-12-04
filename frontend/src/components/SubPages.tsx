import React, { useEffect, useState } from 'react';
import { bffApi } from '../api/client';
import type { AnalyticsResponse, MlPredictionResponse, PortBoardResponse, PortZone } from '../types';

export const PortBoardPage: React.FC<{
  zones: PortZone[];
  mode: 'live' | 'history';
  tMin: number;
  histWindow: 'all' | 'am' | 'pm';
  selectedDate: string;
  onInspectShip: (id: number) => void;
  onApiStat: (label: string, ms: number) => void;
}> = ({ zones, mode, tMin, histWindow, selectedDate, onInspectShip, onApiStat }) => {
  const [zone, setZone] = useState('Cát Lái');
  const [board, setBoard] = useState<PortBoardResponse | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    bffApi
      .portBoard(zone, mode, tMin, histWindow, selectedDate, ctrl.signal)
      .then(({ data, ms }) => {
        setBoard(data);
        onApiStat('BFF BOARD', ms);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [zone, mode, Math.floor(tMin / 5), histWindow, selectedDate]);

  const renderTable = (title: string, rows: PortBoardResponse['arrivals']) => (
    <div className="card-box">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <strong>{title}</strong>
        <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
          {rows.length}
        </span>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Vessel</th>
            <th>MMSI</th>
            <th>Time (UTC+7)</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 40).map((r) => (
            <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => onInspectShip(r.id)}>
              <td>
                <strong>
                  {r.flag.emoji} {r.name}
                </strong>
              </td>
              <td className="mono">{r.mmsi}</td>
              <td className="mono" style={{ fontSize: 11 }}>
                {r.local}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} style={{ color: 'var(--muted)' }}>
                No vessels in this bucket.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="full-page">
      <div className="page-head">
        <div>
          <h2>Port Activity Board</h2>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{board?.rangeLabel || 'Loading...'}</div>
        </div>
        <select className="clean" value={zone} onChange={(e) => setZone(e.target.value)}>
          {zones.map((z) => (
            <option key={z.code} value={z.name}>
              {z.code} · {z.name}
            </option>
          ))}
        </select>
      </div>

      {board && (
        <div className="board-grid">
          {renderTable('Expected / Arrivals', board.arrivals)}
          {renderTable('In Port / Anchored', board.inPort)}
          {renderTable('Departures', board.departures)}
        </div>
      )}
    </div>
  );
};

export const AnalyticsPage: React.FC<{
  mode: 'live' | 'history';
  tMin: number;
  histWindow: 'all' | 'am' | 'pm';
  selectedDate: string;
  onInspectShip: (id: number) => void;
  onApiStat: (label: string, ms: number) => void;
}> = ({ mode, tMin, histWindow, selectedDate, onInspectShip, onApiStat }) => {
  const [data, setData] = useState<AnalyticsResponse | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    bffApi
      .analytics(mode, tMin, histWindow, selectedDate, ctrl.signal)
      .then(({ data: res, ms }) => {
        setData(res);
        onApiStat('BFF ANALYTICS', ms);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [mode, Math.floor(tMin / 5), histWindow, selectedDate]);

  if (!data) return <div className="full-page">Loading analytics...</div>;
  const maxZone = Math.max(1, ...data.byZone.map((z) => z.count));
  const maxWait = Math.max(1, ...data.waitBins.map((b) => b.count));

  return (
    <div className="full-page">
      <div className="page-head">
        <h2>Port Call & Congestion Analytics</h2>
        <span className="utc-clock">{data.rangeLabel}</span>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="k">Active / Recorded Vessels</div>
          <div className="v">{data.kpis.total}</div>
        </div>
        <div className="kpi-card">
          <div className="k">Anchorage Wait ≥ 8h</div>
          <div className="v" style={{ color: 'var(--warn)' }}>
            {data.kpis.wait8}
          </div>
        </div>
        <div className="kpi-card">
          <div className="k">Critical Wait ≥ 48h</div>
          <div className="v" style={{ color: 'var(--crit)' }}>
            {data.kpis.wait48}
          </div>
        </div>
        <div className="kpi-card">
          <div className="k">Median River Transit</div>
          <div className="v">{data.kpis.medianTransitH !== null ? `${data.kpis.medianTransitH} h` : '—'}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
        <div className="card-box">
          <strong style={{ display: 'block', marginBottom: 10 }}>Calls by Port / Zone</strong>
          {data.byZone.map((z) => (
            <div className="bar-row" key={z.zone}>
              <span>{z.zone}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(z.count / maxZone) * 100}%`, background: '#0284c7' }} />
              </div>
              <strong className="mono">{z.count}</strong>
            </div>
          ))}
        </div>

        <div className="card-box">
          <strong style={{ display: 'block', marginBottom: 10 }}>Anchorage Wait Distribution</strong>
          {data.waitBins.map((b) => (
            <div className="bar-row" key={b.label}>
              <span>{b.label}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(b.count / maxWait) * 100}%`, background: b.color }} />
              </div>
              <strong className="mono">{b.count}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="card-box">
        <strong style={{ display: 'block', marginBottom: 10 }}>Longest Anchorage Delays</strong>
        <table className="data-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Vessel</th>
              <th>Port / Zone</th>
              <th>Corridor</th>
              <th>Wait Duration</th>
            </tr>
          </thead>
          <tbody>
            {data.topDelayed.map((v) => (
              <tr key={v.id} style={{ cursor: 'pointer' }} onClick={() => onInspectShip(v.id)}>
                <td className="mono">{v.code}</td>
                <td>
                  <strong>
                    {v.flag.emoji} {v.name}
                  </strong>
                </td>
                <td>{v.zone}</td>
                <td>{v.corr}</td>
                <td>
                  <span className={`status-chip ${v.tone}`}>{v.anchH} h</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const MlPredictPage: React.FC<{
  zones: PortZone[];
  selectedDate: string;
  onApiStat: (label: string, ms: number) => void;
}> = ({ zones, selectedDate, onApiStat }) => {
  const [zone, setZone] = useState('Cát Lái');
  const [corr, setCorr] = useState('Lòng Tàu');
  const [loa, setLoa] = useState(185);
  const [hour, setHour] = useState(9);
  const [queue, setQueue] = useState(18);
  const [pred, setPred] = useState<MlPredictionResponse | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    bffApi
      .mlPredict(zone, corr, loa, hour, queue, selectedDate, ctrl.signal)
      .then(({ data, ms }) => {
        setPred(data);
        onApiStat('BFF ML', ms);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [zone, corr, loa, hour, queue, selectedDate]);

  return (
    <div className="full-page">
      <div className="page-head">
        <div>
          <h2>ML Anchorage Wait & Congestion Predictor</h2>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Empirical quantile & scenario baseline computed by the FastAPI BFF ({selectedDate})
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
        <div className="card-box" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <strong>Scenario Inputs</strong>
          <div className="f-field">
            <label>Destination Terminal</label>
            <select className="clean" value={zone} onChange={(e) => setZone(e.target.value)}>
              {zones.map((z) => (
                <option key={z.code} value={z.name}>
                  {z.code} · {z.name}
                </option>
              ))}
            </select>
          </div>
          <div className="f-field">
            <label>River Corridor</label>
            <select className="clean" value={corr} onChange={(e) => setCorr(e.target.value)}>
              <option value="Lòng Tàu">Lòng Tàu</option>
              <option value="Soài Rạp">Soài Rạp</option>
              <option value="Thị Vải">Thị Vải</option>
            </select>
          </div>
          <div className="f-field">
            <label>Vessel LOA ({loa} m)</label>
            <input type="range" min={60} max={360} value={loa} onChange={(e) => setLoa(+e.target.value)} />
          </div>
          <div className="f-field">
            <label>Arrival Hour UTC+7 ({hour}:00)</label>
            <input type="range" min={0} max={23} value={hour} onChange={(e) => setHour(+e.target.value)} />
          </div>
          <div className="f-field">
            <label>Vũng Tàu Anchorage Queue ({queue} ships)</label>
            <input type="range" min={0} max={50} value={queue} onChange={(e) => setQueue(+e.target.value)} />
          </div>
        </div>

        {pred && (
          <div>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="k">Median Expected Wait (P50)</div>
                <div className="v">{pred.p50WaitH} h</div>
              </div>
              <div className="kpi-card">
                <div className="k">Upper Bound Wait (P85)</div>
                <div className="v" style={{ color: 'var(--warn)' }}>
                  {pred.p85WaitH} h
                </div>
              </div>
              <div className="kpi-card">
                <div className="k">Prob. Delay ≥ 8h / ≥ 48h</div>
                <div className="v" style={{ color: pred.risk === 'High' ? 'var(--crit)' : 'var(--ink)' }}>
                  {pred.probGt8h}% / {pred.probGt48h}%
                </div>
              </div>
              <div className="kpi-card">
                <div className="k">Expected River Transit</div>
                <div className="v">{pred.expectedTransitH} h</div>
              </div>
            </div>
            <div className="card-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong>Operational Dispatch Recommendation</strong>
                <span
                  className={`status-chip ${pred.risk === 'High' ? 'crit' : pred.risk === 'Moderate' ? 'warn' : 'ok'}`}
                >
                  {pred.risk} Risk
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: '#1e293b' }}>{pred.recommendation}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
