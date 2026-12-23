import React, { useState, useEffect } from "react";
import { MapContainer, TileLayer, Polyline, Marker, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { MapPin, Search, ArrowRight, Truck, Crosshair, CheckCircle2, Navigation, Loader2 } from "lucide-react";
import type { FleetSpecs, SimulationSnapshot, UserLocation } from "../types";
import { TILE_URL, TILE_ATTRIBUTION } from "../config";

interface VehiclesAndCityPageProps {
  snapshot: SimulationSnapshot;
  specs: FleetSpecs;
  onChangeSpecs: (specs: FleetSpecs) => void;
  onLoadCity: (cityName: string, areaName: string) => Promise<void>;
  onSaveSpecs: () => Promise<void>;
  onProceedToProducts: () => void;
  loadingCity: boolean;
  userLocation?: UserLocation | null;
  onDetectLocation?: () => Promise<UserLocation | null>;
  detectingLocation?: boolean;
}

const MapUpdater: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => { map.setView([lat, lng], 14, { animate: true }); setTimeout(() => map.invalidateSize(), 200); }, [lat, lng, map]);
  return null;
};

function makeZoneBadge(label: string, isHub: boolean, isGround: boolean): L.DivIcon {
  const border = isHub ? "#3B82F6" : isGround ? "#F59E0B" : "#0EA5E9";
  const bg = isHub ? "#172554" : isGround ? "#451A03" : "#0F1318";
  return L.divIcon({
    className: "tactical-marker-icon", iconSize: [92, 22], iconAnchor: [46, 11],
    html: `<div style="background:${bg};border:1px solid ${border};border-radius:2px;padding:1px 5px;font-family:'JetBrains Mono',monospace;font-size:9px;color:#E6EDF3;text-align:center;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.75);">${label}</div>`,
  });
}

function makeUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: "tactical-marker-icon", iconSize: [110, 38], iconAnchor: [55, 19],
    html: `<div style="display:flex;flex-direction:column;align-items:center;"><div style="width:52px;height:52px;border:2px solid rgba(59,130,246,.9);border-radius:50%;display:flex;align-items:center;justify-content:center;animation:userPing 1.8s ease-out infinite;"><div style="width:16px;height:16px;background:#3B82F6;border:2.5px solid #fff;border-radius:50%;box-shadow:0 0 12px rgba(59,130,246,.9);"></div></div><div style="margin-top:2px;background:#1D4ED8;border:1px solid #60A5FA;color:#fff;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;padding:1px 5px;border-radius:2px;">YOU ARE HERE</div></div>`,
  });
}

export const VehiclesAndCityPage: React.FC<VehiclesAndCityPageProps> = ({
  snapshot, specs, onChangeSpecs, onLoadCity, onSaveSpecs, onProceedToProducts, loadingCity,
  userLocation, onDetectLocation, detectingLocation,
}) => {
  const [cityName, setCityName] = useState(snapshot.city_info.city_name);
  const [areaName, setAreaName] = useState(snapshot.city_info.area_name);

  useEffect(() => {
    setCityName(snapshot.city_info.city_name);
    setAreaName(snapshot.city_info.area_name);
  }, [snapshot.city_info.city_name, snapshot.city_info.area_name]);

  const handleCitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityName.trim()) return;
    await onLoadCity(cityName, areaName);
  };

  const handleDetectMyLocation = async () => {
    if (!onDetectLocation) return;
    const loc = await onDetectLocation();
    if (loc?.city) {
      setCityName(loc.city);
      setAreaName(loc.area || "Central Area");
      await onLoadCity(loc.city, loc.area || "Central Area");
    }
  };

  const quickPresets = [
    { city: "Bengaluru", area: "Indiranagar" },
    { city: "Hyderabad", area: "HITEC City" },
    { city: "Chennai", area: "T Nagar" },
    { city: "Mumbai", area: "Bandra West" },
    { city: "Visakhapatnam", area: "MVP Colony" },
    { city: "Delhi", area: "Connaught Place" },
  ];

  return (
    <div className="h-full w-full overflow-y-auto bg-[#090B0E] p-6 text-[#E6EDF3]">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#222934] pb-4">
          <div>
            <span className="text-[11px] font-mono-tech uppercase tracking-[0.12em] text-[#0EA5E9]">STEP 02 OF 03 // GEOSPATIAL ZONE &amp; FLEET VERIFICATION</span>
            <h2 className="text-xl font-bold text-[#F8FAFC] mt-0.5">Operating City Map &amp; Vehicle / Drone Specifications</h2>
          </div>
          <button onClick={onProceedToProducts} className="flex items-center gap-2 px-5 py-2 bg-[#10B981] text-[#090B0E] font-bold text-xs uppercase tracking-wider rounded-[2px] hover:bg-[#34D399] cursor-pointer">
            Confirm Zone &amp; Scan Deliveries <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-[#0F1318] border border-[#222934] p-5 rounded-[2px] flex flex-col justify-between space-y-4">
            <form onSubmit={handleCitySubmit} className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1E2631] pb-2.5">
                <MapPin className="w-4 h-4 text-[#0EA5E9]" />
                <h3 className="text-xs font-bold uppercase tracking-wider">Target City &amp; Operating Sector</h3>
              </div>

              {userLocation && (
                <div className="flex items-center gap-2 px-3 py-2 bg-[#1D4ED8]/20 border border-[#3B82F6] rounded-[2px] font-mono-tech text-[11px] text-[#93C5FD]">
                  <Navigation className="w-3.5 h-3.5" /> YOUR GPS: {userLocation.area || "Current Area"}, {userLocation.city || "Current City"}
                </div>
              )}

              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">City Name</label>
                <input type="text" placeholder="e.g., Hyderabad, Chennai, Mumbai, Bengaluru..." value={cityName} onChange={(e) => setCityName(e.target.value)} className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#0EA5E9]" />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">Area / Neighborhood Name</label>
                <input type="text" placeholder="e.g., Madhapur, T Nagar, Indiranagar..." value={areaName} onChange={(e) => setAreaName(e.target.value)} className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#0EA5E9]" />
              </div>

              <button type="submit" disabled={loadingCity} className="w-full flex items-center justify-center gap-2 py-2.5 bg-[#0EA5E9] text-[#090B0E] font-bold text-xs uppercase tracking-wider rounded-[2px] hover:bg-[#38BDF8] cursor-pointer disabled:opacity-50">
                <Search className="w-3.5 h-3.5" /> {loadingCity ? "Geocoding & Snapping Real Streets..." : "Load City Map & Road Network"}
              </button>

              <button type="button" onClick={handleDetectMyLocation} disabled={detectingLocation || loadingCity} className="w-full flex items-center justify-center gap-2 py-2.5 bg-[#161B22] border border-[#3B82F6] text-[#93C5FD] font-bold text-xs uppercase tracking-wider rounded-[2px] hover:bg-[#1D4ED8]/20 cursor-pointer disabled:opacity-50">
                {detectingLocation ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
                {detectingLocation ? "Locating..." : "Detect My Location (GPS) & Load Hub Here"}
              </button>
            </form>

            <div className="pt-2 border-t border-[#1E2631]">
              <div className="text-[10px] uppercase tracking-wider text-[#7A8699] mb-2">Quick Sector Presets:</div>
              <div className="flex flex-wrap gap-1.5">
                {quickPresets.map((p) => (
                  <button key={p.city} type="button" onClick={() => { setCityName(p.city); setAreaName(p.area); onLoadCity(p.city, p.area); }} className="px-2 py-1 text-[10px] font-mono-tech bg-[#090B0E] border border-[#263040] hover:border-[#0EA5E9] text-[#CBD5E1] rounded-[2px] cursor-pointer">
                    {p.city} ({p.area})
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#090B0E] border border-[#1E2631] p-3 rounded-[2px] font-mono-tech text-[10px] text-[#94A3B8] space-y-1">
              <div className="text-[#10B981] font-semibold flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" /> ACTIVE GEOSPATIAL SECTOR LOADED</div>
              <div>Zone: {snapshot.city_info.display_name}</div>
              <div>Center: {snapshot.city_info.center_lat.toFixed(4)}, {snapshot.city_info.center_lng.toFixed(4)} | {snapshot.roads.length} Street Corridors</div>
            </div>
          </div>

          <div className="lg:col-span-7 h-[395px] bg-[#0F1318] border border-[#222934] rounded-[2px] overflow-hidden relative">
            <MapContainer center={[snapshot.city_info.center_lat, snapshot.city_info.center_lng]} zoom={14} className="h-full w-full">
              <MapUpdater lat={snapshot.city_info.center_lat} lng={snapshot.city_info.center_lng} />
              <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
              {snapshot.roads.map((r) => (
                <Polyline key={r.id} positions={r.polyline} pathOptions={{ color: "#3B82F6", weight: 3, opacity: 0.8 }}>
                  <Tooltip sticky className="tactical-tooltip">{r.name} ({r.base_mins} mins at {specs.truck_speed_kmh} km/h)</Tooltip>
                </Polyline>
              ))}
              {Object.values(snapshot.nodes).filter((n) => n.type === "HUB" || n.role === "DELIVERY_STOP" || n.role === "RELAY_ONLY").map((n) => (
                <Marker key={n.id} position={[n.lat, n.lng]} icon={makeZoneBadge(n.display_label || (n.type === "HUB" ? "CENTRAL HUB" : n.name), n.type === "HUB", n.type === "GROUND_PAD")}>
                  <Tooltip direction="top" className="tactical-tooltip">{n.display_label || n.name}</Tooltip>
                </Marker>
              ))}
              {userLocation && (
                <Marker position={[userLocation.lat, userLocation.lng]} icon={makeUserLocationIcon()} zIndexOffset={1100}>
                  <Tooltip permanent direction="top" offset={[0, -28]} className="tactical-tooltip">
                    Your Location {userLocation.accuracy ? `±${Math.round(userLocation.accuracy)}m` : ""}
                  </Tooltip>
                </Marker>
              )}
            </MapContainer>
          </div>
        </div>

        <div className="bg-[#0F1318] border border-[#222934] p-5 rounded-[2px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2631] pb-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"><Truck className="w-4 h-4 text-[#3B82F6]" /> {specs.truck_name}</span>
              <span className="text-[#475569]">|</span>
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"><Crosshair className="w-4 h-4 text-[#0EA5E9]" /> {specs.drone_name}</span>
            </div>
            <button onClick={onSaveSpecs} className="px-3.5 py-1.5 text-[11px] font-mono-tech font-semibold bg-[#161B22] border border-[#0EA5E9] text-[#38BDF8] rounded-[2px] hover:bg-[#0EA5E9]/20 cursor-pointer">APPLY UPDATED SPECS</button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 font-mono-tech text-xs">
            <div><label className="block text-[10px] text-[#7A8699] mb-1">TRUCK CAP (KG)</label><input type="number" min={50} value={specs.truck_capacity_kg} onChange={(e) => onChangeSpecs({ ...specs, truck_capacity_kg: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#263040] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#3B82F6]" /></div>
            <div><label className="block text-[10px] text-[#7A8699] mb-1">TRUCK SPD (KM/H)</label><input type="number" min={15} value={specs.truck_speed_kmh} onChange={(e) => onChangeSpecs({ ...specs, truck_speed_kmh: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#263040] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#3B82F6]" /></div>
            <div><label className="block text-[10px] text-[#6EE7B7] mb-1">MILEAGE (KM/L)</label><input type="number" step="0.5" min={1} value={specs.truck_mileage_kmpl} onChange={(e) => onChangeSpecs({ ...specs, truck_mileage_kmpl: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#10B981]/60 text-[#6EE7B7] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#10B981]" /></div>
            <div><label className="block text-[10px] text-[#38BDF8] mb-1">UAV MAX DIST (KM)</label><input type="number" step="0.5" min={0.5} value={specs.drone_max_distance_km} onChange={(e) => onChangeSpecs({ ...specs, drone_max_distance_km: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#0EA5E9] text-[#38BDF8] px-2 py-1.5 rounded-[2px] focus:outline-none" /></div>
            <div><label className="block text-[10px] text-[#7A8699] mb-1">UAV MAX LOAD (KG)</label><input type="number" step="0.5" min={0.5} value={specs.max_payload_kg} onChange={(e) => onChangeSpecs({ ...specs, max_payload_kg: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#263040] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#0EA5E9]" /></div>
            <div><label className="block text-[10px] text-[#7A8699] mb-1">UAV CRUISE (KM/H)</label><input type="number" min={25} value={specs.cruise_speed_kmh} onChange={(e) => onChangeSpecs({ ...specs, cruise_speed_kmh: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#263040] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#0EA5E9]" /></div>
            <div><label className="block text-[10px] text-[#7A8699] mb-1">START BAT (%)</label><input type="number" min={40} max={100} value={specs.initial_battery_pct} onChange={(e) => onChangeSpecs({ ...specs, initial_battery_pct: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#263040] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#0EA5E9]" /></div>
            <div><label className="block text-[10px] text-[#FCA5A5] mb-1">SAFETY FLOOR (%)</label><input type="number" min={10} max={50} value={specs.safety_reserve_pct} onChange={(e) => onChangeSpecs({ ...specs, safety_reserve_pct: Number(e.target.value) })} className="w-full bg-[#090B0E] border border-[#EF4444]/60 text-[#FCA5A5] px-2 py-1.5 rounded-[2px] focus:outline-none focus:border-[#EF4444]" /></div>
          </div>
        </div>
      </div>
    </div>
  );
};