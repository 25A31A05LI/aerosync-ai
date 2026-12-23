import { useEffect, useState, useRef, useCallback } from "react";
import { Play, Pause, RotateCcw, Shield, RefreshCw } from "lucide-react";
import { Navbar } from "./components/Navbar";
import { HomePage } from "./components/HomePage";
import { VehiclesAndCityPage } from "./components/VehiclesAndCityPage";
import { ProductsPage } from "./components/ProductsPage";
import { TacticalMap } from "./components/TacticalMap";
import { TelemetryPanel } from "./components/TelemetryPanel";
import type {
  SimulationSnapshot,
  TrafficLevel,
  PlanMode,
  ActivePage,
  FleetSpecs,
  DeliveryOrder,
  UserLocation,
} from "./types";

// Production: https://aerosync-ai-x1e8.onrender.com (from .env.production)
// Local dev: "" (empty -> uses Vite proxy to 127.0.0.1:8000)
const API_BASE: string = (
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_API_BASE_URL) || ""
).replace(/\/+$/, "");

export function App() {
  const [activePage, setActivePage] = useState<ActivePage>("HOME");
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [online, setOnline] = useState<boolean>(false);

  const [specs, setSpecs] = useState<FleetSpecs>({
    truck_name: "TATA Prima EV/Hybrid Hub",
    truck_capacity_kg: 450,
    truck_speed_kmh: 36,
    truck_mileage_kmpl: 8.5,
    drone_name: "AeroSync Hexa-X4 UAV",
    max_payload_kg: 3.0,
    drone_max_distance_km: 12.0,
    initial_battery_pct: 85,
    battery_capacity_wh: 260,
    safety_reserve_pct: 20,
    cruise_speed_kmh: 50,
  });

  const [parcels, setParcels] = useState<DeliveryOrder[]>([]);
  const [busyState, setBusyState] = useState<boolean>(false);
  const [gateToast, setGateToast] = useState<boolean>(false);
  const [startError, setStartError] = useState<string | null>(null);

  const tickInFlight = useRef<boolean>(false);
  const initializedOnce = useRef<boolean>(false);

  // User GPS location (inlined in App.tsx)
  const [userLocation, setUserLocation] = useState<UserLocation | null>(() => {
    try {
      const raw = localStorage.getItem("aerosync_user_location");
      return raw ? (JSON.parse(raw) as UserLocation) : null;
    } catch {
      return null;
    }
  });
  const [detectingLocation, setDetectingLocation] = useState<boolean>(false);

  // FIX: local unlock, so UI never stays locked if backend flag is late
  const [hubSetByUser, setHubSetByUser] = useState<boolean>(() => {
    try {
      return localStorage.getItem("aerosync_hub_set") === "1";
    } catch {
      return false;
    }
  });

  const detectUserLocation = useCallback(
    async (): Promise<UserLocation | null> => {
      if (typeof navigator === "undefined" || !navigator.geolocation) return null;
      setDetectingLocation(true);
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 9000,
            maximumAge: 60000,
          });
        });
        let city = "";
        let area = "";
        let display_name = "";
        try {
          const res = await fetch(`${API_BASE}/api/setup/reverse-geocode`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            }),
          });
          if (res.ok) {
            const d = await res.json();
            city = d.city ?? "";
            area = d.area ?? "";
            display_name = d.display_name ?? "";
          }
        } catch {
          // GPS still works without reverse-geocode
        }
        const loc: UserLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          city,
          area,
          display_name,
          source: "gps",
          timestamp: Date.now(),
        };
        setUserLocation(loc);
        try {
          localStorage.setItem("aerosync_user_location", JSON.stringify(loc));
        } catch {
          // ignore
        }
        return loc;
      } catch {
        return null;
      } finally {
        setDetectingLocation(false);
      }
    },
    []
  );

  useEffect(() => {
    try {
      if (!localStorage.getItem("aerosync_location_asked")) {
        localStorage.setItem("aerosync_location_asked", "1");
        void detectUserLocation();
      }
    } catch {
      // ignore
    }
  }, [detectUserLocation]);

  const hubConfigured = Boolean(snapshot?.hub_configured) || hubSetByUser;

  const handleNavigate = (page: ActivePage) => {
    if (page !== "HOME" && !hubConfigured) {
      setGateToast(true);
      setTimeout(() => setGateToast(false), 3000);
      return;
    }
    setActivePage(page);
  };

  const fetchNetwork = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/network`);
      if (!res.ok) throw new Error("Backend unreachable");
      const data: SimulationSnapshot = await res.json();
      setSnapshot(data);
      setOnline(true);
      if (data.hub_configured) {
        setHubSetByUser(true);
      }
      if (!initializedOnce.current) {
        setSpecs(data.fleet_specs);
        setParcels(data.orders);
        initializedOnce.current = true;
      }
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    fetchNetwork();
  }, [fetchNetwork]);

  useEffect(() => {
    if (!snapshot?.running) return;
    const timer = setInterval(async () => {
      if (tickInFlight.current) return;
      tickInFlight.current = true;
      try {
        const res = await fetch(`${API_BASE}/api/sim/tick`);
        if (res.ok) {
          setSnapshot(await res.json());
          setOnline(true);
        }
      } catch {
        setOnline(false);
      } finally {
        tickInFlight.current = false;
      }
    }, 450);
    return () => clearInterval(timer);
  }, [snapshot?.running]);

  const handleSetHubLocation = async (p: {
    city: string;
    area: string;
    hubName?: string;
    lat?: number;
    lng?: number;
  }): Promise<boolean> => {
    setBusyState(true);
    try {
      const res = await fetch(`${API_BASE}/api/setup/hub-location`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city_name: p.city,
          area_name: p.area,
          hub_name: p.hubName,
          lat: p.lat,
          lng: p.lng,
        }),
      });
      if (res.ok) {
        setSnapshot(await res.json());
        setParcels([]);
        setHubSetByUser(true);
        try {
          localStorage.setItem("aerosync_hub_set", "1");
        } catch {
          // ignore
        }
        setActivePage("VEHICLES");
        return true;
      }
      return false;
    } catch {
      setOnline(false);
      return false;
    } finally {
      setBusyState(false);
    }
  };

  const handleSaveSpecs = async () => {
    setBusyState(true);
    try {
      const res = await fetch(`${API_BASE}/api/setup/specs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(specs),
      });
      if (res.ok) {
        setSnapshot(await res.json());
        setParcels((prev) =>
          prev.map((p) =>
            p.weight_kg > specs.max_payload_kg ? { ...p, assigned_to: "TRUCK" } : p
          )
        );
      }
    } catch {
      setOnline(false);
    } finally {
      setBusyState(false);
    }
  };

  const handleLoadCity = async (cityName: string, areaName: string) => {
    setBusyState(true);
    try {
      const res = await fetch(`${API_BASE}/api/setup/city`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city_name: cityName, area_name: areaName }),
      });
      if (res.ok) {
        setSnapshot(await res.json());
        setParcels([]);
        setHubSetByUser(true);
        try {
          localStorage.setItem("aerosync_hub_set", "1");
        } catch {
          // ignore
        }
      }
    } catch {
      setOnline(false);
    } finally {
      setBusyState(false);
    }
  };

  const handleStartTrip = async () => {
    setBusyState(true);
    try {
      const res = await fetch(`${API_BASE}/api/mission/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fleet_specs: specs,
          orders: parcels,
          auto_start: true,
        }),
      });
      if (res.ok) {
        setSnapshot(await res.json());
        setActivePage("LIVE");
      } else {
        let detail = "Start Trip failed. Check Hub and delivery distances.";
        try {
          const j = await res.json();
          detail = j.detail || detail;
        } catch {
          // keep default message
        }
        setStartError(detail);
      }
    } catch {
      setOnline(false);
      setStartError("Cannot reach backend. Please check the backend service is running.");
    } finally {
      setBusyState(false);
    }
  };

  const handleControl = async (action: "PLAY" | "PAUSE" | "RESET", speed?: number) => {
    try {
      const res = await fetch(`${API_BASE}/api/sim/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, speed_multiplier: speed }),
      });
      if (res.ok) setSnapshot(await res.json());
    } catch {
      setOnline(false);
    }
  };

  const handlePlanMode = async (mode: PlanMode) => {
    try {
      const res = await fetch(`${API_BASE}/api/plan/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      if (res.ok) setSnapshot(await res.json());
    } catch {
      setOnline(false);
    }
  };

  const handleInjectTraffic = async (roadId: string, level: TrafficLevel) => {
    try {
      const res = await fetch(`${API_BASE}/api/traffic/inject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ road_id: roadId, traffic_level: level }),
      });
      if (res.ok) setSnapshot(await res.json());
    } catch {
      setOnline(false);
    }
  };

  const handleClearAllTraffic = async () => {
    if (!snapshot) return;
    for (const r of snapshot.roads) {
      if (r.traffic_level !== "CLEAR") {
        await handleInjectTraffic(r.id, "CLEAR");
      }
    }
  };

  if (!snapshot) {
    return (
      <div className="h-screen w-screen bg-[#090B0E] flex items-center justify-center font-mono-tech p-6">
        <div className="border border-[#222934] bg-[#0F1318] p-6 rounded-[2px] text-center space-y-3">
          <div className="text-xs font-bold text-[#EF4444]">
            CONNECTING TO AEROSYNC ENGINE...
          </div>
          <p className="text-xs text-[#94A3B8]">
            Verify FastAPI is running on port 8000
          </p>
          <button
            onClick={fetchNetwork}
            className="inline-flex items-center gap-2 px-4 py-1.5 bg-[#0EA5E9]/20 border border-[#0EA5E9] text-[#38BDF8] text-xs rounded-[2px] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> RETRY
          </button>
        </div>
      </div>
    );
  }

  const deliveredCount = snapshot.orders.filter(
    (o) => o.status === "DELIVERED"
  ).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090B0E] text-[#E6EDF3] overflow-hidden">
      <Navbar
        activePage={activePage}
        onNavigate={handleNavigate}
        online={online}
        cityInfo={snapshot.city_info}
        parcelCount={parcels.length}
        isSimRunning={snapshot.running}
        userLocation={userLocation}
        detectingLocation={detectingLocation}
        onDetectLocation={() => void detectUserLocation()}
        hubConfigured={hubConfigured}
      />

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {activePage === "HOME" && (
          <HomePage
            snapshot={snapshot}
            specs={specs}
            onChangeSpecs={setSpecs}
            onSaveSpecs={handleSaveSpecs}
            onSetHubLocation={handleSetHubLocation}
            loadingHub={busyState}
            userLocation={userLocation}
            onDetectLocation={detectUserLocation}
            detectingLocation={detectingLocation}
            hubConfigured={hubConfigured}
          />
        )}

        {activePage === "VEHICLES" && (
          <VehiclesAndCityPage
            snapshot={snapshot}
            specs={specs}
            onChangeSpecs={setSpecs}
            onLoadCity={handleLoadCity}
            onSaveSpecs={handleSaveSpecs}
            onProceedToProducts={() => handleNavigate("PRODUCTS")}
            loadingCity={busyState}
            userLocation={userLocation}
            onDetectLocation={detectUserLocation}
            detectingLocation={detectingLocation}
          />
        )}

        {activePage === "PRODUCTS" && (
          <ProductsPage
            parcels={parcels}
            setParcels={setParcels}
            specs={specs}
            cityInfo={snapshot.city_info}
            hubInfo={snapshot.hub_info}
            hubLat={snapshot.hub_info.lat}
            hubLng={snapshot.hub_info.lng}
            serviceRadiusKm={snapshot.service_radius_km ?? 10}
            onStartTrip={handleStartTrip}
            startingTrip={busyState}
          />
        )}

        {activePage === "LIVE" && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="h-10 shrink-0 bg-[#12171E] border-b border-[#222934] px-4 flex items-center justify-between font-mono-tech text-xs">
              <div className="flex items-center gap-3 text-[11px]">
                <span className="text-[#93C5FD] font-semibold">
                  {snapshot.hub_info.hub_name}
                </span>
                <span className="text-[#475569]">|</span>
                <span className="text-[#7DD3FC]">
                  {snapshot.fleet_specs.truck_name} + {snapshot.fleet_specs.drone_name}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="bg-[#090B0E] border border-[#263040] px-2.5 py-0.5 rounded-[2px] text-[#38BDF8] font-bold">
                  {snapshot.clock}
                </span>

                <button
                  onClick={() => handleControl(snapshot.running ? "PAUSE" : "PLAY")}
                  className={`flex items-center gap-1 px-2.5 py-0.5 rounded-[2px] border text-[11px] font-semibold cursor-pointer ${
                    snapshot.running
                      ? "border-[#F59E0B] bg-[#F59E0B]/20 text-[#FCD34D]"
                      : "border-[#10B981] bg-[#10B981]/20 text-[#6EE7B7]"
                  }`}
                >
                  {snapshot.running ? (
                    <Pause className="w-3 h-3" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  {snapshot.running ? "PAUSE" : "PLAY"}
                </button>

                <button
                  onClick={() => handleControl("RESET")}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-[#263040] bg-[#161B22] text-[11px] text-[#CBD5E1] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> RESET
                </button>

                <div className="flex border border-[#263040] rounded-[2px] overflow-hidden text-[10px]">
                  {[2, 4, 8].map((spd) => (
                    <button
                      key={spd}
                      onClick={() =>
                        handleControl(snapshot.running ? "PLAY" : "PAUSE", spd)
                      }
                      className={`px-1.5 py-0.5 cursor-pointer ${
                        snapshot.speed_multiplier === spd
                          ? "bg-[#0EA5E9] text-[#090B0E] font-bold"
                          : "bg-[#090B0E] text-[#94A3B8]"
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>

                <div className="flex border border-[#263040] rounded-[2px] overflow-hidden text-[10px]">
                  {(["ROBUST", "NAIVE"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => handlePlanMode(m)}
                      className={`px-2 py-0.5 flex items-center gap-1 cursor-pointer ${
                        snapshot.plan_mode === m
                          ? "bg-[#1D4ED8] text-white font-semibold"
                          : "bg-[#090B0E] text-[#7A8699]"
                      }`}
                    >
                      {m === "ROBUST" && <Shield className="w-2.5 h-2.5" />}
                      {m}
                    </button>
                  ))}
                </div>

                <button
                  onClick={handleClearAllTraffic}
                  className="px-2 py-0.5 border border-[#263040] bg-[#161B22] text-[10px] text-[#94A3B8] hover:text-white rounded-[2px] cursor-pointer"
                >
                  CLEAR ROADS
                </button>

                <span className="bg-[#090B0E] border border-[#263040] px-2 py-0.5 rounded-[2px] text-[10px]">
                  DELIVERED:{" "}
                  <strong className="text-[#10B981]">{deliveredCount}</strong>/
                  {snapshot.orders.length}
                </span>
              </div>
            </div>

            <main className="flex-1 flex min-h-0 overflow-hidden">
              <div className="flex-1 relative min-h-0">
                <TacticalMap
                  snapshot={snapshot}
                  onInjectTraffic={handleInjectTraffic}
                  userLocation={userLocation}
                />
              </div>
              <div className="w-[495px] shrink-0 h-full min-h-0">
                <TelemetryPanel snapshot={snapshot} />
              </div>
            </main>
          </div>
        )}
      </div>

      {gateToast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[999] bg-[#F59E0B] text-black font-mono-tech text-xs font-bold px-4 py-2.5 rounded-[2px] shadow-xl">
          SET HUB LOCATION FIRST ON HOME PAGE - THEN OTHER PAGES UNLOCK
        </div>
      )}

      {startError && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-[#0F1318] border border-[#EF4444] p-5 rounded-[2px] max-w-md w-full">
            <h3 className="text-sm font-bold text-[#FCA5A5] mb-2">CANNOT START TRIP</h3>
            <p className="text-xs font-mono-tech text-[#E6EDF3] leading-relaxed">
              {startError}
            </p>
            <button
              onClick={() => setStartError(null)}
              className="mt-4 w-full py-2 bg-[#EF4444] text-white font-bold text-xs rounded-[2px] cursor-pointer"
            >
              OK - TRY ANOTHER DELIVERY
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;