import React from "react";
import {
  Crosshair,
  Home,
  Truck,
  PackageSearch,
  Activity,
  Radio,
  MapPin,
  Navigation,
  Loader2,
  Lock,
} from "lucide-react";
import type { ActivePage, CityInfo, UserLocation } from "../types";

interface NavbarProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  online: boolean;
  cityInfo?: CityInfo;
  parcelCount: number;
  isSimRunning: boolean;
  userLocation?: UserLocation | null;
  detectingLocation?: boolean;
  onDetectLocation?: () => void;
  hubConfigured?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activePage,
  onNavigate,
  online,
  cityInfo,
  parcelCount,
  isSimRunning,
  userLocation,
  detectingLocation,
  onDetectLocation,
  hubConfigured,
}) => {
  const navItems: { id: ActivePage; label: string; icon: React.ReactNode }[] = [
    { id: "HOME", label: "Home", icon: <Home className="w-3.5 h-3.5" /> },
    { id: "VEHICLES", label: "Vehicles & Drones", icon: <Truck className="w-3.5 h-3.5" /> },
    { id: "PRODUCTS", label: "Products", icon: <PackageSearch className="w-3.5 h-3.5" /> },
    { id: "LIVE", label: "Live Status", icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  return (
    <nav className="h-[52px] shrink-0 bg-[#0F1318] border-b border-[#222934] px-5 flex items-center justify-between z-50">
      {/* Brand */}
      <div
        onClick={() => onNavigate("HOME")}
        className="flex items-center gap-2.5 cursor-pointer"
      >
        <Crosshair className="w-4 h-4 text-[#0EA5E9]" />
        <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#E6EDF3]">
          AEROSYNC <span className="text-[#0EA5E9]">//</span> AI
        </span>
      </div>

      {/* Navigation Links */}
      <div className="flex items-center gap-1.5">
        {navItems.map((item) => {
          const isActive = activePage === item.id;
          const isLocked = !hubConfigured && item.id !== "HOME";
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-[2px] border transition-colors cursor-pointer ${
                isActive
                  ? "bg-[#0EA5E9]/15 border-[#0EA5E9] text-[#38BDF8]"
                  : "bg-transparent border-transparent text-[#94A3B8] hover:text-[#E6EDF3] hover:bg-[#161B22]"
              } ${isLocked ? "opacity-60" : ""}`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.id === "PRODUCTS" && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] font-mono-tech bg-[#161B22] border border-[#263040] rounded-[2px] text-[#CBD5E1]">
                  {parcelCount}
                </span>
              )}
              {item.id === "LIVE" && isSimRunning && (
                <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
              )}
              {isLocked && <Lock className="w-3 h-3 text-[#F59E0B]" />}
            </button>
          );
        })}
      </div>

      {/* User Location + Hub Gate + City Context + Backend Status */}
      <div className="hidden md:flex items-center gap-3 font-mono-tech text-[10px]">
        {detectingLocation ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#090B0E] border border-[#3B82F6]/50 rounded-[2px] text-[#93C5FD]">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>LOCATING GPS...</span>
          </div>
        ) : userLocation ? (
          <button
            onClick={onDetectLocation}
            title="Click to re-detect my location"
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#090B0E] border border-[#0EA5E9]/50 rounded-[2px] text-[#7DD3FC] hover:border-[#0EA5E9] cursor-pointer"
          >
            <MapPin className="w-3 h-3" />
            <span>
              YOU: {userLocation.area || "Current Area"},{" "}
              {userLocation.city || "Current City"}
            </span>
          </button>
        ) : (
          <button
            onClick={onDetectLocation}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#090B0E] border border-[#263040] rounded-[2px] text-[#94A3B8] hover:text-[#E6EDF3] hover:border-[#3B82F6] cursor-pointer"
          >
            <Navigation className="w-3 h-3 text-[#3B82F6]" />
            <span>Detect My Location</span>
          </button>
        )}

        {!hubConfigured && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#F59E0B]/10 border border-[#F59E0B]/60 rounded-[2px] text-[#FCD34D]">
            <Lock className="w-3 h-3" />
            <span>SET HUB FIRST</span>
          </div>
        )}

        {cityInfo && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#090B0E] border border-[#222934] rounded-[2px] text-[#CBD5E1]">
            <MapPin className="w-3 h-3 text-[#0EA5E9]" />
            <span>
              {cityInfo.city_name.toUpperCase()} :: {cityInfo.area_name.toUpperCase()}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Radio className={`w-3.5 h-3.5 ${online ? "text-[#10B981]" : "text-[#EF4444]"}`} />
          <span className={online ? "text-[#10B981]" : "text-[#EF4444]"}>
            {online ? "ONLINE" : "OFFLINE"}
          </span>
        </div>
      </div>
    </nav>
  );
};