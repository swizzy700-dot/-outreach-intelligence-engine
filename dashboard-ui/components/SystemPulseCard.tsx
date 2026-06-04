"use client";

import type { SystemLifecycle } from "../lib/api/engine-state";

type Props = {
  lifecycle: SystemLifecycle;
  apiConnected: boolean;
  campaignRunning: boolean;
  eventState: string | null;
};

export default function SystemPulseCard({
  lifecycle,
  apiConnected,
  campaignRunning,
  eventState,
}: Props) {
  const isOnline = lifecycle === "ONLINE";
  const indicatorColor =
    lifecycle === "ONLINE"
      ? "#00ff99"
      : lifecycle === "CONNECTING"
        ? "#ffaa00"
        : lifecycle === "PAUSED"
          ? "#00ccff"
          : "#ff6666";

  return (
    <div
      style={{
        background: "rgba(255,255,255,0.05)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: "20px",
        padding: "25px",
        backdropFilter: "blur(12px)",
      }}
    >
      <h3 style={{ marginBottom: "15px" }}>System Pulse</h3>

      <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px" }}>
        <div
          className={isOnline ? "engine-pulse-dot" : undefined}
          style={{
            width: "14px",
            height: "14px",
            borderRadius: "50%",
            backgroundColor: indicatorColor,
            boxShadow: isOnline ? `0 0 12px ${indicatorColor}` : "none",
          }}
        />
        <div
          style={{
            fontSize: "22px",
            fontWeight: "bold",
            color: indicatorColor,
          }}
        >
          {lifecycle}
        </div>
      </div>

      <div style={{ fontSize: "13px", color: "#aaa", lineHeight: 1.7 }}>
        <div>
          API:{" "}
          <span style={{ color: apiConnected ? "#00ff99" : "#ff6666" }}>
            {apiConnected ? "connected" : "disconnected"}
          </span>
        </div>
        <div>
          Campaign:{" "}
          <span style={{ color: campaignRunning ? "#00ff99" : "#888" }}>
            {campaignRunning ? "running" : "stopped"}
          </span>
        </div>
        <div>
          Engine phase:{" "}
          <span style={{ color: "#ccc" }}>{eventState ?? "No Data Yet"}</span>
        </div>
      </div>
    </div>
  );
}
