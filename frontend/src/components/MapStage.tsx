import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { AtonItem, FleetVessel, PortStat, PortZone, VesselDetail } from '../types';

const HCMC_BOUNDS: L.LatLngBoundsExpression = [
  [10.24, 106.66],
  [10.81, 107.12],
];

const PILOT_STATION = { name: 'Vũng Tàu Pilot Boarding', lat: 10.335, lon: 107.032 };
const TURNING_BASINS = [
  { name: 'Nhà Bè Turning Basin', lat: 10.692, lon: 106.757, r: 420 },
  { name: 'Cát Lái Turning Basin', lat: 10.762, lon: 106.782, r: 380 },
  { name: 'Hiệp Phước Turning Basin', lat: 10.632, lon: 106.765, r: 380 },
];

interface MapStageProps {
  mode: 'live' | 'history';
  zones: PortZone[];
  atons: AtonItem[];
  ports: PortStat[];
  vessels: FleetVessel[];
  historyPolylines: [number, number][][];
  selectedVessel: VesselDetail | null;
  selectedId: number | null;
  onSelectVessel: (id: number | null) => void;
  onSelectPort: (zoneName: string) => void;
  showPorts: boolean;
  showPortBorders: boolean;
  showAtons: boolean;
  showInfra: boolean;
  showLabels: boolean;
  satellite: boolean;
  focusReq: { seq: number; kind: 'fitAll' | 'panShip' | 'fitTrack' | 'fitPort'; zoneName?: string } | null;
}

export const MapStage: React.FC<MapStageProps> = ({
  mode,
  zones,
  atons,
  ports,
  vessels,
  historyPolylines,
  selectedVessel,
  selectedId,
  onSelectVessel,
  onSelectPort,
  showPorts,
  showPortBorders,
  showAtons,
  showInfra,
  showLabels,
  satellite,
  focusReq,
}) => {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const pinsLayerRef = useRef<L.LayerGroup | null>(null);
  const extraLayerRef = useRef<L.LayerGroup | null>(null);
  const historyLayerRef = useRef<L.LayerGroup | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const hitsRef = useRef<{ id: number; name: string; sog: number; x: number; y: number }[]>([]);

  const [tip, setTip] = useState<{ x: number; y: number; name: string; sog: number } | null>(null);
  const [redrawTick, setRedrawTick] = useState(0);

  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;
    const renderer = L.canvas({ padding: 0.2 });
    canvasRendererRef.current = renderer;

    const map = L.map(mapDivRef.current, { zoomControl: false, preferCanvas: true }).fitBounds(HCMC_BOUNDS);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    tileRef.current = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 19,
      attribution: 'Map data &copy; Google · Vishipel AIS',
    }).addTo(map);

    zonesLayerRef.current = L.layerGroup().addTo(map);
    extraLayerRef.current = L.layerGroup().addTo(map);
    historyLayerRef.current = L.layerGroup().addTo(map);
    pinsLayerRef.current = L.layerGroup().addTo(map);

    const triggerDraw = () => setRedrawTick((n) => n + 1);
    map.on('move zoom resize', triggerDraw);

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!tileRef.current) return;
    tileRef.current.setUrl(
      satellite
        ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
    );
  }, [satellite]);

  // Port Boundary Polygons (thin borders + hide toggle)
  useEffect(() => {
    const grp = zonesLayerRef.current;
    const renderer = canvasRendererRef.current;
    if (!grp || !renderer) return;
    grp.clearLayers();
    if (!showPortBorders) return;

    zones.forEach((z) => {
      const stroke = z.kind === 'anchorage' ? '#7c3aed' : '#0284c7';
      L.polygon(z.poly as L.LatLngExpression[], {
        color: stroke,
        weight: 1.3,
        opacity: 0.72,
        dashArray: z.kind === 'anchorage' ? '5,4' : undefined,
        fillColor: stroke,
        fillOpacity: 0.06,
        interactive: false,
        renderer,
      }).addTo(grp);
    });
  }, [zones, showPortBorders]);

  // Port Status Pins
  useEffect(() => {
    const grp = pinsLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!showPorts) return;

    ports.forEach((p) => {
      const dotCol = p.status === 'Congested' ? '#dc2626' : p.status === 'Busy' ? '#d97706' : '#16a34a';
      const icon = L.divIcon({
        className: '',
        html: `<div class="port-pin"><span class="p-dot" style="background:${dotCol}"></span><span class="p-code">${p.code}</span><span>${p.short}</span><span class="mono">(${p.total})</span></div>`,
      });
      L.marker(p.center, { icon })
        .bindTooltip(
          `<strong>${p.code} · ${p.name}</strong> · ${p.status}<br/>${p.berthed} berthed · ${p.inbound} in · ${p.anchored} anchored · ${p.wait8} ≥8h`
        )
        .on('click', () => onSelectPort(p.name))
        .addTo(grp);
    });
  }, [ports, showPorts, onSelectPort]);

  // AtoNs & Infra Overlays
  useEffect(() => {
    const grp = extraLayerRef.current;
    const renderer = canvasRendererRef.current;
    if (!grp || !renderer) return;
    grp.clearLayers();

    if (showInfra) {
      L.circleMarker([PILOT_STATION.lat, PILOT_STATION.lon], {
        radius: 6,
        color: '#0f172a',
        weight: 1.5,
        fillColor: '#facc15',
        fillOpacity: 0.95,
        renderer,
      })
        .bindTooltip(PILOT_STATION.name)
        .addTo(grp);

      TURNING_BASINS.forEach((b) => {
        L.circle([b.lat, b.lon], {
          radius: b.r,
          color: '#0ea5e9',
          weight: 1.2,
          dashArray: '4,4',
          fillOpacity: 0.08,
        })
          .bindTooltip(b.name)
          .addTo(grp);
      });
    }

    if (showAtons) {
      atons.forEach((a) => {
        L.circleMarker([a.lat, a.lon], {
          radius: a.kind === 'base_station' ? 5 : 3.2,
          color: '#0f172a',
          weight: 1,
          fillColor: a.offPos > 0 ? '#dc2626' : a.kind === 'base_station' ? '#2563eb' : '#eab308',
          fillOpacity: 0.9,
          renderer,
        })
          .bindTooltip(`<strong>${a.name}</strong> · ${a.desc}`)
          .addTo(grp);
      });
    }
  }, [atons, showAtons, showInfra]);

  // History Mode: Single unified blue color, softer opacity, NO dots
  useEffect(() => {
    const grp = historyLayerRef.current;
    const renderer = canvasRendererRef.current;
    if (!grp || !renderer) return;
    grp.clearLayers();
    if (mode !== 'history') return;

    const hasSel = selectedId !== null && selectedVessel !== null;
    const pathOp = hasSel ? 0.08 : 0.45;
    if (historyPolylines.length) {
      L.polyline(historyPolylines as L.LatLngExpression[][], {
        color: '#0284c7',
        weight: 2.0,
        opacity: pathOp,
        interactive: false,
        renderer,
      }).addTo(grp);
    }

    if (hasSel && selectedVessel) {
      selectedVessel.segs.forEach((seg) => {
        const ll = seg.map((p) => [p[0], p[1]] as [number, number]);
        L.polyline(ll, { color: '#0f172a', weight: 6, opacity: 0.85, renderer }).addTo(grp);
        L.polyline(ll, { color: '#0ea5e9', weight: 3, opacity: 1, renderer }).addTo(grp);
      });
    }
  }, [mode, historyPolylines, selectedId, selectedVessel]);

  // Imperative Pan / Fit Commands
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusReq) return;
    if (focusReq.kind === 'fitAll') {
      map.fitBounds(HCMC_BOUNDS);
    } else if (focusReq.kind === 'panShip' && selectedVessel) {
      if (mode === 'live' && selectedVessel.pos) {
        map.panTo([selectedVessel.pos.lat, selectedVessel.pos.lon], { animate: true });
      } else {
        const pts: [number, number][] = [];
        selectedVessel.segs.forEach((s) => s.forEach((p) => pts.push([p[0], p[1]])));
        if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [60, 60] });
      }
    } else if (focusReq.kind === 'fitTrack' && selectedVessel) {
      const pts: [number, number][] = [];
      selectedVessel.segs.forEach((s) => s.forEach((p) => pts.push([p[0], p[1]])));
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [60, 60] });
    } else if (focusReq.kind === 'fitPort') {
      const zName = focusReq.zoneName || selectedVessel?.zone;
      const z = zones.find((x) => x.name === zName);
      if (z) map.fitBounds(z.bounds, { padding: [70, 70], maxZoom: 13 });
    }
  }, [focusReq, mode, selectedVessel, zones]);

  // Live Map HTML5 Canvas Renderer: Solid blue moving arrows + list-matched stationary dots
  useEffect(() => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
      canvas.width = size.x * dpr;
      canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    if (mode !== 'live') {
      hitsRef.current = [];
      return;
    }

    if (selectedVessel && selectedVessel.pos) {
      const pos = selectedVessel.pos;
      const pCur = map.latLngToContainerPoint([pos.lat, pos.lon]);
      ctx.save();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      for (let s = 0; s <= pos.segIdx && s < selectedVessel.segs.length; s++) {
        const seg = selectedVessel.segs[s];
        const maxI = s === pos.segIdx ? Math.min(pos.ptIdx, seg.length - 1) : seg.length - 1;
        for (let i = 0; i <= maxI; i++) {
          const pt = map.latLngToContainerPoint([seg[i][0], seg[i][1]]);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        if (s === pos.segIdx) ctx.lineTo(pCur.x, pCur.y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(pCur.x, pCur.y);
      for (let s = pos.segIdx; s < selectedVessel.segs.length; s++) {
        const seg = selectedVessel.segs[s];
        const startI = s === pos.segIdx ? pos.ptIdx + 1 : 0;
        for (let i = startI; i < seg.length; i++) {
          const pt = map.latLngToContainerPoint([seg[i][0], seg[i][1]]);
          if (s > pos.segIdx && i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    const hits: { id: number; name: string; sog: number; x: number; y: number }[] = [];
    const labelCells = new Set<string>();

    for (const v of vessels) {
      const pos = v.pos;
      if (!pos) continue;
      const p = map.latLngToContainerPoint([pos.lat, pos.lon]);
      if (p.x < -20 || p.x > size.x + 20 || p.y < -20 || p.y > size.y + 20) continue;
      const isSel = selectedId === v.id;

      ctx.save();
      ctx.fillStyle = pos.moving ? '#0284c7' : v.dotColor;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isSel ? 2.2 : 1.1;

      if (pos.moving) {
        const len = isSel ? 9.5 : 6.5;
        ctx.translate(p.x, p.y);
        ctx.rotate(pos.rad);
        ctx.beginPath();
        ctx.moveTo(0, -len);
        ctx.lineTo(len * 0.68, len * 0.78);
        ctx.lineTo(0, len * 0.45);
        ctx.lineTo(-len * 0.68, len * 0.78);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, isSel ? 6 : 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      if (isSel) {
        ctx.save();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '700 11px Inter, sans-serif';
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(v.name, p.x + 12, p.y - 6);
        ctx.fillStyle = '#0f172a';
        ctx.fillText(v.name, p.x + 12, p.y - 6);
        ctx.restore();
      } else if (showLabels && (pos.moving || map.getZoom() >= 12)) {
        const key = `${Math.round(p.x / 110)}:${Math.round(p.y / 24)}`;
        if (!labelCells.has(key)) {
          labelCells.add(key);
          const lbl = pos.moving ? `${v.name} · ${pos.sog}kn` : v.name;
          ctx.save();
          ctx.font = '600 10px Inter, sans-serif';
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText(lbl, p.x + 8, p.y - 4);
          ctx.fillStyle = '#1e293b';
          ctx.fillText(lbl, p.x + 8, p.y - 4);
          ctx.restore();
        }
      }

      hits.push({ id: v.id, name: v.name, sog: pos.sog, x: p.x, y: p.y });
    }
    hitsRef.current = hits;
  }, [mode, vessels, selectedId, selectedVessel, showLabels, redrawTick]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'live') {
      if (tip) setTip(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best: { id: number; name: string; sog: number; x: number; y: number } | null = null;
    let bestD = 14 * 14;
    for (const h of hitsRef.current) {
      const d = (h.x - x) ** 2 + (h.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    setTip(best ? { x: x + 14, y: y - 12, name: best.name, sog: best.sog } : null);
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'live') return;
    if ((e.target as HTMLElement).closest('.port-pin, .leaflet-control')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let bestId: number | null = null;
    let bestD = 15 * 15;
    for (const h of hitsRef.current) {
      const d = (h.x - x) ** 2 + (h.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        bestId = h.id;
      }
    }
    if (bestId !== null) onSelectVessel(bestId);
  };

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }} onMouseMove={handleMouseMove} onClick={handleClick}>
      <div ref={mapDivRef} className="map-container" />
      <canvas ref={canvasRef} className="live-canvas" />
      {tip && (
        <div className="map-tip" style={{ left: tip.x, top: tip.y }}>
          <strong>{tip.name}</strong> · {tip.sog} kn
        </div>
      )}
    </div>
  );
};
