"use client";

import { useEffect, useState, useRef } from "react";
import { EVENTS_STREAM_URL } from "../lib/api/config";

const MAX_EVENTS_TO_DISPLAY = 50;

const EVENT_TYPE_LABELS: Record<string, string> = {
  DISCOVERY_LIVE_SUCCESS: "Live Search Cycle Complete",
  DISCOVERY_LIVE_EMPTY: "Search Cycle Returned No Results",
  DISCOVERY_MODE_UPDATE: "Discovery Mode Updated",
  DISCOVERY_SOURCE_UPDATE: "Discovery Source Updated",
  DISCOVERY_COMPLETE: "Discovery Batch Complete",
  YIELD_LOCK: "Yield Lock Triggered",
  WORKER_STATUS: "Worker Status",
  WORKER_STAGE: "Worker Stage",
  LEAD_DISCOVERED: "Lead Discovered",
  CONTACT_VALIDATION: "Contact Validation",
  CONTACT_REJECTED: "Contact Rejected",
  PIPELINE_PROGRESS: "Pipeline Progress",
  PIPELINE_METRICS: "Pipeline Metrics",
};

function formatEventTypeLabel(type: unknown): string {
  const rawType = String(type ?? "");
  if (EVENT_TYPE_LABELS[rawType]) {
    return EVENT_TYPE_LABELS[rawType];
  }

  return rawType
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatEventMessage(message: unknown): string {
  if (typeof message !== "string") {
    return String(message ?? "");
  }

  try {
    const parsed = JSON.parse(message);
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.payload &&
      typeof parsed.payload === "object" &&
      typeof parsed.payload.message === "string"
    ) {
      return parsed.payload.message;
    }
  } catch {
    return message;
  }

  return message;
}

export default function EventFeed() {
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const seenEventIds = useRef(new Set<string>());

  useEffect(() => {
    let eventSource: EventSource | null = null;

    const connectSSE = () => {
      setConnectionStatus("connecting");
      
      try {
        eventSource = new EventSource(EVENTS_STREAM_URL);

        eventSource.onopen = () => {
          setConnectionStatus("connected");
          setError(null);
        };

        eventSource.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            
            // Handle connection confirmation
            if (data.type === "connected") {
              return;
            }

            // Deduplication: only add new events
            const eventId = data.id || `${data.timestamp}-${data.type}`;
            const isNew = !seenEventIds.current.has(eventId);
            
            if (isNew) {
              seenEventIds.current.add(eventId);
              setEvents(prev => [...prev, data].slice(-MAX_EVENTS_TO_DISPLAY));
            }
          } catch (err) {
            console.error("Failed to parse SSE event:", err);
          }
        };

        eventSource.onerror = () => {
          setConnectionStatus("disconnected");
          setError("SSE connection lost. Reconnecting...");
          
          // Auto-reconnect after delay
          setTimeout(() => {
            if (eventSource) {
              eventSource.close();
              connectSSE();
            }
          }, 3000);
        };
      } catch (err) {
        setError("Failed to establish SSE connection");
        setConnectionStatus("disconnected");
      }
    };

    connectSSE();

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, []);

  return (
    <div style={{
      background: "rgba(255,255,255,0.05)",
      border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: "20px",
      padding: "20px",
      backdropFilter: "blur(12px)",
      marginTop: "30px",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "15px" }}>
        <h2 style={{ margin: 0, fontSize: "18px" }}>Live Event Feed</h2>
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

      {error && connectionStatus === "disconnected" ? (
        <div style={{ color: "#ff6666", padding: "10px", fontSize: "14px" }}>{error}</div>
      ) : events.length === 0 ? (
        <div style={{ color: "#888", padding: "10px", fontSize: "14px" }}>Waiting for events...</div>
      ) : (
        <div style={{
          position: "relative",
          height: "280px",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          backgroundColor: "rgba(255,255,255,0.01)",
          border: "1px solid rgba(255,255,255,0.05)",
          borderRadius: "8px",
          padding: "12px",
        }}>
          {events.map((event) => {
            const eventId = event.id || `${event.timestamp}-${event.type}`;
            return (
              <div
                key={eventId}
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.05)",
                  borderRadius: "6px",
                  padding: "10px",
                  fontSize: "12px",
                  flexShrink: 0,
                  animation: "fadeIn 0.3s ease-in"
                }}
              >
                <div style={{
                  fontWeight: "bold",
                  color: "#00ccff",
                  marginBottom: "3px",
                  fontSize: "11px",
                  textTransform: "none",
                  letterSpacing: "0.5px",
                }}>
                  {formatEventTypeLabel(event.type)}
                </div>
                <div style={{ color: "#bbb", wordBreak: "break-word", lineHeight: "1.4" }}>
                  {formatEventMessage(event.message)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-5px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
