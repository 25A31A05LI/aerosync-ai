import React, { useState } from "react";
import {
  Activity,
  BarChart3,
  Terminal,
  ShieldAlert,
  CheckCircle2,
  ArrowRight,
  Truck,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  Legend,
} from "recharts";
import type { SimulationSnapshot, DroneStage } from "../types";

interface TelemetryPanelProps {
  snapshot: SimulationSnapshot;
}

const STAGE_INDEX: Record<DroneStage, number> = {
  RIDING_TRUCK: 0,
  DOCKED_AT_HUB: 0,
  OUTBOUND_LOADED: 1,
  DROPPING_BOX: 2,
  RETURN_TO_PAD: 3,
  HOVERING_AT_PAD: 4,
  PRECISION_LANDING: 5,
  GROUND_PAD_STANDBY: 5,
};

const STAGE_COORDS: [number, number][] = [
  [38, 86],  // 0: Onboard / Hub Launch
  [125, 32], // 1: Loaded Outbound Cruise
  [215, 42], // 2: Customer Drop
  [310, 32], // 3: Sync Return (Speed / Target Adjusted)
  [392, 54], // 4: Stabilized Hover
  [455, 86], // 5: Precision Touchdown
];

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({ snapshot }) => {
  const [bottomTab, setBottomTab] = useState<"PROOF" | "LOGS">("PROOF");

  const { drone, truck, benchmark, fleet_specs } = snapshot;
  const stageIdx = STAGE_INDEX[drone.stage] ?? 0;
  const [uavX, uavY] = STAGE_COORDS[stageIdx];
  const breakdown = drone.active_landing_breakdown;
  const safetyFloor = fleet_specs.safety_reserve_pct || 20;
  const maxDroneKm = fleet_specs.drone_max_distance_km || 12;

  // Build Optimized Truck Stop Sequence Display using Delivery 1, Delivery 2... labels
  const fullSequence = [
    ...truck.visited_stops,
    ...(truck.next_node && !truck.visited_stops.includes(truck.next_node)
      ? [truck.next_node]
      : []),
    ...truck.remaining_stops.filter((s) => s !== truck.next_node),
  ];

  const readableNode = (nodeId?: string | null) => {
    if (!nodeId) return "ONBOARD";
    return snapshot.nodes[nodeId]?.display_label || nodeId;
  };

  const readableOrder = (orderId: string) => {
    const found = snapshot.orders.find((o) => o.id === orderId);
    return found ? `${found.delivery_title} (${found.customer})` : orderId;
  };

  const chartData = [
    {
      metric: "Fuel (L)",
      Static: benchmark.static_baseline.fuel_consumed_liters,
      AeroSync: benchmark.aerosync_ai.fuel_consumed_liters,
    },
    {
      metric: "UAV Hover (m)",
      Static: benchmark.static_baseline.drone_hover_wait_mins,
      AeroSync: benchmark.aerosync_ai.drone_hover_wait_mins,
    },
    {
      metric: "Min Bat (%)",
      Static: benchmark.static_baseline.min_battery_remaining_pct,
      AeroSync: benchmark.aerosync_ai.min_battery_remaining_pct,
    },
  ];

  const syncBadgeStyle =
    drone.sync_mode === "ECO_SPEED_SYNC"
      ? "border-[#F59E0B] bg-[#F59E0B]/15 text-[#FCD34D]"
      : drone.sync_mode === "DYNAMIC_PAD_SWITCH"
      ? "border-[#10B981] bg-[#10B981]/15 text-[#6EE7B7]"
      : drone.sync_mode === "EMERGENCY_GROUND_PAD"
      ? "border-[#EF4444] bg-[#EF4444]/15 text-[#FCA5A5]"
      : "border-[#263040] bg-[#161B22] text-[#94A3B8]";

  return (
    <div className="h-full w-full flex flex-col bg-[#0F1318] border-l border-[#222934] overflow-y-auto">
      {/* 1. FUEL-MINIMAL & DEADLINE-OPTIMIZED DELIVERY SEQUENCE STRIP */}
      <div className="px-3.5 py-2.5 border-b border-[#222934] bg-[#12171E]">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
              Optimized Truck Route (Fuel: {benchmark.aerosync_ai.fuel_consumed_liters}L /{" "}
              {fleet_specs.truck_mileage_kmpl} km/L)
            </span>
          </div>
          {benchmark.aerosync_ai.truck_reroutes > 0 && (
            <span className="text-[9px] font-mono-tech px-1.5 py-0.5 bg-[#F97316]/15 border border-[#F97316] text-[#FDBA74] rounded-[2px]">
              RE-SEQUENCED ({benchmark.aerosync_ai.truck_reroutes}x)
            </span>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-1 font-mono-tech text-[10px]">
          {fullSequence.length === 1 && truck.state === "STANDBY_AT_HUB" ? (
            <span className="px-2 py-0.5 rounded-[2px] border border-[#10B981] bg-[#064E3B]/40 text-[#6EE7B7] font-semibold">
              CENTRAL HUB STANDBY (0.00 L FUEL — DIRECT HUB UAV DISPATCH)
            </span>
          ) : (
            fullSequence.map((stopId, idx) => {
              const isVisited = idx < truck.visited_stops.length;
              const isCurrentTarget = stopId === truck.next_node;
              const label = readableNode(stopId);
              return (
                <React.Fragment key={`${stopId}-${idx}`}>
                  <span
                    className={`px-1.5 py-0.5 rounded-[2px] border ${
                      isCurrentTarget
                        ? "border-[#3B82F6] bg-[#1D4ED8]/30 text-[#93C5FD] font-bold"
                        : isVisited
                        ? "border-[#1E293B] bg-[#090B0E] text-[#64748B] line-through"
                        : "border-[#263040] bg-[#161B22] text-[#CBD5E1]"
                    }`}
                  >
                    {label}
                  </span>
                  {idx < fullSequence.length - 1 && (
                    <ArrowRight className="w-2.5 h-2.5 text-[#475569]" />
                  )}
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>

      {/* 2. LIVE DRONE FLIGHT LIFECYCLE SCHEMATIC, RANGE & BATTERY PHYSICS */}
      <div className="px-3.5 py-3 border-b border-[#222934]">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
              UAV Flight Profile & Range Envelope
            </span>
          </div>
          <span
            className={`text-[10px] font-mono-tech px-2 py-0.5 border rounded-[2px] ${syncBadgeStyle}`}
          >
            {drone.sync_mode.replace(/_/g, " ")}
          </span>
        </div>

        {/* Avionics SVG Flight Profile */}
        <div className="bg-[#090B0E] border border-[#1E2631] rounded-[2px] p-2 mb-2.5">
          <svg viewBox="0 0 495 108" className="w-full h-[92px]">
            <line x1="16" y1="88" x2="478" y2="88" stroke="#1E293B" strokeWidth="1.5" />
            <polyline
              points="38,86 125,32 215,42 310,32 392,54 455,86"
              fill="none"
              stroke="#1E293B"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <polyline
              points={STAGE_COORDS.slice(0, stageIdx + 1)
                .map((p) => `${p[0]},${p[1]}`)
                .join(" ")}
              fill="none"
              stroke="#0EA5E9"
              strokeWidth="2.2"
            />

            {[
              { x: 38, y: 86, lbl: "LAUNCH" },
              { x: 125, y: 32, lbl: "OUTBOUND" },
              { x: 215, y: 42, lbl: "DROP BOX" },
              { x: 310, y: 32, lbl: "SYNC RET" },
              { x: 392, y: 54, lbl: "HOVER" },
              { x: 455, y: 86, lbl: "LAND (-2%)" },
            ].map((pt, i) => (
              <g key={pt.lbl}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={i === stageIdx ? 4.5 : 3}
                  fill={i <= stageIdx ? "#0EA5E9" : "#0F1318"}
                  stroke={i === stageIdx ? "#F8FAFC" : "#475569"}
                  strokeWidth="1.5"
                />
                <text
                  x={pt.x}
                  y={102}
                  textAnchor="middle"
                  fill={i === stageIdx ? "#E6EDF3" : "#64748B"}
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {pt.lbl}
                </text>
              </g>
            ))}

            <g transform={`translate(${uavX}, ${uavY - 12})`}>
              <rect
                x="-14"
                y="-8"
                width="28"
                height="10"
                rx="1"
                fill="#082F49"
                stroke="#0EA5E9"
                strokeWidth="1.2"
              />
              {drone.payload_kg > 0 && (
                <rect
                  x="-5"
                  y="2"
                  width="10"
                  height="7"
                  fill="#F59E0B"
                  stroke="#FDE047"
                  strokeWidth="0.8"
                />
              )}
            </g>
          </svg>
        </div>

        {/* 4 Telemetry Readout Cells */}
        <div className="grid grid-cols-4 gap-1.5 font-mono-tech mb-2.5">
          <div className="bg-[#090B0E] border border-[#1E2631] px-2 py-1.5 rounded-[2px]">
            <div className="text-[9px] text-[#7A8699]">STAGE</div>
            <div className="text-[10px] font-semibold text-[#E6EDF3] truncate">
              {drone.stage.replace(/_/g, " ")}
            </div>
          </div>

          <div className="bg-[#090B0E] border border-[#1E2631] px-2 py-1.5 rounded-[2px]">
            <div className="text-[9px] text-[#7A8699]">AIRSPEED</div>
            <div
              className={`text-[10px] font-semibold ${
                drone.sync_mode === "ECO_SPEED_SYNC" ? "text-[#FCD34D]" : "text-[#38BDF8]"
              }`}
            >
              {drone.speed_kmh.toFixed(1)} km/h
            </div>
          </div>

          <div className="bg-[#090B0E] border border-[#1E2631] px-2 py-1.5 rounded-[2px]">
            <div className="text-[9px] text-[#7A8699]">DIST / MAX KM</div>
            <div className="text-[10px] font-semibold text-[#E6EDF3]">
              {drone.mission_flown_km.toFixed(1)} / {maxDroneKm}km
            </div>
          </div>

          <div className="bg-[#090B0E] border border-[#1E2631] px-2 py-1.5 rounded-[2px]">
            <div className="text-[9px] text-[#7A8699]">RECOVERY AT</div>
            <div className="text-[10px] font-semibold text-[#10B981] truncate">
              {drone.active_mission
                ? readableNode(drone.active_mission.selected_recovery_pad)
                : "HUB / TRUCK"}
            </div>
          </div>
        </div>

        {/* Dynamic Battery Reserve & Touchdown Breakdown Bar */}
        <div className="bg-[#090B0E] border border-[#1E2631] p-2.5 rounded-[2px] font-mono-tech">
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="text-[#7A8699]">
              BATTERY RESERVE (PAYLOAD: {drone.payload_kg.toFixed(1)} KG)
            </span>
            <span
              className={`font-bold ${
                drone.battery_pct < safetyFloor ? "text-[#EF4444]" : "text-[#10B981]"
              }`}
            >
              {drone.battery_pct.toFixed(1)}% CURRENT
            </span>
          </div>

          <div className="relative h-3 w-full bg-[#161B22] rounded-[1px] overflow-hidden border border-[#263040]">
            <div
              className={`h-full transition-all duration-300 ${
                drone.battery_pct < safetyFloor + 5 ? "bg-[#EF4444]" : "bg-[#0EA5E9]"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, drone.battery_pct))}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-[#EF4444] z-10"
              style={{ left: `${Math.min(95, Math.max(5, safetyFloor))}%` }}
              title={`${safetyFloor}% Mandatory Safety Floor`}
            />
          </div>

          <div className="flex items-center justify-between text-[9px] text-[#7A8699] mt-1.5">
            <span className="text-[#FCA5A5]">{safetyFloor.toFixed(0)}% SAFETY FLOOR</span>
            {breakdown ? (
              <span>
                FLT: <strong className="text-[#CBD5E1]">-{breakdown.return_flight_pct}%</strong> | HOV (
                {breakdown.hover_time_mins}m):{" "}
                <strong className="text-[#FCD34D]">-{breakdown.hover_burn_pct}%</strong> | LAND:{" "}
                <strong className="text-[#CBD5E1]">-{breakdown.landing_burn_pct}%</strong> ➔ LEFT:{" "}
                <strong className="text-[#10B981]">{breakdown.projected_battery_left_pct}%</strong>
              </span>
            ) : (
              <span>Ready — Max UAV Range: {maxDroneKm} km</span>
            )}
          </div>
        </div>
      </div>

      {/* 3. DYNAMIC RENDEZVOUS RECOVERY EVALUATION MATRIX */}
      <div className="px-3.5 py-3 border-b border-[#222934]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
            Live Synchronization & Range Evaluation Matrix
          </span>
          {drone.active_mission && (
            <span className="text-[10px] font-mono-tech text-[#94A3B8]">
              {readableNode(drone.active_mission.original_recovery_pad)} ➔{" "}
              <strong className="text-[#10B981]">
                {readableNode(drone.active_mission.selected_recovery_pad)}
              </strong>
            </span>
          )}
        </div>

        {drone.pad_comparison_table.length > 0 ? (
          <>
            <div className="overflow-x-auto border border-[#1E2631] rounded-[2px]">
              <table className="w-full text-left border-collapse font-mono-tech text-[10px]">
                <thead>
                  <tr className="bg-[#141920] text-[#7A8699] border-b border-[#222934]">
                    <th className="py-1.5 px-2">MEET POINT</th>
                    <th className="py-1.5 px-1">DIST</th>
                    <th className="py-1.5 px-1">T_TRK</th>
                    <th className="py-1.5 px-1">T_UAV</th>
                    <th className="py-1.5 px-1">SPD</th>
                    <th className="py-1.5 px-1">HOV</th>
                    <th className="py-1.5 px-1">HOV%</th>
                    <th className="py-1.5 px-1">LEFT%</th>
                    <th className="py-1.5 px-2">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2029]">
                  {drone.pad_comparison_table.map((row) => {
                    const isSelected = row.status_badge === "SELECTED";
                    const isUnsafe = !row.is_safe;
                    return (
                      <tr
                        key={row.pad_id}
                        className={
                          isSelected
                            ? "bg-[#10B981]/12 text-[#E6EDF3]"
                            : isUnsafe
                            ? "bg-[#EF4444]/8 text-[#94A3B8]"
                            : "bg-[#090B0E] text-[#CBD5E1]"
                        }
                      >
                        <td className="py-1.5 px-2 font-semibold truncate max-w-[96px]">
                          {row.pad_name}
                        </td>
                        <td
                          className={`py-1.5 px-1 ${
                            !row.within_max_distance ? "text-[#EF4444] font-bold" : ""
                          }`}
                        >
                          {row.total_mission_km}k
                        </td>
                        <td className="py-1.5 px-1">{row.truck_eta_mins}m</td>
                        <td className="py-1.5 px-1">{row.drone_eta_mins}m</td>
                        <td
                          className={`py-1.5 px-1 ${
                            row.eco_sync_applied ? "text-[#FCD34D] font-bold" : ""
                          }`}
                        >
                          {row.recommended_speed_kmh}
                        </td>
                        <td
                          className={`py-1.5 px-1 ${
                            row.hover_time_mins > 4 ? "text-[#FCA5A5]" : ""
                          }`}
                        >
                          {row.hover_time_mins}m
                        </td>
                        <td className="py-1.5 px-1">{row.hover_burn_pct}%</td>
                        <td
                          className={`py-1.5 px-1 font-bold ${
                            isUnsafe ? "text-[#EF4444]" : "text-[#10B981]"
                          }`}
                        >
                          {row.projected_battery_left_pct}%
                        </td>
                        <td className="py-1.5 px-2">
                          {isSelected ? (
                            <span className="inline-flex items-center gap-1 text-[#6EE7B7] font-bold">
                              <CheckCircle2 className="w-3 h-3" /> SYNC
                            </span>
                          ) : !row.within_max_distance ? (
                            <span className="text-[#EF4444] text-[9px] font-bold">&gt;MAX KM</span>
                          ) : isUnsafe ? (
                            <span className="inline-flex items-center gap-1 text-[#FCA5A5]">
                              <ShieldAlert className="w-3 h-3" /> &lt;{safetyFloor}%
                            </span>
                          ) : (
                            <span className="text-[#64748B]">VALID</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {breakdown && (
              <div className="mt-2 bg-[#090B0E] border border-[#1E2631] px-2.5 py-2 rounded-[2px] font-mono-tech text-[10px] text-[#94A3B8] space-y-0.5">
                <div className="text-[#7A8699] uppercase text-[9px]">
                  Live Synchronization Proof ({breakdown.pad_name}):
                </div>
                <div>
                  Range Check: {breakdown.total_mission_km} km &le; {maxDroneKm} km Max | Hover:{" "}
                  <strong className="text-[#E6EDF3]">{breakdown.hover_time_mins} min</strong>{" "}
                  {breakdown.eco_sync_applied && (
                    <span className="text-[#FCD34D]">
                      [Eco-Speed {breakdown.recommended_speed_kmh} km/h]
                    </span>
                  )}
                </div>
                <div>
                  E_left = Bat - (Out[{breakdown.outbound_burn_pct}%] + Ret[
                  {breakdown.return_flight_pct}%] + Hov[{breakdown.hover_burn_pct}%] + Land[
                  {breakdown.landing_burn_pct}%]) ={" "}
                  <strong className="text-[#10B981]">
                    {breakdown.projected_battery_left_pct}% &ge; {safetyFloor}%
                  </strong>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="bg-[#090B0E] border border-[#1E2631] p-3 rounded-[2px] font-mono-tech text-[10px] text-[#94A3B8] space-y-1.5">
            <div className="text-[#CBD5E1] font-semibold">
              Scheduled Delivery Manifest ({snapshot.orders.length} Orders):
            </div>
            {snapshot.orders.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between bg-[#12171E] px-2 py-1 border border-[#1E2631]"
              >
                <span className="truncate pr-2">
                  <strong className="text-[#38BDF8]">{o.delivery_title}</strong>: {o.customer} (
                  {o.weight_kg}kg, {o.assigned_to})
                </span>
                <span
                  className={
                    o.status === "DELIVERED" ? "text-[#10B981] font-bold" : "text-[#94A3B8]"
                  }
                >
                  {o.status === "DELIVERED" ? "DELIVERED" : `≤${o.deadline_mins}m`}
                </span>
              </div>
            ))}
            {snapshot.drone_missions.length > 0 && (
              <div className="pt-1 text-[#7A8699]">
                UAV Sorties:{" "}
                {snapshot.drone_missions
                  .map(
                    (m) =>
                      `${readableNode(m.launch_pad)} ➔ ${readableOrder(m.order_id)} ➔ ${readableNode(
                        m.selected_recovery_pad
                      )}`
                  )
                  .join(" | ")}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. BOTTOM TABS: FUEL & SYNC BENCHMARK PROOF vs AUDIT LOG */}
      <div className="flex-1 flex flex-col min-h-[240px]">
        <div className="flex border-b border-[#222934] bg-[#12171E]">
          <button
            onClick={() => setBottomTab("PROOF")}
            className={`flex-1 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
              bottomTab === "PROOF"
                ? "border-[#0EA5E9] text-[#E6EDF3] bg-[#0F1318]"
                : "border-transparent text-[#7A8699] hover:text-[#CBD5E1]"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" /> Fuel & Sync Proof
          </button>
          <button
            onClick={() => setBottomTab("LOGS")}
            className={`flex-1 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
              bottomTab === "LOGS"
                ? "border-[#0EA5E9] text-[#E6EDF3] bg-[#0F1318]"
                : "border-transparent text-[#7A8699] hover:text-[#CBD5E1]"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" /> Audit Stream ({snapshot.decision_logs.length})
          </button>
        </div>

        {bottomTab === "PROOF" ? (
          <div className="p-3.5 space-y-2.5 flex-1">
            <div className="grid grid-cols-4 gap-1.5 font-mono-tech">
              <div className="bg-[#090B0E] border border-[#1E2631] p-2 rounded-[2px]">
                <div className="text-[9px] text-[#7A8699]">FUEL USED</div>
                <div className="text-[11px] mt-0.5">
                  <span className="text-[#EF4444] line-through mr-1">
                    {benchmark.static_baseline.fuel_consumed_liters}L
                  </span>
                  <strong className="text-[#10B981]">
                    {benchmark.aerosync_ai.fuel_consumed_liters}L
                  </strong>
                </div>
              </div>

              <div className="bg-[#090B0E] border border-[#1E2631] p-2 rounded-[2px]">
                <div className="text-[9px] text-[#7A8699]">UAV HOVER</div>
                <div className="text-[11px] mt-0.5">
                  <span className="text-[#EF4444] line-through mr-1">
                    {benchmark.static_baseline.drone_hover_wait_mins}m
                  </span>
                  <strong className="text-[#10B981]">
                    {benchmark.aerosync_ai.drone_hover_wait_mins}m
                  </strong>
                </div>
              </div>

              <div className="bg-[#090B0E] border border-[#1E2631] p-2 rounded-[2px]">
                <div className="text-[9px] text-[#7A8699]">ON-TIME SLA</div>
                <div className="text-[11px] mt-0.5">
                  <span className="text-[#EF4444] mr-1">
                    {benchmark.static_baseline.on_time_delivery_pct}%
                  </span>
                  <strong className="text-[#10B981]">
                    {benchmark.aerosync_ai.on_time_delivery_pct}%
                  </strong>
                </div>
              </div>

              <div className="bg-[#090B0E] border border-[#1E2631] p-2 rounded-[2px]">
                <div className="text-[9px] text-[#7A8699]">BREACHES</div>
                <div className="text-[11px] mt-0.5">
                  <span className="text-[#EF4444] mr-1">
                    {benchmark.static_baseline.unsafe_battery_breaches}
                  </span>
                  <strong className="text-[#10B981]">
                    {benchmark.aerosync_ai.unsafe_battery_breaches} Safe
                  </strong>
                </div>
              </div>
            </div>

            <div className="h-[135px] w-full bg-[#090B0E] border border-[#1E2631] p-2 rounded-[2px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                  <XAxis
                    dataKey="metric"
                    tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "JetBrains Mono" }}
                    axisLine={{ stroke: "#263040" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#64748B", fontSize: 9, fontFamily: "JetBrains Mono" }}
                    axisLine={{ stroke: "#263040" }}
                    tickLine={false}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "#0F1318",
                      borderColor: "#263040",
                      fontSize: "11px",
                      fontFamily: "JetBrains Mono",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "JetBrains Mono" }} />
                  <Bar dataKey="Static" fill="#EF4444" radius={[1, 1, 0, 0]} />
                  <Bar dataKey="AeroSync" fill="#0EA5E9" radius={[1, 1, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="p-2.5 space-y-1.5 max-h-[215px] overflow-y-auto font-mono-tech text-[10px]">
            {snapshot.decision_logs.map((log, i) => {
              let tagColor = "text-[#94A3B8] border-[#263040]";
              if (log.category === "PAD_SWITCH" || log.category === "HUB_DIRECT") {
                tagColor = "text-[#6EE7B7] border-[#10B981]";
              } else if (log.category === "SPEED_SYNC" || log.category === "RELAY_PLAN") {
                tagColor = "text-[#FCD34D] border-[#F59E0B]";
              } else if (log.category === "TRUCK_REROUTE") {
                tagColor = "text-[#FDBA74] border-[#F97316]";
              } else if (log.category === "LAUNCH") {
                tagColor = "text-[#38BDF8] border-[#0EA5E9]";
              }

              return (
                <div
                  key={`${log.clock}-${i}`}
                  className="bg-[#090B0E] border border-[#1A2029] px-2 py-1.5 rounded-[2px] flex items-start gap-2"
                >
                  <span className="text-[#64748B] shrink-0">{log.clock}</span>
                  <span className={`px-1 border text-[9px] shrink-0 ${tagColor}`}>
                    {log.category}
                  </span>
                  <span className="text-[#CBD5E1] leading-snug">{log.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};