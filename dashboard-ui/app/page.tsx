"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import EventFeed from "../components/EventFeed";
import WebsiteFeed from "../components/WebsiteFeed";
import EmailFeed from "../components/EmailFeed";
import QueueMetrics from "../components/QueueMetrics";
import DiscoveryIntelligence from "../components/CountdownTimer";
import UnifiedEngineCard from "../components/UnifiedEngineCard";
import FollowUpSummaryCard from "../components/FollowUpSummaryCard";
import type { CampaignConfig } from "../lib/api/client";
import { postStartCampaign, postStopCampaign } from "../lib/api/campaign-actions";
import {
  postPauseEngine,
  postResumeEngine,
  postStartEngine,
  postStopEngine,
} from "../lib/api/engine-actions";
import { buildEngineSnapshot } from "../lib/api/engine-state";
import { API_BASE } from "../lib/api/config";
import {
  isEngineSubsystemActive,
  type EngineSnapshot,
  type SystemLifecycle,
} from "../lib/api/engine-state";

function normalizeWorkerStage(value: unknown): string | null {
  const normalized = String(value ?? "").trim().toUpperCase();
  if (!normalized) return null;
  if (normalized === "READY" || normalized === "IDLE") return "IDLE";
  if (normalized === "DISCOVERING" || normalized === "PROCESSING" || normalized === "RUNNING" || normalized === "COMPLETE") return normalized;
  if (normalized.includes("DISCOVER")) return "DISCOVERING";
  if (normalized.includes("PROCESS") || normalized.includes("ANALYZ") || normalized.includes("SCOR") || normalized.includes("CONTACT") || normalized.includes("VALIDAT")) return "PROCESSING";
  if (normalized.includes("COMPLETE")) return "COMPLETE";
  if (normalized.includes("RUNNING")) return "RUNNING";
  if (normalized.includes("READY") || normalized.includes("IDLE")) return "IDLE";
  return normalized;
}

export default function Page() {
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [lifecycle, setLifecycle] = useState<SystemLifecycle>("OFFLINE");
  const [apiConnected, setApiConnected] = useState(false);
  const [sseStatus, setSseStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [liveWorkerStage, setLiveWorkerStage] = useState<string | null>(null);
  const liveWorkerStageRef = useRef<string | null>(null);
  const engineStatusCardRef = useRef<HTMLDivElement | null>(null);
  const [engineActions, setEngineActions] = useState({ start: false, pause: false, resume: false, stop: false });
  const [campaignActions, setCampaignActions] = useState({ start: false, stop: false });
  const [actionError, setActionError] = useState<string | null>(null);

  const [selectedCountry, setSelectedCountry] = useState("United States");
  const [selectedCity, setSelectedCity] = useState("New York");
  const [selectedIndustries, setSelectedIndustries] = useState(["plumbing"]);

  const lastCampaignConfigRef = useRef<CampaignConfig>({
    country: "United States",
    city: "New York",
    industries: ["plumbing"],
    keywords: ["services"],
    maxLeads: 200,
  });

  const buildConfig = useCallback((): CampaignConfig => {
    const config: CampaignConfig = {
      country: selectedCountry,
      city: selectedCity || undefined,
      industries: selectedIndustries,
      keywords: ["services"],
      maxLeads: 200,
    };
    lastCampaignConfigRef.current = config;
    return config;
  }, [selectedCountry, selectedCity, selectedIndustries]);

  const pollingRef = useRef(false);
  const pollingAbortRef = useRef<AbortController | null>(null);
  // Mirrors offline state so in-flight interval ticks skip new polls immediately
  const shouldPollRef = useRef(false);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const performStateSync = useCallback(async (
    forceFresh: boolean = false,
    allowWhenOffline: boolean = false,
  ): Promise<void> => {
    // Block all sync (including SSE) while engine is offline unless user action requests it
    if (!allowWhenOffline && !shouldPollRef.current) {
      console.debug("[DASHBOARD] Engine offline — skipping sync");
      return;
    }
    if (!forceFresh && pollingRef.current) {
      console.debug("[DASHBOARD] Polling in progress, skipping regular refresh");
      return;
    }

    if (!forceFresh) {
      pollingRef.current = true;
      // Only abort previous polling requests, never abort action requests
      pollingAbortRef.current?.abort();
    }

    const controller = new AbortController();
    if (!forceFresh) {
      pollingAbortRef.current = controller;
    }
    const signal = controller.signal;

    try {
      const [statusResult, logsResult, emitterResult, queueResult] = await Promise.allSettled([
        fetch(`${API_BASE}/api/campaign/status`, {
          signal,
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        }),
        fetch(`${API_BASE}/api/campaign/logs`, {
          signal,
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        }),
        fetch(`${API_BASE}/api/campaign/event-emitter-state`, {
          signal,
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        }),
        fetch(`${API_BASE}/api/campaign/queue-state`, {
          signal,
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        }),
      ]);

      const status =
        statusResult.status === "fulfilled" && statusResult.value.ok
          ? await statusResult.value.json()
          : { status: "ready", running: false };

      const queue =
        queueResult.status === "fulfilled" && queueResult.value.ok
          ? await queueResult.value.json()
          : null;

      const logs =
        logsResult.status === "fulfilled" && logsResult.value.ok
          ? (await logsResult.value.json()).logs ?? []
          : [];

      const eventEmitter =
        emitterResult.status === "fulfilled" && emitterResult.value.ok
          ? await emitterResult.value.json()
          : null;

      const hasCoreApi =
        (statusResult.status === "fulfilled" && statusResult.value.ok) ||
        (queueResult.status === "fulfilled" && queueResult.value.ok);

      if (!hasCoreApi) {
        throw new Error("Campaign API unreachable");
      }

      const currentEventState = liveWorkerStageRef.current ?? eventEmitter?.state ?? null;
      const mergedEventEmitter = currentEventState
        ? { ...(eventEmitter ?? { state: currentEventState }), state: currentEventState }
        : eventEmitter;

      const snapshot = buildEngineSnapshot({
        status,
        logs,
        eventEmitter: mergedEventEmitter,
        queue,
        apiConnected: true,
      });

      const snapshotWithLiveState = currentEventState
        ? { ...snapshot, eventState: currentEventState }
        : snapshot;

      // Worker status sync: if campaign is running but SSE/event state is idle/ready, infer from logs.
      // This preserves existing behavior whenever an explicit eventState is already informative.
      const inferredWorkerStage =
        (snapshotWithLiveState.campaignRunning || snapshotWithLiveState.campaignStatus === "running") &&
        (!snapshotWithLiveState.eventState ||
          /^(IDLE|READY|STOPPED)$/i.test(snapshotWithLiveState.eventState))
          ? logs.some((line: string) => /DISCOVER/i.test(line))
            ? "DISCOVERING"
            : logs.some((line: string) => /ANALYZ|SCOR|CONTACT|VALIDAT/i.test(line))
              ? "ANALYZING"
              : logs.some((line: string) => /SENDING|EMAIL|OUTREACH/i.test(line))
                ? "SENDING_OUTREACH"
                : "RUNNING"
          : null;

      const snapshotForUi = inferredWorkerStage
        ? { ...snapshotWithLiveState, eventState: inferredWorkerStage }
        : snapshotWithLiveState;

      console.debug(`[DASHBOARD] performStateSync${forceFresh ? " (action)" : ""} snapshot`, snapshotWithLiveState);
      setSnapshot(snapshotForUi);
      setLifecycle(snapshotForUi.lifecycle);
      if (snapshotForUi.lifecycle === "OFFLINE") liveWorkerStageRef.current = null;
      setApiConnected(true);
    } catch (error) {
      if ((error as any)?.name === "AbortError") {
        console.debug("[DASHBOARD] State sync aborted");
        return;
      }
      console.error("[DASHBOARD] State sync error:", error);
      setApiConnected(false);
      setLifecycle("OFFLINE");
      liveWorkerStageRef.current = null;
    } finally {
      if (!forceFresh) {
        pollingRef.current = false;
      }
    }
  }, []);

  const refreshEngineState = useCallback(async () => {
    await performStateSync(false);
  }, [performStateSync]);

  const applyBackendSnapshot = useCallback(async () => {
    // User actions may sync while offline (e.g. right after Stop Engine)
    await performStateSync(true, true);
  }, [performStateSync]);

  const engineActionsRef = useRef({ start: false, pause: false, resume: false, stop: false });
  const campaignActionsRef = useRef({ start: false, stop: false });

  const runEngineAction = useCallback(
    async (
      key: keyof typeof engineActions,
      label: string,
      action: () => Promise<{ ok: boolean; error?: string }>,
    ) => {
      if (engineActionsRef.current[key]) {
        console.warn(`[ENGINE ACTION] ${label} ignored — ${key} already in flight`);
        return;
      }

      console.log(`[ENGINE ACTION] ${label} set loading true`);
      engineActionsRef.current[key] = true;
      setEngineActions((p) => ({ ...p, [key]: true }));
      setActionError(null);
      console.log(`[ENGINE ACTION] ${label} begin`);

      // Stop in-flight polls and UI stale state as soon as user stops the engine
      if (key === "stop") {
        shouldPollRef.current = false;
        pollingAbortRef.current?.abort();
        pollingRef.current = false;
        liveWorkerStageRef.current = null;
        setLiveWorkerStage(null);
        setLifecycle("OFFLINE");
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                lifecycle: "OFFLINE",
                engineState: "off",
                eventState: null,
                campaignRunning: false,
              }
            : prev,
        );
        engineActionsRef.current = { start: false, pause: false, resume: false, stop: false };
        setEngineActions({ start: false, pause: false, resume: false, stop: false });
      }

      try {
        const result = await action();

        if (!result.ok) {
          setActionError(result.error ?? `${label} failed`);
          console.error(`[ENGINE ACTION] ${label} failed`, result.error);
        } else {
          console.log(`[ENGINE ACTION] ${label} API success`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Request failed";
        setActionError(message);
        console.error(`[ENGINE ACTION] ${label} error`, error);
      } finally {
        // Clear loading first so buttons never stay stuck on "Starting…" / "Stopping…"
        engineActionsRef.current[key] = false;
        setEngineActions((p) => ({ ...p, [key]: false }));
        try {
          await applyBackendSnapshot();
          console.log(`[ENGINE ACTION] ${label} state synced`);
        } catch (syncErr) {
          console.error(`[ENGINE ACTION] ${label} sync error:`, syncErr);
        }
      }
    },
    [applyBackendSnapshot],
  );

  const runCampaignAction = useCallback(
    async (
      key: keyof typeof campaignActions,
      label: string,
      action: () => Promise<{ ok: boolean; error?: string }>,
    ) => {
      if (campaignActionsRef.current[key]) {
        console.warn(`[CAMPAIGN ACTION] ${label} ignored — ${key} already in flight`);
        return;
      }

      console.log(`[CAMPAIGN ACTION] ${label} set loading true`);
      campaignActionsRef.current[key] = true;
      setCampaignActions((p) => ({ ...p, [key]: true }));
      setActionError(null);
      const startedAt = Date.now();
      // Keep campaign actions responsive; long waits caused frozen-looking controls.
      const campaignActionTimeoutMs = key === "start" ? 30_000 : 20_000;
      console.log(
        `[CAMPAIGN ACTION] ${label} begin (timeout ${campaignActionTimeoutMs}ms, key=${key})`,
      );

      // Safety timeout so campaign buttons never stay stuck in loading state.
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        const result = await Promise.race([
          action().then((r) => {
            console.log(
              `[CAMPAIGN ACTION] ${label} POST finished in ${Date.now() - startedAt}ms`,
              r,
            );
            return r;
          }),
          new Promise<{ ok: false; error: string }>((resolve) => {
            timeoutId = setTimeout(() => {
              console.log(
                `[CAMPAIGN ACTION] ${label} timeout fired at ${Date.now() - startedAt}ms`,
              );
              console.warn(
                `[CAMPAIGN ACTION] ${label} still waiting after ${campaignActionTimeoutMs}ms — treating as timeout`,
              );
              resolve({
                ok: false,
                error: `${label} timed out after ${Math.round(campaignActionTimeoutMs / 1000)}s`,
              });
            }, campaignActionTimeoutMs);
          }),
        ]);

        if (!result.ok) {
          setActionError(result.error ?? `${label} failed`);
          console.error(`[CAMPAIGN ACTION] ${label} failed`, result.error);
        } else {
          console.log(`[CAMPAIGN ACTION] ${label} API success`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Request failed";
        setActionError(message);
        console.error(`[CAMPAIGN ACTION] ${label} error`, error);
      } finally {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
        // Always clear loading first (even on timeout) so buttons never stay frozen.
        // Must be synchronous to prevent button freeze even if sync hangs.
        campaignActionsRef.current[key] = false;
        setCampaignActions((p) => ({ ...p, [key]: false }));
        // Schedule state sync non-blocking so button returns to normal immediately
        void (async () => {
          try {
            await applyBackendSnapshot();
            console.log(`[CAMPAIGN ACTION] ${label} state synced`);
          } catch (syncErr) {
            console.error(`[CAMPAIGN ACTION] ${label} sync error:`, syncErr);
          }
        })();
      }
    },
    [applyBackendSnapshot],
  );

  const handleStartEngine = useCallback(() => {
    return runEngineAction("start", "Start Engine", () => postStartEngine());
  }, [runEngineAction]);

  const handlePauseEngine = useCallback(() => {
    return runEngineAction("pause", "Pause Engine", () => postPauseEngine());
  }, [runEngineAction]);

  const handleResumeEngine = useCallback(() => {
    return runEngineAction("resume", "Resume Engine", () => postResumeEngine());
  }, [runEngineAction]);

  const handleStopEngine = useCallback(() => {
    return runEngineAction("stop", "Stop Engine", () => postStopEngine());
  }, [runEngineAction]);

  const handleStartCampaign = useCallback(() => {
    return runCampaignAction("start", "Start Campaign", () => postStartCampaign(buildConfig()));
  }, [runCampaignAction, buildConfig]);

  const handleStopCampaign = useCallback(() => {
    return runCampaignAction("stop", "Stop Campaign", () => postStopCampaign());
  }, [runCampaignAction]);

  useEffect(() => {
    // Main engine OFFLINE — do not open subsystem SSE connections
    if (lifecycle === "OFFLINE") {
      setSseStatus("disconnected");
      return;
    }

    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectSSE = () => {
      setSseStatus("connecting");
      eventSource = new EventSource(`${API_BASE}/events/stream`);

      eventSource.onopen = () => {
        console.debug("[DASHBOARD] SSE connected");
        setSseStatus("connected");
        setApiConnected(true);
        // Do not hit REST poll endpoints on every SSE reconnect while engine is offline
        if (shouldPollRef.current) {
          void performStateSync(true);
        }
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "connected") {
            console.debug("[DASHBOARD] SSE handshake received", data);
            return;
          }

          console.debug("[DASHBOARD] SSE event", data.type, data.data);

          if (!shouldPollRef.current && data.type !== "WORKER_STATUS" && data.type !== "WORKER_STAGE") {
            return;
          }

          if (data.type === "WORKER_STATUS" || data.type === "WORKER_STAGE") {
            const stateValue = normalizeWorkerStage(data.data?.state ?? data.data?.stage ?? data.type);
            if (!stateValue) return;
            liveWorkerStageRef.current = stateValue;
            setLiveWorkerStage(stateValue);
            setSnapshot((prev) =>
              prev ? { ...prev, eventState: stateValue } : prev,
            );
          }

          if (data.type === "PIPELINE_METRICS" && data.data) {
            setSnapshot((prev) => {
              if (!prev) return prev;
              const queueUpdate = data.data?.totalJobs != null ? {
                isRunning: data.data.runningJobs > 0,
                totalJobs: data.data.totalJobs,
                pendingJobs: data.data.pendingJobs,
                runningJobs: data.data.runningJobs,
                completedJobs: data.data.completedJobs,
                failedJobs: data.data.failedJobs,
              } : prev.queue;
              return {
                ...prev,
                queue: queueUpdate ?? prev.queue,
              };
            });
          }
        } catch (err) {
          console.error("[DASHBOARD] Failed to parse SSE event:", err);
        }
      };

      eventSource.onerror = () => {
        console.warn("[DASHBOARD] SSE connection lost, retrying...");
        setSseStatus("disconnected");
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
        }
        reconnectTimer = setTimeout(() => {
          if (eventSource) {
            eventSource.close();
          }
          connectSSE();
        }, 3000);
      };
    };

    connectSSE();

    return () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [performStateSync, lifecycle]);

  const engineSubsystemsActive = isEngineSubsystemActive(lifecycle);
  const workerStatusSnapshot = snapshot && liveWorkerStage ? { ...snapshot, eventState: liveWorkerStage } : snapshot;

  useEffect(() => {
    if (!liveWorkerStage || !engineStatusCardRef.current) return;
    const workerStatusLine = Array.from(engineStatusCardRef.current.querySelectorAll("p")).find((line) =>
      line.textContent?.includes("Worker status:"),
    );
    const workerStatusValue = workerStatusLine?.querySelector("strong");
    if (workerStatusValue) {
      workerStatusValue.textContent = liveWorkerStage;
    }
  }, [liveWorkerStage, snapshot, lifecycle]);

  // Keep poll gate in sync with lifecycle + backend engine.state (stops polls quickly on Stop)
  const enginePollOffline =
    lifecycle === "OFFLINE" || snapshot?.engineState === "off";

  useEffect(() => {
    shouldPollRef.current = !enginePollOffline;
    if (enginePollOffline) {
      pollingAbortRef.current?.abort();
      pollingRef.current = false;
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    }
  }, [enginePollOffline]);

  useEffect(() => {
    if (enginePollOffline) {
      return;
    }
    pollIntervalRef.current = setInterval(() => {
      if (!shouldPollRef.current) {
        return;
      }
      void refreshEngineState();
    }, 1500);

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [refreshEngineState, enginePollOffline]);

  const cardStyle = {
    background: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: "20px",
    padding: "22px",
    backdropFilter: "blur(20px)",
    boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
    height: "100%",
    boxSizing: "border-box" as const,
  };

  const accentCardStyle = {
    ...cardStyle,
    background: "linear-gradient(135deg, rgba(0,204,255,0.1), rgba(102,0,255,0.05))",
    border: "1px solid rgba(0,204,255,0.2)",
  };

  const offlineSubsystemPanel = (title: string) => (
    <div
      style={{
        background: "rgba(255,255,255,0.05)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: "20px",
        padding: "20px",
        backdropFilter: "blur(12px)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <h2 style={{ margin: 0, fontSize: "18px" }}>{title}</h2>
        <span style={{ color: "#ff6666", fontSize: "11px", fontWeight: "bold" }}>● OFFLINE</span>
      </div>
      <p style={{ margin: 0, color: "#888", fontSize: "14px" }}>Engine offline — subsystem inactive</p>
    </div>
  );

  return (
    <main
      style={{
        minHeight: "100vh",
        background:
          "radial-gradient(ellipse at top, rgba(0,204,255,0.08) 0%, rgba(102,0,255,0.05) 50%, rgba(5,5,5,1) 100%)",
        color: "white",
        padding: "clamp(16px, 3vw, 40px)",
        fontFamily: "Arial, sans-serif",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          overflow: "hidden",
          zIndex: 0,
        }}
      >
        <div
          style={{
            position: "absolute",
            width: "600px",
            height: "600px",
            background: "radial-gradient(circle, rgba(0,204,255,0.1) 0%, transparent 70%)",
            top: "-200px",
            right: "-200px",
            animation: "float 20s ease-in-out infinite",
          }}
        />
      </div>

      <div style={{ position: "relative", zIndex: 1, maxWidth: "1400px", margin: "0 auto" }}>
        <header style={{ marginBottom: "24px" }}>
          <h1
            style={{
              fontSize: "clamp(32px, 5vw, 48px)",
              margin: 0,
              fontWeight: "bold",
              background: "linear-gradient(135deg, #00ccff, #6600ff)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            SMART WORLD
          </h1>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "16px", margin: "8px 0 0" }}>
            Diamond-Class Intelligence Cockpit
          </p>
        </header>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(12, 1fr)",
            gap: "16px",
            marginBottom: "20px",
            alignItems: "stretch",
          }}
          ref={engineStatusCardRef}
        >
          <UnifiedEngineCard
            snapshot={workerStatusSnapshot}
            lifecycle={lifecycle}
            apiConnected={apiConnected}
            engineActions={engineActions}
            campaignActions={campaignActions}
            actionError={actionError}
            selectedCountry={selectedCountry}
            selectedCity={selectedCity}
            selectedIndustries={selectedIndustries}
            onCountryChange={setSelectedCountry}
            onCityChange={setSelectedCity}
            onIndustriesChange={setSelectedIndustries}
            onStartEngine={handleStartEngine}
            onPauseEngine={handlePauseEngine}
            onResumeEngine={handleResumeEngine}
            onStopEngine={handleStopEngine}
            onStartCampaign={handleStartCampaign}
            onStopCampaign={handleStopCampaign}
          />

          <div
            style={{
              gridColumn: "1 / -1",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "16px",
            }}
          >
            <div>
              <div style={accentCardStyle}>
                <h3 style={{ margin: "0 0 12px", color: "#00ccff", fontSize: "13px", letterSpacing: "1px" }}>
                  LEAD FLOW
                </h3>
                <div style={{ fontSize: "32px", fontWeight: "bold", color: engineSubsystemsActive ? "#00ccff" : "#ff6666" }}>
                  {engineSubsystemsActive ? (snapshot?.leadFlowCount ?? 0) : "OFFLINE"}
                </div>
                <p style={{ margin: "8px 0 0", color: "rgba(255,255,255,0.5)", fontSize: "13px" }}>
                  {engineSubsystemsActive
                    ? `Last: ${snapshot?.lastProcessed || "No Data Yet"}`
                    : "Engine offline — inactive"}
                </p>
              </div>
            </div>

            <div>
              {engineSubsystemsActive ? (
                <FollowUpSummaryCard
                  followUpCount={snapshot?.followUpCount ?? 0}
                  followUpByStep={snapshot?.followUpByStep ?? {}}
                  hasBackendFollowUpData={(snapshot?.followUpCount ?? 0) > 0}
                />
              ) : (
                offlineSubsystemPanel("Follow-Up Summary")
              )}
            </div>

            <div style={{ minHeight: "140px" }}>
              {engineSubsystemsActive ? <DiscoveryIntelligence /> : offlineSubsystemPanel("Next Action")}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: "20px" }}>
          {engineSubsystemsActive ? <QueueMetrics /> : offlineSubsystemPanel("Queue & Provider Metrics")}
        </div>

        <div style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "12px",
              alignItems: "center",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "18px" }}>Live Intelligence Logs</h2>
            <span
              style={{
                color: engineSubsystemsActive ? "#00ff99" : "#ff6666",
                fontSize: "12px",
                fontWeight: "bold",
              }}
            >
              {engineSubsystemsActive ? "● LIVE STREAM" : "● OFFLINE"}
            </span>
          </div>
          <pre
            style={{
              color: "#00ff99",
              overflow: "auto",
              whiteSpace: "pre-wrap",
              wordWrap: "break-word",
              fontSize: "13px",
              lineHeight: 1.5,
              margin: 0,
              padding: "12px",
              height: "300px",
              backgroundColor: "#010101",
              border: "1px solid rgba(0,255,150,0.1)",
              borderRadius: "8px",
              fontFamily: "'Courier New', monospace",
            }}
          >
            {engineSubsystemsActive
              ? snapshot?.logs?.length
                ? snapshot.logs
                    .map((line: string) => {
                      try {
                        const parsed = JSON.parse(line);
                        if (
                          parsed &&
                          typeof parsed === "object" &&
                          typeof parsed.type === "string" &&
                          parsed.payload &&
                          typeof parsed.payload === "object" &&
                          typeof parsed.payload.message === "string"
                        ) {
                          return parsed.payload.message;
                        }
                      } catch {
                        return line;
                      }
                      return line;
                    })
                    .join("\n")
                : "Waiting for campaign activity..."
              : "Engine offline — logs inactive"}
          </pre>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
            gap: "16px",
            marginTop: "20px",
          }}
        >
          {engineSubsystemsActive ? (
            <EventFeed />
          ) : (
            offlineSubsystemPanel("Live Event Feed")
          )}
          {engineSubsystemsActive ? (
            <WebsiteFeed />
          ) : (
            offlineSubsystemPanel("Website Feed")
          )}
          {engineSubsystemsActive ? (
            <EmailFeed />
          ) : (
            offlineSubsystemPanel("Email Dispatch Feed")
          )}
        </div>
      </div>
    </main>
  );
}
