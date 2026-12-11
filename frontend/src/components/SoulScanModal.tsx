"use client";

import { ScanFace, ShieldAlert, X } from "lucide-react";

interface SoulScanModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
}

export function SoulScanModal({
  open,
  onClose,
  onConfirm,
  loading,
}: SoulScanModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-borderline bg-panel p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
              <ScanFace className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-white">
                SoulScan Consent Check
              </h2>
              <p className="text-xs text-slate-400">
                Biometric privacy notice
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-5 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm text-amber-100">
          <div className="flex items-center gap-2 font-medium text-amber-300">
            <ShieldAlert className="h-4 w-4" />
            Zero biometric storage guarantee
          </div>
          <p className="text-xs leading-relaxed text-amber-100/90">
            IntentLock runs a consent-gated liveness check before issuing an AI
            agent delegation credential. <strong>No face images or video</strong>{" "}
            are ever saved or logged — only a boolean pass/fail result is stored.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3">
          <button onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button onClick={onConfirm} disabled={loading} className="btn-primary">
            {loading ? "Verifying..." : "I Consent — Run Liveness Check"}
          </button>
        </div>
      </div>
    </div>
  );
}
