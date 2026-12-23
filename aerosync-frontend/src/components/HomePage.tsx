import React, { useRef, useState, useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  Polyline,
  Marker,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import {
  ArrowDown,
  ArrowRight,
  Shield,
  Cpu,
  Truck,
  Crosshair,
  CheckCircle2,
  MapPin,
  Navigation,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import type { FleetSpecs, SimulationSnapshot, UserLocation } from "../types";
import { TILE_URL, TILE_ATTRIBUTION } from "../config";

interface HomePageProps {
  snapshot: SimulationSnapshot;
  specs: FleetSpecs;
  onChangeSpecs: (specs: FleetSpecs) => void;
  onSaveSpecs: () => void;
  onSetHubLocation: (p: {
    city: string;
    area: string;
    hubName?: string;
    lat?: number;
    lng?: number;
  }) => Promise<boolean>;
  loadingHub: boolean;
  userLocation?: UserLocation | null;
  onDetectLocation?: () => Promise<UserLocation | null>;
  detectingLocation?: boolean;
  hubConfigured: boolean;
}

const MapUpdater: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], 14, { animate: true });
    setTimeout(() => map.invalidateSize(), 200);
  }, [lat, lng, map]);
  return null;
};

function hubBadge(label: string): L.DivIcon {
  return L.divIcon({
    className: "tactical-marker-icon",
    iconSize: [92, 22],
    iconAnchor: [46, 11],
    html: `<div style="background:#172554;border:1px solid #3B82F6;border-radius:2px;padding:1px 5px;font-family:'JetBrains Mono',monospace;font-size:9px;color:#93C5FD;text-align:center;white-space:nowrap;">${label}</div>`,
  });
}

export const HomePage: React.FC<HomePageProps> = ({
  snapshot,
  specs,
  onChangeSpecs,
  onSaveSpecs,
  onSetHubLocation,
  loadingHub,
  userLocation,
  onDetectLocation,
  detectingLocation,
  hubConfigured,
}) => {
  const specsRef = useRef<HTMLDivElement>(null);
  const [hubName, setHubName] = useState("Central Logistics Hub");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [latStr, setLatStr] = useState("");
  const [lngStr, setLngStr] = useState("");
  const [hubError, setHubError] = useState<string | null>(null);
  const lastGpsFill = useRef<number>(0);

  useEffect(() => {
    if (userLocation?.city && userLocation.timestamp !== lastGpsFill.current) {
      lastGpsFill.current = userLocation.timestamp;
      setCity(userLocation.city);
      setArea(userLocation.area || "Central Area");
      setLatStr(String(userLocation.lat));
      setLngStr(String(userLocation.lng));
    }
  }, [userLocation]);

  const updateField = (key: keyof FleetSpecs, val: string | number) => {
    onChangeSpecs({ ...specs, [key]: val });
  };

  const handleUseGPS = async () => {
    const loc = await onDetectLocation?.();
    if (loc?.city) {
      setCity(loc.city);
      setArea(loc.area || "Central Area");
      setLatStr(String(loc.lat));
      setLngStr(String(loc.lng));
    }
  };

  const handleSetHub = async () => {
    setHubError(null);
    const parsedLat = latStr.trim() ? Number(latStr) : undefined;
    const parsedLng = lngStr.trim() ? Number(lngStr) : undefined;
    const hasLatLng =
      typeof parsedLat === "number" &&
      typeof parsedLng === "number" &&
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng);
    const hasCityArea = city.trim() && area.trim();

    if (!hasLatLng && !hasCityArea) {
      setHubError(
        "Enter City + Area OR Latitude + Longitude. Use 'Use My GPS Location' to auto-fill."
      );
      return;
    }

    const ok = await onSetHubLocation({
      city: city.trim() || snapshot.hub_info.city_name,
      area: area.trim() || snapshot.hub_info.area_name,
      hubName: hubName.trim() || undefined,
      lat: hasLatLng ? parsedLat : undefined,
      lng: hasLatLng ? parsedLng : undefined,
    });

    if (!ok) {
      setHubError("Hub could not be loaded. Check city/area and internet, then try again.");
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[#090B0E] text-[#E6EDF3]">
      <section className="min-h-[62vh] flex flex-col justify-center px-6 md:px-16 max-w-6xl mx-auto border-b border-[#1E2631] py-12">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#0F1318] border border-[#263040] rounded-[2px] w-fit mb-6 font-mono-tech text-[11px] text-[#38BDF8]">
          <span>PS-TRANS-05</span>
          <span className="text-[#475569]">|</span>
          <span>ROBUST DRONE-TRUCK DELIVERY ROUTING UNDER TRAFFIC UNCERTAINTY</span>
        </div>

        <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-[#F8FAFC] leading-[1.08] max-w-4xl">
          AEROSYNC AI
          <span className="block text-2xl md:text-3xl font-medium text-[#94A3B8] mt-3">
            Fuel-Minimal &amp; Traffic-Synchronized Truck-Drone Logistics Platform
          </span>
        </h1>

        <p className="mt-6 text-sm md:text-base text-[#94A3B8] max-w-3xl leading-relaxed">
          Set your Hub first. AeroSync builds real streets and recovery pads around
          that exact Hub, then plans only deliveries near it. Other pages stay
          locked until the Hub is set.
        </p>

        {/* STEP 0: HUB LOCATION FORM - FIRST AND GATING */}
        <div className="mt-8 bg-[#0F1318] border border-[#3B82F6] p-5 rounded-[2px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#38BDF8]" />
              Step 0: Set Hub Location (Required)
            </h2>
            {hubConfigured ? (
              <span className="text-[10px] font-mono-tech px-2 py-1 bg-[#10B981]/15 border border-[#10B981] text-[#6EE7B7] rounded-[2px]">
                HUB SET: {snapshot.hub_info.hub_name} - {snapshot.hub_info.city_name}
              </span>
            ) : (
              <span className="text-[10px] font-mono-tech px-2 py-1 bg-[#F59E0B]/15 border border-[#F59E0B] text-[#FCD34D] rounded-[2px]">
                HUB NOT SET - OTHER PAGES LOCKED
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono-tech text-xs">
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">HUB NAME</label>
              <input
                value={hubName}
                onChange={(e) => setHubName(e.target.value)}
                className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">CITY *</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Visakhapatnam"
                className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">AREA *</label>
              <input
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. MVP Colony"
                className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">LATITUDE / LONGITUDE</label>
              <div className="flex gap-2">
                <input
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                  placeholder="lat"
                  className="w-full bg-[#090B0E] border border-[#263040] px-2 py-2 rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
                />
                <input
                  value={lngStr}
                  onChange={(e) => setLngStr(e.target.value)}
                  placeholder="lng"
                  className="w-full bg-[#090B0E] border border-[#263040] px-2 py-2 rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>
          </div>

          {hubError && (
            <div className="flex gap-2 text-xs font-mono-tech text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/50 px-3 py-2 rounded-[2px]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{hubError}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleUseGPS}
              disabled={detectingLocation}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#161B22] border border-[#3B82F6] text-[#93C5FD] font-bold text-xs rounded-[2px] cursor-pointer disabled:opacity-50"
            >
              {detectingLocation ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Navigation className="w-4 h-4" />
              )}
              Use My GPS Location
            </button>
            <button
              onClick={handleSetHub}
              disabled={loadingHub}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#10B981] text-black font-bold text-xs uppercase rounded-[2px] cursor-pointer disabled:opacity-50"
            >
              {loadingHub ? "Loading Hub Map..." : "Set Hub Location & Continue"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hub map preview - loaded once in background, reused in Live Status */}
        <div className="mt-4 h-[300px] bg-[#0F1318] border border-[#222934] rounded-[2px] overflow-hidden">
          <MapContainer
            center={[snapshot.city_info.center_lat, snapshot.city_info.center_lng]}
            zoom={14}
            className="h-full w-full"
          >
            <MapUpdater
              lat={snapshot.city_info.center_lat}
              lng={snapshot.city_info.center_lng}
            />
            <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
            {snapshot.roads.map((r) => (
              <Polyline
                key={r.id}
                positions={r.polyline}
                pathOptions={{ color: "#3B82F6", weight: 3, opacity: 0.8 }}
              >
                <Tooltip sticky className="tactical-tooltip">{r.name}</Tooltip>
              </Polyline>
            ))}
            {Object.values(snapshot.nodes).map((n) => (
              <Marker
                key={n.id}
                position={[n.lat, n.lng]}
                icon={hubBadge(n.id === "HUB" ? "HUB" : n.id)}
              >
                <Tooltip>{n.name}</Tooltip>
              </Marker>
            ))}
          </MapContainer>
        </div>
        <p className="mt-2 text-[11px] font-mono-tech text-[#64748B]">
          Preview: {snapshot.hub_info.hub_name} ({snapshot.hub_info.city_name}) -{" "}
          {snapshot.roads.length} corridors cached for Live Status
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-8">
          <div className="bg-[#0F1318] border border-[#222934] p-4 rounded-[2px]">
            <Shield className="w-5 h-5 text-[#3B82F6] mb-2.5" />
            <h3 className="text-xs font-bold uppercase">01 // Fuel &amp; Deadline Optimization</h3>
            <p className="text-xs text-[#7A8699] mt-1.5">
              Delivery 1..N ordered to meet time windows with minimum fuel.
            </p>
          </div>
          <div className="bg-[#0F1318] border border-[#222934] p-4 rounded-[2px]">
            <Crosshair className="w-5 h-5 text-[#0EA5E9] mb-2.5" />
            <h3 className="text-xs font-bold uppercase">02 // Hub-Direct &amp; Relay Dispatch</h3>
            <p className="text-xs text-[#7A8699] mt-1.5">
              Drone launches from Hub if in range, else Truck relays to nearest pad.
            </p>
          </div>
          <div className="bg-[#0F1318] border border-[#222934] p-4 rounded-[2px]">
            <Cpu className="w-5 h-5 text-[#10B981] mb-2.5" />
            <h3 className="text-xs font-bold uppercase">03 // Traffic Synchronization</h3>
            <p className="text-xs text-[#7A8699] mt-1.5">
              Eco-speed, pad switching and battery reserve gates under live traffic.
            </p>
          </div>
        </div>

        <div className="mt-8">
          <button
            onClick={() => specsRef.current?.scrollIntoView({ behavior: "smooth" })}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#0EA5E9] text-[#090B0E] font-semibold text-xs uppercase rounded-[2px] cursor-pointer"
          >
            Enter Vehicle &amp; Drone Specifications <ArrowDown className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* STEP 01: SPECS */}
      <section ref={specsRef} className="px-6 md:px-16 py-16 max-w-6xl mx-auto">
        <div className="border-b border-[#222934] pb-4 mb-8">
          <span className="text-[11px] font-mono-tech uppercase tracking-[0.12em] text-[#0EA5E9]">
            STEP 01 OF 03 // FLEET HARDWARE PARAMETERS
          </span>
          <h2 className="text-2xl font-bold text-[#F8FAFC] mt-1">
            Vehicle &amp; Autonomous Drone Specifications
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Truck Specifications */}
          <div className="bg-[#0F1318] border border-[#222934] p-6 rounded-[2px] space-y-4">
            <div className="flex items-center gap-2.5 border-b border-[#1E2631] pb-3">
              <Truck className="w-5 h-5 text-[#3B82F6]" />
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider">Truck Specifications</h3>
                <p className="text-[11px] text-[#7A8699]">Road carrier &amp; mobile UAV relay hub</p>
              </div>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">
                Truck Name / Model
              </label>
              <input
                type="text"
                value={specs.truck_name}
                onChange={(e) => updateField("truck_name", e.target.value)}
                className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Capacity (kg)
                </label>
                <input
                  type="number"
                  min={50}
                  max={5000}
                  value={specs.truck_capacity_kg}
                  onChange={(e) => updateField("truck_capacity_kg", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Avg Speed (km/h)
                </label>
                <input
                  type="number"
                  min={15}
                  max={90}
                  value={specs.truck_speed_kmh}
                  onChange={(e) => updateField("truck_speed_kmh", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#6EE7B7] mb-1">
                  Mileage (km/L)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={40}
                  value={specs.truck_mileage_kmpl}
                  onChange={(e) => updateField("truck_mileage_kmpl", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#10B981]/60 text-[#6EE7B7] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#10B981]"
                />
              </div>
            </div>
          </div>

          {/* Drone Specifications */}
          <div className="bg-[#0F1318] border border-[#222934] p-6 rounded-[2px] space-y-4">
            <div className="flex items-center gap-2.5 border-b border-[#1E2631] pb-3">
              <Crosshair className="w-5 h-5 text-[#0EA5E9]" />
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider">Drone Specifications</h3>
                <p className="text-[11px] text-[#7A8699]">Aerial last-mile range, payload &amp; battery limits</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Drone Model Name
                </label>
                <input
                  type="text"
                  value={specs.drone_name}
                  onChange={(e) => updateField("drone_name", e.target.value)}
                  className="w-full bg-[#090B0E] border border-[#263040] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none focus:border-[#0EA5E9]"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#38BDF8] mb-1">
                  Max Distance Drone Can Cover (km)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={50}
                  value={specs.drone_max_distance_km}
                  onChange={(e) => updateField("drone_max_distance_km", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#0EA5E9] text-[#38BDF8] px-3 py-2 text-xs font-mono-tech rounded-[2px] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Max Payload (kg)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={15}
                  value={specs.max_payload_kg}
                  onChange={(e) => updateField("max_payload_kg", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 text-xs font-mono-tech rounded-[2px]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Cruise (km/h)
                </label>
                <input
                  type="number"
                  min={25}
                  max={90}
                  value={specs.cruise_speed_kmh}
                  onChange={(e) => updateField("cruise_speed_kmh", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 text-xs font-mono-tech rounded-[2px]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[#94A3B8] mb-1">
                  Battery (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={specs.initial_battery_pct}
                  onChange={(e) => updateField("initial_battery_pct", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-2 text-xs font-mono-tech rounded-[2px]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[#FCA5A5] mb-1">
                  Safety Floor (%)
                </label>
                <input
                  type="number"
                  min={10}
                  max={45}
                  value={specs.safety_reserve_pct}
                  onChange={(e) => updateField("safety_reserve_pct", Number(e.target.value))}
                  className="w-full bg-[#090B0E] border border-[#EF4444]/60 text-[#FCA5A5] px-2.5 py-2 text-xs font-mono-tech rounded-[2px]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 bg-[#0F1318] border border-[#222934] p-4 rounded-[2px]">
          <div className="flex items-center gap-2 text-xs font-mono-tech text-[#94A3B8]">
            <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
            <span>
              Truck Mileage: <strong className="text-[#6EE7B7]">{specs.truck_mileage_kmpl} km/L</strong>{" "}
              | Max UAV Range: <strong className="text-[#38BDF8]">{specs.drone_max_distance_km} km</strong>{" "}
              | Max UAV Load: <strong className="text-[#E6EDF3]">{specs.max_payload_kg} kg</strong>
            </span>
          </div>
          <button
            onClick={onSaveSpecs}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#10B981] text-black font-bold text-xs uppercase tracking-wider rounded-[2px] hover:bg-[#34D399] transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" /> Save Specs
          </button>
        </div>
      </section>
    </div>
  );
};