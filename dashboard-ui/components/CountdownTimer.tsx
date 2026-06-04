"use client";

import { useEffect, useRef, useState } from "react";
import { EVENTS_STREAM_URL } from "../lib/api/config";
import { API_BASE } from "../lib/api/config";

type DiscoveryMetrics = {
  liveSearchResults: number;
  fallbackResults: number;
  memoryResults: number;
  yieldLockCount: number;
  providerFailureCount: number;
  currentDiscoveryMode: string;
  currentDiscoverySource: string;
  lastSuccessfulDiscoveryTime: string | null;
  liveSearchPercent: number;
  fallbackPercent: number;
  memoryPercent: number;
  hasData: boolean;
};

type TelemetryStream = "DISCOVERY_STREAM" | "PIPELINE_STREAM" | "SYSTEM_STREAM";

type TelemetryEvent = {
  id?: string;
  type?: string;
  event_type?: string;
  stream?: TelemetryStream;
  event_category?: "discovery" | "pipeline" | "system";
  message?: string;
  payload?: unknown;
  data?: unknown;
  timestamp?: number;
  metrics?: {
    live_search?: number;
    fallback?: number;
    memory?: number;
    discovery_source?: string;
    discovery_mode?: string;
    cycle_state?: string;
    mutation_type?: string;
    error_state?: boolean;
  };
  ui_suppressed?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function telemetryPayload(event: TelemetryEvent): Record<string, unknown> {
  if (isRecord(event.payload)) return event.payload;
  if (isRecord(event.data)) return event.data;
  return {};
}

function numberFrom(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function stringFrom(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function cleanDiscoveryModeToken(value: string): string {
  const trimmed = value.trim();
  const stopIndex = trimmed.search(/["',}{]/);
  const token = stopIndex >= 0 ? trimmed.slice(0, stopIndex) : trimmed;
  return (token.trim().split(/\s+/)[0] ?? "").trim();
}

function normalizeDiscoveryMode(value: string | null): string | null {
  if (!value) return null;
  const cleaned = cleanDiscoveryModeToken(value);
  if (!cleaned) return null;

  const normalized = cleaned.toUpperCase();
  const modeMap: Record<string, string> = {
    LIVE_DISCOVERY_ACTIVE: "LIVE",
    LIVE: "LIVE",
    NORMAL: "LIVE",
    DEGRADED: "DEGRADED",
    ESCALATED: "DEGRADED",
    RECOVERY: "RECOVERY",
    RECOVERY_MODE: "RECOVERY",
    UNKNOWN: "UNKNOWN",
    FALLBACK: "FALLBACK",
    FALLBACK_LOCKED: "FALLBACK",
  };

  return modeMap[normalized] ?? normalized;
}

function normalizeDiscoverySource(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.toUpperCase();
  if (normalized === "UNKNOWN") return "NO_RESULTS";
  return normalized;
}

function eventType(event: TelemetryEvent): string {
  return String(event.event_type ?? event.type ?? "");
}

function shouldIngestTelemetryEvent(event: TelemetryEvent): boolean {
  if (event.ui_suppressed === true) return false;

  const type = eventType(event).toUpperCase();
  const message = event.message ?? "";

  if (event.stream === "SYSTEM_STREAM" && type === "DISCOVERY_LIVE_SUCCESS") {
    return false;
  }

  if (/\b(cycle heartbeat|heartbeat)\b/i.test(message)) {
    return false;
  }

  if (/\b(retry|attempt \d+\/\d+|waiting \d+ms before retry)\b/i.test(message)) {
    return event.metrics?.error_state === true;
  }

  return true;
}

function parseDiscoveryMetrics(events: TelemetryEvent[]): DiscoveryMetrics {
  const metrics: DiscoveryMetrics = {
    liveSearchResults: 0,
    fallbackResults: 0,
    memoryResults: 0,
    yieldLockCount: 0,
    providerFailureCount: 0,
    currentDiscoveryMode: "PENDING",
    currentDiscoverySource: "PENDING",
    lastSuccessfulDiscoveryTime: null,
    liveSearchPercent: 0,
    fallbackPercent: 0,
    memoryPercent: 0,
    hasData: false,
  };

  const ingestibleEvents = events.filter(shouldIngestTelemetryEvent);
  const discoveryEvents = ingestibleEvents.filter((event) => event.stream === "DISCOVERY_STREAM");
  const pipelineEvents = ingestibleEvents.filter((event) => event.stream === "PIPELINE_STREAM");
  const systemEvents = ingestibleEvents.filter((event) => event.stream === "SYSTEM_STREAM");

  for (const event of discoveryEvents) {
    const payload = telemetryPayload(event);
    const liveSearchCount =
      numberFrom(event.metrics?.live_search) ??
      numberFrom(payload.live_search) ??
      numberFrom(payload.liveSearchResults) ??
      numberFrom(payload.liveResults);

    const fallbackCount =
      numberFrom(event.metrics?.fallback) ??
      numberFrom(payload.fallback) ??
      numberFrom(payload.fallbackResults);

    const memoryCount =
      numberFrom(event.metrics?.memory) ??
      numberFrom(payload.memory) ??
      numberFrom(payload.memoryResults);

    const source = normalizeDiscoverySource(
      event.metrics?.discovery_source ??
        stringFrom(payload.source) ??
        stringFrom(payload.discovery_source) ??
        stringFrom(payload.final_source),
    );

    const mode = normalizeDiscoveryMode(
      event.metrics?.discovery_mode ??
        stringFrom(payload.mode) ??
        stringFrom(payload.discovery_mode) ??
        stringFrom(payload.final_state),
    );

    if (liveSearchCount !== null) {
      metrics.liveSearchResults = Math.max(metrics.liveSearchResults, liveSearchCount);
    }

    if (fallbackCount !== null) {
      metrics.fallbackResults = Math.max(metrics.fallbackResults, fallbackCount);
    }

    if (memoryCount !== null) {
      metrics.memoryResults = Math.max(metrics.memoryResults, memoryCount);
    }

    if (source) {
      metrics.currentDiscoverySource = source;
    }

    if (mode && mode !== "PENDING") {
      metrics.currentDiscoveryMode = mode;
    }

    if (event.metrics?.error_state === true && /PROVIDER|ALL_PROVIDERS|SERP/i.test(eventType(event))) {
      metrics.providerFailureCount += 1;
    }

    if (
      (liveSearchCount !== null && liveSearchCount > 0) ||
      (fallbackCount !== null && fallbackCount > 0) ||
      eventType(event).toUpperCase() === "DISCOVERY_COMPLETE"
    ) {
      metrics.lastSuccessfulDiscoveryTime = new Date(event.timestamp ?? Date.now()).toISOString();
    }
  }

  // Pipeline stream is reserved for lifecycle outcomes only. It does not feed SERP/source counts.
  for (const event of pipelineEvents) {
    if (/LEAD_DISCOVERED|LEAD_ACCEPTED|CONTACT_EMAIL_FOUND/i.test(eventType(event))) {
      metrics.lastSuccessfulDiscoveryTime = metrics.lastSuccessfulDiscoveryTime ?? new Date(event.timestamp ?? Date.now()).toISOString();
    }
  }

  // System stream is only used for diagnostics, never discovery business metrics.
  for (const event of systemEvents) {
    const type = eventType(event);
    const message = event.message ?? "";
    if (/YIELD_LOCK|YIELD LOCK/i.test(type) || /YIELD LOCK/i.test(message)) {
      metrics.yieldLockCount += 1;
    }
    if (event.metrics?.error_state === true && /PROVIDER|HEALTH/i.test(`${type} ${message}`)) {
      metrics.providerFailureCount += 1;
    }
  }

  const totalDiscovered = metrics.liveSearchResults + metrics.fallbackResults + metrics.memoryResults;
  if (totalDiscovered > 0) {
    metrics.liveSearchPercent = (metrics.liveSearchResults / totalDiscovered) * 100;
    metrics.fallbackPercent = (metrics.fallbackResults / totalDiscovered) * 100;
    metrics.memoryPercent = (metrics.memoryResults / totalDiscovered) * 100;
  }

  metrics.hasData =
    discoveryEvents.length > 0 ||
    totalDiscovered > 0 ||
    metrics.providerFailureCount > 0 ||
    metrics.currentDiscoveryMode !== "PENDING" ||
    metrics.currentDiscoverySource !== "PENDING";

  return metrics;
}

function parseLegacyDiscoveryMetrics(logs: string[]): DiscoveryMetrics {
  const metrics: DiscoveryMetrics = {
    liveSearchResults: 0,
    fallbackResults: 0,
    memoryResults: 0,
    yieldLockCount: 0,
    providerFailureCount: 0,
    currentDiscoveryMode: "PENDING",
    currentDiscoverySource: "PENDING",
    lastSuccessfulDiscoveryTime: null,
    liveSearchPercent: 0,
    fallbackPercent: 0,
    memoryPercent: 0,
    hasData: false,
  };

  for (const line of logs) {
    // Count yield lock events
    if (/YIELD LOCK/i.test(line)) {
      metrics.yieldLockCount += 1;
    }

    const liveSearchCountMatch = line.match(/\blive_search=(\d+)/i);
    const fallbackCountMatch = line.match(/\bfallback=(\d+)/i);
    const liveSearchCount = liveSearchCountMatch ? Number(liveSearchCountMatch[1]) : null;
    const fallbackCount = fallbackCountMatch ? Number(fallbackCountMatch[1]) : null;
    const liveSearchPattern = /LIVE_SEARCH|LIVE_SERP|live_search=|LIVE_DISCOVERY_ACTIVE/i;
    const fallbackPattern = /FALLBACK_CACHE|\bfallback=/i;

    // Count provider failures
    if (/ALL_PROVIDERS_NO_RESULTS|ALL_PROVIDERS_FAILED|provider.*failure|provider.*failed|provider.*error|DISCOVERY_PROVIDER_FAILURE/i.test(line)) {
      metrics.providerFailureCount += 1;
    }

    // Detect discovery mode
    if (/LIVE_DISCOVERY_ACTIVE/i.test(line)) {
      metrics.currentDiscoveryMode = "LIVE";
    } else if (/Degraded discovery fallback active|DEGRADED/i.test(line)) {
      metrics.currentDiscoveryMode = "DEGRADED";
    } else if (
      /fallback_dominant|fallback_locked|fallback-heavy|fallback.*mode|"mode":"FALLBACK"/i.test(line) ||
      (fallbackCount !== null && fallbackCount > 0 && fallbackCount >= (liveSearchCount ?? 0))
    ) {
      metrics.currentDiscoveryMode = "FALLBACK";
    } else if (/recovery.*mode|RECOVERY/i.test(line)) {
      metrics.currentDiscoveryMode = "RECOVERY";
    }

    // Detect discovery source from candidate source metadata
    const liveSourceIndex = Math.max(line.search(/LIVE_SERP/i), line.search(/LIVE_DISCOVERY_ACTIVE/i));
    const fallbackSourceIndex = Math.max(line.search(/FALLBACK_CACHE/i), line.search(/\bfallback=/i));
    const noResultsSourceIndex = Math.max(line.search(/"source":"UNKNOWN"/i), line.search(/discovery_source=UNKNOWN|final_source=UNKNOWN/i));
    if (liveSourceIndex >= 0 && liveSourceIndex > fallbackSourceIndex && liveSourceIndex > noResultsSourceIndex) {
      metrics.currentDiscoverySource = "LIVE_SERP";
    }
    if (fallbackSourceIndex >= 0 && fallbackSourceIndex > liveSourceIndex && fallbackSourceIndex > noResultsSourceIndex) {
      metrics.currentDiscoverySource = "FALLBACK_CACHE";
    }
    if (noResultsSourceIndex >= 0 && noResultsSourceIndex > liveSourceIndex && noResultsSourceIndex > fallbackSourceIndex) {
      metrics.currentDiscoverySource = "NO_RESULTS";
    }

    if (liveSearchCount !== null) {
      metrics.liveSearchResults = Math.max(metrics.liveSearchResults, liveSearchCount);
    } else if (liveSearchPattern.test(line)) {
      metrics.liveSearchResults = Math.max(metrics.liveSearchResults, 1);
    }

    if (fallbackCount !== null) {
      metrics.fallbackResults = Math.max(metrics.fallbackResults, fallbackCount);
    } else if (fallbackPattern.test(line) && !/FALLBACK_STAGED/i.test(line)) {
      metrics.fallbackResults = Math.max(metrics.fallbackResults, 1);
    }

    if (/MEMORY/i.test(line)) {
      metrics.memoryResults += 1;
    } else if (/CACHE/i.test(line) && !fallbackPattern.test(line)) {
      metrics.memoryResults += 1;
    }

    // Track last successful discovery time
    if (/discovery.*complete|lead.*accepted|lead.*discovered|extraction.*accepted/i.test(line)) {
      const timestamp = line.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)?.[0];
      if (timestamp) {
        metrics.lastSuccessfulDiscoveryTime = timestamp;
      }
    }
  }

  // Calculate percentages
  const totalDiscovered = metrics.liveSearchResults + metrics.fallbackResults + metrics.memoryResults;
  if (totalDiscovered > 0) {
    metrics.liveSearchPercent = (metrics.liveSearchResults / totalDiscovered) * 100;
    metrics.fallbackPercent = (metrics.fallbackResults / totalDiscovered) * 100;
    metrics.memoryPercent = (metrics.memoryResults / totalDiscovered) * 100;
  }
  metrics.hasData =
    totalDiscovered > 0 ||
    metrics.providerFailureCount > 0 ||
    metrics.currentDiscoveryMode !== "PENDING" ||
    metrics.currentDiscoverySource !== "PENDING";

  return metrics;
}

export default function DiscoveryIntelligence() {
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const telemetryEventsRef = useRef<TelemetryEvent[]>([]);
  const [metrics, setMetrics] = useState<DiscoveryMetrics>({
    liveSearchResults: 0,
    fallbackResults: 0,
    memoryResults: 0,
    yieldLockCount: 0,
    providerFailureCount: 0,
    currentDiscoveryMode: "PENDING",
    currentDiscoverySource: "PENDING",
    lastSuccessfulDiscoveryTime: null,
    liveSearchPercent: 0,
    fallbackPercent: 0,
    memoryPercent: 0,
    hasData: false,
  });

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let pollInterval: NodeJS.Timeout | null = null;

    const connectSSE = () => {
      setConnectionStatus("connecting");
      
      try {
        eventSource = new EventSource(EVENTS_STREAM_URL);

        eventSource.onopen = () => {
          setConnectionStatus("connected");
        };

        eventSource.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            
            if (data.type === "connected") {
              return;
            }

            if (data.stream && data.event_category) {
              const eventId = data.id || `${data.timestamp}-${data.type}`;
              const withoutDuplicate = telemetryEventsRef.current.filter((existing) => {
                const existingId = existing.id || `${existing.timestamp}-${existing.type}`;
                return existingId !== eventId;
              });
              telemetryEventsRef.current = [...withoutDuplicate, data].slice(-500);
              setMetrics(parseDiscoveryMetrics(telemetryEventsRef.current));
            }
          } catch (err) {
            console.error("Failed to parse SSE event:", err);
          }
        };

        eventSource.onerror = () => {
          setConnectionStatus("disconnected");
          setTimeout(() => {
            if (eventSource) {
              eventSource.close();
              connectSSE();
            }
          }, 3000);
        };
      } catch (err) {
        setConnectionStatus("disconnected");
      }
    };

    connectSSE();

    // Poll logs for discovery metrics
    const fetchMetrics = async () => {
      try {
        const telemetryResponse = await fetch(`${API_BASE}/events`, {
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        });

        if (telemetryResponse.ok) {
          const telemetryData = await telemetryResponse.json();
          const telemetryEvents: TelemetryEvent[] = Array.isArray(telemetryData.events) ? telemetryData.events : [];
          if (telemetryEvents.some((item) => item.stream && item.event_category)) {
            telemetryEventsRef.current = telemetryEvents.slice(-500);
            setMetrics(parseDiscoveryMetrics(telemetryEventsRef.current));
            return;
          }
        }

        const logsResponse = await fetch(`${API_BASE}/api/campaign/logs`, {
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" },
        });

        if (logsResponse.ok) {
          const logsData = await logsResponse.json();
          const logs = logsData.logs ?? [];
          const parsedMetrics = parseLegacyDiscoveryMetrics(logs);
          setMetrics(parsedMetrics);
        }
      } catch (err) {
        console.error("Failed to fetch discovery metrics:", err);
      }
    };

    // Initial fetch and periodic polling
    fetchMetrics();
    pollInterval = setInterval(fetchMetrics, 5000); // Poll every 5 seconds

    return () => {
      if (eventSource) {
        eventSource.close();
      }
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, []);

  const formatTimestamp = (timestamp: string | null) => {
    if (!timestamp) return "N/A";
    try {
      const date = new Date(timestamp);
      return date.toLocaleTimeString();
    } catch {
      return "N/A";
    }
  };

  return (
    <div style={{
      background: "linear-gradient(135deg, rgba(0,204,255,0.1), rgba(102,0,255,0.05))",
      border: "1px solid rgba(0,204,255,0.2)",
      borderRadius: "20px",
      padding: "25px",
      backdropFilter: "blur(20px)",
      boxShadow: "0 8px 32px rgba(0,204,255,0.1)"
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "15px" }}>
        <h3 style={{ margin: 0, fontSize: "13px", letterSpacing: "1px", color: "#00ccff" }}>
          DISCOVERY INTELLIGENCE
        </h3>
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          fontSize: "11px",
          color: connectionStatus === "connected" ? "#00ff99" : connectionStatus === "connecting" ? "#ffaa00" : "#ff6666"
        }}>
          <div style={{
            width: "8px",
            height: "8px",
            borderRadius: "50%",
            backgroundColor: connectionStatus === "connected" ? "#00ff99" : connectionStatus === "connecting" ? "#ffaa00" : "#ff6666",
            animation: connectionStatus === "connecting" ? "pulse 1.5s infinite" : "none"
          }} />
          {connectionStatus}
        </div>
      </div>

      {!metrics.hasData ? (
        <div style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "10px",
          padding: "30px 10px",
          textAlign: "center"
        }}>
          <div style={{
            fontSize: "14px",
            color: "#ffaa00",
            letterSpacing: "1px",
            fontWeight: "bold"
          }}>
            Data Not Yet Instrumented
          </div>
          <div style={{
            fontSize: "11px",
            color: "rgba(255,255,255,0.6)",
            lineHeight: "1.4"
          }}>
            Discovery source metadata not available in logs
          </div>
        </div>
      ) : (
        <div style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px"
        }}>
          {/* Discovery Source Breakdown */}
          <div style={{
            display: "flex",
            flexDirection: "column",
            gap: "6px"
          }}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Live Search Results</span>
              <span style={{ color: "#00ff99" }}>{metrics.liveSearchResults} ({metrics.liveSearchPercent.toFixed(1)}%)</span>
            </div>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Fallback Results</span>
              <span style={{ color: "#ffaa00" }}>{metrics.fallbackResults} ({metrics.fallbackPercent.toFixed(1)}%)</span>
            </div>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Memory Results</span>
              <span style={{ color: "#00ccff" }}>{metrics.memoryResults} ({metrics.memoryPercent.toFixed(1)}%)</span>
            </div>
          </div>

          {/* Diagnostic Metrics */}
          <div style={{
            height: "1px",
            background: "rgba(255,255,255,0.1)",
            margin: "4px 0"
          }} />

          <div style={{
            display: "flex",
            flexDirection: "column",
            gap: "6px"
          }}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Yield Lock Count</span>
              <span style={{ color: metrics.yieldLockCount > 0 ? "#ff6666" : "#00ff99" }}>{metrics.yieldLockCount}</span>
            </div>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Provider Failure Count</span>
              <span style={{ color: metrics.providerFailureCount > 0 ? "#ff6666" : "#00ff99" }}>{metrics.providerFailureCount}</span>
            </div>
          </div>

          {/* Current State */}
          <div style={{
            height: "1px",
            background: "rgba(255,255,255,0.1)",
            margin: "4px 0"
          }} />

          <div style={{
            display: "flex",
            flexDirection: "column",
            gap: "6px"
          }}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Current Discovery Mode</span>
              <span style={{
                color: metrics.currentDiscoveryMode === "LIVE" || metrics.currentDiscoveryMode === "NORMAL" ? "#00ff99" :
                       metrics.currentDiscoveryMode === "DEGRADED" ? "#ff6666" :
                       metrics.currentDiscoveryMode === "RECOVERY" ? "#ffaa00" : "#6600ff",
                fontWeight: "bold"
              }}>
                {metrics.currentDiscoveryMode}
              </span>
            </div>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Current Discovery Source</span>
              <span style={{ color: "#00ccff" }}>{metrics.currentDiscoverySource}</span>
            </div>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11px",
              color: "rgba(255,255,255,0.8)"
            }}>
              <span>Last Successful Discovery</span>
              <span style={{ color: "rgba(255,255,255,0.6)" }}>{formatTimestamp(metrics.lastSuccessfulDiscoveryTime)}</span>
            </div>
          </div>
        </div>
      )}

      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
}
