"use client";

import { useEffect, useState } from "react";
import { EVENTS_STREAM_URL } from "../lib/api/config";

interface WebsiteEvent {
  id: string;
  website: string;
  companyName?: string;
  industry?: string;
  status: "discovered" | "validating" | "email_found" | "analyzing" | "approved" | "rejected";
  timestamp: number;
}

const MAX_WEBSITES_TO_DISPLAY = 20;

export default function WebsiteFeed() {
  const [websites, setWebsites] = useState<WebsiteEvent[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");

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

            // Process website-related events
            let websiteEvent: WebsiteEvent | null = null;

            switch (data.type) {
              case "LEAD_DISCOVERED":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  companyName: data.data?.companyName,
                  industry: data.data?.industry,
                  status: "discovered",
                  timestamp: data.timestamp,
                };
                break;
              case "CONTACT_VALIDATION":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "validating",
                  timestamp: data.timestamp,
                };
                break;
              case "CONTACT_EMAIL_FOUND":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "email_found",
                  timestamp: data.timestamp,
                };
                break;
              case "ANALYSIS_STARTED":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "analyzing",
                  timestamp: data.timestamp,
                };
                break;
              case "ANALYSIS_COMPLETED":
              case "INTELLIGENCE_SUMMARY":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "analyzing",
                  timestamp: data.timestamp,
                };
                break;
              case "OUTREACH_INITIATED":
              case "LEAD_ACCEPTED":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "approved",
                  timestamp: data.timestamp,
                };
                break;
              case "OUTREACH_REJECTED":
              case "LEAD_REJECTED":
                websiteEvent = {
                  id: data.id,
                  website: data.data?.website || "Unknown",
                  status: "rejected",
                  timestamp: data.timestamp,
                };
                break;
            }

            if (websiteEvent) {
              setWebsites(prev => {
                // Update existing or add new
                const existing = prev.find(w => w.website === websiteEvent!.website);
                if (existing) {
                  return prev.map(w =>
                    w.website === websiteEvent!.website
                      ? { ...websiteEvent }
                      : w
                  ).sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_WEBSITES_TO_DISPLAY);
                }
                return [...prev, websiteEvent]
                  .sort((a, b) => b.timestamp - a.timestamp)
                  .slice(0, MAX_WEBSITES_TO_DISPLAY);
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

  const getStatusColor = (status: WebsiteEvent["status"]) => {
    switch (status) {
      case "discovered": return "#ffaa00";
      case "validating": return "#00ccff";
      case "email_found": return "#00ff99";
      case "analyzing": return "#9966ff";
      case "approved": return "#00ff66";
      case "rejected": return "#ff6666";
      default: return "#888";
    }
  };

  const getStatusLabel = (status: WebsiteEvent["status"]) => {
    switch (status) {
      case "discovered": return "🔍 Discovered";
      case "validating": return "📧 Validating";
      case "email_found": return "✉️ Email Found";
      case "analyzing": return "📊 Analyzing";
      case "approved": return "✅ Approved";
      case "rejected": return "❌ Rejected";
      default: return status;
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
        <h2 style={{ margin: 0, fontSize: "18px" }}>Live Website Feed</h2>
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

      {websites.length === 0 ? (
        <div style={{ color: "#888", padding: "10px", fontSize: "14px" }}>
          Waiting for website discoveries...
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
          {websites.map((website) => (
            <div
              key={website.id}
              style={{
                background: "rgba(255,255,255,0.03)",
                border: `1px solid ${getStatusColor(website.status)}40`,
                borderRadius: "6px",
                padding: "10px",
                fontSize: "12px",
                animation: "fadeIn 0.3s ease-in",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontWeight: "bold",
                  color: getStatusColor(website.status),
                  marginBottom: "3px",
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                }}>
                  {getStatusLabel(website.status)}
                </div>
                <div style={{ 
                  color: "#bbb", 
                  wordBreak: "break-word", 
                  lineHeight: "1.4",
                  fontSize: "13px"
                }}>
                  {website.companyName || website.website}
                </div>
                {website.companyName && (
                  <div style={{ color: "#888", fontSize: "11px", marginTop: "2px" }}>
                    {website.website}
                  </div>
                )}
              </div>
              <div style={{ 
                color: "#666", 
                fontSize: "10px", 
                marginLeft: "10px",
                whiteSpace: "nowrap"
              }}>
                {new Date(website.timestamp).toLocaleTimeString()}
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