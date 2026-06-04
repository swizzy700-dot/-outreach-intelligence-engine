"use client";

import { useEffect, useState } from "react";
import { EVENTS_STREAM_URL } from "../lib/api/config";
import { getQueueState } from "../lib/api/client";

interface QueueState {
  isRunning: boolean;
  totalJobs: number;
  pendingJobs: number;
  runningJobs: number;
  completedJobs: number;
  failedJobs: number;
}

export default function QueueMetrics() {
  const [queueState, setQueueState] = useState<QueueState>({
    isRunning: false,
    totalJobs: 0,
    pendingJobs: 0,
    runningJobs: 0,
    completedJobs: 0,
    failedJobs: 0,
  });
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");

  useEffect(() => {
    let eventSource: EventSource | null = null;

    const fetchInitialData = async () => {
      try {
        const state = await getQueueState();
        setQueueState(state);
      } catch (err) {
        console.error("Failed to fetch initial queue state:", err);
      }
    };

    const connectSSE = () => {
      setConnectionStatus("connecting");
      
      try {
        eventSource = new EventSource(EVENTS_STREAM_URL);

        eventSource.onopen = () => {
          setConnectionStatus("connected");
          fetchInitialData();
        };

        eventSource.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            
            if (data.type === "connected") {
              fetchInitialData();
              return;
            }

            // Update queue state based on events
            if (data.type === "EMAIL_SENT") {
              setQueueState(prev => ({
                ...prev,
                completedJobs: prev.completedJobs + 1,
                runningJobs: Math.max(0, prev.runningJobs - 1),
              }));
            } else if (data.type === "EMAIL_FAILED") {
              setQueueState(prev => ({
                ...prev,
                failedJobs: prev.failedJobs + 1,
                runningJobs: Math.max(0, prev.runningJobs - 1),
              }));
            } else if (data.type === "EMAIL_QUEUED") {
              setQueueState(prev => ({
                ...prev,
                pendingJobs: prev.pendingJobs + 1,
                totalJobs: prev.totalJobs + 1,
              }));
            } else if (data.type === "OUTREACH_INITIATED") {
              setQueueState(prev => ({
                ...prev,
                pendingJobs: prev.pendingJobs + 1,
                totalJobs: prev.totalJobs + 1,
              }));
            } else if (data.type === "WORKER_STATUS") {
              const isProcessing = data.data?.state === "running" ||
                                  data.data?.state === "processing" ||
                                  data.data?.state === "DISCOVERING" ||
                                  data.data?.state === "ANALYZING";
              setQueueState(prev => ({
                ...prev,
                isRunning: isProcessing,
              }));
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

  const totalProcessed = queueState.completedJobs + queueState.failedJobs;
  const successRate = totalProcessed > 0 ? (queueState.completedJobs / totalProcessed) * 100 : 0;
  const queueUtilization = queueState.totalJobs > 0 ? (totalProcessed / queueState.totalJobs) * 100 : 0;

  return (
    <div style={{
      background: "rgba(255,255,255,0.05)",
      border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: "20px",
      padding: "20px",
      backdropFilter: "blur(12px)",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <h2 style={{ margin: 0, fontSize: "18px" }}>Queue & Provider Metrics</h2>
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

      {/* Queue Status Grid */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(4, 1fr)",
        gap: "12px",
        marginBottom: "20px",
      }}>
        <div style={{
          background: "rgba(255,170,0,0.1)",
          border: "1px solid rgba(255,170,0,0.2)",
          borderRadius: "12px",
          padding: "15px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "32px", fontWeight: "bold", color: "#ffaa00" }}>{queueState.pendingJobs}</div>
          <div style={{ fontSize: "12px", color: "#888", marginTop: "4px" }}>Pending</div>
          {queueState.pendingJobs > 0 && (
            <div style={{ 
              width: "100%", 
              height: "4px", 
              background: "rgba(255,170,0,0.2)", 
              borderRadius: "2px", 
              marginTop: "8px",
              overflow: "hidden"
            }}>
              <div style={{
                width: "100%",
                height: "100%",
                background: "#ffaa00",
                animation: "progress 2s ease-in-out infinite"
              }} />
            </div>
          )}
        </div>

        <div style={{
          background: "rgba(0,204,255,0.1)",
          border: "1px solid rgba(0,204,255,0.2)",
          borderRadius: "12px",
          padding: "15px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "32px", fontWeight: "bold", color: "#00ccff" }}>{queueState.runningJobs}</div>
          <div style={{ fontSize: "12px", color: "#888", marginTop: "4px" }}>Running</div>
          {queueState.runningJobs > 0 && (
            <div style={{ 
              width: "100%", 
              height: "4px", 
              background: "rgba(0,204,255,0.2)", 
              borderRadius: "2px", 
              marginTop: "8px",
              overflow: "hidden"
            }}>
              <div style={{
                width: "100%",
                height: "100%",
                background: "#00ccff",
                animation: "progress 1.5s ease-in-out infinite"
              }} />
            </div>
          )}
        </div>

        <div style={{
          background: "rgba(0,255,102,0.1)",
          border: "1px solid rgba(0,255,102,0.2)",
          borderRadius: "12px",
          padding: "15px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "32px", fontWeight: "bold", color: "#00ff66" }}>{queueState.completedJobs}</div>
          <div style={{ fontSize: "12px", color: "#888", marginTop: "4px" }}>Completed</div>
        </div>

        <div style={{
          background: "rgba(255,102,102,0.1)",
          border: "1px solid rgba(255,102,102,0.2)",
          borderRadius: "12px",
          padding: "15px",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "32px", fontWeight: "bold", color: "#ff6666" }}>{queueState.failedJobs}</div>
          <div style={{ fontSize: "12px", color: "#888", marginTop: "4px" }}>Failed</div>
        </div>
      </div>

      {/* Performance Metrics */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, 1fr)",
        gap: "12px"
      }}>
        <div style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(255,255,255,0.05)",
          borderRadius: "8px",
          padding: "12px"
        }}>
          <div style={{ fontSize: "11px", color: "#888", marginBottom: "4px" }}>Success Rate</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: successRate >= 80 ? "#00ff66" : successRate >= 50 ? "#ffaa00" : "#ff6666" }}>
            {successRate.toFixed(1)}%
          </div>
        </div>

        <div style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(255,255,255,0.05)",
          borderRadius: "8px",
          padding: "12px"
        }}>
          <div style={{ fontSize: "11px", color: "#888", marginBottom: "4px" }}>Queue Utilization</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: "#00ccff" }}>
            {queueUtilization.toFixed(1)}%
          </div>
        </div>
      </div>

      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes progress {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
      `}</style>
    </div>
  );
}