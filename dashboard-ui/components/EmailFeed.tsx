"use client";

import { useEffect, useState } from "react";
import { EVENTS_STREAM_URL } from "../lib/api/config";

interface EmailEvent {
  id: string;
  email: string;
  website: string;
  status: "queued" | "sent" | "failed";
  quality_score?: number;
  timestamp: number;
  error?: string;
}

const MAX_EMAILS_TO_DISPLAY = 25;

export default function EmailFeed() {
  const [emails, setEmails] = useState<EmailEvent[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [stats, setStats] = useState({ sent: 0, failed: 0, queued: 0 });

  useEffect(() => {
    let eventSource: EventSource | null = null;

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
            
            // Handle connection confirmation
            if (data.type === "connected") {
              return;
            }

            // Process email-related events
            
let emailEvent: EmailEvent | null = null;

switch (data.type) {
  case "EMAIL_SENT":
  case "EMAIL_SENT_SUCCESS":
    emailEvent = {
      id: data.id,
      email: data.data?.email ?? data.email ?? "Unknown",
      website: data.data?.website ?? data.website ?? "Unknown",
      status: "sent",
      quality_score: data.data?.quality_score,
      timestamp: data.timestamp ?? Date.now(),
    };
    break;

  case "EMAIL_FAILED":
    emailEvent = {
      id: data.id,
      email: data.data?.email ?? data.email ?? "Unknown",
      website: data.data?.website ?? data.website ?? "Unknown",
      status: "failed",
      error: data.data?.reason ?? "Unknown error",
      timestamp: data.timestamp ?? Date.now(),
    };
    break;

  case "OUTREACH_INITIATED":
  case "EMAIL_QUEUED":
    emailEvent = {
      id: data.id,
      email: data.data?.email ?? data.email ?? "Queued",
      website: data.data?.website ?? data.website ?? "Unknown",
      status: "queued",
      quality_score: data.data?.quality_score,
      timestamp: data.timestamp ?? Date.now(),
    };
    break;

  case "EMAIL_DISPATCHED": // IMPORTANT FIX YOU WERE MISSING
    emailEvent = {
      id: data.id,
      email: data.data?.email ?? data.email ?? "Unknown",
      website: data.data?.website ?? data.website ?? "Unknown",
      status: "sent",
      quality_score: data.data?.quality_score,
      timestamp: data.timestamp ?? Date.now(),
    };
    break;
}

            if (emailEvent) {
              setEmails(prev => {
                // Remove any existing entry for this website to avoid duplicates
                const filtered = prev.filter(e => e.website !== emailEvent!.website);
                return [...prev, emailEvent]
  .sort((a, b) => b.timestamp - a.timestamp)
  .slice(0, MAX_EMAILS_TO_DISPLAY);
              });

              // Update stats
             setEmails(prev => {
  const filtered = prev.filter(e => e.website !== emailEvent!.website);

  const updated = [...filtered, emailEvent]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_EMAILS_TO_DISPLAY);

  const sent = updated.filter(e => e.status === "sent").length;
  const failed = updated.filter(e => e.status === "failed").length;
  const queued = updated.filter(e => e.status === "queued").length;

  setStats({ sent, failed, queued });

  return updated;
}); 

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

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, []);

  const getStatusColor = (status: EmailEvent["status"]) => {
    switch (status) {
      case "sent": return "#00ff66";
      case "failed": return "#ff6666";
      case "queued": return "#ffaa00";
      default: return "#888";
    }
  };

  const getStatusIcon = (status: EmailEvent["status"]) => {
    switch (status) {
      case "sent": return "✅";
      case "failed": return "❌";
      case "queued": return "⏳";
      default: return "📧";
    }
  };

  return (
    <div style={{
      background: "rgba(255,255,255,0.05)",
      border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: "20px",
      padding: "20px",
      backdropFilter: "blur(12px)",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "15px" }}>
        <h2 style={{ margin: 0, fontSize: "18px" }}>Email Dispatch Feed</h2>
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

      {/* Stats Bar */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(3, 1fr)",
        gap: "10px",
        marginBottom: "15px",
      }}>
        <div style={{
          background: "rgba(0,255,102,0.1)",
          border: "1px solid rgba(0,255,102,0.2)",
          borderRadius: "8px",
          padding: "10px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#00ff66" }}>{stats.sent}</div>
          <div style={{ fontSize: "11px", color: "#888", marginTop: "4px" }}>Sent</div>
        </div>
        <div style={{
          background: "rgba(255,170,0,0.1)",
          border: "1px solid rgba(255,170,0,0.2)",
          borderRadius: "8px",
          padding: "10px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#ffaa00" }}>{stats.queued}</div>
          <div style={{ fontSize: "11px", color: "#888", marginTop: "4px" }}>Queued</div>
        </div>
        <div style={{
          background: "rgba(255,102,102,0.1)",
          border: "1px solid rgba(255,102,102,0.2)",
          borderRadius: "8px",
          padding: "10px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#ff6666" }}>{stats.failed}</div>
          <div style={{ fontSize: "11px", color: "#888", marginTop: "4px" }}>Failed</div>
        </div>
      </div>

      {emails.length === 0 ? (
        <div style={{ color: "#888", padding: "10px", fontSize: "14px" }}>
          Waiting for email activity...
        </div>
      ) : (
        <div style={{
          position: "relative",
          height: "300px",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          backgroundColor: "rgba(255,255,255,0.01)",
          border: "1px solid rgba(255,255,255,0.05)",
          borderRadius: "8px",
          padding: "12px",
        }}>
          {emails.map((email) => (
            <div
              key={email.id}
              style={{
                background: "rgba(255,255,255,0.03)",
                border: `1px solid ${getStatusColor(email.status)}40`,
                borderRadius: "6px",
                padding: "10px",
                fontSize: "12px",
                animation: "fadeIn 0.3s ease-in",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  marginBottom: "4px"
                }}>
                  <span style={{ fontSize: "14px" }}>{getStatusIcon(email.status)}</span>
                  <span style={{
                    fontWeight: "bold",
                    color: getStatusColor(email.status),
                    fontSize: "11px",
                    textTransform: "uppercase",
                    letterSpacing: "0.5px",
                  }}>
                    {email.status}
                  </span>
                  {email.quality_score !== undefined && (
                    <span style={{
                      background: "rgba(0,255,102,0.2)",
                      color: "#00ff66",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      fontSize: "10px",
                      fontWeight: "bold"
                    }}>
                      Score: {email.quality_score}
                    </span>
                  )}
                </div>
                <div style={{ 
                  color: "#bbb", 
                  wordBreak: "break-word", 
                  lineHeight: "1.4",
                  fontSize: "13px",
                  marginBottom: "2px"
                }}>
                  {email.email}
                </div>
                <div style={{ color: "#888", fontSize: "11px" }}>
                  {email.website}
                </div>
                {email.error && (
                  <div style={{ color: "#ff6666", fontSize: "11px", marginTop: "4px" }}>
                    Error: {email.error}
                  </div>
                )}
              </div>
              <div style={{ 
                color: "#666", 
                fontSize: "10px", 
                marginLeft: "10px",
                whiteSpace: "nowrap"
              }}>
                {new Date(email.timestamp).toLocaleTimeString()}
              </div>
            </div>
          ))}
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