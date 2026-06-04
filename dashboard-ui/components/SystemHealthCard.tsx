"use client";

import type { QueueState } from "../lib/api/client";

type Props = {
  emailsSent: number;
  emailsFailed: number;
  leadFlowCount: number;
  queue: QueueState | null;
};

function formatRate(sent: number, failed: number): string {
  const total = sent + failed;
  if (total === 0) {
    return "No Data Yet";
  }
  return `${((sent / total) * 100).toFixed(1)}%`;
}

export default function SystemHealthCard({
  emailsSent,
  emailsFailed,
  leadFlowCount,
  queue,
}: Props) {
  const successRate = formatRate(emailsSent, emailsFailed);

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
      <h3 style={{ marginBottom: "15px" }}>System Health</h3>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: "10px",
          fontSize: "13px",
        }}
      >
        <div>
          <div style={{ color: "#888" }}>Emails sent</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: "#00ff99" }}>
            {queue ? queue.completedJobs : emailsSent}
          </div>
        </div>
        <div>
          <div style={{ color: "#888" }}>Emails failed</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: "#ff6666" }}>
            {queue ? queue.failedJobs : emailsFailed}
          </div>
        </div>
        <div>
          <div style={{ color: "#888" }}>Lead flow</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: "#00ccff" }}>
            {leadFlowCount}
          </div>
        </div>
        <div>
          <div style={{ color: "#888" }}>Success rate</div>
          <div style={{ fontSize: "20px", fontWeight: "bold", color: "#fff" }}>
            {successRate}
          </div>
        </div>
      </div>

      <div style={{ marginTop: "14px", fontSize: "12px", color: "#888" }}>
        Queue — pending: {queue?.pendingJobs ?? "No Data Yet"} | running:{" "}
        {queue?.runningJobs ?? "No Data Yet"} | completed:{" "}
        {queue?.completedJobs ?? "No Data Yet"}
      </div>
    </div>
  );
}
