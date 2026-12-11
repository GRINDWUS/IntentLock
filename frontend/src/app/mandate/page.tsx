"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, FileCode2, Sparkles } from "lucide-react";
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
        title: "Mandate policy approved with EIP-712 signature",
        detail: `${compiled.summary} (signed by ${address ? shortHash(address) : "owner"})`,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Mandate Rule Compiler</h1>
        <p className="mt-1 text-sm text-slate-400">
          Write your spending rule in plain English. IntentLock compiles it into a
          strict, schema-validated policy hash and rejects unknown tokens.
        </p>
      </div>

      <div className="card space-y-4">
        <label className="block text-sm font-medium text-slate-200">
          Plain-English Rule
        </label>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Buy WETH with up to 50 mUSDC per day"
          className="w-full rounded-xl border border-borderline bg-ink px-4 py-3 text-sm text-white outline-none focus:border-sky-500"
        />
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-slate-300">
            <span>Expires in</span>
            <select
              value={expiryDays}
              onChange={(e) => setExpiryDays(Number(e.target.value))}
              className="rounded-lg border border-borderline bg-ink px-3 py-1.5 text-sm text-white"
            >
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
          </div>
          <button onClick={handleCompile} disabled={loading} className="btn-primary">
            <Sparkles className="h-4 w-4" />
            {loading ? "Compiling..." : "Compile Rule"}
          </button>
          <button
            onClick={() => setText("Buy HONEY with 50 mUSDC per day")}
            className="btn-secondary text-xs"
          >
            Test Unlisted Token (HONEY)
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
            Blocked by compiler: {error}
          </div>
        )}
      </div>

      {compiled && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card space-y-4">
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <h2 className="font-semibold text-white">Human-Readable Summary</h2>
            </div>
            <p className="rounded-xl border border-borderline bg-ink/60 p-4 text-sm text-slate-200">
              {compiled.summary}
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-ink/50 p-3">
                <div className="text-slate-400">Max per Swap</div>
                <div className="mt-0.5 text-base font-semibold text-white">
                  {compiled.policy.maxPerTx / 10 ** compiled.decimals} {compiled.unitLabel}
                </div>
              </div>
              <div className="rounded-lg bg-ink/50 p-3">
                <div className="text-slate-400">Max per Day</div>
                <div className="mt-0.5 text-base font-semibold text-white">
                  {compiled.policy.maxPerDay / 10 ** compiled.decimals} {compiled.unitLabel}
                </div>
              </div>
              <div className="rounded-lg bg-ink/50 p-3">
                <div className="text-slate-400">Allowed Target</div>
                <div className="mt-0.5 font-medium text-white">MockDEX only</div>
              </div>
              <div className="rounded-lg bg-ink/50 p-3">
                <div className="text-slate-400">Model Binding</div>
                <div className="mt-0.5 font-medium text-white">{compiled.modelId}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                onClick={handleSignPolicy}
                disabled={!isConnected}
                className="btn-primary"
              >
                {isConnected ? "Sign Mandate (EIP-712)" : "Connect Wallet to Sign"}
              </button>
              <a href="/delegations" className="btn-secondary">
                Next: Delegate Agent
                <ArrowRight className="h-4 w-4" />
              </a>
            </div>
            {signed && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                Mandate signed! Saved locally for delegation step.
              </div>
            )}
          </div>

          <div className="card space-y-3">
            <div className="flex items-center gap-2 text-sky-400">
              <FileCode2 className="h-5 w-5" />
              <h2 className="font-semibold text-white">Field-by-Field Verification</h2>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between rounded-lg bg-ink/50 px-3 py-2">
                <span className="text-slate-400">Original rule</span>
                <span className="max-w-[60%] text-right text-slate-200">
                  {compiled.mandateText}
                </span>
              </div>
              <div className="flex justify-between rounded-lg bg-ink/50 px-3 py-2">
                <span className="text-slate-400">Policy Hash</span>
                <span className="font-mono text-sky-300">
                  {shortHash(compiled.policyHash)}
                </span>
              </div>
              <div className="flex justify-between rounded-lg bg-ink/50 px-3 py-2">
                <span className="text-slate-400">Config Hash</span>
                <span className="font-mono text-sky-300">
                  {shortHash(compiled.configHash)}
                </span>
              </div>
              <div className="flex justify-between rounded-lg bg-ink/50 px-3 py-2">
                <span className="text-slate-400">Valid until</span>
                <span className="text-slate-200">
                  {new Date(compiled.policy.expiry * 1000).toLocaleString()}
                </span>
              </div>
            </div>
            <details className="rounded-lg border border-borderline bg-ink/40 p-3 text-xs">
              <summary className="cursor-pointer font-medium text-slate-300">
                View raw Policy JSON (auditors)
              </summary>
              <pre className="mt-2 overflow-x-auto text-[11px] text-slate-400">
                {JSON.stringify(compiled.policy, null, 2)}
              </pre>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
