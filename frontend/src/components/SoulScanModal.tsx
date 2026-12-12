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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-900">
              <ScanFace className="h-5 w-5" strokeWidth={1.5} />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Verify Live Human (SoulScan)
              </h2>
              <p className="text-xs text-slate-500">
                Explicit consent required before check
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close consent modal"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="mb-5 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
            <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            Biometric Privacy Guarantee
          </div>
          <p className="text-xs leading-relaxed text-amber-800">
            No face images are stored — verification result only. IntentLock
            records a single boolean pass/fail flag to authorize your delegation
            credential.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button onClick={onConfirm} disabled={loading} className="btn-primary">
            {loading ? "Verifying..." : "Verify Live Human (SoulScan)"}
          </button>
        </div>
      </div>
    </div>
  );
}
