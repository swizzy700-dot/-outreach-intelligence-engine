"use client";

type Props = {
  followUpCount: number;
  followUpByStep: Record<string, number>;
  hasBackendFollowUpData: boolean;
};

export default function FollowUpSummaryCard({
  followUpCount,
  followUpByStep,
  hasBackendFollowUpData,
}: Props) {
  const stepEntries = Object.entries(followUpByStep);

  return (
    <div
      style={{
        background: "rgba(255,255,255,0.05)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: "20px",
        padding: "22px",
        backdropFilter: "blur(12px)",
        height: "100%",
        boxSizing: "border-box",
      }}
    >
      <h3 style={{ marginBottom: "15px" }}>Follow-up Summary</h3>

      {!hasBackendFollowUpData ? (
        <p style={{ color: "#888", fontSize: "13px", margin: 0 }}>No Data Yet</p>
      ) : (
        <>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#00ccff" }}>
            {followUpCount}
          </div>
          <p style={{ color: "#888", fontSize: "12px", marginTop: "6px" }}>
            Follow-up signals from engine logs
          </p>
          {stepEntries.length > 0 ? (
            <div style={{ marginTop: "12px", fontSize: "12px", color: "#bbb" }}>
              {stepEntries.map(([step, count]) => (
                <div key={step}>
                  {step}: {count}
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: "#888", fontSize: "12px", marginTop: "10px" }}>
              No stage distribution yet
            </p>
          )}
        </>
      )}
    </div>
  );
}
