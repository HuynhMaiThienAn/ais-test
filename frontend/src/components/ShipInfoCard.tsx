import React from 'react';
import type { VesselDetail } from '../types';

interface ShipInfoCardProps {
  vessel: VesselDetail;
  mode: 'live' | 'history';
  onClose: () => void;
  onCenter: () => void;
  onFitTrack: () => void;
}

export const ShipInfoCard: React.FC<ShipInfoCardProps> = ({
  vessel,
  mode,
  onClose,
  onCenter,
  onFitTrack,
}) => {
  const pos = mode === 'live' ? vessel.pos : null;
  const isMoving = Boolean(pos && pos.moving);
  const statusText = isMoving ? 'Moving' : 'Idle';
  const metricLabel = isMoving ? 'Speed' : 'Idle Time';
  const metricValue = isMoving && pos ? `${pos.sog} kn` : `${vessel.anchH} h`;
  const latLon = pos
    ? `${pos.lat.toFixed(4)}, ${pos.lon.toFixed(4)}`
    : `${vessel.lastLatLon[0].toFixed(4)}, ${vessel.lastLatLon[1].toFixed(4)}`;
  const statusColor = isMoving
    ? 'var(--teal)'
    : vessel.anchH >= 48
    ? 'var(--crit)'
    : vessel.anchH >= 8
    ? 'var(--warn)'
    : 'var(--ok)';

  return (
    <aside className="ship-card">
      <div className="sc-head">
        <div style={{ minWidth: 0 }}>
          <div className="sc-title">
            <span>{vessel.flag.emoji}</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {vessel.name}
            </span>
          </div>
          <div className="sc-sub">
            {vessel.code} · {vessel.cargoLabel}
            {vessel.loa ? ` · ${vessel.loa}×${vessel.beam || '?'}m` : ''}
          </div>
        </div>
        <button className="sc-close" onClick={onClose} title="Close">
          ×
        </button>
      </div>

      <div className="sc-grid">
        <div className="sc-cell">
          <div className="k">MMSI</div>
          <div className="v mono">{vessel.mmsi}</div>
        </div>
        <div className="sc-cell">
          <div className="k">IMO</div>
          <div className="v mono">{vessel.imo || '—'}</div>
        </div>
        <div className="sc-cell">
          <div className="k">Port / Zone</div>
          <div className="v">{vessel.zone}</div>
        </div>
        <div className="sc-cell">
          <div className="k">Status</div>
          <div className="v" style={{ color: statusColor }}>
            {statusText}
          </div>
        </div>
        <div className="sc-cell">
          <div className="k">{metricLabel}</div>
          <div className="v mono" style={{ color: statusColor }}>
            {metricValue}
          </div>
        </div>
        <div className="sc-cell">
          <div className="k">Corridor</div>
          <div className="v">{vessel.corr}</div>
        </div>
      </div>

      <div className="sc-foot mono">{latLon}</div>

      <div className="sc-actions">
        <button onClick={onCenter}>Center</button>
        <button onClick={onFitTrack}>Track</button>
      </div>
    </aside>
  );
};
