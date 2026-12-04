import React from 'react';
import type { FilterState, FleetVessel, PortStat } from '../types';

interface VesselDrawerProps {
  tab: 'vessels' | 'ports';
  onTabChange: (t: 'vessels' | 'ports') => void;
  vessels: FleetVessel[];
  counts: { all: number; in: number; wait8: number; wait48: number };
  ports: PortStat[];
  selectedId: number | null;
  selectedPort: string | null;
  onSelectVessel: (id: number) => void;
  onSelectPort: (zoneName: string | null) => void;
  filters: FilterState;
  onFilterChange: (patch: Partial<FilterState>) => void;
}

export const VesselDrawer: React.FC<VesselDrawerProps> = ({
  tab,
  onTabChange,
  vessels,
  counts,
  ports,
  selectedId,
  selectedPort,
  onSelectVessel,
  onSelectPort,
  filters,
  onFilterChange,
}) => {
  const activePort = selectedPort ? ports.find((p) => p.name === selectedPort) : null;
  let lastAlpha = '';

  return (
    <aside className="right-drawer">
      <div className="drawer-tabs">
        <button
          className={tab === 'vessels' ? 'active' : ''}
          onClick={() => {
            onSelectPort(null);
            onTabChange('vessels');
          }}
        >
          Vessels ({vessels.length})
        </button>
        <button className={tab === 'ports' ? 'active' : ''} onClick={() => onTabChange('ports')}>
          Ports ({ports.length})
        </button>
      </div>

      {tab === 'vessels' && !activePort && (
        <>
          <div className="drawer-tools">
            <div className="search-box">
              <input
                type="text"
                placeholder="Search vessel name, MMSI, IMO, port..."
                value={filters.search}
                onChange={(e) => onFilterChange({ search: e.target.value })}
              />
              {filters.search && (
                <button className="search-clear" onClick={() => onFilterChange({ search: '' })} title="Clear search">
                  ×
                </button>
              )}
            </div>

            <div className="triage-pills">
              <button
                className={`t-pill ${filters.filt === 'all' ? 'active' : ''}`}
                onClick={() => onFilterChange({ filt: 'all' })}
              >
                All ({counts.all})
              </button>
              <button
                className={`t-pill ${filters.filt === 'wait8' ? 'active' : ''}`}
                onClick={() => onFilterChange({ filt: 'wait8' })}
              >
                Moving ({counts.wait8})
              </button>
              <button
                className={`t-pill ${filters.filt === 'wait48' ? 'active' : ''}`}
                onClick={() => onFilterChange({ filt: 'wait48' })}
              >
                Idle ({counts.wait48})
              </button>
            </div>

            <div className="sort-bar">
              <span>Sort</span>
              <div className="sort-btns">
                {(
                  [
                    ['id', 'Default'],
                    ['az', 'A-Z'],
                    ['wait', 'Idle'],
                    ['speed', 'Speed'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    className={filters.sort === k ? 'active' : ''}
                    onClick={() => onFilterChange({ sort: k })}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rd-list">
            {vessels.length === 0 && (
              <div style={{ padding: 18, color: 'var(--muted)', fontSize: 12 }}>No Cargo vessels match your filters.</div>
            )}
            {vessels.slice(0, 220).map((v) => {
              let header: React.ReactNode = null;
              if (filters.sort === 'az') {
                const ch = (v.name.trim()[0] || '#').toUpperCase();
                const alpha = /[A-Z]/.test(ch) ? ch : '#';
                if (alpha !== lastAlpha) {
                  lastAlpha = alpha;
                  header = <div className="alpha-head">{alpha}</div>;
                }
              }
              const toneCls = v.tone === 'crit' ? 'tone-crit' : v.tone === 'warn' ? 'tone-warn' : '';
              const isMoving = Boolean(v.pos && v.pos.moving);
              return (
                <React.Fragment key={v.id}>
                  {header}
                  <button
                    className={`q-row ${toneCls} ${selectedId === v.id ? 'active' : ''}`}
                    onClick={() => onSelectVessel(v.id)}
                  >
                    <div className="q-row-top">
                      <span className="vname">{v.name}</span>
                      <span className={`ship-stat-badge ${isMoving ? 'moving' : 'idle'}`}>
                        {isMoving && v.pos ? `${v.pos.sog} kn` : `Idle ${v.anchH}h`}
                      </span>
                    </div>
                    <span className="r2" style={{ paddingLeft: 0 }}>
                      {v.flag.emoji} {v.zone}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </>
      )}

      {(tab === 'ports' || activePort) && (
        <div className="rd-list">
          {activePort ? (
            <div style={{ padding: 12 }}>
              <button className="btn-ghost" style={{ marginBottom: 10 }} onClick={() => onSelectPort(null)}>
                ← All Ports
              </button>
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {activePort.code} · {activePort.name}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', margin: '4px 0 10px' }}>
                {activePort.terminals.join(' · ')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                <div className="card-box" style={{ padding: 9 }}>
                  <div style={{ fontSize: 10, color: 'var(--muted)' }}>Berthed / Anchored</div>
                  <div className="mono" style={{ fontWeight: 700, fontSize: 15 }}>
                    {activePort.berthed} / {activePort.anchored}
                  </div>
                </div>
                <div className="card-box" style={{ padding: 9 }}>
                  <div style={{ fontSize: 10, color: 'var(--muted)' }}>Delayed ≥8h / ≥48h</div>
                  <div className="mono" style={{ fontWeight: 700, fontSize: 15 }}>
                    {activePort.wait8} / {activePort.wait48}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 6 }}>
                VESSELS IN ZONE ({activePort.ships.length})
              </div>
              {activePort.ships.map((v) => {
                const toneCls = v.tone === 'crit' ? 'tone-crit' : v.tone === 'warn' ? 'tone-warn' : '';
                return (
                  <button
                    key={v.id}
                    className={`q-row ${toneCls}`}
                    onClick={() => onSelectVessel(v.id)}
                    style={{ borderRadius: 6, marginBottom: 4 }}
                  >
                    <span className="vname">
                      <span className="idx-pill">{v.code}</span>
                      {v.flag.emoji} {v.name}
                    </span>
                    <span className="r2">{v.hint}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            ports.map((p) => {
              const chip = p.status === 'Congested' ? 'crit' : p.status === 'Busy' ? 'warn' : 'ok';
              return (
                <button
                  key={p.code}
                  className="q-row"
                  style={{ background: '#fff', boxShadow: 'none', padding: '10px 14px' }}
                  onClick={() => onSelectPort(p.name)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                    <span className="vname">
                      <span className="idx-pill">{p.code}</span>
                      {p.name}
                    </span>
                    <span className={`status-chip ${chip}`}>
                      {p.status} ({p.total})
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>{p.terminals.join(' · ')}</div>
                  <div className="mono" style={{ fontSize: 11, color: '#334155', marginTop: 3 }}>
                    {p.berthed} berthed · {p.inbound} in · {p.wait8} ≥8h · med {p.medWait}h
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};
