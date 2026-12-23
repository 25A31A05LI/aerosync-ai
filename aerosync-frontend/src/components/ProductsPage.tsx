import React, { useState } from "react";
import {
  Plus,
  Trash2,
  Truck,
  Crosshair,
  Play,
  Sparkles,
  Lock,
  AlertTriangle,
} from "lucide-react";
import type { DeliveryOrder, FleetSpecs, CityInfo, HubInfo } from "../types";
import { QRScannerUpload, type ParsedQRDelivery } from "./QRScannerUpload";

interface ProductsPageProps {
  parcels: DeliveryOrder[];
  setParcels: React.Dispatch<React.SetStateAction<DeliveryOrder[]>>;
  specs: FleetSpecs;
  cityInfo: CityInfo;
  hubInfo: HubInfo;
  hubLat: number;
  hubLng: number;
  serviceRadiusKm: number;
  onStartTrip: () => Promise<void>;
  startingTrip: boolean;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const ProductsPage: React.FC<ProductsPageProps> = ({
  parcels,
  setParcels,
  specs,
  cityInfo,
  hubInfo,
  hubLat,
  hubLng,
  serviceRadiusKm,
  onStartTrip,
  startingTrip,
}) => {
  const [customer, setCustomer] = useState("");
  const [address, setAddress] = useState("");
  const [weightKg, setWeightKg] = useState<number>(1.6);
  const [deadlineMins, setDeadlineMins] = useState<number>(25);
  const [adding, setAdding] = useState(false);
  const [scanFlash, setScanFlash] = useState<string | null>(null);
  const [farAlert, setFarAlert] = useState<{ customer: string; distanceKm: number } | null>(null);

  const distFromHub = (lat: number, lng: number) => haversineKm(hubLat, hubLng, lat, lng);

  const showFar = (cust: string, distanceKm: number) => {
    setFarAlert({ customer: cust, distanceKm });
  };

  const addOrder = (order: DeliveryOrder) => {
    setParcels((prev) => [...prev, order]);
    setScanFlash(`ADDED ${order.barcode} -> ${order.customer} (${order.weight_kg} kg)`);
    setTimeout(() => setScanFlash(null), 3500);
  };

  // QR code handler - uses lat/lng from QR directly, otherwise geocodes address
  const handleQRDelivery = async (parsed: ParsedQRDelivery) => {
    if (parsed.barcode && parcels.some((p) => p.barcode === parsed.barcode)) {
      setScanFlash(`DUPLICATE ${parsed.barcode} - already in list`);
      setTimeout(() => setScanFlash(null), 3000);
      return;
    }

    setAdding(true);
    try {
      let lat: number | undefined = parsed.lat;
      let lng: number | undefined = parsed.lng;

      if (typeof lat !== "number" || typeof lng !== "number") {
        const res = await fetch("/api/setup/geocode-parcel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: parsed.address }),
        });
        if (!res.ok) return;
        const geo = await res.json();
        lat = geo.lat;
        lng = geo.lng;
      }

      if (typeof lat !== "number" || typeof lng !== "number") return;

      const distanceKm = distFromHub(lat, lng);

      // FAR FROM HUB -> pop-up, do NOT add
      if (distanceKm > serviceRadiusKm) {
        showFar(parsed.customer, distanceKm);
        return;
      }

      addOrder({
        id: `ORD_${Date.now().toString().slice(-4)}`,
        barcode: parsed.barcode || `QR-${Date.now().toString().slice(-5)}`,
        customer: parsed.customer,
        address: parsed.address || cityInfo.area_name,
        lat,
        lng,
        stop_id: null,
        weight_kg: parsed.weight_kg,
        deadline_mins: parsed.deadline_mins,
        assigned_to: parsed.weight_kg <= specs.max_payload_kg ? "DRONE" : "TRUCK",
        status: "PENDING",
      });
    } catch {
      setScanFlash("Failed to geocode QR address. Try manual entry.");
      setTimeout(() => setScanFlash(null), 3500);
    } finally {
      setAdding(false);
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer.trim() || !address.trim()) return;

    setAdding(true);
    try {
      const res = await fetch("/api/setup/geocode-parcel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }),
      });
      const geo = await res.json();
      const distanceKm = distFromHub(geo.lat, geo.lng);

      // FAR FROM HUB -> pop-up, do NOT add
      if (distanceKm > serviceRadiusKm) {
        showFar(customer, distanceKm);
        return;
      }

      addOrder({
        id: `ORD_${Date.now().toString().slice(-4)}`,
        barcode: `AWB-${Math.floor(100000 + Math.random() * 900000)}`,
        customer,
        address: `${address}, ${cityInfo.area_name}`,
        lat: geo.lat,
        lng: geo.lng,
        stop_id: null,
        weight_kg: weightKg,
        deadline_mins: deadlineMins,
        assigned_to: weightKg <= specs.max_payload_kg ? "DRONE" : "TRUCK",
        status: "PENDING",
      });

      setCustomer("");
      setAddress("");
    } catch {
      setScanFlash("Failed to geocode address. Check internet / try again.");
      setTimeout(() => setScanFlash(null), 3500);
    } finally {
      setAdding(false);
    }
  };

  const toggleAssignment = (id: string, mode: "TRUCK" | "DRONE") => {
    setParcels((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        if (mode === "DRONE" && p.weight_kg > specs.max_payload_kg) return p;
        return { ...p, assigned_to: mode };
      })
    );
  };

  const autoAssignBySpecs = () => {
    setParcels((prev) =>
      prev.map((p) => ({
        ...p,
        assigned_to: p.weight_kg <= specs.max_payload_kg ? "DRONE" : "TRUCK",
      }))
    );
  };

  const removeParcel = (id: string) => {
    setParcels((prev) => prev.filter((p) => p.id !== id));
  };

  const totalTruckKg = parcels
    .filter((p) => p.assigned_to === "TRUCK")
    .reduce((acc, p) => acc + p.weight_kg, 0);
  const droneCount = parcels.filter((p) => p.assigned_to === "DRONE").length;
  const truckCount = parcels.filter((p) => p.assigned_to === "TRUCK").length;
  const anyFar = parcels.some((p) => distFromHub(p.lat, p.lng) > serviceRadiusKm);

  return (
    <div className="h-full w-full overflow-y-auto bg-[#090B0E] p-6 relative">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#222934] pb-4">
          <div>
            <span className="text-[11px] font-mono-tech uppercase tracking-[0.12em] text-[#0EA5E9]">
              STEP 03 OF 03 // QR SCANNER, GEOCODING &amp; FLEET ASSIGNMENT
            </span>
            <h2 className="text-xl font-bold text-[#F8FAFC] mt-0.5">
              Scan Deliveries Near {hubInfo.hub_name} ({hubInfo.city_name})
            </h2>
            <p className="text-[11px] font-mono-tech text-[#64748B] mt-1">
              Hub: {hubInfo.area_name}, {hubInfo.city_name} ({hubInfo.lat.toFixed(4)}, {hubInfo.lng.toFixed(4)}) | Service Radius: {serviceRadiusKm} km
            </p>
          </div>

          <button
            onClick={onStartTrip}
            disabled={startingTrip || parcels.length === 0 || anyFar}
            className="flex items-center gap-2.5 px-6 py-2.5 bg-[#10B981] text-[#090B0E] font-bold text-xs uppercase tracking-wider rounded-[2px] hover:bg-[#34D399] shadow-lg cursor-pointer disabled:opacity-40"
          >
            <Play className="w-4 h-4 fill-current" />
            {startingTrip ? "Initializing Coupled Routes..." : "START TRIP & LAUNCH SIMULATION"}
          </button>
        </div>

        {scanFlash && (
          <div className="bg-[#10B981]/15 border border-[#10B981] text-[#6EE7B7] px-4 py-2 rounded-[2px] font-mono-tech text-xs">
            [SCAN OK] :: {scanFlash}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: QR Upload + Manual Entry */}
          <div className="lg:col-span-4 space-y-4">
            <QRScannerUpload onScanned={handleQRDelivery} specs={specs} />

            <form
              onSubmit={handleManualAdd}
              className="bg-[#0F1318] border border-[#222934] p-5 rounded-[2px] space-y-3"
            >
              <div className="flex items-center gap-2 border-b border-[#1E2631] pb-2.5">
                <Plus className="w-4 h-4 text-[#10B981]" />
                <h3 className="text-xs font-bold uppercase tracking-wider">
                  Manual Parcel &amp; Address Entry
                </h3>
              </div>

              <div>
                <label className="block text-[10px] uppercase text-[#94A3B8] mb-1">
                  Product / Recipient Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Critical Insulin Pack - Care Clinic"
                  value={customer}
                  onChange={(e) => setCustomer(e.target.value)}
                  className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-1.5 text-xs font-mono-tech rounded-[2px]"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase text-[#94A3B8] mb-1">
                  Delivery Street / Landmark in {cityInfo.city_name}
                </label>
                <input
                  type="text"
                  required
                  placeholder={`e.g., 4th Main Road, ${cityInfo.area_name}`}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-1.5 text-xs font-mono-tech rounded-[2px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase text-[#94A3B8] mb-1">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="200"
                    value={weightKg}
                    onChange={(e) => setWeightKg(Number(e.target.value))}
                    className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-1.5 text-xs font-mono-tech rounded-[2px]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase text-[#94A3B8] mb-1">
                    Deadline (mins)
                  </label>
                  <input
                    type="number"
                    min="8"
                    max="120"
                    value={deadlineMins}
                    onChange={(e) => setDeadlineMins(Number(e.target.value))}
                    className="w-full bg-[#090B0E] border border-[#263040] px-2.5 py-1.5 text-xs font-mono-tech rounded-[2px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adding}
                className="w-full py-2 bg-[#161B22] border border-[#10B981] text-[#6EE7B7] font-semibold text-xs uppercase rounded-[2px] hover:bg-[#10B981]/15 cursor-pointer"
              >
                {adding ? "Geocoding Address..." : "+ Geocode & Add (Hub Check)"}
              </button>
            </form>
          </div>

          {/* Right: Scanned Products List */}
          <div className="lg:col-span-8 bg-[#0F1318] border border-[#222934] rounded-[2px] flex flex-col">
            <div className="p-4 border-b border-[#222934] bg-[#12171E] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 font-mono-tech text-xs">
                <span className="flex items-center gap-1.5 text-[#93C5FD]">
                  <Truck className="w-4 h-4 text-[#3B82F6]" />
                  TRUCK: <strong>{truckCount}</strong> ({totalTruckKg.toFixed(1)} / {specs.truck_capacity_kg} kg)
                </span>
                <span className="text-[#475569]">|</span>
                <span className="flex items-center gap-1.5 text-[#7DD3FC]">
                  <Crosshair className="w-4 h-4 text-[#0EA5E9]" />
                  DRONE: <strong>{droneCount}</strong> (Max {specs.max_payload_kg} kg/parcel)
                </span>
              </div>

              <button
                type="button"
                onClick={autoAssignBySpecs}
                className="flex items-center gap-1.5 px-3 py-1 bg-[#0EA5E9]/15 border border-[#0EA5E9] text-[#38BDF8] text-[11px] font-mono-tech rounded-[2px] hover:bg-[#0EA5E9]/25 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> AUTO-ASSIGN BY SPECS
              </button>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse font-mono-tech text-xs">
                <thead>
                  <tr className="bg-[#090B0E] text-[#7A8699] text-[10px] uppercase border-b border-[#222934]">
                    <th className="py-2.5 px-3">BARCODE</th>
                    <th className="py-2.5 px-3">PRODUCT &amp; GEOCODED ADDRESS</th>
                    <th className="py-2.5 px-3">DIST FROM HUB</th>
                    <th className="py-2.5 px-3">WEIGHT</th>
                    <th className="py-2.5 px-3">DUE</th>
                    <th className="py-2.5 px-3">ASSIGN CARRIER (SPEC-GATED)</th>
                    <th className="py-2.5 px-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2029]">
                  {parcels.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[#64748B] text-xs">
                        No parcels yet. Upload a QR image near {hubInfo.hub_name} or add manually.
                      </td>
                    </tr>
                  ) : (
                    parcels.map((p) => {
                      const droneEligible = p.weight_kg <= specs.max_payload_kg;
                      const distanceKm = distFromHub(p.lat, p.lng);
                      return (
                        <tr key={p.id} className="hover:bg-[#141922]">
                          <td className="py-2.5 px-3 text-[#94A3B8]">{p.barcode || p.id}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-sans font-semibold text-[#E6EDF3] text-xs">
                              {p.customer}
                            </div>
                            <div className="text-[10px] text-[#64748B]">
                              {p.address || cityInfo.area_name} ({p.lat.toFixed(3)}, {p.lng.toFixed(3)})
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={
                                distanceKm > serviceRadiusKm
                                  ? "text-[#EF4444] font-bold"
                                  : distanceKm > specs.drone_max_distance_km
                                  ? "text-[#F59E0B]"
                                  : "text-[#10B981]"
                              }
                            >
                              {distanceKm.toFixed(1)} km
                            </span>
                            <div className="text-[9px] text-[#64748B]">
                              {distanceKm <= specs.drone_max_distance_km ? "DRONE RANGE" : "TRUCK RELAY"}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={droneEligible ? "text-[#10B981]" : "text-[#F59E0B] font-semibold"}>
                              {p.weight_kg} kg
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[#CBD5E1]">+{p.deadline_mins}m</td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleAssignment(p.id, "TRUCK")}
                                className={`px-2.5 py-1 rounded-[2px] border text-[10px] font-bold cursor-pointer ${
                                  p.assigned_to === "TRUCK"
                                    ? "bg-[#1D4ED8] border-[#60A5FA] text-white"
                                    : "bg-[#090B0E] border-[#263040] text-[#7A8699]"
                                }`}
                              >
                                TRUCK
                              </button>
                              {droneEligible ? (
                                <button
                                  type="button"
                                  onClick={() => toggleAssignment(p.id, "DRONE")}
                                  className={`px-2.5 py-1 rounded-[2px] border text-[10px] font-bold cursor-pointer ${
                                    p.assigned_to === "DRONE"
                                      ? "bg-[#0284C7] border-[#38BDF8] text-white"
                                      : "bg-[#090B0E] border-[#263040] text-[#7A8699]"
                                  }`}
                                >
                                  DRONE
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 text-[9px] bg-[#161B22] border border-[#263040] text-[#64748B] rounded-[2px]">
                                  <Lock className="w-2.5 h-2.5" /> &gt;{specs.max_payload_kg}kg UAV MAX
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => removeParcel(p.id)}
                              className="text-[#64748B] hover:text-[#EF4444] p-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* FAR-FROM-HUB POP-UP */}
      {farAlert && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/75 p-4">
          <div className="bg-[#0F1318] border border-[#EF4444] p-6 rounded-[2px] max-w-md w-full text-center space-y-3">
            <AlertTriangle className="w-10 h-10 mx-auto text-[#EF4444]" />
            <h3 className="text-base font-bold text-[#FCA5A5] uppercase tracking-wider">
              HUB is at Distant Place
            </h3>
            <p className="text-xs font-mono-tech text-[#E6EDF3] leading-relaxed">
              <strong>{farAlert.customer}</strong> is{" "}
              <strong className="text-[#FCA5A5]">{farAlert.distanceKm.toFixed(1)} km</strong> from{" "}
              {hubInfo.hub_name} ({hubInfo.area_name}, {hubInfo.city_name}).
              <br />
              Outside {serviceRadiusKm} km service area. This delivery was <strong>NOT added</strong>.
            </p>
            <p className="text-[11px] text-[#94A3B8]">
              Try another delivery near the Hub, or go to Home and change the Hub location.
            </p>
            <button
              onClick={() => setFarAlert(null)}
              className="w-full py-2.5 bg-[#EF4444] text-white font-bold text-xs uppercase rounded-[2px] cursor-pointer"
            >
              Got It - Try Another Delivery
            </button>
          </div>
        </div>
      )}
    </div>
  );
};