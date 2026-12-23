import { useState, useCallback } from "react";
import type { UserLocation } from "../types";

export function useUserLocation() {
  const [location, setLocation] = useState<UserLocation | null>(() => {
    try {
      const raw = localStorage.getItem("aerosync_user_location");
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detect = useCallback(async (): Promise<UserLocation | null> => {
    if (!navigator.geolocation) { setError("Geolocation not supported in this browser"); return null; }
    setDetecting(true); setError(null);

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude, accuracy } = pos.coords;
          let city = "", area = "", display_name = "";
          try {
            const res = await fetch("/api/setup/reverse-geocode", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ lat: latitude, lng: longitude }),
            });
            if (res.ok) {
              const d = await res.json();
              city = d.city; area = d.area; display_name = d.display_name;
            }
          } catch {}
          const loc: UserLocation = { lat: latitude, lng: longitude, accuracy, city, area, display_name, source: "gps", timestamp: Date.now() };
          setLocation(loc);
          localStorage.setItem("aerosync_user_location", JSON.stringify(loc));
          setDetecting(false); resolve(loc);
        },
        (err) => {
          setError(err.code === 1 ? "Location permission denied. Use manual City entry." : "Could not get GPS fix. Try again.");
          setDetecting(false); resolve(null);
        },
        { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
      );
    });
  }, []);

  return { location, detecting, error, detect, setLocation };
}