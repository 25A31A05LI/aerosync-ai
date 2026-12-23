import React, { useState, useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  Polyline,
  Marker,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import { Sliders, X, AlertTriangle, Navigation } from "lucide-react";
import type {
  SimulationSnapshot,
  RoadSegment,
  TrafficLevel,
  DeliveryOrder,
  UserLocation,
} from "../types";
import { TILE_URL, TILE_ATTRIBUTION } from "../config";

interface TacticalMapProps {
  snapshot: SimulationSnapshot;
  onInjectTraffic: (roadId: string, level: TrafficLevel) => void;
  userLocation?: UserLocation | null;
}

const ROAD_COLORS: Record<TrafficLevel, string> = {
  CLEAR: "#334155",
  LIGHT: "#EAB308",
  MEDIUM: "#F97316",
  HEAVY: "#EF4444",
};

// Fits HUB + all real delivery locations on one screen.
// Only refits when the set of points changes, not on every simulation tick.
const FitBoundsToDeliveries: React.FC<{
  points: [number, number][];
  pointsKey: string;
}> = ({ points, pointsKey }) => {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 14);
      return;
    }
    const bounds = L.latLngBounds(points.map((p) => L.latLng(p[0], p[1])));
    map.fitBounds(bounds, { padding: [70, 70], maxZoom: 14 });
    const t = setTimeout(() => map.invalidateSize(), 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey, map]);
  return null;
};

function makeHubIcon(isTargetPad: boolean): L.DivIcon {
  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [108, 26],
    iconAnchor: [54, 13],
    html: `<div style="display:flex;align-items:center;justify-content:center;background:${isTargetPad ? "#064E3B" : "#172554"};border:1.5px solid ${isTargetPad ? "#10B981" : "#3B82F6"};border-radius:2px;padding:2px 6px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;color:${isTargetPad ? "#6EE7B7" : "#93C5FD"};white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.8);"><span>CENTRAL HUB</span></div>`,
  });
}

// One marker per REAL order at its real lat/lng - never grouped
function makeDeliveryIcon(
  order: DeliveryOrder,
  isSyncTarget: boolean,
  isCancelledTarget: boolean
): L.DivIcon {
  const delivered = order.status === "DELIVERED";
  const isDrone = order.assigned_to === "DRONE";
  let border = isDrone ? "#0EA5E9" : "#3B82F6";
  let bg = isDrone ? "#082F49" : "#172554";
  let fg = isDrone ? "#7DD3FC" : "#93C5FD";
  if (delivered) {
    border = "#10B981"; bg = "#052E16"; fg = "#6EE7B7";
  } else if (isSyncTarget) {
    border = "#10B981"; bg = "#064E3B"; fg = "#A7F3D0";
  } else if (isCancelledTarget) {
    border = "#EF4444";
  }

  const titleText = order.delivery_title || `Delivery ${order.sequence_number ?? ""}`;
  const modeTag = delivered ? "DONE" : isDrone ? "UAV" : "TRK";

  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [150, 38],
    iconAnchor: [75, 19],
    html: `<div style="display:flex;flex-direction:column;align-items:center;"><div style="display:flex;align-items:center;gap:5px;background:${bg};border:1.5px ${isDrone && !delivered ? "dashed" : "solid"} ${border};border-radius:2px;padding:2px 7px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;color:${fg};white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.85);"><span>${titleText}</span><span style="opacity:0.65;">|</span><span style="font-size:9px;">${modeTag}</span><span style="font-size:9px;color:#CBD5E1;">≤${order.deadline_mins}m</span></div></div>`,
  });
}

function makeTruckIcon(state: string): L.DivIcon {
  const waiting = state === "WAITING_FOR_DRONE";
  const standby = state === "STANDBY_AT_HUB";
  const border = waiting ? "#F59E0B" : standby ? "#10B981" : "#60A5FA";
  const bg = waiting ? "#78350F" : standby ? "#064E3B" : "#1D4ED8";
  const label = waiting ? "SYNC" : standby ? "HUB IDLE" : "TRK-01";
  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [82, 28],
    iconAnchor: [41, 14],
    html: `<div style="display:flex;align-items:center;justify-content:center;gap:5px;background:${bg};border:1.5px solid ${border};border-radius:2px;padding:3px 7px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;color:#FFFFFF;box-shadow:0 0 12px rgba(59,130,246,0.55);white-space:nowrap;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></svg><span>${label}</span></div>`,
  });
}

function makeDroneIcon(batteryPct: number, speedKmh: number, syncMode: string): L.DivIcon {
  let accent = "#0EA5E9";
  if (syncMode === "ECO_SPEED_SYNC") accent = "#F59E0B";
  if (syncMode === "DYNAMIC_PAD_SWITCH") accent = "#10B981";
  if (syncMode === "EMERGENCY_GROUND_PAD" || batteryPct < 20) accent = "#EF4444";
  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [118, 36],
    iconAnchor: [59, 18],
    html: `<div style="display:flex;flex-direction:column;align-items:center;"><div style="display:flex;align-items:center;gap:5px;background:#090D14;border:1.5px solid ${accent};border-radius:2px;padding:2px 6px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;color:#F8FAFC;box-shadow:0 0 14px rgba(14,165,233,0.45);white-space:nowrap;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2.2"><circle cx="5" cy="5" r="3"/><circle cx="19" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/><line x1="7.5" y1="7.5" x2="16.5" y2="16.5"/><line x1="16.5" y1="7.5" x2="7.5" y2="16.5"/></svg><span>${batteryPct.toFixed(0)}%</span><span style="color:#94A3B8;">|</span><span style="color:${accent};">${speedKmh.toFixed(0)}km/h</span></div></div>`,
  });
}

function makeUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [110, 38],
    iconAnchor: [55, 19],
    html: `<div style="display:flex;flex-direction:column;align-items:center;"><div style="width:52px;height:52px;border:2px solid rgba(59,130,246,.9);border-radius:50%;display:flex;align-items:center;justify-content:center;animation:userPing 1.8s ease-out infinite;"><div style="width:16px;height:16px;background:#3B82F6;border:2.5px solid #fff;border-radius:50%;box-shadow:0 0 12px rgba(59,130,246,.9);"></div></div><div style="margin-top:2px;background:#1D4ED8;border:1px solid #60A5FA;color:#fff;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;padding:1px 5px;border-radius:2px;">YOU ARE HERE</div></div>`,
  });
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  snapshot,
  onInjectTraffic,
  userLocation,
}) => {
  const [selectedRoadId, setSelectedRoadId] = useState<string | null>("ROAD_A_B");
  const selectedRoad: RoadSegment | undefined = snapshot.roads.find(
    (r) => r.id === selectedRoadId
  );

  const activeMission = snapshot.drone.active_mission;
  const queuedMission = snapshot.drone_missions.find((m) => m.status === "QUEUED");
  const displayMission = activeMission || queuedMission || null;

  let outboundLine: [number, number][] | null = null;
  let activeReturnLine: [number, number][] | null = null;
  let cancelledReturnLine: [number, number][] | null = null;

  if (displayMission) {
    const launchNode = snapshot.nodes[displayMission.launch_pad];
    const order = snapshot.orders.find((o) => o.id === displayMission.order_id);
    const selPad = snapshot.nodes[displayMission.selected_recovery_pad];
    const origPad = snapshot.nodes[displayMission.original_recovery_pad];
    if (launchNode && order && selPad) {
      outboundLine = [
        [launchNode.lat, launchNode.lng],
        [order.lat, order.lng],
      ];
      const returnStart: [number, number] =
        activeMission &&
        (snapshot.drone.stage === "RETURN_TO_PAD" ||
          snapshot.drone.stage === "HOVERING_AT_PAD")
          ? [snapshot.drone.lat, snapshot.drone.lng]
          : [order.lat, order.lng];
      activeReturnLine = [returnStart, [selPad.lat, selPad.lng]];
      if (
        origPad &&
        displayMission.selected_recovery_pad !== displayMission.original_recovery_pad
      ) {
        cancelledReturnLine = [
          [order.lat, order.lng],
          [origPad.lat, origPad.lng],
        ];
      }
    }
  }

  const hubNode = snapshot.nodes["HUB"];
  const mapPoints: [number, number][] = [];
  if (hubNode) mapPoints.push([hubNode.lat, hubNode.lng]);
  snapshot.orders.forEach((o) => mapPoints.push([o.lat, o.lng]));
  const mapPointsKey =
    mapPoints.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|") +
    `|${snapshot.orders.length}`;

  return (
    <div className="relative h-full w-full select-none bg-[#090B0E]">
      <MapContainer
        center={[
          snapshot.city_info.center_lat,
          snapshot.city_info.center_lng,
        ]}
        zoom={14}
        zoomControl={false}
        className="h-full w-full z-0"
      >
        <FitBoundsToDeliveries points={mapPoints} pointsKey={mapPointsKey} />
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />

        {snapshot.roads.map((road) => {
          const isSelected = road.id === selectedRoadId;
          const isTruckActive = snapshot.truck.active_road_id === road.id;
          const baseColor =
            road.traffic_level === "CLEAR" && isTruckActive
              ? "#3B82F6"
              : ROAD_COLORS[road.traffic_level];
          return (
            <React.Fragment key={road.id}>
              <Polyline
                positions={road.polyline}
                pathOptions={{ color: "#ffffff", weight: 20, opacity: 0.01 }}
                eventHandlers={{ click: () => setSelectedRoadId(road.id) }}
              />
              <Polyline
                positions={road.polyline}
                pathOptions={{
                  color: baseColor,
                  weight: isSelected ? 5.5 : road.traffic_level === "CLEAR" ? 3 : 4.5,
                  opacity: isSelected ? 1 : 0.88,
                  dashArray: road.traffic_level === "HEAVY" ? "7 6" : undefined,
                }}
                eventHandlers={{ click: () => setSelectedRoadId(road.id) }}
              >
                <Tooltip sticky className="tactical-tooltip">
                  {road.name} [{road.traffic_level}] :: {road.current_mins}m
                </Tooltip>
              </Polyline>
            </React.Fragment>
          );
        })}

        {cancelledReturnLine && (
          <Polyline
            positions={cancelledReturnLine}
            pathOptions={{ color: "#EF4444", weight: 2, opacity: 0.65, dashArray: "4 6" }}
          />
        )}
        {outboundLine && (
          <Polyline
            positions={outboundLine}
            pathOptions={{
              color: activeMission ? "#0EA5E9" : "#38BDF8",
              weight: 2.2,
              opacity: activeMission ? 0.9 : 0.5,
              dashArray: "5 5",
            }}
          />
        )}
        {activeReturnLine && (
          <Polyline
            positions={activeReturnLine}
            pathOptions={{
              color:
                snapshot.drone.sync_mode === "DYNAMIC_PAD_SWITCH"
                  ? "#10B981"
                  : snapshot.drone.sync_mode === "ECO_SPEED_SYNC"
                  ? "#F59E0B"
                  : "#0EA5E9",
              weight: 2.8,
              opacity: activeMission ? 0.95 : 0.5,
              dashArray: "6 4",
            }}
          />
        )}

        {hubNode && (
          <Marker
            position={[hubNode.lat, hubNode.lng]}
            icon={makeHubIcon(displayMission?.selected_recovery_pad === "HUB")}
            zIndexOffset={300}
          >
            <Tooltip direction="top" offset={[0, -12]} className="tactical-tooltip">
              {hubNode.name}
            </Tooltip>
          </Marker>
        )}

        {/* One marker per REAL order - no grouping, no pad markers */}
        {snapshot.orders.map((order) => {
          const isSyncTarget = Boolean(
            displayMission && displayMission.selected_recovery_pad === order.id
          );
          const isCancelledTarget = Boolean(
            displayMission &&
              displayMission.original_recovery_pad === order.id &&
              displayMission.selected_recovery_pad !== order.id
          );
          return (
            <Marker
              key={order.id}
              position={[order.lat, order.lng]}
              icon={makeDeliveryIcon(order, isSyncTarget, isCancelledTarget)}
              zIndexOffset={450}
            >
              <Tooltip direction="top" offset={[0, -14]} className="tactical-tooltip">
                <div>
                  <strong>{order.delivery_title}</strong>: {order.customer} (
                  {order.weight_kg}kg, {order.assigned_to}) | ETA: ~
                  {order.estimated_delivery_mins ?? "-"}m / Deadline: +
                  {order.deadline_mins}m [{order.status}]
                  {order.dispatch_note ? (
                    <div style={{ color: "#FCD34D" }}>{order.dispatch_note}</div>
                  ) : null}
                </div>
              </Tooltip>
            </Marker>
          );
        })}

        <Marker
          position={[snapshot.truck.lat, snapshot.truck.lng]}
          icon={makeTruckIcon(snapshot.truck.state)}
          zIndexOffset={650}
        />
        {snapshot.drone.stage !== "RIDING_TRUCK" && (
          <Marker
            position={[snapshot.drone.lat, snapshot.drone.lng]}
            icon={makeDroneIcon(
              snapshot.drone.battery_pct,
              snapshot.drone.speed_kmh,
              snapshot.drone.sync_mode
            )}
            zIndexOffset={900}
          />
        )}

        {userLocation && (
          <Marker
            position={[userLocation.lat, userLocation.lng]}
            icon={makeUserLocationIcon()}
            zIndexOffset={1100}
          >
            <Tooltip permanent direction="top" offset={[0, -28]} className="tactical-tooltip">
              Your Location{" "}
              {userLocation.accuracy ? `±${Math.round(userLocation.accuracy)}m` : ""}
            </Tooltip>
          </Marker>
        )}
      </MapContainer>

      <div className="absolute top-3 left-3 z-[500] w-[330px] bg-[#0F1318]/95 border border-[#222934] rounded-[2px] shadow-2xl">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[#222934] bg-[#141920]">
          <div className="flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#E6EDF3]">
              Interactive Traffic Control
            </span>
          </div>
          {selectedRoad && (
            <button
              onClick={() => setSelectedRoadId(null)}
              className="text-[#7A8699] hover:text-[#E6EDF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="p-3 space-y-2.5">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[#7A8699] mb-1">
              Click Any Street on Map or Select Corridor:
            </label>
            <select
              value={selectedRoadId || ""}
              onChange={(e) => setSelectedRoadId(e.target.value)}
              className="w-full bg-[#090B0E] border border-[#263040] rounded-[2px] px-2 py-1.5 text-xs font-mono-tech text-[#E6EDF3]"
            >
              {snapshot.roads.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} [{r.traffic_level}]
                </option>
              ))}
            </select>
          </div>
          {selectedRoad && (
            <>
              <div className="flex items-center justify-between text-[11px] font-mono-tech bg-[#090B0E] px-2.5 py-1.5 border border-[#1E2631]">
                <span className="text-[#7A8699]">
                  BASE: <strong className="text-[#CBD5E1]">{selectedRoad.base_mins}m</strong>
                </span>
                <span className="text-[#7A8699]">
                  LIVE:{" "}
                  <strong className="text-[#38BDF8]">
                    {selectedRoad.current_mins}m ({selectedRoad.multiplier}x)
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { lvl: "CLEAR", label: "CLEAR", sub: "1.0x", activeCls: "border-[#10B981] bg-[#10B981]/20 text-[#6EE7B7]" },
                    { lvl: "LIGHT", label: "LIGHT", sub: "1.28x", activeCls: "border-[#EAB308] bg-[#EAB308]/20 text-[#FDE047]" },
                    { lvl: "MEDIUM", label: "MEDIUM", sub: "2.6x", activeCls: "border-[#F97316] bg-[#F97316]/20 text-[#FDBA74]" },
                    { lvl: "HEAVY", label: "HEAVY", sub: "6.5x", activeCls: "border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]" },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.lvl}
                    onClick={() => onInjectTraffic(selectedRoad.id, btn.lvl)}
                    className={`flex flex-col items-center py-1.5 px-1 border rounded-[2px] font-mono-tech cursor-pointer ${
                      selectedRoad.traffic_level === btn.lvl
                        ? btn.activeCls
                        : "border-[#263040] bg-[#141920] text-[#94A3B8] hover:text-[#E6EDF3]"
                    }`}
                  >
                    <span className="text-[10px] font-bold">{btn.label}</span>
                    <span className="text-[9px] opacity-80">{btn.sub}</span>
                  </button>
                ))}
              </div>
              <div className="text-[10px] text-[#7A8699] leading-tight flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0 mt-0.5" />
                <span>
                  Re-optimizes delivery order for minimum fuel &amp; deadline
                  compliance in real time.
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="absolute bottom-3 left-3 right-3 z-[500] flex items-center justify-between bg-[#0F1318]/92 border border-[#222934] px-3 py-1.5 rounded-[2px] text-[10px] font-mono-tech">
        <div className="flex items-center gap-4">
          <span className="text-[#93C5FD]">■ DELIVERY 1..N (TRK)</span>
          <span className="text-[#7DD3FC]">□ DELIVERY 1..N (UAV)</span>
          <span className="text-[#6EE7B7]">■ DELIVERED / SYNC TARGET</span>
        </div>
        <div className="hidden xl:flex items-center gap-3 text-[#7A8699]">
          <span className="flex items-center gap-1">
            <Navigation className="w-3 h-3 text-[#3B82F6]" /> FUEL:{" "}
            <strong className="text-[#6EE7B7]">
              {snapshot.benchmark.aerosync_ai.fuel_consumed_liters} L
            </strong>
          </span>
          <span>|</span>
          <span>
            UAV DIST: {snapshot.drone.mission_flown_km.toFixed(2)} /{" "}
            {snapshot.fleet_specs.drone_max_distance_km} km
          </span>
        </div>
      </div>
    </div>
  );
};