import math
import random
import requests
from typing import Dict, List, Tuple
_OSRM_CACHE: dict = {}

HEADERS = {"User-Agent": "AeroSyncAI-Logistics-Dispatcher/1.0"}

# Instant offline fallback coordinates for popular cities if venue Wi-Fi drops
CITY_FALLBACKS: Dict[str, Tuple[float, float]] = {
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
    "hyderabad": (17.4435, 78.3772),
    "chennai": (13.0418, 80.2341),
    "mumbai": (19.0596, 72.8295),
    "delhi": (28.6315, 77.2167),
    "new delhi": (28.6315, 77.2167),
    "pune": (18.5204, 73.8567),
    "kolkata": (22.5726, 88.3639),
    "visakhapatnam": (17.7231, 83.3013),
    "vizag": (17.7231, 83.3013),
    "vijayawada": (16.5062, 80.6480),
    "coimbatore": (11.0168, 76.9558),
    "kochi": (9.9312, 76.2673),
    "ahmedabad": (23.0225, 72.5714),
    "new york": (40.7580, -73.9855),
    "london": (51.5074, -0.1278),
}

TRAFFIC_MULTIPLIERS = {
    "CLEAR": 1.0,
    "LIGHT": 1.28,
    "MEDIUM": 2.60,
    "HEAVY": 6.50,
}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _fallback_curve(lat1: float, lng1: float, lat2: float, lng2: float, steps: int = 12):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        bend = math.sin(t * math.pi) * 0.0011
        pts.append([round(lat1 + (lat2 - lat1) * t + bend, 6), round(lng1 + (lng2 - lng1) * t - bend, 6)])
    return pts

_OSRM_CACHE = {}

def fetch_osrm_route(lat1: float, lng1: float, lat2: float, lng2: float):
    """Fetches real curved street polyline, distance (km), and snapped endpoint.
    Cached by rounded coordinates so repeated customer-stop builds are instant."""
    cache_key = (round(lat1, 5), round(lng1, 5), round(lat2, 5), round(lng2, 5))
    if cache_key in _OSRM_CACHE:
        return _OSRM_CACHE[cache_key]

    url = f"http://router.project-osrm.org/route/v1/driving/{lng1},{lat1};{lng2},{lat2}?overview=full&geometries=geojson"
    try:
        resp = requests.get(url, timeout=1.2)
        if resp.status_code == 200:
            data = resp.json()
            if data.get("routes"):
                route = data["routes"][0]
                coords = [[round(c[1], 6), round(c[0], 6)] for c in route["geometry"]["coordinates"]]
                dist_km = max(0.4, round(route["distance"] / 1000.0, 2))
                wp_end = data.get("waypoints", [{}, {}])[1].get("location", [lng2, lat2])
                result = (coords, dist_km, round(wp_end[1], 6), round(wp_end[0], 6))
                _OSRM_CACHE[cache_key] = result
                return result
    except Exception:
        pass

    air_km = max(0.5, round(haversine_km(lat1, lng1, lat2, lng2) * 1.28, 2))
    result = (_fallback_curve(lat1, lng1, lat2, lng2), air_km, round(lat2, 6), round(lng2, 6))
    _OSRM_CACHE[cache_key] = result
    return result


def fetch_osrm_route(lat1: float, lng1: float, lat2: float, lng2: float):
    """Fetches real curved street polyline, road distance (km), and snapped land coordinates."""
    url = f"http://router.project-osrm.org/route/v1/driving/{lng1},{lat1};{lng2},{lat2}?overview=full&geometries=geojson"
    try:
        resp = requests.get(url, timeout=2.0)
        if resp.status_code == 200:
            data = resp.json()
            if data.get("routes"):
                route = data["routes"][0]
                coords = [[round(c[1], 6), round(c[0], 6)] for c in route["geometry"]["coordinates"]]
                dist_km = max(0.4, round(route["distance"] / 1000.0, 2))
                wp_end = data.get("waypoints", [{}, {}])[1].get("location", [lng2, lat2])
                return coords, dist_km, round(wp_end[1], 6), round(wp_end[0], 6)
    except Exception:
        pass
    air_km = max(0.5, round(haversine_km(lat1, lng1, lat2, lng2) * 1.28, 2))
    return _fallback_curve(lat1, lng1, lat2, lng2), air_km, round(lat2, 6), round(lng2, 6)


def geocode_city_area(city_name: str, area_name: str) -> Dict:
    """Geocodes any City + Area worldwide via OpenStreetMap Nominatim with offline fallback."""
    query = f"{area_name.strip()}, {city_name.strip()}".strip(", ")
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": query, "format": "json", "limit": 1},
            headers=HEADERS,
            timeout=2.5,
        )
        if resp.status_code == 200 and len(resp.json()) > 0:
            hit = resp.json()[0]
            return {
                "city_name": city_name.strip() or "Bengaluru",
                "area_name": area_name.strip() or "Central Zone",
                "center_lat": round(float(hit["lat"]), 6),
                "center_lng": round(float(hit["lon"]), 6),
                "display_name": hit.get("display_name", query),
            }
    except Exception:
        pass

    # Fallback lookup by city keyword
    key = city_name.strip().lower()
    lat, lng = CITY_FALLBACKS.get(key, (12.9716, 77.5946))
    return {
        "city_name": city_name.strip() or "Bengaluru",
        "area_name": area_name.strip() or "Central Corridor",
        "center_lat": lat,
        "center_lng": lng,
        "display_name": f"{area_name}, {city_name}",
    }


def geocode_parcel_address(
    address: str, city_name: str, area_name: str, center_lat: float, center_lng: float
) -> Tuple[float, float]:
    """Resolves a street/landmark address inside the active city, or places realistically within sector."""
    full_query = f"{address}, {area_name}, {city_name}".strip(", ")
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": full_query, "format": "json", "limit": 1},
            headers=HEADERS,
            timeout=2.0,
        )
        if resp.status_code == 200 and len(resp.json()) > 0:
            hit = resp.json()[0]
            lat, lng = float(hit["lat"]), float(hit["lon"])
            if haversine_km(center_lat, center_lng, lat, lng) <= 8.0:
                return round(lat, 6), round(lng, 6)
    except Exception:
        pass

    # Deterministic offset from address hash so same address always lands at same local coordinate
    seed_val = sum(ord(c) * (idx + 1) for idx, c in enumerate(address or "parcel"))
    rng = random.Random(seed_val)
    dlat = rng.uniform(-0.021, 0.023)
    dlng = rng.uniform(-0.024, 0.028)
    return round(center_lat + dlat, 6), round(center_lng + dlng, 6)


def build_city_network(city_name, area_name, hub_lat, hub_lng, truck_speed_kmh=36.0):
    area_tag = area_name.strip() or city_name.strip()
    raw_offsets = {
        "HUB": (0.0, 0.0, f"{area_tag} Central Hub", "HUB"),
        "PAD_A": (0.0135, 0.0010, f"{area_tag} North Pad A", "TRUCK_PAD"),
        "PAD_B": (-0.0035, 0.0255, f"{area_tag} East Pad B", "TRUCK_PAD"),
        "PAD_C": (-0.0095, 0.0070, f"{area_tag} Central Pad C", "TRUCK_PAD"),
        "PAD_D": (-0.0225, 0.0190, f"{area_tag} South Pad D", "TRUCK_PAD"),
        "PAD_E": (-0.0185, -0.0040, f"{area_tag} West Pad E", "TRUCK_PAD"),
        "SAFE_PAD_1": (0.0075, 0.0205, f"{area_tag} Safe Ground Pad", "GROUND_PAD"),
    }
    nodes = {}
    for nid, (dlat, dlng, label, ntype) in raw_offsets.items():
        t_lat, t_lng = round(hub_lat + dlat, 6), round(hub_lng + dlng, 6)
        if nid != "HUB":
            _, _, snapped_lat, snapped_lng = fetch_osrm_route(hub_lat, hub_lng, t_lat, t_lng)
            t_lat, t_lng = snapped_lat, snapped_lng
        nodes[nid] = {"id": nid, "name": label, "lat": t_lat, "lng": t_lng, "type": ntype, "is_pad": True}

    road_blueprints = [
        ("ROAD_HUB_A", "HUB", "PAD_A", f"{area_tag} North Link", 1.25),
        ("ROAD_HUB_C", "HUB", "PAD_C", f"{area_tag} Central Arterial", 1.20),
        ("ROAD_A_B", "PAD_A", "PAD_B", f"{area_tag} East Highway", 1.40),
        ("ROAD_A_C", "PAD_A", "PAD_C", f"{area_tag} Inner Bypass", 1.15),
        ("ROAD_B_C", "PAD_B", "PAD_C", f"{area_tag} Cross Connector", 1.25),
        ("ROAD_B_D", "PAD_B", "PAD_D", f"{area_tag} Ring Road East", 1.35),
        ("ROAD_C_D", "PAD_C", "PAD_D", f"{area_tag} South Main Rd", 1.20),
        ("ROAD_C_E", "PAD_C", "PAD_E", f"{area_tag} West Avenue", 1.15),
        ("ROAD_D_E", "PAD_D", "PAD_E", f"{area_tag} Southern Blvd", 1.20),
        ("ROAD_E_HUB", "PAD_E", "HUB", f"{area_tag} Hub Return Rd", 1.20),
    ]
    roads, safe_speed = [], max(15.0, truck_speed_kmh)
    for rid, u, v, rname, risk_buf in road_blueprints:
        polyline, dist_km, _, _ = fetch_osrm_route(nodes[u]["lat"], nodes[u]["lng"], nodes[v]["lat"], nodes[v]["lng"])
        roads.append({"id": rid, "u": u, "v": v, "name": rname, "distance_km": dist_km,
                      "base_mins": round(max(2.0, (dist_km / safe_speed) * 60.0), 2),
                      "risk_buffer": risk_buf, "polyline": polyline})
    return nodes, roads


def generate_default_orders_for_nodes(nodes: Dict[str, Dict], area_name: str) -> List[Dict]:
    hub = nodes["HUB"]
    return [
        {"id": "ORD_T1", "barcode": "AWB-1001", "customer": f"{area_name} Metro Clinic",  "address": nodes["PAD_A"]["name"], "lat": nodes["PAD_A"]["lat"], "lng": nodes["PAD_A"]["lng"], "stop_id": "PAD_A", "weight_kg": 8.5,  "deadline_mins": 18.0, "assigned_to": "TRUCK"},
        {"id": "ORD_T2", "barcode": "AWB-1002", "customer": f"{area_name} Tech Campus",   "address": nodes["PAD_B"]["name"], "lat": nodes["PAD_B"]["lat"], "lng": nodes["PAD_B"]["lng"], "stop_id": "PAD_B", "weight_kg": 11.0, "deadline_mins": 32.0, "assigned_to": "TRUCK"},
        {"id": "ORD_T3", "barcode": "AWB-1003", "customer": f"{area_name} Central Plaza", "address": nodes["PAD_C"]["name"], "lat": nodes["PAD_C"]["lat"], "lng": nodes["PAD_C"]["lng"], "stop_id": "PAD_C", "weight_kg": 6.4,  "deadline_mins": 28.0, "assigned_to": "TRUCK"},
        {"id": "ORD_T4", "barcode": "AWB-1004", "customer": f"{area_name} South Depot",   "address": nodes["PAD_D"]["name"], "lat": nodes["PAD_D"]["lat"], "lng": nodes["PAD_D"]["lng"], "stop_id": "PAD_D", "weight_kg": 9.2,  "deadline_mins": 42.0, "assigned_to": "TRUCK"},
        {"id": "ORD_D1", "barcode": "AWB-2001", "customer": "Urgent Trauma MedKit",       "address": f"East Sector, {area_name}", "lat": round(hub["lat"] + 0.019, 6), "lng": round(hub["lng"] + 0.031, 6), "stop_id": None, "weight_kg": 1.8, "deadline_mins": 22.0, "assigned_to": "DRONE"},
        {"id": "ORD_D2", "barcode": "AWB-2002", "customer": "Express Diagnostic Vial",    "address": f"SE Enclave, {area_name}",  "lat": round(hub["lat"] - 0.017, 6), "lng": round(hub["lng"] + 0.035, 6), "stop_id": None, "weight_kg": 1.4, "deadline_mins": 38.0, "assigned_to": "DRONE"},
    ]
def reverse_geocode_latlng(lat: float, lng: float) -> Dict:
    """Turn GPS lat/lng into City + Area using OpenStreetMap Nominatim (no key)."""
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/reverse",
            params={"lat": lat, "lon": lng, "format": "json", "zoom": 16, "addressdetails": 1},
            headers=HEADERS,
            timeout=3.5,
        )
        if resp.status_code == 200:
            data = resp.json()
            addr = data.get("address", {})
            city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("county") or "Unknown City"
            area = (
                addr.get("suburb") or addr.get("neighbourhood") or
                addr.get("city_district") or addr.get("road") or "Central Area"
            )
            return {"lat": lat, "lng": lng, "city": city, "area": area, "display_name": data.get("display_name", ""), "road": addr.get("road", "")}
    except Exception:
        pass
    return {"lat": lat, "lng": lng, "city": "", "area": "", "display_name": "", "road": ""}