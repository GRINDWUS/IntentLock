"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileCode2, ShieldAlert } from "lucide-react";
import { useAccount, useSignTypedData } from "wagmi";
import { api, CompiledMandate } from "@/lib/api";
import { shortHash } from "@/lib/wagmi";

export default function MandatePage() {
  const { address, isConnected } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();

  const [text, setText] = useState("Buy WETH with up to 50 mUSDC per day");
  const [expiryDays, setExpiryDays] = useState(7);
  const [compiled, setCompiled] = useState<CompiledMandate | null>(null);
  const [signed, setSigned] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleCompile() {
    setError(null);
    setSigned(null);
    setLoading(true);
    try {
      const res = await api.compileMandate(text, expiryDays);
      setCompiled(res);
      localStorage.setItem("intentlock_mandate", JSON.stringify(res));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSignPolicy() {
    if (!compiled || !isConnected) return;
    setError(null);
    try {
      const sig = await signTypedDataAsync({
        domain: {
          name: "IntentLock",
          version: "1",
        },
        types: {
          Mandate: [
            { name: "summary", type: "string" },
            { name: "policyHash", type: "bytes32" },
            { name: "configHash", type: "bytes32" },
            { name: "expiry", type: "uint64" },
          ],
        },
        primaryType: "Mandate",
        message: {
          summary: compiled.summary,
          policyHash: compiled.policyHash,
          configHash: compiled.configHash,
          expiry: BigInt(compiled.policy.expiry),
        },
      });
      setSigned(sig);
      await api.logActivity({
        eventType: "mandate_signed",
        severity: "success",
        title: "Spending rule approved by owner",
        detail: `${compiled.summary} (signed by ${address ? shortHash(address) : "owner"})`,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Mandate Rule Compiler
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Write your spending rule in plain English. IntentLock compiles it into
          strict, hash-bound fields and rejects unlisted tokens.
        </p>
      </div>

      <div className="panel space-y-4 p-5">
        <label className="block text-sm font-medium text-slate-900">
          Plain-English Spending Rule
        </label>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Buy WETH with up to 50 mUSDC per day"
          className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400"
        />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <span>Expires in</span>
            <select
              value={expiryDays}
              onChange={(e) => setExpiryDays(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900"
            >
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
          </div>
          <button onClick={handleCompile} disabled={loading} className="btn-primary">
            <FileCode2 className="h-4 w-4" strokeWidth={1.5} />
            {loading ? "Compiling..." : "Compile Spending Rule"}
          </button>
          <button
            onClick={() => setText("Buy HONEY with 50 mUSDC per day")}
            className="btn-secondary text-xs"
          >
            Test Unlisted Token (HONEY)
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
            <div>
              <span className="font-mono text-xs font-semibold">COMPILER REJECTED:</span>{" "}
              {error}
            </div>
          </div>
        )}
      </div>

      {compiled && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="panel space-y-4 p-5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" strokeWidth={1.5} />
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Readable Policy Summary
              </h2>
            </div>
            <p className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-sm text-slate-800">
              {compiled.summary}
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-slate-500">Max per Swap</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {(compiled.policy.maxPerTx / 10 ** compiled.decimals).toFixed(2)}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    {compiled.unitLabel}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-slate-500">Max per Day</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {(compiled.policy.maxPerDay / 10 ** compiled.decimals).toFixed(2)}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    {compiled.unitLabel}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-slate-500">Allowed Target</div>
                <div className="mt-1 font-medium text-slate-900">MockDEX only</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-slate-500">Model Binding</div>
                <div className="mt-1 font-mono text-xs text-slate-900">
                  {compiled.modelId}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                onClick={handleSignPolicy}
                disabled={!isConnected}
                className="btn-primary"
              >
                {isConnected ? "Approve Spending Rule" : "Connect Wallet to Approve"}
              </button>
              <Link href="/delegations" className="btn-secondary">
                Next: Delegate Agent
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
            {signed && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
                Spending rule approved and saved for delegation.
              </div>
            )}
          </div>

          <div className="panel space-y-3 p-5">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-5 w-5 text-slate-700" strokeWidth={1.5} />
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Field-by-Field Check
              </h2>
            </div>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-xs">
              <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                <span className="text-slate-500">Original rule</span>
                <span className="max-w-[60%] text-right text-slate-900">
                  {compiled.mandateText}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                <span className="text-slate-500">policyHash</span>
                <span className="font-mono text-slate-900">
                  {shortHash(compiled.policyHash)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                <span className="text-slate-500">configHash</span>
                <span className="font-mono text-slate-900">
                  {shortHash(compiled.configHash)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                <span className="text-slate-500">Valid until</span>
                <span className="tabular-nums text-slate-900">
                  {new Date(compiled.policy.expiry * 1000).toLocaleString()}
                </span>
              </div>
            </div>
            <details className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700">
                View raw Policy JSON (auditors)
              </summary>
              <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-600">
                {JSON.stringify(compiled.policy, null, 2)}
              </pre>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
