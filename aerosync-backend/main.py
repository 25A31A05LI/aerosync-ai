from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Any, Dict, List, Optional
from engine import AeroSyncEngine
from city_data import geocode_parcel_address, reverse_geocode_latlng

app = FastAPI(title="AeroSync AI Backend", version="2.1.0")

app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
sim_engine = AeroSyncEngine()

class PlanRequest(BaseModel):
    mode: str = "ROBUST"

class TrafficInjectRequest(BaseModel):
    road_id: str
    traffic_level: str

class SimControlRequest(BaseModel):
    action: str
    speed_multiplier: Optional[float] = None

class FleetSpecsRequest(BaseModel):
    truck_name: str
    truck_capacity_kg: float
    truck_speed_kmh: float
    truck_mileage_kmpl: float = 8.5
    drone_name: str
    max_payload_kg: float
    drone_max_distance_km: float = 12.0
    initial_battery_pct: float
    battery_capacity_wh: float
    safety_reserve_pct: float
    cruise_speed_kmh: float

class CitySetupRequest(BaseModel):
    city_name: str
    area_name: str

class HubLocationRequest(BaseModel):
    city_name: str = ""
    area_name: str = ""
    hub_name: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None

class HubLocationRequest(BaseModel):
    city_name: str = ""
    area_name: str = ""
    hub_name: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None

class GeocodeParcelRequest(BaseModel):
    address: str

class ReverseGeocodeRequest(BaseModel):
    lat: float
    lng: float

class ReverseGeocodeRequest(BaseModel):
    lat: float
    lng: float

class StartMissionRequest(BaseModel):
    fleet_specs: Optional[Dict[str, Any]] = None
    orders: List[Dict[str, Any]]
    auto_start: bool = True

@app.get("/api/network")
def get_network(): return sim_engine.get_state_snapshot()

@app.post("/api/setup/specs")
def setup_specs(req: FleetSpecsRequest): return sim_engine.update_fleet_specs(req.model_dump())

@app.post("/api/setup/city")
def setup_city(req: CitySetupRequest): return sim_engine.update_city_zone(req.city_name, req.area_name)

@app.post("/api/setup/hub-location")
def setup_hub(req: HubLocationRequest):
    return sim_engine.set_hub_location(req.city_name, req.area_name, req.hub_name, req.lat, req.lng)

@app.post("/api/setup/hub-location")
def setup_hub(req: HubLocationRequest):
    return sim_engine.set_hub_location(req.city_name, req.area_name, req.hub_name, req.lat, req.lng)

@app.post("/api/setup/reverse-geocode")
def reverse_geocode(req: ReverseGeocodeRequest):
    return reverse_geocode_latlng(req.lat, req.lng)

@app.post("/api/setup/geocode-parcel")

@app.post("/api/setup/reverse-geocode")
def reverse_geocode(req: ReverseGeocodeRequest): return reverse_geocode_latlng(req.lat, req.lng)

@app.post("/api/mission/start")
def start_mission(req: StartMissionRequest):
    try:
        return sim_engine.launch_custom_mission(req.fleet_specs, req.orders, auto_start=req.auto_start)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/plan/generate")
def generate_plan(req: PlanRequest):
    sim_engine.reset_simulation(mode=req.mode); return sim_engine.get_state_snapshot()

@app.post("/api/traffic/inject")
def inject_traffic(req: TrafficInjectRequest):
    try: return sim_engine.inject_traffic(road_id=req.road_id, traffic_level=req.traffic_level)
    except ValueError as e: raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/sim/control")
def control_simulation(req: SimControlRequest):
    act = req.action.upper()
    if req.speed_multiplier is not None: sim_engine.speed_multiplier = max(1.0, min(15.0, req.speed_multiplier))
    if act == "PLAY": sim_engine.running = True
    elif act == "PAUSE": sim_engine.running = False
    elif act == "RESET": sim_engine.reset_simulation(mode=sim_engine.plan_mode)
    else: raise HTTPException(status_code=400, detail="Use PLAY, PAUSE, or RESET.")
    return sim_engine.get_state_snapshot()

@app.get("/api/sim/tick")
def simulation_tick(): return sim_engine.step_tick(real_dt_sec=0.5)

@app.get("/api/benchmark/proof")
def get_benchmark(): return sim_engine.get_benchmark_proof()