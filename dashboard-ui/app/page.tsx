"use client";

import { useEffect, useState } from "react";
import EventFeed from "../components/EventFeed";


import {
  startCampaign,
  stopCampaign,
  getLogs,
  getStatus,
  getEventEmitterState,
  getQueueState,
} from "../lib/api/client";

type StatusType = "ready" | "idle" | "running" | "stopped" | "completed" | "no_leads";



export default function Page() {
  const [logs, setLogs] = useState<string[]>([]);
  const [status, setStatus] = useState<StatusType>("idle");
  const [loading, setLoading] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState("United States");
  const [selectedCity, setSelectedCity] = useState("");
  const [selectedIndustries, setSelectedIndustries] = useState(["plumbing"]);
  
  // Enhanced state tracking
  const [engineStatus, setEngineStatus] = useState<"READY" | "RUNNING" | "IDLE" | "STOPPED" | "COMPLETED" | "NO_LEADS" | "ERROR">("READY");
  const [campaignState, setCampaignState] = useState<"STARTED" | "PROCESSING" | "COMPLETED" | "WAITING_FOR_DATA">("WAITING_FOR_DATA");
  const [leadFlowCount, setLeadFlowCount] = useState(0);
  const [lastProcessed, setLastProcessed] = useState<string>("");

  // 🔄 Live polling
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        // Batch all 4 API calls in parallel
        const [statusResponse, logsResponse, eventEmitterState, queueState] = await Promise.all([
          getStatus(),
          getLogs(),
          getEventEmitterState(),
          getQueueState(),
        ]);

        // Single state update (reduces renders from 4 to 1)
        setStatus(statusResponse.status);
        setLogs(logsResponse.logs || []);

        // Update enhanced state variables from event emitter
        setEngineStatus(
          statusResponse.status === "running"
            ? "RUNNING"
            : statusResponse.status === "ready"
            ? "READY"
            : statusResponse.status === "stopped"
            ? "STOPPED"
            : statusResponse.status === "completed"
            ? "COMPLETED"
            : statusResponse.status === "no_leads"
            ? "NO_LEADS"
            : "IDLE"
        );

        if (eventEmitterState?.state) {
          const normalized = eventEmitterState.state.toUpperCase();
          setCampaignState(
            normalized === "RUNNING" || normalized === "DISCOVERING" || normalized === "ANALYZING" || normalized === "SENDING_OUTREACH" || normalized === "SEARCH_STARTED"
              ? "PROCESSING"
              : normalized === "STOPPED" || normalized === "COMPLETED"
              ? "COMPLETED"
              : "WAITING_FOR_DATA"
          );
        }

        // Update lead flow count from queue state
        if (queueState) {
          setLeadFlowCount(queueState.totalJobs);
        }

        // Update last processed from logs (find last lead processing log)
        if (logsResponse.logs && logsResponse.logs.length > 0) {
          const lastLeadLog = logsResponse.logs
            .slice()
            .reverse()
            .find(log => log.includes("EMAIL_QUEUED") || log.includes("PROCESSED"));
          if (lastLeadLog) {
            // Extract website from log
            const match = lastLeadLog.match(/https?:\/\/[^\s]+/);
            if (match) {
              setLastProcessed(match[0]);
            }
          }
        }
      } catch (error) {
        console.error("Dashboard polling error:", error);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, []);

  // ▶ Start Campaign
  const handleStart = async () => {
    try {
      setLoading(true);

      await startCampaign({
        country: selectedCountry,
        city: selectedCity || undefined,
        industries: selectedIndustries,
        keywords: ["services"],
        maxLeads: 200,
      });
    } catch (error) {
      console.error("Start campaign failed:", error);
    } finally {
      setLoading(false);
    }
  };

  // ⏹ Stop Campaign
  const handleStop = async () => {
    try {
      setLoading(true);

      await stopCampaign();
    } catch (error) {
      console.error("Stop campaign failed:", error);
    } finally {
      setLoading(false);
    }
  };

  const statusColor =
    status === "running"
      ? "#00ff99"
      : status === "ready"
      ? "#00ccff"
      : status === "stopped"
      ? "#ff9900"
      : status === "completed"
      ? "#00ccff"
      : status === "no_leads"
      ? "#ffaa00"
      : "#777";
      
  const engineStatusColor =
    engineStatus === "RUNNING"
      ? "#00ff99"
      : engineStatus === "READY"
      ? "#00ccff"
      : engineStatus === "STOPPED"
      ? "#ff9900"
      : engineStatus === "COMPLETED"
      ? "#00ccff"
      : engineStatus === "NO_LEADS"
      ? "#ffaa00"
      : engineStatus === "ERROR"
      ? "#ff3333"
      : "#777";
      
  const campaignStateColor =
    campaignState === "STARTED"
      ? "#00ff99"
      : campaignState === "PROCESSING"
      ? "#00ccff"
      : campaignState === "COMPLETED"
      ? "#00ff66"
      : campaignState === "WAITING_FOR_DATA"
      ? "#ffaa00"
      : "#777";

  return (
    <main
      style={{
        minHeight: "100vh",
        background:
          "radial-gradient(circle at top, #111827 0%, #050505 60%)",
        color: "white",
        padding: "40px",
        fontFamily: "Arial, sans-serif",
      }}
    >
      {/* HEADER */}
      <div
        style={{
          marginBottom: "40px",
        }}
      >
        <h1
          style={{
            fontSize: "42px",
            marginBottom: "10px",
            fontWeight: "bold",
          }}
        >
          SmartWorld
        </h1>

        <p
          style={{
            color: "#999",
            fontSize: "16px",
          }}
        >
          Website Intelligence & Outreach Infrastructure
        </p>
      </div>

      {/* TOP GRID */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: "20px",
          marginBottom: "30px",
        }}
      >
        {/* ENGINE STATUS CARD */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "20px",
            padding: "25px",
            backdropFilter: "blur(12px)",
          }}
        >
          <h3 style={{ marginBottom: "15px" }}>Engine Status</h3>

          <div
            style={{
              fontSize: "24px",
              fontWeight: "bold",
              color: engineStatusColor,
              marginBottom: "8px",
            }}
          >
            ● {engineStatus}
          </div>

          <p
            style={{
              marginTop: "8px",
              color: "#aaa",
              fontSize: "14px",
            }}
          >
            Campaign engine state
          </p>
        </div>

        {/* CAMPAIGN STATE CARD */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "20px",
            padding: "25px",
            backdropFilter: "blur(12px)",
          }}
        >
          <h3 style={{ marginBottom: "15px" }}>Campaign State</h3>

          <div
            style={{
              fontSize: "24px",
              fontWeight: "bold",
              color: campaignStateColor,
              marginBottom: "8px",
            }}
          >
            ● {campaignState}
          </div>

          <p
            style={{
              marginTop: "8px",
              color: "#aaa",
              fontSize: "14px",
            }}
          >
            Current campaign phase
          </p>
        </div>

        {/* LEAD FLOW CARD */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "20px",
            padding: "25px",
            backdropFilter: "blur(12px)",
          }}
        >
          <h3 style={{ marginBottom: "15px" }}>Lead Flow</h3>

          <div
            style={{
              fontSize: "24px",
              fontWeight: "bold",
              color: "#00ccff",
              marginBottom: "8px",
            }}
          >
            {leadFlowCount} Active
          </div>

          <p
            style={{
              marginTop: "8px",
              color: "#aaa",
              fontSize: "14px",
            }}
          >
            Last: {lastProcessed || "Never"}
          </p>
        </div>

        {/* CAMPAIGN CONTROL */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "20px",
            padding: "25px",
            backdropFilter: "blur(12px)",
          }}
        >
          <h3 style={{ marginBottom: "20px" }}>Campaign Controls</h3>

          {/* TARGETING CONTROLS */}
          <div style={{ marginBottom: "20px" }}>
            <label style={{ display: "block", marginBottom: "8px", color: "#ccc" }}>Country:</label>
            <input
              type="text"
              list="countries"
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              placeholder="Search or select country..."
              style={{
                width: "100%",
                padding: "8px",
                background: "rgba(255,255,255,0.1)",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "8px",
                color: "white",
                marginBottom: "12px"
              }}
            />
            <datalist id="countries">
              <option value="United States" />
              <option value="Canada" />
              <option value="United Kingdom" />
              <option value="Australia" />
              <option value="Germany" />
              <option value="France" />
              <option value="South Africa" />
              <option value="India" />
              <option value="Brazil" />
              <option value="Japan" />
              <option value="Mexico" />
              <option value="Spain" />
              <option value="Italy" />
              <option value="Netherlands" />
              <option value="Singapore" />
              <option value="New Zealand" />
            </datalist>

            <label style={{ display: "block", marginBottom: "8px", color: "#ccc" }}>City (Optional):</label>
            <input
              type="text"
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              placeholder="e.g., New York, London, Tokyo"
              style={{
                width: "100%",
                padding: "8px",
                background: "rgba(255,255,255,0.1)",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "8px",
                color: "white",
                marginBottom: "12px"
              }}
            />

            <label style={{ display: "block", marginBottom: "8px", color: "#ccc" }}>Industries:</label>
            <div style={{ position: "relative", marginBottom: "16px" }}>
              <input
                type="text"
                list="industries"
                value={selectedIndustries.join(', ')}
                onChange={(e) => {
                  const industries = e.target.value.split(',').map(i => i.trim()).filter(i => i);
                  setSelectedIndustries([...new Set(industries)]);
                }}
                placeholder="Search or type industries (e.g., plumbing, dental, restaurant)..."
                style={{
                  width: "100%",
                  padding: "8px",
                  background: "rgba(255,255,255,0.1)",
                  border: "1px solid rgba(255,255,255,0.2)",
                  borderRadius: "8px",
                  color: "white",
                  fontSize: "14px"
                }}
              />
              <datalist id="industries">
                {["plumbing", "dentist", "restaurant", "electrician", "landscaping", "cleaning", 
                  "hvac", "roofing", "painting", "carpentry", "flooring", 
                  "moving", "junk-removal", "pest-control", "insulation",
                  "accounting", "legal", "marketing", "consulting", "it-services", "web-design",
                  "photography", "catering", "bakery", "fitness", "salon", "spa",
                  "automotive", "mechanic", "body-shop", "car-wash", "towing",
                  "construction", "remodeling", "architecture", "engineering", "surveying",
                  "retail", "ecommerce", "wholesale", "manufacturing", "distribution",
                  "healthcare", "medical", "pharmacy", "dental", "chiropractic", "physiotherapy",
                  "education", "tutoring", "training", "courses", "school", "university",
                  "real-estate", "property-management", "rental", "apartment", "commercial",
                  "insurance", "finance", "banking", "investment", "tax-services",
                  "transportation", "logistics", "shipping", "delivery", "warehouse",
                  "hospitality", "hotel", "bar", "cafe", "event-planning",
                  "entertainment", "music", "gaming", "cinema", "theater", "events",
                  "technology", "software", "app-development", "cybersecurity", "cloud-services", "data-analytics",
                  "non-profit", "charity", "foundation", "community", "volunteer", "fundraising"].map((industry) => (
                  <option key={industry} value={industry} />
                ))}
              </datalist>
              <div style={{ 
                position: "absolute", 
                right: "10px", 
                top: "50%", 
                transform: "translateY(-50%)", 
                color: "#666", 
                fontSize: "12px",
                pointerEvents: "none"
              }}>
                💡
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "12px" }}>
            <button
              onClick={handleStart}
              disabled={loading}
              style={{
                flex: 1,
                padding: "14px",
                borderRadius: "12px",
                border: "none",
                background: "#00cc88",
                color: "black",
                fontWeight: "bold",
                cursor: "pointer",
              }}
            >
              {loading ? "Loading..." : "Start"}
            </button>

            <button
              onClick={handleStop}
              disabled={loading}
              style={{
                flex: 1,
                padding: "14px",
                borderRadius: "12px",
                border: "none",
                background: "#ff4444",
                color: "white",
                fontWeight: "bold",
                cursor: "pointer",
              }}
            >
              Stop
            </button>
          </div>
        </div>

        {/* AI STATUS */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "20px",
            padding: "25px",
            backdropFilter: "blur(12px)",
          }}
        >
          <h3 style={{ marginBottom: "15px" }}>Automation Infrastructure</h3>

          <div
            style={{
              fontSize: "18px",
              color: "#00ccff",
            }}
          >
            Outreach Pipeline Operational
          </div>

          <p
            style={{
              marginTop: "12px",
              color: "#aaa",
            }}
          >
            Website analysis, decision routing, and campaign execution
          </p>
        </div>
      </div>

      {/* LIVE TERMINAL */}
      <div
        style={{
          background: "#020202",
          border: "1px solid #222",
          borderRadius: "20px",
          padding: "20px",
          boxShadow: "0 0 40px rgba(0,255,150,0.08)",
          marginTop: "30px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginBottom: "15px",
            alignItems: "center",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "18px" }}>📜 Live Intelligence Logs</h2>

          <div
            style={{
              color: "#00ff99",
              fontSize: "12px",
              fontWeight: "bold",
              letterSpacing: "1px",
            }}
          >
            ● LIVE STREAM
          </div>
        </div>

        <div
          style={{
            position: "relative",
            height: "350px",
            backgroundColor: "#010101",
            border: "1px solid rgba(0,255,150,0.1)",
            borderRadius: "8px",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <pre
            style={{
              color: "#00ff99",
              overflow: "auto",
              whiteSpace: "pre-wrap",
              wordWrap: "break-word",
              fontSize: "13px",
              lineHeight: "1.5",
              margin: 0,
              padding: "15px",
              flex: 1,
              fontFamily: "'Courier New', monospace",
            }}
          >
            {logs.length > 0
              ? logs.join("\n")
              : "Waiting for campaign activity..."}
          </pre>
        </div>
      </div>
{/* LIVE EVENT FEED */}
<div
  style={{
    marginTop: "30px",
  }}
>
  <EventFeed />
</div>

    </main>
  );
}