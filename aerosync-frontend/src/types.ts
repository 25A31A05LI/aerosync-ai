export type TrafficLevel = "CLEAR" | "LIGHT" | "MEDIUM" | "HEAVY";
export type PlanMode = "ROBUST" | "NAIVE";
export type ActivePage = "HOME" | "VEHICLES" | "PRODUCTS" | "LIVE";

export interface FleetSpecs {
  truck_name: string;
  truck_capacity_kg: number;
  truck_speed_kmh: number;
  truck_mileage_kmpl: number;
  drone_name: string;
  max_payload_kg: number;
  drone_max_distance_km: number;
  initial_battery_pct: number;
  battery_capacity_wh: number;
  safety_reserve_pct: number;
  cruise_speed_kmh: number;
}

export interface CityInfo {
  city_name: string;
  area_name: string;
  center_lat: number;
  center_lng: number;
  display_name: string;
}

export interface HubInfo {
  hub_name: string;
  city_name: string;
  area_name: string;
  lat: number;
  lng: number;
}

export interface UserLocation {
  lat: number;
  lng: number;
  accuracy?: number;
  city?: string;
  area?: string;
  display_name?: string;
  source: "gps" | "fallback";
  timestamp: number;
}

export interface CityNode {
  id: string;
  name: string;
  display_label?: string;
  role?: "HUB" | "DELIVERY_STOP" | "RELAY_ONLY" | "GROUND_PAD" | "INACTIVE";
  lat: number;
  lng: number;
  type: "HUB" | "TRUCK_PAD" | "GROUND_PAD";
  is_pad: boolean;
}

export interface RoadSegment {
  id: string;
  u: string;
  v: string;
  name: string;
  distance_km?: number;
  base_mins: number;
  risk_buffer: number;
  traffic_level: TrafficLevel;
  multiplier: number;
  current_mins: number;
  polyline: [number, number][];
}

export interface DeliveryOrder {
  id: string;
  barcode?: string;
  customer: string;
  address?: string;
  lat: number;
  lng: number;
  stop_id: string | null;
  weight_kg: number;
  deadline_mins: number;
  status?: "PENDING" | "DELIVERED";
  assigned_to: "TRUCK" | "DRONE";
  delivered_at?: number | null;
  sequence_number?: number;
  delivery_title?: string;
  estimated_delivery_mins?: number;
  dispatch_note?: string;
}

export interface TruckState {
  current_node: string;
  next_node: string | null;
  lat: number;
  lng: number;
  state: "MOVING" | "WAITING_FOR_DRONE" | "STANDBY_AT_HUB" | "COMPLETED";
  remaining_stops: string[];
  visited_stops: string[];
  active_road_id: string | null;
  edge_coords: [number, number][];
  edge_progress: number;
  edge_duration_mins: number;
}

export interface DroneMission {
  mission_id: string;
  order_id: string;
  launch_pad: string;
  original_recovery_pad: string;
  selected_recovery_pad: string;
  status: "QUEUED" | "ACTIVE" | "COMPLETED";
}

export interface PadEvaluation {
  pad_id: string;
  pad_name: string;
  pad_type: "HUB" | "TRUCK_PAD" | "GROUND_PAD";
  truck_eta_mins: number;
  truck_eta_clock: string;
  drone_eta_mins: number;
  drone_eta_clock: string;
  recommended_speed_kmh: number;
  eco_sync_applied: boolean;
  return_dist_km: number;
  total_mission_km: number;
  within_max_distance: boolean;
  outbound_burn_pct: number;
  return_flight_pct: number;
  hover_time_mins: number;
  truck_wait_mins: number;
  hover_burn_pct: number;
  landing_burn_pct: number;
  projected_battery_left_pct: number;
  is_safe: boolean;
  status_badge: string;
  objective_score?: number;
}

export type DroneStage =
  | "RIDING_TRUCK"
  | "DOCKED_AT_HUB"
  | "OUTBOUND_LOADED"
  | "DROPPING_BOX"
  | "RETURN_TO_PAD"
  | "HOVERING_AT_PAD"
  | "PRECISION_LANDING"
  | "GROUND_PAD_STANDBY";

export type SyncMode =
  | "NORMAL_CRUISE"
  | "ECO_SPEED_SYNC"
  | "DYNAMIC_PAD_SWITCH"
  | "EMERGENCY_GROUND_PAD";

export interface DroneState {
  lat: number;
  lng: number;
  battery_pct: number;
  payload_kg: number;
  speed_kmh: number;
  mission_flown_km: number;
  stage: DroneStage;
  sync_mode: SyncMode;
  active_mission: DroneMission | null;
  target_lat: number | null;
  target_lng: number | null;
  target_label: string;
  stage_timer_mins: number;
  pad_comparison_table: PadEvaluation[];
  active_landing_breakdown: PadEvaluation | null;
}

export interface DecisionLog {
  clock: string;
  sim_mins: number;
  category: string;
  message: string;
}

export interface BenchmarkProof {
  static_baseline: {
    label: string;
    drone_hover_wait_mins: number;
    truck_wait_mins: number;
    on_time_delivery_pct: number;
    min_battery_remaining_pct: number;
    unsafe_battery_breaches: number;
    fuel_consumed_liters: number;
  };
  aerosync_ai: {
    label: string;
    drone_hover_wait_mins: number;
    truck_wait_mins: number;
    on_time_delivery_pct: number;
    min_battery_remaining_pct: number;
    unsafe_battery_breaches: number;
    dynamic_pad_switches: number;
    eco_speed_syncs: number;
    truck_reroutes: number;
    fuel_consumed_liters: number;
    planned_fuel_liters: number;
    distance_km: number;
  };
}

export interface SimulationSnapshot {
  sim_time_mins: number;
  clock: string;
  running: boolean;
  speed_multiplier: number;
  plan_mode: PlanMode;
  fleet_specs: FleetSpecs;
  hub_info: HubInfo;
  hub_configured: boolean;
  service_radius_km: number;
  city_info: CityInfo;
  nodes: Record<string, CityNode>;
  roads: RoadSegment[];
  orders: DeliveryOrder[];
  truck: TruckState;
  drone: DroneState;
  drone_missions: DroneMission[];
  truck_etas: Record<string, number>;
  decision_logs: DecisionLog[];
  benchmark: BenchmarkProof;
}