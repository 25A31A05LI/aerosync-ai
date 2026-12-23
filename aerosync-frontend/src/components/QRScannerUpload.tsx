import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import QRCode from "qrcode";
import { ScanLine, Upload, Camera, X, CheckCircle2, Download } from "lucide-react";
import type { FleetSpecs } from "../types";

export interface ParsedQRDelivery {
  barcode?: string;
  customer: string;
  address: string;
  lat?: number;
  lng?: number;
  weight_kg: number;
  deadline_mins: number;
}

interface QRScannerUploadProps {
  onScanned: (delivery: ParsedQRDelivery) => void;
  specs: FleetSpecs;
}

function toNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function parseQRText(raw: string): ParsedQRDelivery {
  const text = raw.trim();
  try {
    const d = JSON.parse(text) as Record<string, unknown>;
    return {
      barcode: (d.barcode || d.awb || d.id || undefined) as string | undefined,
      customer: String(d.customer || d.recipient || d.name || "QR Delivery"),
      address: String(d.address || d.location || ""),
      lat: Number(d.lat ?? d.latitude) || undefined,
      lng: Number(d.lng ?? d.lon ?? d.longitude) || undefined,
      weight_kg: toNumber(d.weight_kg ?? d.weight, 1.5),
      deadline_mins: toNumber(d.deadline_mins ?? d.deadline ?? d.due, 30),
    };
  } catch {
    // Plain-text QR = treat whole text as delivery address
    return { customer: "QR Delivery", address: text, weight_kg: 1.5, deadline_mins: 30 };
  }
}

export function QRScannerUpload({ onScanned, specs }: QRScannerUploadProps) {
  const [mode, setMode] = useState<"camera" | "upload">("upload");
  const [isScanning, setIsScanning] = useState(false);
  const [pending, setPending] = useState<ParsedQRDelivery | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [sampleQr, setSampleQr] = useState<string>("");

  const cameraRef = useRef<Html5Qrcode | null>(null);
  const cameraStartedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(async () => {
    const scanner = cameraRef.current;
    if (!scanner || !cameraStartedRef.current) {
      cameraRef.current = null;
      cameraStartedRef.current = false;
      setIsScanning(false);
      return;
    }
    cameraStartedRef.current = false;
    try {
      await scanner.stop();
    } catch {
      // already stopped
    }
    try {
      await scanner.clear();
    } catch {
      // already cleared
    }
    cameraRef.current = null;
    setIsScanning(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleDecoded = useCallback((text: string) => {
    if (!text) return;
    setPending(parseQRText(text));
    setScanError(null);
  }, []);

  const startCamera = async () => {
    if (isScanning) return;
    setScanError(null);
    await stopCamera();
    setMode("camera");
    // Wait for React to render the camera div before starting
    await new Promise((resolve) => setTimeout(resolve, 120));

    if (!document.getElementById("qr-reader-camera")) {
      setScanError("Camera view not ready. Try again.");
      return;
    }

    try {
      const scanner = new Html5Qrcode("qr-reader-camera");
      cameraRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        async (decodedText: string) => {
          await stopCamera();
          handleDecoded(decodedText);
        },
        () => {
          // per-frame failure - ignore
        }
      );
      cameraStartedRef.current = true;
      setIsScanning(true);
    } catch {
      setIsScanning(false);
      setScanError("Camera permission denied. Use Upload Image instead.");
    }
  };

  const handleFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setScanError("Please select a PNG / JPG image file.");
      return;
    }
    setScanError(null);
    const reader = new Html5Qrcode("qr-reader-file");
    try {
      const decodedText = await reader.scanFile(file, false);
      handleDecoded(decodedText);
    } catch {
      setScanError("No QR code found in that image. Try a clearer photo.");
    } finally {
      try {
        await reader.clear();
      } catch {
        // ignore
      }
    }
  };

  const generateSample = async () => {
    const payload = {
      type: "AEROSYNC_DELIVERY",
      barcode: `AWB-TEST-${Math.floor(1000 + Math.random() * 9000)}`,
      customer: "Sample Clinic",
      address: "1st Cross, Indiranagar",
      weight_kg: 1.8,
      deadline_mins: 25,
    };
    setSampleQr(await QRCode.toDataURL(JSON.stringify(payload), { width: 220, margin: 2 }));
  };

  const handleConfirm = () => {
    if (!pending) return;
    onScanned(pending);
    setPending(null);
  };

  return (
    <div className="bg-[#0F1318] border border-[#222934] p-5 rounded-[2px] space-y-3">
      <div className="flex items-center gap-2 border-b border-[#1E2631] pb-2.5">
        <ScanLine className="w-4 h-4 text-[#0EA5E9]" />
        <h3 className="text-xs font-bold uppercase tracking-wider">QR Delivery Scanner</h3>
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => {
            void stopCamera();
            setMode("upload");
          }}
          className={`flex-1 py-1.5 text-[11px] font-mono-tech rounded-[2px] border cursor-pointer ${
            mode === "upload"
              ? "bg-[#0EA5E9] text-black border-[#0EA5E9] font-bold"
              : "bg-[#161B22] border-[#263040] text-[#CBD5E1]"
          }`}
        >
          <Upload className="w-3 h-3 inline mr-1" /> UPLOAD IMAGE
        </button>
        <button
          type="button"
          onClick={() => void startCamera()}
          className={`flex-1 py-1.5 text-[11px] font-mono-tech rounded-[2px] border cursor-pointer ${
            mode === "camera"
              ? "bg-[#0EA5E9] text-black border-[#0EA5E9] font-bold"
              : "bg-[#161B22] border-[#263040] text-[#CBD5E1]"
          }`}
        >
          <Camera className="w-3 h-3 inline mr-1" /> LIVE CAMERA
        </button>
      </div>

      {/* Always in DOM - hidden in upload mode so Html5Qrcode never throws "element not found" */}
      <div
        id="qr-reader-camera"
        className={
          mode === "camera"
            ? "w-full min-h-[220px] bg-black border border-[#263040] rounded-[2px] overflow-hidden"
            : "hidden"
        }
      />

      {mode === "upload" && (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          onDragOver={(e) => e.preventDefault()}
          className="border border-dashed border-[#0EA5E9] bg-[#090B0E] p-6 text-center cursor-pointer rounded-[2px]"
        >
          <Upload className="w-6 h-6 mx-auto text-[#38BDF8]" />
          <p className="text-xs mt-2 text-[#E6EDF3] font-medium">Click or Drop QR Image Here</p>
          <p className="text-[10px] text-[#64748B] font-mono-tech mt-1">
            PNG / JPG - scanned locally, no upload to server
          </p>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />

      <div id="qr-reader-file" className="hidden" />

      {scanError && (
        <div className="text-[11px] font-mono-tech text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/50 px-2 py-1.5 rounded-[2px]">
          {scanError}
        </div>
      )}

      {pending && (
        <div className="bg-[#090B0E] border border-[#10B981] p-3 rounded-[2px] font-mono-tech text-xs space-y-1.5">
          <div className="text-[#6EE7B7] font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> QR DECODED - CONFIRM?
          </div>
          <div>
            {pending.customer} | {pending.weight_kg}kg | Due +{pending.deadline_mins}m
          </div>
          <div className="text-[#94A3B8] truncate">{pending.address || `${pending.lat}, ${pending.lng}`}</div>
          <div className="text-[10px]">
            Suggested: {pending.weight_kg <= specs.max_payload_kg ? "DRONE (within limit)" : "TRUCK (over drone limit)"}
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={handleConfirm}
              className="flex-1 py-1.5 bg-[#10B981] text-black font-bold text-[11px] rounded-[2px] cursor-pointer"
            >
              ADD TO LIST
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="px-3 py-1.5 bg-[#161B22] border border-[#263040] rounded-[2px] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="border-t border-[#1E2631] pt-3">
        <button
          type="button"
          onClick={() => void generateSample()}
          className="text-[11px] font-mono-tech text-[#38BDF8] hover:text-[#7DD3FC] cursor-pointer"
        >
          Generate Test QR (for demo)
        </button>
        {sampleQr && (
          <div className="mt-2">
            <img src={sampleQr} alt="Test QR" className="bg-white p-2 w-[180px]" />
            <a
              href={sampleQr}
              download="aerosync-test-qr.png"
              className="inline-flex items-center gap-1 text-[10px] font-mono-tech text-[#94A3B8] hover:text-[#E6EDF3] mt-1"
            >
              <Download className="w-3 h-3" /> Download test QR
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

export default QRScannerUpload;