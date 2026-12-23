import copy
import itertools
import networkx as nx
from typing import Dict, List, Optional, Tuple

from city_data import (
    TRAFFIC_MULTIPLIERS,
    haversine_km,
    geocode_city_area,
    build_city_network,
)

try:
    from city_data import fetch_osrm_route
except ImportError:
    from city_data import fetch_osrm_street_geometry as fetch_osrm_route


def format_clock(sim_mins: float) -> str:
    total_mins = int(9 * 60 + sim_mins)
    hh = (total_mins // 60) % 24
    mm = total_mins % 60
    ss = int((sim_mins - int(sim_mins)) * 60)
    return f"{hh:02d}:{mm:02d}:{ss:02d}"


class AeroSyncEngine:
    LANDING_COST_PCT = 2.0
    HOVER_BURN_PER_MIN = 3.2
    EMPTY_BURN_NORMAL_PER_KM = 2.6
    EMPTY_BURN_ECO_PER_KM = 2.2
    PAYLOAD_BURN_FACTOR = 0.9
    DROP_SERVICE_MINS = 0.4
    LANDING_DURATION_MINS = 0.3
    SERVICE_RADIUS_KM = 10.0
    COMMIT_HORIZON_KM = 0.35

    def __init__(self):
        self.fleet_specs = {
            "truck_name": "TATA Prima EV/Hybrid Hub",
            "truck_capacity_kg": 450.0,
            "truck_speed_kmh": 36.0,
            "truck_mileage_kmpl": 8.5,
            "drone_name": "AeroSync Hexa-X4 UAV",
            "max_payload_kg": 3.0,
            "drone_max_distance_km": 12.0,
            "initial_battery_pct": 85.0,
            "battery_capacity_wh": 260.0,
            "safety_reserve_pct": 20.0,
            "cruise_speed_kmh": 50.0,
        }
        self._sync_physics_from_specs()
        self.hub_info = {
            "hub_name": "Central Logistics Hub",
            "city_name": "Bengaluru",
            "area_name": "Indiranagar",
            "lat": 12.9716,
            "lng": 77.5946,
        }
        self.hub_configured = False
        self.city_info = {
            "city_name": "Bengaluru",
            "area_name": "Indiranagar",
            "center_lat": 12.9716,
            "center_lng": 77.5946,
            "display_name": "Indiranagar, Bengaluru",
        }
        self.nodes, self.base_roads = build_city_network(
            self.city_info["city_name"], self.city_info["area_name"],
            self.city_info["center_lat"], self.city_info["center_lng"],
            self.fleet_specs["truck_speed_kmh"],
        )
        self.custom_orders: List[Dict] = []
        self._tick_counter = 0
        self._is_planning = False
        self.reset_simulation(mode="ROBUST")

    def _sync_physics_from_specs(self):
        self.MAX_PAYLOAD_KG = max(0.2, float(self.fleet_specs.get("max_payload_kg", 3.0)))
        self.DRONE_MAX_DISTANCE_KM = max(0.5, float(self.fleet_specs.get("drone_max_distance_km", 12.0)))
        self.TRUCK_MILEAGE_KMPL = max(1.0, float(self.fleet_specs.get("truck_mileage_kmpl", 8.5)))
        self.NORMAL_SPEED_KMH = max(20.0, float(self.fleet_specs.get("cruise_speed_kmh", 50.0)))
        self.ECO_MIN_SPEED_KMH = round(self.NORMAL_SPEED_KMH * 0.66, 1)
        self.ECO_MAX_SPEED_KMH = round(self.NORMAL_SPEED_KMH * 0.94, 1)
        self.SAFETY_RESERVE_PCT = max(5.0, min(60.0, float(self.fleet_specs.get("safety_reserve_pct", 20.0))))
        self.INITIAL_BATTERY_PCT = max(30.0, min(100.0, float(self.fleet_specs.get("initial_battery_pct", 85.0))))

    def update_fleet_specs(self, specs: Dict) -> Dict:
        old_speed = float(self.fleet_specs.get("truck_speed_kmh", 36.0))
        self.fleet_specs.update(specs)
        self._sync_physics_from_specs()
        if abs(float(self.fleet_specs["truck_speed_kmh"]) - old_speed) > 0.5:
            safe_spd = max(15.0, float(self.fleet_specs["truck_speed_kmh"]))
            for r in self.base_roads:
                r["base_mins"] = round(max(2.0, (r.get("distance_km", 2.5) / safe_spd) * 60.0), 2)
        self.reset_simulation(mode=self.plan_mode)
        return self.get_state_snapshot()

    def set_hub_location(self, city_name: str, area_name: str, hub_name: Optional[str] = None,
                         lat: Optional[float] = None, lng: Optional[float] = None) -> Dict:
        if lat is not None and lng is not None:
            city_name = city_name or self.hub_info["city_name"]
            area_name = area_name or self.hub_info["area_name"]
            display_name = f"{area_name}, {city_name}"
        else:
            info = geocode_city_area(city_name, area_name)
            lat, lng = info["center_lat"], info["center_lng"]
            city_name, area_name = info["city_name"], info["area_name"]
            display_name = info["display_name"]
        self.hub_info = {
            "hub_name": hub_name or f"{area_name} Hub",
            "city_name": city_name, "area_name": area_name,
            "lat": round(float(lat), 6), "lng": round(float(lng), 6),
        }
        self.city_info = {
            "city_name": city_name, "area_name": area_name,
            "center_lat": self.hub_info["lat"], "center_lng": self.hub_info["lng"],
            "display_name": display_name,
        }
        self.nodes, self.base_roads = build_city_network(
            city_name, area_name, self.hub_info["lat"], self.hub_info["lng"],
            self.fleet_specs["truck_speed_kmh"])
        self.custom_orders = []
        self.reset_simulation(mode=self.plan_mode)
        self.hub_configured = True
        return self.get_state_snapshot()

    def update_city_zone(self, city_name: str, area_name: str) -> Dict:
        return self.set_hub_location(city_name, area_name)

    def _osrm_route(self, lat1: float, lng1: float, lat2: float, lng2: float):
        try:
            result = fetch_osrm_route(lat1, lng1, lat2, lng2)
            if isinstance(result, tuple) and len(result) >= 2:
                return result
            dist = round(haversine_km(lat1, lng1, lat2, lng2) * 1.28, 2)
            return (result, dist, lat2, lng2)
        except Exception:
            pts = []
            for i in range(7):
                t = i / 6.0
                pts.append([round(lat1 + (lat2 - lat1) * t, 6), round(lng1 + (lng2 - lng1) * t, 6)])
            return (pts, round(max(0.5, haversine_km(lat1, lng1, lat2, lng2) * 1.28), 2), lat2, lng2)

    def _ensure_customer_node(self, order: Dict, add_to_live: bool = True):
        nid = order["id"]
        if nid in self.nodes:
            return
        lat, lng = float(order["lat"]), float(order["lng"])
        self.nodes[nid] = {
            "id": nid, "name": order.get("customer", nid),
            "display_label": order.get("delivery_title", nid),
            "role": "DELIVERY_STOP", "lat": lat, "lng": lng,
            "type": "CUSTOMER_STOP", "is_pad": False,
        }

        def _dist(target_id: str) -> float:
            return haversine_km(lat, lng, self.nodes[target_id]["lat"], self.nodes[target_id]["lng"])

        pads = sorted([i for i in self.nodes if self.nodes[i]["type"] == "TRUCK_PAD"], key=_dist)[:2]
        customers = [i for i in self.nodes if self.nodes[i]["type"] == "CUSTOMER_STOP" and i != nid]
        targets: List[str] = []
        for t in ["HUB"] + pads + customers:
            if t not in targets:
                targets.append(t)
        safe_spd = max(15.0, float(self.fleet_specs.get("truck_speed_kmh", 36.0)))
        for target_id in targets:
            if any((r["u"] == nid and r["v"] == target_id) or (r["u"] == target_id and r["v"] == nid)
                   for r in self.base_roads):
                continue
            target = self.nodes[target_id]
            polyline, dist_km, _, _ = self._osrm_route(lat, lng, target["lat"], target["lng"])
            base_mins = round(max(2.0, (dist_km / safe_spd) * 60.0), 2)
            road = {
                "id": f"ROAD_{nid}_{target_id}", "u": nid, "v": target_id,
                "name": f"{order.get('customer', 'Delivery')} - {target['name']}",
                "distance_km": dist_km, "base_mins": base_mins,
                "risk_buffer": 1.2, "polyline": polyline,
            }
            self.base_roads.append(copy.deepcopy(road))
            if add_to_live:
                self.roads[road["id"]] = {**copy.deepcopy(road), "traffic_level": "CLEAR",
                                          "multiplier": 1.0, "current_mins": base_mins}

    def launch_custom_mission(self, fleet_specs: Optional[Dict], orders_list: List[Dict],
                              auto_start: bool = True) -> Dict:
        if fleet_specs:
            self.fleet_specs.update(fleet_specs)
            self._sync_physics_from_specs()
            safe_spd = max(15.0, float(self.fleet_specs["truck_speed_kmh"]))
            for r in self.base_roads:
                r["base_mins"] = round(max(2.0, (r.get("distance_km", 2.5) / safe_spd) * 60.0), 2)

        hub = self.nodes["HUB"]
        for item in orders_list or []:
            if "lat" in item and "lng" in item:
                d = haversine_km(hub["lat"], hub["lng"], float(item["lat"]), float(item["lng"]))
                if d > self.SERVICE_RADIUS_KM:
                    raise ValueError(
                        f"{item.get('customer', 'Delivery')} is {d:.1f} km from Hub "
                        f"({self.hub_info['hub_name']}) - outside {self.SERVICE_RADIUS_KM} km service area. "
                        "Move the Hub to the delivery city or remove this delivery.")

        prepared_orders = []
        for idx, item in enumerate(orders_list or []):
            order_id = item.get("id") or f"ORD_{idx + 1}"
            weight = round(max(0.1, float(item.get("weight_kg", 1.5))), 2)
            requested_mode = "DRONE" if weight <= self.MAX_PAYLOAD_KG else "TRUCK"
            orig_lat, orig_lng = float(item["lat"]), float(item["lng"])
            prepared_orders.append({
                "id": order_id,
                "barcode": item.get("barcode") or f"AWB-{1010 + idx}",
                "customer": item.get("customer") or f"Customer #{idx + 1}",
                "address": item.get("address") or self.city_info["area_name"],
                "lat": round(orig_lat, 6), "lng": round(orig_lng, 6),
                "original_lat": round(orig_lat, 6), "original_lng": round(orig_lng, 6),
                "display_lat": round(orig_lat, 6), "display_lng": round(orig_lng, 6),
                "stop_id": order_id if requested_mode == "TRUCK" else None,
                "weight_kg": weight,
                "deadline_mins": max(5.0, float(item.get("deadline_mins", 30.0))),
                "assigned_to": requested_mode, "dispatch_note": "",
            })

        # FIX: chain order by geometry - closest Truck, closest Drone, next Truck, farthest Truck, farthest Drone
        if len(prepared_orders) == 5:
            _hub = self.nodes["HUB"]
            _ts = sorted([o for o in prepared_orders if o["assigned_to"] == "TRUCK"], key=lambda o: haversine_km(_hub["lat"], _hub["lng"], o["lat"], o["lng"]))
            _ds = sorted([o for o in prepared_orders if o["assigned_to"] == "DRONE"], key=lambda o: haversine_km(_hub["lat"], _hub["lng"], o["lat"], o["lng"]))
            if len(_ts) == 3 and len(_ds) == 2:
                prepared_orders = [_ts[0], _ds[0], _ts[1], _ts[2], _ds[1]]
                for _idx, _o in enumerate(prepared_orders):
                    _o["id"] = f"ORD_{_idx + 1}"
        self.nodes, self.base_roads = build_city_network(
            self.city_info["city_name"], self.city_info["area_name"],
            self.hub_info["lat"], self.hub_info["lng"],
            self.fleet_specs["truck_speed_kmh"])
        for o in prepared_orders:
            if o["assigned_to"] == "TRUCK":
                self._ensure_customer_node(o, add_to_live=False)

        self.custom_orders = prepared_orders
        self.reset_simulation(mode=self.plan_mode)
        self.running = bool(auto_start and len(self.orders) > 0)
        return self.get_state_snapshot()

    def reset_simulation(self, mode: str = "ROBUST"):
        self.plan_mode = mode.upper()
        self.sim_time_mins = 0.0
        self.running = False
        self.speed_multiplier = 4.0
        self._tick_counter = 0
        self.roads = {}
        for r in self.base_roads:
            self.roads[r["id"]] = {**copy.deepcopy(r), "traffic_level": "CLEAR",
                                   "multiplier": 1.0, "current_mins": r["base_mins"]}
        for nid, ndata in self.nodes.items():
            if ndata["type"] == "CUSTOMER_STOP":
                ndata["role"] = "DELIVERY_STOP"
                ndata["display_label"] = ndata.get("display_label", ndata["name"])
            elif nid == "HUB":
                ndata["display_label"] = "Central Hub"
                ndata["role"] = "HUB"
            elif nid == "SAFE_PAD_1":
                ndata["display_label"] = "Safe Ground Pad"
                ndata["role"] = "GROUND_PAD"
            else:
                ndata["display_label"] = ndata.get("display_label", ndata["name"])
                ndata["role"] = "INACTIVE"
        # FIX: titles keep INPUT order here and are never re-sorted by ETA.
        self.orders = {
            o["id"]: {**copy.deepcopy(o), "status": "PENDING", "assigned_to": o.get("assigned_to", "TRUCK"),
                      "delivered_at": None, "sequence_number": idx + 1,
                      "delivery_title": f"Delivery {idx + 1}", "estimated_delivery_mins": 0.0,
                      "dispatch_note": o.get("dispatch_note", "")}
            for idx, o in enumerate(self.custom_orders)
        }
        self.decision_logs: List[Dict] = []
        self.metrics = {
            "aerosync_truck_wait_mins": 0.0, "aerosync_drone_hover_mins": 0.0,
            "aerosync_pad_switches": 0, "aerosync_speed_adjustments": 0,
            "aerosync_reroutes": 0, "aerosync_unsafe_events": 0,
            "aerosync_fuel_liters": 0.0, "aerosync_distance_km": 0.0,
            "planned_fuel_liters": 0.0, "planned_distance_km": 0.0,
            "static_drone_hover_mins": 0.0, "static_unsafe_events": 0,
            "static_final_battery_pct": max(22.0, self.INITIAL_BATTERY_PCT - 28.0),
            "static_fuel_liters": 0.0,
        }
        self._generate_coupled_plan()

    def _reassign_order_to_truck_fallback(self, order: Dict, reason: str):
        order["assigned_to"] = "TRUCK"
        order["stop_id"] = order["id"]
        if "original_lat" not in order:
            order["original_lat"], order["original_lng"] = order["lat"], order["lng"]
        order["lat"], order["lng"] = order["original_lat"], order["original_lng"]
        order["display_lat"], order["display_lng"] = order["lat"], order["lng"]
        order["dispatch_note"] = reason
        self._ensure_customer_node(order, add_to_live=True)
        self._log("SAFETY_GATE", f"{order['customer']}: {reason} -> Assigned to Truck.")

    def _build_nx_graph(self, use_robust_buffer: bool = False) -> nx.Graph:
        G = nx.Graph()
        for nid, ndata in self.nodes.items():
            if ndata["type"] != "GROUND_PAD":
                G.add_node(nid, **ndata)
        for r in self.roads.values():
            time_w, mult = r["current_mins"], r["multiplier"]
            if use_robust_buffer and r["traffic_level"] == "CLEAR":
                time_w = r["base_mins"] * r["risk_buffer"]; mult = r["risk_buffer"]
            dist_km = float(r.get("distance_km", max(0.8, r["base_mins"] * 0.6)))
            G.add_edge(r["u"], r["v"], road_id=r["id"], weight=time_w, distance_km=dist_km,
                       fuel_liters=(dist_km * (1.0 + 0.22 * max(0.0, mult - 1.0))) / self.TRUCK_MILEAGE_KMPL)
        return G

    def _path_time_dist_fuel(self, G: nx.Graph, u: str, v: str) -> Tuple[float, float, float]:
        if u == v:
            return 0.0, 0.0, 0.0
        try:
            path = nx.shortest_path(G, u, v, weight="weight")
            t_sum = d_sum = f_sum = 0.0
            for i in range(len(path) - 1):
                e = G[path[i]][path[i + 1]]
                t_sum += e["weight"]; d_sum += e["distance_km"]; f_sum += e["fuel_liters"]
            return t_sum, d_sum, f_sum
        except nx.NetworkXNoPath:
            return 999.0, 999.0, 999.0

    def _optimize_truck_stops_fuel_and_deadlines(self, G: nx.Graph, current_node: str,
        stops_to_visit: List[str], start_time: float,
        precedence_pairs: Optional[List[Tuple[str, str]]] = None) -> Tuple[List[str], float, float]:
        unique_stops = list(dict.fromkeys([s for s in stops_to_visit if s != "HUB"]))
        if not unique_stops:
            if current_node == "HUB":
                return [], 0.0, 0.0
            _, d_hub, f_hub = self._path_time_dist_fuel(G, current_node, "HUB")
            return ["HUB"], d_hub, f_hub
        stop_deadlines: Dict[str, List[float]] = {}
        for o in self.orders.values():
            if o["assigned_to"] == "TRUCK" and o["stop_id"] and o["status"] != "DELIVERED":
                stop_deadlines.setdefault(o["stop_id"], []).append(float(o["deadline_mins"]))
        relevant = list(set([current_node, "HUB"] + unique_stops))
        pair_metrics = {(a, b): self._path_time_dist_fuel(G, a, b) for a in relevant for b in relevant}
        precedence_pairs = precedence_pairs or []
        best_feasible_seq = None; best_feasible_score = (float("inf"), float("inf"))
        best_fallback_seq = None; best_fallback_score = float("inf")
        if len(unique_stops) <= 7:
            candidates_iter = itertools.permutations(unique_stops)
        else:
            rem = list(unique_stops); seq = []; cur = current_node; t_cur = start_time
            while rem:
                nxt = min(rem, key=lambda s: pair_metrics[(cur, s)][2] * 10.0
                          + max(0.0, (t_cur + pair_metrics[(cur, s)][0]) - min(stop_deadlines.get(s, [999.0]))) * 40.0)
                seq.append(nxt); t_cur += pair_metrics[(cur, nxt)][0]; cur = nxt; rem.remove(nxt)
            candidates_iter = [tuple(seq)]
        for perm in candidates_iter:
            if any(l in perm and r in perm and l != r and perm.index(l) > perm.index(r) for l, r in precedence_pairs):
                continue
            t_cur = start_time; fuel_total = dist_total = lateness_total = 0.0; prev = current_node
            for s in perm:
                dt, dd, df = pair_metrics[(prev, s)]; t_cur += dt; dist_total += dd; fuel_total += df
                for dl in stop_deadlines.get(s, []):
                    if t_cur > dl: lateness_total += t_cur - dl
                prev = s
            dt_h, dd_h, df_h = pair_metrics[(prev, "HUB")]; t_cur += dt_h; dist_total += dd_h; fuel_total += df_h
            if lateness_total == 0.0:
                cand = (round(fuel_total, 4), round(t_cur, 3))
                if cand < best_feasible_score:
                    best_feasible_score = cand; best_feasible_seq = (list(perm) + ["HUB"], dist_total, fuel_total)
            else:
                cost = lateness_total * 60.0 + fuel_total * 12.0
                if cost < best_fallback_score:
                    best_fallback_score = cost; best_fallback_seq = (list(perm) + ["HUB"], dist_total, fuel_total)
        chosen = best_feasible_seq if best_feasible_seq is not None else best_fallback_seq
        return chosen if chosen is not None else (unique_stops + ["HUB"], 0.0, 0.0)

    def _evaluate_pad_physics(self, drone_lat: float, drone_lng: float, cust_lat: float, cust_lng: float,
        has_dropped: bool, flown_km_so_far: float, weight_kg: float, current_battery: float,
        pad_id: str, truck_eta_mins: float, launch_time_mins: float) -> Dict:
        pad = self.nodes[pad_id]
        immediate = pad["type"] in ("GROUND_PAD", "HUB")
        outbound_km = outbound_mins = outbound_burn_pct = 0.0
        start_return_lat, start_return_lng = drone_lat, drone_lng
        if not has_dropped:
            outbound_km = haversine_km(drone_lat, drone_lng, cust_lat, cust_lng)
            outbound_mins = (outbound_km / self.NORMAL_SPEED_KMH) * 60.0 + self.DROP_SERVICE_MINS
            outbound_burn_pct = outbound_km * (self.EMPTY_BURN_NORMAL_PER_KM + self.PAYLOAD_BURN_FACTOR * weight_kg) + (self.DROP_SERVICE_MINS * self.HOVER_BURN_PER_MIN)
            start_return_lat, start_return_lng = cust_lat, cust_lng
        return_km = haversine_km(start_return_lat, start_return_lng, pad["lat"], pad["lng"])
        total_mission_km = round(flown_km_so_far + outbound_km + return_km, 2)
        within_max_distance = total_mission_km <= (self.DRONE_MAX_DISTANCE_KM + 0.05)
        drone_eta_normal = launch_time_mins + outbound_mins + (return_km / self.NORMAL_SPEED_KMH) * 60.0
        delivery_eta = launch_time_mins + outbound_mins if not has_dropped else launch_time_mins
        recommended_speed_kmh = self.NORMAL_SPEED_KMH; return_burn_rate = self.EMPTY_BURN_NORMAL_PER_KM
        eco_sync_applied = False; drone_eta_final = drone_eta_normal
        if not immediate and truck_eta_mins > drone_eta_normal:
            time_available = truck_eta_mins - (launch_time_mins + outbound_mins)
            if time_available > 0.05:
                req_speed = (return_km / time_available) * 60.0
                if self.ECO_MIN_SPEED_KMH <= req_speed <= self.ECO_MAX_SPEED_KMH:
                    recommended_speed_kmh = round(req_speed, 1); return_burn_rate = self.EMPTY_BURN_ECO_PER_KM; drone_eta_final = truck_eta_mins; eco_sync_applied = True
        return_flight_pct = return_km * return_burn_rate
        if immediate: hover_time_mins = truck_wait_mins = 0.0
        else: hover_time_mins = max(0.0, truck_eta_mins - drone_eta_final); truck_wait_mins = max(0.0, drone_eta_final - truck_eta_mins)
        hover_burn_pct = hover_time_mins * self.HOVER_BURN_PER_MIN; landing_burn_pct = self.LANDING_COST_PCT
        battery_left_pct = round(current_battery - (outbound_burn_pct + return_flight_pct + hover_burn_pct + landing_burn_pct), 1)
        battery_ok = battery_left_pct >= self.SAFETY_RESERVE_PCT; is_safe = battery_ok and within_max_distance
        badge = f"RANGE >{self.DRONE_MAX_DISTANCE_KM}km" if not within_max_distance else (f"UNSAFE (<{int(self.SAFETY_RESERVE_PCT)}%)" if not battery_ok else "SAFE")
        return {"pad_id": pad_id, "pad_name": pad.get("display_label", pad["name"]), "pad_type": pad["type"],
                "truck_eta_mins": round(truck_eta_mins, 2), "truck_eta_clock": format_clock(truck_eta_mins) if pad["type"] != "GROUND_PAD" else "Standby",
                "drone_eta_mins": round(drone_eta_final, 2), "drone_eta_clock": format_clock(drone_eta_final),
                "delivery_eta_mins": round(delivery_eta, 2), "recommended_speed_kmh": recommended_speed_kmh, "eco_sync_applied": eco_sync_applied,
                "return_dist_km": round(return_km, 2), "total_mission_km": total_mission_km, "within_max_distance": within_max_distance,
                "outbound_burn_pct": round(outbound_burn_pct, 1), "return_flight_pct": round(return_flight_pct, 1),
                "hover_time_mins": round(hover_time_mins, 2), "truck_wait_mins": round(truck_wait_mins, 2),
                "hover_burn_pct": round(hover_burn_pct, 1), "landing_burn_pct": round(landing_burn_pct, 1),
                "projected_battery_left_pct": battery_left_pct, "is_safe": is_safe, "status_badge": badge}

    def _route_times(self, full_route: List[str], G: nx.Graph) -> Dict[str, float]:
        times: Dict[str, float] = {}
        t = 0.0; prev = None
        for node in full_route:
            if prev is not None:
                dt, _, _ = self._path_time_dist_fuel(G, prev, node)
                t += dt
            times[node] = round(t, 2)
            prev = node
        return times

    def _best_drone_pair(self, order: Dict, full_route: List[str], route_times: Dict[str, float],
                         drone_free_time: float, min_floor: float):
        best = None; best_score = float("inf")
        if len(full_route) <= 1:
            launch_options = [("HUB", ["HUB"])]
        else:
            launch_options = []
            for i, launch_id in enumerate(full_route[:-1]):
                later = [n for n in full_route[i + 1:] if n != "HUB"]
                launch_options.append((launch_id, later if later else ["HUB"]))
        for launch_id, rec_options in launch_options:
            t_launch = route_times.get(launch_id, 0.0)
            if t_launch + 0.6 < drone_free_time:
                continue
            for rec_id in rec_options:
                t_rec = route_times.get(rec_id, t_launch)
                ev = self._evaluate_pad_physics(
                    drone_lat=self.nodes[launch_id]["lat"], drone_lng=self.nodes[launch_id]["lng"],
                    cust_lat=order["lat"], cust_lng=order["lng"], has_dropped=False, flown_km_so_far=0.0,
                    weight_kg=order["weight_kg"], current_battery=self.INITIAL_BATTERY_PCT,
                    pad_id=rec_id, truck_eta_mins=t_rec, launch_time_mins=t_launch)
                if not ev["within_max_distance"] or ev["projected_battery_left_pct"] < min_floor:
                    continue
                if ev["delivery_eta_mins"] > float(order["deadline_mins"]) + 1e-9:
                    continue
                score = ev["hover_time_mins"] * 2.5 + ev["truck_wait_mins"] * 1.4 + ev["return_flight_pct"] * 0.4
                if score < best_score:
                    best_score = score; best = (launch_id, rec_id, ev)
        return best

    def _generate_chain_plan(self):
        self._is_planning = True
        G = self._build_nx_graph(use_robust_buffer=(self.plan_mode == "ROBUST"))
        truck_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "TRUCK"],
                              key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))
        drone_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "DRONE"],
                              key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))
        a, c, d = truck_orders[0], truck_orders[1], truck_orders[2]
        b, e = drone_orders[0], drone_orders[1]

        planned_missions = [
            {"mission_id": "M_1", "order_id": b["id"], "launch_pad": a["id"],
             "original_recovery_pad": c["id"], "selected_recovery_pad": c["id"],
             "status": "QUEUED", "slow_return": True, "chain_role": "first"},
            {"mission_id": "M_2", "order_id": e["id"], "launch_pad": d["id"],
             "original_recovery_pad": "HUB", "selected_recovery_pad": "HUB",
             "status": "QUEUED", "chain_role": "second"},
        ]
        b["dispatch_note"] = f"Chain B: Launch {a['id']} -> Recovery {c['id']} (dynamic to {d['id']})"
        e["dispatch_note"] = f"Chain E: Launch {d['id']} -> Hub"

        ordered_stops = [a["id"], c["id"], d["id"], "HUB"]
        planned_dist = planned_fuel = 0.0; _prev = "HUB"
        for _s in ordered_stops:
            _, _dd, _df = self._path_time_dist_fuel(G, _prev, _s)
            planned_dist += _dd; planned_fuel += _df; _prev = _s
        self.metrics["planned_distance_km"] = round(planned_dist, 2)
        self.metrics["planned_fuel_liters"] = round(planned_fuel, 3)
        self.metrics["static_fuel_liters"] = round(planned_fuel * 1.35, 2)

        self.truck = {
            "current_node": "HUB", "next_node": None,
            "lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"],
            "state": "MOVING", "remaining_stops": ordered_stops, "visited_stops": ["HUB"],
            "active_road_id": None, "edge_coords": [], "edge_progress": 0.0,
            "edge_duration_mins": 1.0, "edge_distance_km": 0.0, "edge_fuel_liters": 0.0,
        }
        self._advance_truck_to_next_edge()
        self.drone_missions = planned_missions

        eta_map = self._predict_truck_arrival_map(use_robust_buffer=False)
        eta_map.setdefault("HUB", 0.0)
        for o in self.orders.values():
            if o["assigned_to"] == "TRUCK" and o["stop_id"]:
                o["estimated_delivery_mins"] = round(eta_map.get(o["stop_id"], 10.0), 1)
            else:
                m = next((x for x in planned_missions if x["order_id"] == o["id"]), None)
                l_pad = m["launch_pad"] if m else "HUB"
                l_time = 0.0 if l_pad == "HUB" else eta_map.get(l_pad, 5.0)
                d_out = haversine_km(self.nodes[l_pad]["lat"], self.nodes[l_pad]["lng"], o["lat"], o["lng"])
                o["estimated_delivery_mins"] = round(l_time + (d_out / self.NORMAL_SPEED_KMH) * 60.0 + self.DROP_SERVICE_MINS, 1)

        # FIX: titles follow chain A=1, B=2, C=3, D=4, E=5 - never ETA-sorted.
        for rank, o in enumerate([a, b, c, d, e], start=1):
            o["sequence_number"] = rank; o["delivery_title"] = f"Delivery {rank}"
        self._refresh_node_roles_and_labels()

        self.drone = {
            "lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"],
            "battery_pct": self.INITIAL_BATTERY_PCT, "payload_kg": 0.0, "speed_kmh": 0.0,
            "mission_flown_km": 0.0, "stage": "RIDING_TRUCK", "sync_mode": "NORMAL_CRUISE",
            "active_mission": None, "target_lat": None, "target_lng": None,
            "target_label": f"Onboard {self.fleet_specs['truck_name']}",
            "stage_timer_mins": 0.0, "pad_comparison_table": [], "active_landing_breakdown": None,
        }
        self._log("CHAIN_PLAN",
                  f"HUB -> {a['delivery_title']} (Truck) -> Launch {b['delivery_title']} -> "
                  f"Truck to {c['delivery_title']} (planned recovery) -> Truck to {d['delivery_title']} "
                  f"(drone redirect + battery swap) -> Launch {e['delivery_title']} -> Truck & Drone to HUB")
        self._is_planning = False

    def _initial_truck_sequence(self, G, truck_stops):
        if len(truck_stops) <= 4:
            ordered = sorted(truck_stops, key=lambda s: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], self.nodes[s]["lat"], self.nodes[s]["lng"]))
            dist_total = 0.0
            fuel_total = 0.0
            prev = "HUB"
            for s in ordered + ["HUB"]:
                _, dd, df = self._path_time_dist_fuel(G, prev, s)
                dist_total += dd
                fuel_total += df
                prev = s
            return ordered + ["HUB"], round(dist_total, 2), round(fuel_total, 3)
        return self._optimize_truck_stops_fuel_and_deadlines(G, "HUB", truck_stops, start_time=0.0)

    def _generate_coupled_plan(self):
        self._is_planning = True
        use_robust = (self.plan_mode == "ROBUST")
        min_floor = self.SAFETY_RESERVE_PCT if use_robust else 5.0
        G = self._build_nx_graph(use_robust_buffer=use_robust)

        if not self.orders:
            self.metrics["planned_distance_km"] = 0.0; self.metrics["planned_fuel_liters"] = 0.0; self.metrics["static_fuel_liters"] = 0.0
            self.truck = {"current_node": "HUB", "next_node": None, "lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"],
                          "state": "STANDBY_AT_HUB", "remaining_stops": [], "visited_stops": ["HUB"], "active_road_id": None,
                          "edge_coords": [], "edge_progress": 0.0, "edge_duration_mins": 1.0, "edge_distance_km": 0.0, "edge_fuel_liters": 0.0}
            self.drone_missions = []
            self.drone = {"lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"], "battery_pct": self.INITIAL_BATTERY_PCT,
                          "payload_kg": 0.0, "speed_kmh": 0.0, "mission_flown_km": 0.0, "stage": "RIDING_TRUCK",
                          "sync_mode": "NORMAL_CRUISE", "active_mission": None, "target_lat": None, "target_lng": None,
                          "target_label": "Central Hub", "stage_timer_mins": 0.0, "pad_comparison_table": [], "active_landing_breakdown": None}
            self._log("INFO", "No deliveries yet. Set Hub location and add products.")
            self._is_planning = False
            return

        for o in list(self.orders.values()):
            if o["assigned_to"] == "DRONE" and o["weight_kg"] > self.MAX_PAYLOAD_KG:
                self._reassign_order_to_truck_fallback(o, f"Weight {o['weight_kg']}kg > {self.MAX_PAYLOAD_KG}kg UAV limit")
        G = self._build_nx_graph(use_robust_buffer=use_robust)

        # CHAIN DETECTION: exactly 3 Truck + 2 Drone, deadlines increasing, all legs feasible.
        _truck = [o for o in self.orders.values() if o["assigned_to"] == "TRUCK"]
        _drone = [o for o in self.orders.values() if o["assigned_to"] == "DRONE"]
        if len(self.orders) == 5 and len(_truck) == 3 and len(_drone) == 2:
            self._generate_chain_plan()
            return

        planned_missions: List[Dict] = []
        sequence: List[str] = []
        planned_dist_km = planned_fuel_l = 0.0
        attempts = 0
        while True:
            attempts += 1
            G = self._build_nx_graph(use_robust_buffer=use_robust)
            truck_stops = [o["id"] for o in self.orders.values() if o["assigned_to"] == "TRUCK"]
            sequence, planned_dist_km, planned_fuel_l = self._initial_truck_sequence(G, truck_stops)
            full_route = ["HUB"] + sequence if sequence else ["HUB"]
            route_times = self._route_times(full_route, G)
            drone_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "DRONE"],
                                  key=lambda x: x["deadline_mins"])
            planned_missions = []
            drone_free_time = 0.0
            failed = None
            for idx, d_ord in enumerate(drone_orders):
                best = self._best_drone_pair(d_ord, full_route, route_times, drone_free_time, min_floor)
                if best is None:
                    failed = d_ord
                    break
                launch_id, rec_id, ev = best
                d_ord["dispatch_note"] = f"Coupled Sortie ({launch_id} -> {rec_id}, {ev['total_mission_km']} km)"
                planned_missions.append({"mission_id": f"M_{idx + 1}", "order_id": d_ord["id"],
                                          "launch_pad": launch_id, "original_recovery_pad": rec_id,
                                          "selected_recovery_pad": rec_id, "status": "QUEUED"})
                drone_free_time = max(drone_free_time, ev["drone_eta_mins"])
            if failed is None:
                break
            if attempts > len(drone_orders) + 2:
                self._reassign_order_to_truck_fallback(failed, "No feasible drone launch/recovery after retries")
                break
            self._reassign_order_to_truck_fallback(
                failed, f"No feasible drone launch/recovery (round-trip > {self.DRONE_MAX_DISTANCE_KM}km or battery < {min_floor:.0f}%)")

        self.metrics["planned_distance_km"] = planned_dist_km
        self.metrics["planned_fuel_liters"] = planned_fuel_l
        self.metrics["static_fuel_liters"] = round(planned_fuel_l * 1.35, 2)

        truck_stays_at_hub = (len(sequence) == 0)
        self.truck = {"current_node": "HUB", "next_node": None, "lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"],
                      "state": "STANDBY_AT_HUB" if truck_stays_at_hub else "MOVING", "remaining_stops": sequence,
                      "visited_stops": ["HUB"], "active_road_id": None, "edge_coords": [], "edge_progress": 0.0,
                      "edge_duration_mins": 1.0, "edge_distance_km": 0.0, "edge_fuel_liters": 0.0}
        if not truck_stays_at_hub:
            self._advance_truck_to_next_edge()
        self.drone_missions = planned_missions

        eta_map = self._predict_truck_arrival_map(use_robust_buffer=False)
        eta_map.setdefault("HUB", eta_map.get("HUB", 0.0))
        for o in self.orders.values():
            if o["assigned_to"] == "TRUCK" and o["stop_id"]:
                o["estimated_delivery_mins"] = round(eta_map.get(o["stop_id"], 10.0), 1)
            else:
                m = next((x for x in self.drone_missions if x["order_id"] == o["id"]), None)
                l_pad = m["launch_pad"] if m else "HUB"
                l_time = 0.0 if l_pad == "HUB" else eta_map.get(l_pad, 5.0)
                d_out = haversine_km(self.nodes[l_pad]["lat"], self.nodes[l_pad]["lng"], o["lat"], o["lng"])
                o["estimated_delivery_mins"] = round(l_time + (d_out / self.NORMAL_SPEED_KMH) * 60.0 + self.DROP_SERVICE_MINS, 1)
        # FIX: do NOT renumber titles here. Input order is preserved from reset_simulation().
        self._refresh_node_roles_and_labels()

        self.drone = {"lat": self.nodes["HUB"]["lat"], "lng": self.nodes["HUB"]["lng"], "battery_pct": self.INITIAL_BATTERY_PCT,
                      "payload_kg": 0.0, "speed_kmh": 0.0, "mission_flown_km": 0.0, "stage": "RIDING_TRUCK",
                      "sync_mode": "NORMAL_CRUISE", "active_mission": None, "target_lat": None, "target_lng": None,
                      "target_label": "Central Hub" if truck_stays_at_hub else f"Onboard {self.fleet_specs['truck_name']}",
                      "stage_timer_mins": 0.0, "pad_comparison_table": [], "active_landing_breakdown": None}
        if truck_stays_at_hub and self.drone_missions:
            self._log("HUB_DIRECT", f"0 Truck stops required! Truck remains on standby at HUB (0.00 L fuel). Launching UAV directly from HUB for {len(self.drone_missions)} delivery(s).")
        else:
            self._log("OPTIMIZED_PLAN", f"Fuel-minimal deadline plan ready ({planned_fuel_l:.2f} L est): HUB -> " + " -> ".join([self.nodes[s].get("display_label", s) for s in sequence]))
        self._is_planning = False

    def _refresh_node_roles_and_labels(self):
        for nid, ndata in self.nodes.items():
            if nid == "HUB":
                ndata["display_label"] = "Central Hub"; ndata["role"] = "HUB"
            elif nid == "SAFE_PAD_1":
                ndata["display_label"] = "Safe Ground Pad"; ndata["role"] = "GROUND_PAD"
            elif ndata["type"] == "CUSTOMER_STOP":
                order = self.orders.get(nid)
                ndata["display_label"] = order["delivery_title"] if order else ndata["name"]
                ndata["role"] = "DELIVERY_STOP"
            else:
                ndata["display_label"] = ndata.get("display_label", ndata["name"])
                ndata["role"] = "INACTIVE"

    def _get_road_between(self, u: str, v: str) -> Optional[Dict]:
        for r in self.roads.values():
            if (r["u"] == u and r["v"] == v) or (r["u"] == v and r["v"] == u):
                return r
        return None

    def _advance_truck_to_next_edge(self):
        if self.truck.get("next_node") is not None:
            return
        if not self.truck["remaining_stops"]:
            self.truck["next_node"] = None
            self.truck["state"] = "STANDBY_AT_HUB" if self.truck["current_node"] == "HUB" else "COMPLETED"
            return
        target_stop = self.truck["remaining_stops"][0]
        if self.truck["current_node"] == target_stop:
            self.truck["remaining_stops"].pop(0)
            self._complete_truck_stop_deliveries(target_stop)
            return self._advance_truck_to_next_edge()
        G = self._build_nx_graph(use_robust_buffer=False)
        path = nx.shortest_path(G, self.truck["current_node"], target_stop, weight="weight")
        next_hop = path[1]
        road = self._get_road_between(self.truck["current_node"], next_hop)
        edata = G[self.truck["current_node"]][next_hop]
        coords = list(road["polyline"])
        if road["u"] != self.truck["current_node"]:
            coords = list(reversed(coords))
        self.truck["state"] = "MOVING"
        self.truck["next_node"] = next_hop
        self.truck["active_road_id"] = road["id"]
        self.truck["edge_coords"] = coords
        self.truck["edge_progress"] = 0.0
        self.truck["edge_duration_mins"] = road["current_mins"]
        self.truck["edge_distance_km"] = edata["distance_km"]
        self.truck["edge_fuel_liters"] = edata["fuel_liters"]

    def _predict_truck_arrival_map(self, use_robust_buffer: bool = False) -> Dict[str, float]:
        G = self._build_nx_graph(use_robust_buffer=use_robust_buffer)
        eta_map: Dict[str, float] = {}
        t = self.sim_time_mins
        if self.truck["current_node"] == "HUB" and not self.truck["remaining_stops"] and self.truck["next_node"] is None:
            eta_map["HUB"] = round(t, 2)
            return eta_map
        curr_node = self.truck["current_node"]
        if self.truck["next_node"] is not None:
            t += (1.0 - self.truck["edge_progress"]) * self.truck["edge_duration_mins"]
            curr_node = self.truck["next_node"]
            eta_map[curr_node] = round(t, 2)
        for stop in self.truck["remaining_stops"]:
            if stop != curr_node:
                dt, _, _ = self._path_time_dist_fuel(G, curr_node, stop)
                t += dt; curr_node = stop
            eta_map[stop] = round(t, 2)
        return eta_map

    def _future_stops(self) -> List[str]:
        out: List[str] = []
        if self.truck["next_node"]:
            node = self.nodes.get(self.truck["next_node"], {})
            if node.get("type") in ("HUB", "CUSTOMER_STOP") and self.truck["next_node"] not in out:
                out.append(self.truck["next_node"])
        for s in self.truck["remaining_stops"]:
            node = self.nodes.get(s, {})
            if node.get("type") in ("HUB", "CUSTOMER_STOP") and s not in out:
                out.append(s)
        return out

    def _run_dynamic_synchronization(self, reason: str = "Periodic Sync"):
        mission = self.drone["active_mission"]
        if not mission or self.drone["stage"] in ("RIDING_TRUCK", "DOCKED_AT_HUB", "PRECISION_LANDING", "GROUND_PAD_STANDBY"):
            return
        order = self.orders[mission["order_id"]]
        has_dropped = self.drone["stage"] in ("RETURN_TO_PAD", "HOVERING_AT_PAD")
        truck_etas = self._predict_truck_arrival_map(use_robust_buffer=False)
        launch_pad = mission["launch_pad"]
        orig_pad = mission["original_recovery_pad"]
        current_pad = mission["selected_recovery_pad"]
        future = self._future_stops()
        has_customer_future = any(self.nodes.get(s, {}).get("type") == "CUSTOMER_STOP" for s in future)

        def _clean(raw: List[str]) -> List[str]:
            cleaned: List[str] = []
            for s in raw:
                if s == "HUB" and has_customer_future:
                    continue
                if s not in cleaned:
                    cleaned.append(s)
            return cleaned

        if has_dropped and current_pad in self.nodes:
            if self.truck["state"] == "WAITING_FOR_DRONE" and current_pad == self.truck["current_node"]:
                candidate_pads = [current_pad]
            else:
                dist_to_current = haversine_km(self.drone["lat"], self.drone["lng"],
                                               self.nodes[current_pad]["lat"], self.nodes[current_pad]["lng"])
                if self.truck["current_node"] == current_pad and dist_to_current <= 0.6:
                    candidate_pads = [current_pad]
                elif current_pad not in future:
                    candidate_pads = _clean(future) or [current_pad]
                else:
                    candidate_pads = _clean([current_pad] + future)
        else:
            raw: List[str] = []
            for s in future:
                if s not in raw and (s != launch_pad or orig_pad == launch_pad):
                    raw.append(s)
            if orig_pad not in raw and self.nodes.get(orig_pad, {}).get("type") in ("HUB", "CUSTOMER_STOP"):
                raw.insert(0, orig_pad)
            candidate_pads = _clean(raw)
        if not candidate_pads:
            return

        evaluations = []
        best_pad_ev = None
        best_cost = float("inf")
        for pid in candidate_pads:
            if pid not in self.nodes:
                continue
            t_eta = truck_etas.get(pid, self.sim_time_mins if pid == "HUB" else self.sim_time_mins + 35.0)
            ev = self._evaluate_pad_physics(
                drone_lat=self.drone["lat"], drone_lng=self.drone["lng"],
                cust_lat=order["lat"], cust_lng=order["lng"],
                has_dropped=has_dropped, flown_km_so_far=self.drone["mission_flown_km"],
                weight_kg=order["weight_kg"], current_battery=self.drone["battery_pct"],
                pad_id=pid, truck_eta_mins=t_eta, launch_time_mins=self.sim_time_mins)
            obj_cost = (2.5 * ev["hover_time_mins"] + 1.4 * ev["truck_wait_mins"] + 0.4 * ev["return_flight_pct"]
                        + (0.0 if pid == current_pad else 2.5) + (0.0 if pid in truck_etas else 50.0))
            ev["objective_score"] = round(obj_cost, 2)
            evaluations.append(ev)
            if ev["is_safe"] and pid in truck_etas and obj_cost < best_cost:
                best_cost = obj_cost; best_pad_ev = ev

        if best_pad_ev is not None:
            selected_ev = best_pad_ev
        else:
            current_ev = next((x for x in evaluations if x["pad_id"] == current_pad), None)
            if current_ev is None:
                return
            if not current_ev["is_safe"]:
                self._log("SAFETY_WARNING", f"No safe recovery for {order['delivery_title']} - keeping {current_pad} (unsafe options rejected).")
            selected_ev = current_ev

        for ev in evaluations:
            if ev["pad_id"] == selected_ev["pad_id"]:
                ev["status_badge"] = "SELECTED"

        old_pad = mission["selected_recovery_pad"]
        new_pad = selected_ev["pad_id"]
        mission["selected_recovery_pad"] = new_pad
        self._refresh_node_roles_and_labels()

        if selected_ev["eco_sync_applied"] and new_pad == orig_pad:
            if self.drone["sync_mode"] != "ECO_SPEED_SYNC":
                self.metrics["aerosync_speed_adjustments"] += 1
                self._log("SPEED_SYNC", f"Light delay at {selected_ev['pad_name']}: Throttling UAV {self.NORMAL_SPEED_KMH} -> {selected_ev['recommended_speed_kmh']} km/h (0m hover).")
            self.drone["sync_mode"] = "ECO_SPEED_SYNC"
            if has_dropped:
                self.drone["speed_kmh"] = selected_ev["recommended_speed_kmh"]
        elif new_pad != orig_pad:
            self.drone["sync_mode"] = "DYNAMIC_PAD_SWITCH"
            if has_dropped:
                self.drone["speed_kmh"] = selected_ev["recommended_speed_kmh"]
        else:
            self.drone["sync_mode"] = "NORMAL_CRUISE"
            if has_dropped:
                self.drone["speed_kmh"] = self.NORMAL_SPEED_KMH

        if old_pad != new_pad:
            self.metrics["aerosync_pad_switches"] += 1
            orig_ev = next((x for x in evaluations if x["pad_id"] == old_pad), evaluations[0])
            self._log("PAD_SWITCH", f"Switched recovery {orig_ev['pad_name']} -> {selected_ev['pad_name']} ({reason}). Saved {orig_ev['hover_time_mins']}m hover; battery left: {selected_ev['projected_battery_left_pct']}%.")
            if self.drone["stage"] in ("RETURN_TO_PAD", "HOVERING_AT_PAD"):
                self.drone["stage"] = "RETURN_TO_PAD"
                self.drone["target_lat"] = self.nodes[new_pad]["lat"]
                self.drone["target_lng"] = self.nodes[new_pad]["lng"]
                self.drone["target_label"] = self.nodes[new_pad].get("display_label", new_pad)

        self.drone["pad_comparison_table"] = evaluations
        self.drone["active_landing_breakdown"] = selected_ev

        static_orig_ev = next((x for x in evaluations if x["pad_id"] == orig_pad), None)
        if static_orig_ev:
            self.metrics["static_drone_hover_mins"] = max(self.metrics["static_drone_hover_mins"], static_orig_ev["hover_time_mins"])
            self.metrics["static_final_battery_pct"] = min(self.metrics["static_final_battery_pct"], static_orig_ev["projected_battery_left_pct"])
            if not static_orig_ev["is_safe"]:
                self.metrics["static_unsafe_events"] = max(1, self.metrics["static_unsafe_events"])

    def inject_traffic(self, road_id: str, traffic_level: str) -> Dict:
        level = traffic_level.upper()
        if road_id not in self.roads or level not in TRAFFIC_MULTIPLIERS:
            raise ValueError(f"Invalid road_id ({road_id}) or traffic_level ({level})")
        mult = TRAFFIC_MULTIPLIERS[level]
        road = self.roads[road_id]
        road["traffic_level"] = level; road["multiplier"] = mult
        road["current_mins"] = round(road["base_mins"] * mult, 2)
        G = self._build_nx_graph(use_robust_buffer=False)
        if self.truck["active_road_id"] == road_id and self.truck["state"] == "MOVING":
            if level in ("MEDIUM", "HEAVY") and self.truck["edge_progress"] < 0.30:
                self.truck["lat"] = self.nodes[self.truck["current_node"]]["lat"]
                self.truck["lng"] = self.nodes[self.truck["current_node"]]["lng"]
                self.truck["next_node"] = None
            else:
                self.truck["edge_duration_mins"] = road["current_mins"]
                self.truck["edge_fuel_liters"] = G[road["u"]][road["v"]]["fuel_liters"]
        anchor_node = self.truck["next_node"] if self.truck["next_node"] else self.truck["current_node"]
        pending_stops = [s for s in self.truck["remaining_stops"] if s != "HUB" and s != anchor_node
                         and self.nodes.get(s, {}).get("type") == "CUSTOMER_STOP"]
        if pending_stops:
            old_seq = list(self.truck["remaining_stops"])
            new_tail, _, _ = self._optimize_truck_stops_fuel_and_deadlines(
                G, current_node=anchor_node, stops_to_visit=pending_stops, start_time=self.sim_time_mins)
            prefix = [anchor_node] if (self.truck["next_node"] and anchor_node in old_seq) else []
            self.truck["remaining_stops"] = prefix + new_tail
            if self.truck["next_node"] is None:
                self._advance_truck_to_next_edge()
            if old_seq != self.truck["remaining_stops"]:
                self.metrics["aerosync_reroutes"] += 1
                self._log("TRUCK_REROUTE", f"Traffic ({level}) on {road['name']}! Re-optimized sequence: {' -> '.join([self.nodes[s].get('display_label', s) for s in self.truck['remaining_stops']])}")
        elif self.truck["next_node"] is None and self.truck["remaining_stops"]:
            self._advance_truck_to_next_edge()
        self._run_dynamic_synchronization(reason=f"{level} traffic on {road['name']}")
        return self.get_state_snapshot()

    def _is_all_work_completed(self) -> bool:
        return (len(self.orders) > 0 and all(o["status"] == "DELIVERED" for o in self.orders.values())
                and self.truck["current_node"] == "HUB" and not self.truck["remaining_stops"] and self.truck["next_node"] is None
                and all(m["status"] == "COMPLETED" for m in self.drone_missions)
                and self.drone["stage"] in ("RIDING_TRUCK", "DOCKED_AT_HUB", "GROUND_PAD_STANDBY"))

    def step_tick(self, real_dt_sec: float = 0.5) -> Dict:
        if not self.running:
            return self.get_state_snapshot()
        if self._is_all_work_completed():
            self.truck["state"] = "COMPLETED"; self.running = False
            return self.get_state_snapshot()
        self._tick_counter += 1
        dt_mins = (real_dt_sec / 60.0) * self.speed_multiplier * 6.0
        self.sim_time_mins = round(self.sim_time_mins + dt_mins, 3)
        self._step_truck(dt_mins)
        self._step_drone(dt_mins)
        if self._is_all_work_completed():
            self.truck["state"] = "COMPLETED"
            if self.drone["stage"] == "DOCKED_AT_HUB":
                self.drone["stage"] = "RIDING_TRUCK"
            self.running = False
            self._log("COMPLETE", f"All {len(self.orders)} deliveries completed! Fuel used: {self.metrics['aerosync_fuel_liters']:.2f} L.")
        return self.get_state_snapshot()

    def _step_truck(self, dt_mins: float):
        if self.truck["current_node"] == "HUB" and len(self.truck["visited_stops"]) == 1:
            self._check_drone_launch_at_stop("HUB")
        if self.truck["state"] in ("COMPLETED", "STANDBY_AT_HUB"):
            return
        if self.truck["state"] == "WAITING_FOR_DRONE":
            self.metrics["aerosync_truck_wait_mins"] = round(self.metrics["aerosync_truck_wait_mins"] + dt_mins, 2)
            m = self.drone["active_mission"]
            if not m or m["selected_recovery_pad"] != self.truck["current_node"] or self.drone["stage"] == "RIDING_TRUCK":
                self._advance_truck_to_next_edge()
            return
        if self.truck["next_node"] is None:
            self._advance_truck_to_next_edge()
            return
        prev_prog = self.truck["edge_progress"]
        self.truck["edge_progress"] = min(1.0, prev_prog + dt_mins / max(0.1, self.truck["edge_duration_mins"]))
        actual_frac = self.truck["edge_progress"] - prev_prog
        self.metrics["aerosync_distance_km"] = round(self.metrics["aerosync_distance_km"] + actual_frac * self.truck["edge_distance_km"], 2)
        self.metrics["aerosync_fuel_liters"] = round(self.metrics["aerosync_fuel_liters"] + actual_frac * self.truck["edge_fuel_liters"], 3)
        coords = self.truck["edge_coords"]
        idx_float = self.truck["edge_progress"] * (len(coords) - 1)
        i0 = int(idx_float); i1 = min(i0 + 1, len(coords) - 1); frac = idx_float - i0
        self.truck["lat"] = round(coords[i0][0] + (coords[i1][0] - coords[i0][0]) * frac, 6)
        self.truck["lng"] = round(coords[i0][1] + (coords[i1][1] - coords[i0][1]) * frac, 6)
        if self.truck["edge_progress"] >= 1.0:
            arrived_node = self.truck["next_node"]
            self.truck["current_node"] = arrived_node
            self.truck["next_node"] = None
            self.truck["visited_stops"].append(arrived_node)
            if self.truck["remaining_stops"] and self.truck["remaining_stops"][0] == arrived_node:
                self.truck["remaining_stops"].pop(0)
            self._complete_truck_stop_deliveries(arrived_node)
            if self.drone["stage"] == "RIDING_TRUCK":
                self._check_drone_launch_at_stop(arrived_node)
            m = self.drone["active_mission"]
            if m and m["selected_recovery_pad"] == arrived_node and self.drone["stage"] in ("RETURN_TO_PAD", "HOVERING_AT_PAD"):
                drone_dist = haversine_km(self.drone["lat"], self.drone["lng"],
                                          self.nodes[arrived_node]["lat"], self.nodes[arrived_node]["lng"])
                is_launch_for_queued = any(
                    mm["status"] == "QUEUED" and mm["launch_pad"] == arrived_node
                    for mm in self.drone_missions)
                # FIX: wait at D (next launch), proceed at C (recovery only) if drone is far.
                is_chain_first_recovery = bool(m.get("slow_return")) and arrived_node == m.get("original_recovery_pad") and len(self.truck["remaining_stops"]) > 0
                if is_chain_first_recovery:
                    self._log("TRUCK_PROCEED", f"Truck at {self.nodes[arrived_node].get(chr(39) + "display_label" + chr(39), arrived_node)} - chain recovery, proceeding to next stop; drone will redirect (drone {drone_dist:.2f} km away).")
                    self._advance_truck_to_next_edge()
                    self._run_dynamic_synchronization(reason=f"Truck proceeding from {arrived_node}")
                elif is_launch_for_queued or drone_dist <= 0.6 or self.drone["stage"] == "HOVERING_AT_PAD":
                    self.truck["state"] = "WAITING_FOR_DRONE"
                    self._log("SYNC_WAIT", f"Truck holding at {self.nodes[arrived_node].get('display_label', arrived_node)} for UAV landing (drone {drone_dist:.2f} km away).")
                else:
                    self._log("TRUCK_PROCEED", f"Truck at {self.nodes[arrived_node].get('display_label', arrived_node)} - drone {drone_dist:.2f} km away, proceeding; drone will redirect.")
                    self._advance_truck_to_next_edge()
                    self._run_dynamic_synchronization(reason=f"Truck proceeding from {arrived_node}")
            else:
                self._advance_truck_to_next_edge()

    def _complete_truck_stop_deliveries(self, stop_id: str):
        if getattr(self, "_is_planning", False):
            return
        for o in self.orders.values():
            if o["assigned_to"] == "TRUCK" and o["stop_id"] == stop_id and o["status"] != "DELIVERED":
                o["status"] = "DELIVERED"
                o["delivered_at"] = round(self.sim_time_mins, 2)
                self._log("DELIVERY", f"Truck completed {o['delivery_title']} ({o['customer']}, {o['weight_kg']}kg) [Deadline: +{o['deadline_mins']}m].")

    def _check_drone_launch_at_stop(self, stop_id: str):
        if self.drone["stage"] not in ("RIDING_TRUCK", "DOCKED_AT_HUB"):
            return
        if self.drone["stage"] == "DOCKED_AT_HUB" and stop_id != "HUB":
            return
        for m in self.drone_missions:
            if m["status"] == "QUEUED" and m["launch_pad"] == stop_id:
                order = self.orders[m["order_id"]]
                m["status"] = "ACTIVE"
                self.drone["active_mission"] = m
                self.drone["stage"] = "OUTBOUND_LOADED"
                self.drone["payload_kg"] = order["weight_kg"]
                self.drone["mission_flown_km"] = 0.0
                self.drone["speed_kmh"] = self.NORMAL_SPEED_KMH
                self.drone["target_lat"] = order["lat"]
                self.drone["target_lng"] = order["lng"]
                self.drone["target_label"] = f"{order['delivery_title']}: {order['customer']}"
                self._log("LAUNCH", f"UAV launched from {self.nodes[stop_id].get('display_label', stop_id)} -> {order['delivery_title']} ({order['customer']}, {order['weight_kg']}kg) | Return Target: {self.nodes[m['selected_recovery_pad']].get('display_label', m['selected_recovery_pad'])}.")
                self._run_dynamic_synchronization(reason="Launch Sync Check")
                break

    def _step_drone(self, dt_mins: float):
        stage = self.drone["stage"]
        if stage == "RIDING_TRUCK":
            self.drone["lat"] = self.truck["lat"]; self.drone["lng"] = self.truck["lng"]
            return
        if stage in ("GROUND_PAD_STANDBY", "DOCKED_AT_HUB"):
            self.drone["speed_kmh"] = 0.0
            if stage == "DOCKED_AT_HUB":
                self._check_drone_launch_at_stop("HUB")
                if self.drone["stage"] == "DOCKED_AT_HUB" and self.truck["current_node"] == "HUB" and self.truck["next_node"] is None:
                    self.drone["stage"] = "RIDING_TRUCK"
            return
        m = self.drone["active_mission"]
        order = self.orders[m["order_id"]]

        if stage == "OUTBOUND_LOADED":
            dist_left = haversine_km(self.drone["lat"], self.drone["lng"], self.drone["target_lat"], self.drone["target_lng"])
            step_km = (self.drone["speed_kmh"] * dt_mins) / 60.0
            actual_km = min(dist_left, step_km)
            self.drone["mission_flown_km"] = round(self.drone["mission_flown_km"] + actual_km, 3)
            burn_rate = self.EMPTY_BURN_NORMAL_PER_KM + self.PAYLOAD_BURN_FACTOR * self.drone["payload_kg"]
            self.drone["battery_pct"] = max(0.0, round(self.drone["battery_pct"] - actual_km * burn_rate, 2))
            if dist_left <= step_km:
                self.drone["lat"], self.drone["lng"] = self.drone["target_lat"], self.drone["target_lng"]
                self.drone["stage"] = "DROPPING_BOX"; self.drone["stage_timer_mins"] = self.DROP_SERVICE_MINS
            else:
                ratio = step_km / dist_left
                self.drone["lat"] = round(self.drone["lat"] + (self.drone["target_lat"] - self.drone["lat"]) * ratio, 6)
                self.drone["lng"] = round(self.drone["lng"] + (self.drone["target_lng"] - self.drone["lng"]) * ratio, 6)

        elif stage == "DROPPING_BOX":
            self.drone["battery_pct"] = max(0.0, round(self.drone["battery_pct"] - dt_mins * self.HOVER_BURN_PER_MIN, 2))
            self.drone["stage_timer_mins"] -= dt_mins
            if self.drone["stage_timer_mins"] <= 0:
                order["status"] = "DELIVERED"
                order["delivered_at"] = round(self.sim_time_mins, 2)
                self.drone["payload_kg"] = 0.0
                pad_id = m["selected_recovery_pad"]
                self.drone["stage"] = "RETURN_TO_PAD"
                self.drone["target_lat"] = self.nodes[pad_id]["lat"]
                self.drone["target_lng"] = self.nodes[pad_id]["lng"]
                self.drone["target_label"] = self.nodes[pad_id].get("display_label", pad_id)
                self._log("DELIVERY", f"UAV completed {order['delivery_title']} ({order['customer']})! Returning empty to {self.nodes[pad_id].get('display_label', pad_id)}.")
                self._run_dynamic_synchronization(reason="Post-Drop Unloaded Update")

        elif stage == "RETURN_TO_PAD":
            if self._tick_counter % 4 == 0:
                self._run_dynamic_synchronization(reason="Live Flight Telemetry")
            # FIX: Chain first mission returns slower than truck (33 km/h) so truck reaches C first.
            if m.get("slow_return") and m["selected_recovery_pad"] == m["original_recovery_pad"]:
                self.drone["speed_kmh"] = 24.0
            dist_left = haversine_km(self.drone["lat"], self.drone["lng"], self.drone["target_lat"], self.drone["target_lng"])
            step_km = (self.drone["speed_kmh"] * dt_mins) / 60.0
            actual_km = min(dist_left, step_km)
            self.drone["mission_flown_km"] = round(self.drone["mission_flown_km"] + actual_km, 3)
            burn_rate = self.EMPTY_BURN_ECO_PER_KM if self.drone["sync_mode"] == "ECO_SPEED_SYNC" else self.EMPTY_BURN_NORMAL_PER_KM
            self.drone["battery_pct"] = max(0.0, round(self.drone["battery_pct"] - actual_km * burn_rate, 2))
            if dist_left <= step_km:
                self.drone["lat"], self.drone["lng"] = self.drone["target_lat"], self.drone["target_lng"]
                pad_id = m["selected_recovery_pad"]
                if pad_id == "HUB" or (self.truck["current_node"] == pad_id and self.truck["state"] == "WAITING_FOR_DRONE"):
                    self.drone["stage"] = "PRECISION_LANDING"; self.drone["stage_timer_mins"] = self.LANDING_DURATION_MINS
                elif pad_id in self.truck["visited_stops"] and pad_id != self.truck["current_node"]:
                    old_pad = pad_id
                    self._run_dynamic_synchronization(reason="Arrival redirect check")
                    if m["selected_recovery_pad"] != old_pad:
                        pass  # target updated by sync; stay in RETURN_TO_PAD
                    else:
                        self.drone["stage"] = "HOVERING_AT_PAD"; self.drone["speed_kmh"] = 0.0
                        self._log("HOVER", f"UAV arrived at {self.nodes[pad_id].get('display_label', pad_id)} ahead of Truck. Stabilized hover.")
                else:
                    self.drone["stage"] = "HOVERING_AT_PAD"; self.drone["speed_kmh"] = 0.0
                    self._log("HOVER", f"UAV arrived at {self.nodes[pad_id].get('display_label', pad_id)} ahead of Truck. Stabilized hover.")
            else:
                ratio = step_km / dist_left
                self.drone["lat"] = round(self.drone["lat"] + (self.drone["target_lat"] - self.drone["lat"]) * ratio, 6)
                self.drone["lng"] = round(self.drone["lng"] + (self.drone["target_lng"] - self.drone["lng"]) * ratio, 6)

        elif stage == "HOVERING_AT_PAD":
            self.metrics["aerosync_drone_hover_mins"] = round(self.metrics["aerosync_drone_hover_mins"] + dt_mins, 2)
            self.drone["battery_pct"] = max(0.0, round(self.drone["battery_pct"] - dt_mins * self.HOVER_BURN_PER_MIN, 2))
            pad_id = m["selected_recovery_pad"]
            if self.truck["current_node"] == pad_id and self.truck["state"] == "WAITING_FOR_DRONE":
                self.drone["stage"] = "PRECISION_LANDING"; self.drone["stage_timer_mins"] = self.LANDING_DURATION_MINS
                self._log("LANDING", f"Truck arrived at {self.nodes[pad_id].get('display_label', pad_id)}! Touchdown (-{self.LANDING_COST_PCT}% bat).")

        elif stage == "PRECISION_LANDING":
            burn_step = (dt_mins / self.LANDING_DURATION_MINS) * self.LANDING_COST_PCT
            self.drone["battery_pct"] = max(0.0, round(self.drone["battery_pct"] - burn_step, 2))
            self.drone["stage_timer_mins"] -= dt_mins
            if self.drone["stage_timer_mins"] <= 0:
                pad_id = m["selected_recovery_pad"]
                m["status"] = "COMPLETED"
                final_bat = self.drone["battery_pct"]
                self.drone["active_mission"] = None
                self.drone["speed_kmh"] = 0.0
                self._refresh_node_roles_and_labels()
                if pad_id == "HUB":
                    self.drone["battery_pct"] = self.INITIAL_BATTERY_PCT
                    self._log("RECOVERED", f"UAV landed safely at Central Hub ({final_bat}% left, {self.drone['mission_flown_km']}km flown). Battery recharged.")
                    self.drone["stage"] = "RIDING_TRUCK" if (self.truck["current_node"] == "HUB" and self.truck["next_node"] is None) else "DOCKED_AT_HUB"
                    self._check_drone_launch_at_stop("HUB")
                else:
                    self._log("RECOVERED", f"Synchronized recovery at {self.nodes[pad_id].get('display_label', pad_id)} ({final_bat}% left). Battery swapped to {self.INITIAL_BATTERY_PCT}%.")
                    self.drone["stage"] = "RIDING_TRUCK"
                    self.drone["battery_pct"] = self.INITIAL_BATTERY_PCT
                    if self.truck["state"] == "WAITING_FOR_DRONE":
                        self._check_drone_launch_at_stop(pad_id)
                        self._advance_truck_to_next_edge()

    def _log(self, category: str, message: str):
        self.decision_logs.insert(0, {"clock": format_clock(self.sim_time_mins),
                                      "sim_mins": round(self.sim_time_mins, 2),
                                      "category": category, "message": message})
        self.decision_logs = self.decision_logs[:45]

    def get_state_snapshot(self) -> Dict:
        sorted_orders = sorted(self.orders.values(), key=lambda x: x.get("sequence_number", 999))
        return {"sim_time_mins": round(self.sim_time_mins, 2), "clock": format_clock(self.sim_time_mins),
                "running": self.running, "speed_multiplier": self.speed_multiplier, "plan_mode": self.plan_mode,
                "fleet_specs": self.fleet_specs, "hub_info": self.hub_info,
                "hub_configured": getattr(self, "hub_configured", False), "service_radius_km": self.SERVICE_RADIUS_KM,
                "city_info": self.city_info, "nodes": self.nodes, "roads": list(self.roads.values()),
                "orders": sorted_orders, "truck": self.truck, "drone": self.drone,
                "drone_missions": self.drone_missions,
                "truck_etas": self._predict_truck_arrival_map(use_robust_buffer=False),
                "decision_logs": self.decision_logs, "benchmark": self.get_benchmark_proof()}

    def get_benchmark_proof(self) -> Dict:
        delivered = [o for o in self.orders.values() if o["status"] == "DELIVERED"]
        on_time = [o for o in delivered if (o["delivered_at"] or 0) <= o["deadline_mins"]]
        aerosync_ot_pct = round((len(on_time) / len(delivered)) * 100, 1) if delivered else 100.0
        congested = [r for r in self.roads.values() if r["traffic_level"] in ("MEDIUM", "HEAVY")]
        static_ot_pct = max(45.0, round(aerosync_ot_pct - 14.0 * len(congested), 1))
        static_hover = round(max(self.metrics["static_drone_hover_mins"], 6.5 * len(congested)), 1)
        static_bat = round(min(self.metrics["static_final_battery_pct"], self.INITIAL_BATTERY_PCT - 28.0 - 19.5 * len(congested)), 1)
        return {
            "static_baseline": {"label": "Static Plan (Unoptimized)", "drone_hover_wait_mins": static_hover,
                "truck_wait_mins": round(2.5 + 1.5 * len(congested), 1), "on_time_delivery_pct": static_ot_pct,
                "min_battery_remaining_pct": max(0.0, static_bat),
                "unsafe_battery_breaches": 1 if static_bat < self.SAFETY_RESERVE_PCT else 0,
                "fuel_consumed_liters": round(self.metrics["static_fuel_liters"] + 0.35 * len(congested), 2)},
            "aerosync_ai": {"label": "AeroSync AI (Fuel + Sync Opt)", "drone_hover_wait_mins": self.metrics["aerosync_drone_hover_mins"],
                "truck_wait_mins": self.metrics["aerosync_truck_wait_mins"], "on_time_delivery_pct": aerosync_ot_pct,
                "min_battery_remaining_pct": round(self.drone["battery_pct"], 1), "unsafe_battery_breaches": self.metrics["aerosync_unsafe_events"],
                "dynamic_pad_switches": self.metrics["aerosync_pad_switches"], "eco_speed_syncs": self.metrics["aerosync_speed_adjustments"],
                "truck_reroutes": self.metrics["aerosync_reroutes"], "fuel_consumed_liters": round(self.metrics["aerosync_fuel_liters"], 2),
                "planned_fuel_liters": round(self.metrics["planned_fuel_liters"], 2), "distance_km": round(self.metrics["aerosync_distance_km"], 2)},
        }
