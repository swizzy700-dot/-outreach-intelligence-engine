"use client";

import type { CampaignConfig } from "../lib/api/client";
import {
  isEngineSubsystemActive,
  type EngineSnapshot,
  type SystemLifecycle,
} from "../lib/api/engine-state";

type Props = {
  snapshot: EngineSnapshot | null;
  lifecycle: SystemLifecycle;
  apiConnected: boolean;
  engineActions: { start: boolean; pause: boolean; resume: boolean; stop: boolean };
  campaignActions: { start: boolean; stop: boolean };
  actionError: string | null;
  selectedCountry: string;
  selectedCity: string;
  selectedIndustries: string[];
  onCountryChange: (value: string) => void;
  onCityChange: (value: string) => void;
  onIndustriesChange: (value: string[]) => void;
  onStartEngine: () => void | Promise<void>;
  onPauseEngine: () => void | Promise<void>;
  onResumeEngine: () => void | Promise<void>;
  onStopEngine: () => void | Promise<void>;
  onStartCampaign: () => void | Promise<void>;
  onStopCampaign: () => void | Promise<void>;
};

const INDUSTRY_SUGGESTIONS = [
  "plumbing", "restaurant", "real estate", "law firm", "dental",
  "accounting", "roofing", "HVAC", "landscaping", "construction",
  "electrician", "auto repair", "gym", "spa", "photography",
  "marketing agency", "insurance", "mortgage", "veterinary", "optometry",
  "pharmacy", "cleaning service", "pest control", "moving company", "catering",
];

function invokeAction(handler: () => void | Promise<void>) {
  void Promise.resolve(handler());
}

function lifecycleColor(lifecycle: SystemLifecycle): string {
  switch (lifecycle) {
    case "ONLINE":
      return "#00ff99";
    case "PAUSED":
      return "#00ccff";
    case "CONNECTING":
      return "#ffaa00";
    default:
      return "#ff6666";
  }
}

function campaignPhaseLabel(snapshot: EngineSnapshot | null, lifecycle: SystemLifecycle): string {
  if (lifecycle === "OFFLINE") {
    return "OFFLINE";
  }
  if (!snapshot) {
    return "No Data Yet";
  }
  const event = snapshot.eventState?.toUpperCase() ?? "";
  if (
    snapshot.running &&
    (event === "DISCOVERING" ||
      event === "ANALYZING" ||
      event === "SENDING_OUTREACH" ||
      event === "SEARCH_STARTED" ||
      event === "RUNNING")
  ) {
    return "PROCESSING";
  }
  if (event === "STOPPED" || snapshot.campaignStatus === "stopped") {
    return "STOPPED";
  }
  if (snapshot.running) {
    return "STARTED";
  }
  return "WAITING";
}

function statusLabel(snapshot: EngineSnapshot | null, lifecycle: SystemLifecycle): string {
  if (lifecycle === "OFFLINE") {
    return "OFFLINE";
  }
  if (!snapshot) {
    return "No Data Yet";
  }

  // Check backend campaign status first — if campaign is running, always show active state
  if (snapshot.campaignStatus === "running") {
    const event = snapshot.eventState?.toUpperCase() ?? "";
    if (event.includes("DISCOVER")) {
      return "DISCOVERING";
    }
    if (event.includes("ANALYZING") || event.includes("SCORING") || event.includes("CONTACT") || event.includes("VALIDATING")) {
      return "PROCESSING";
    }
    if (event.includes("SENDING") || event.includes("EMAIL")) {
      return "ACTIVE";
    }
    // Campaign running but no specific event stage — show RUNNING
    return "RUNNING";
  }

  const event = snapshot.eventState?.toUpperCase() ?? "";
  if (event.includes("DISCOVER")) {
    return "DISCOVERING";
  }
  if (event.includes("ANALYZING") || event.includes("SCORING") || event.includes("CONTACT") || event.includes("VALIDATING")) {
    return "PROCESSING";
  }
  if (event.includes("SENDING") || event.includes("EMAIL") || snapshot.campaignRunning) {
    return "ACTIVE";
  }
  if (event.includes("READY") || event.includes("RUNNING")) {
    return "ACTIVE";
  }
  return snapshot.running ? "ACTIVE" : "WAITING";
}

function successRate(snapshot: EngineSnapshot | null): string {
  if (!snapshot?.queue) {
    const sent = snapshot?.emailsSent ?? 0;
    const failed = snapshot?.emailsFailed ?? 0;
    const total = sent + failed;
    if (total === 0) {
      return "No Data Yet";
    }
    return `${((sent / total) * 100).toFixed(1)}%`;
  }
  const sent = snapshot.queue.completedJobs;
  const failed = snapshot.queue.failedJobs;
  const total = sent + failed;
  if (total === 0) {
    return "No Data Yet";
  }
  return `${((sent / total) * 100).toFixed(1)}%`;
}

export default function UnifiedEngineCard({
  snapshot,
  lifecycle,
  apiConnected,
  engineActions,
  campaignActions,
  actionError,
  selectedCountry,
  selectedCity,
  selectedIndustries,
  onCountryChange,
  onCityChange,
  onIndustriesChange,
  onStartEngine,
  onPauseEngine,
  onResumeEngine,
  onStopEngine,
  onStartCampaign,
  onStopCampaign,
}: Props) {
  const color = lifecycleColor(lifecycle);
  const isOnline = lifecycle === "ONLINE";
  const subsystemsActive = isEngineSubsystemActive(lifecycle);
  const masterOffline = !subsystemsActive;
  const uiApiConnected = subsystemsActive && apiConnected;
  const isPaused = snapshot?.enginePaused === true;
  const engineState = masterOffline ? "off" : (snapshot?.engineState ?? "off");
  const engineReady = engineState === "ready";
  const engineOff = engineState === "off";
  const campaignRunning = subsystemsActive && snapshot?.campaignRunning === true;

  // Start Engine always clickable when master OFFLINE; other controls follow engine state
  const canStartEngine =
    !engineActions.start && (masterOffline || (apiConnected && engineOff));
  const canPauseEngine =
    subsystemsActive && apiConnected && engineReady && !engineActions.pause;
  const canResumeEngine =
    subsystemsActive && apiConnected && isPaused && !engineActions.resume;
  const canStopEngine =
    subsystemsActive && apiConnected && !engineOff && !engineActions.stop;

  const campaignCanStart =
    subsystemsActive && apiConnected && engineReady && !campaignRunning && !campaignActions.start;
  const campaignCanStop =
    subsystemsActive && apiConnected && campaignRunning && !campaignActions.stop;
  const industryInputValue = selectedIndustries.join(", ");
  const industrySearchTerm = industryInputValue.split(",").at(-1)?.trim().toLowerCase() ?? "";
  const filteredIndustrySuggestions = industrySearchTerm
    ? INDUSTRY_SUGGESTIONS.filter((industry) =>
        industry.toLowerCase().includes(industrySearchTerm) &&
        industry.toLowerCase() !== industrySearchTerm,
      ).slice(0, 8)
    : [];
  const selectIndustrySuggestion = (industry: string) => {
    const previousIndustries = selectedIndustries.slice(0, Math.max(selectedIndustries.length - 1, 0));
    onIndustriesChange([...new Set([...previousIndustries, industry])]);
  };

  const btnBase = {
    padding: "10px 12px",
    borderRadius: "10px",
    border: "none",
    fontWeight: "bold" as const,
    fontSize: "12px",
    cursor: "pointer" as const,
  };

  const inputStyle = {
    width: "100%",
    padding: "8px",
    background: "rgba(255,255,255,0.1)",
    border: "1px solid rgba(255,255,255,0.2)",
    borderRadius: "8px",
    color: "white",
    marginBottom: "10px",
  };

  return (
    <div
      style={{
        gridColumn: "1 / -1",
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: "20px",
        padding: "24px",
        backdropFilter: "blur(20px)",
        boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: "16px",
          marginBottom: "20px",
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              color: "#00ccff",
              fontSize: "13px",
              letterSpacing: "1px",
            }}
          >
            ENGINE STATUS
          </h3>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              marginTop: "10px",
            }}
          >
            <div
              className={isOnline ? "engine-pulse-dot" : undefined}
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "50%",
                backgroundColor: color,
                boxShadow: isOnline ? `0 0 10px ${color}` : "none",
              }}
            />
            <span
              style={{
                fontSize: "26px",
                fontWeight: "bold",
                color,
              }}
            >
              {lifecycle}
            </span>
          </div>
          <p style={{ margin: "8px 0 0", color: "rgba(255,255,255,0.5)", fontSize: "13px" }}>
            Campaign engine state · phase {campaignPhaseLabel(snapshot, lifecycle)}
          </p>
          <p style={{ margin: "4px 0 0", color: "rgba(255,255,255,0.45)", fontSize: "12px" }}>
            API:{" "}
            <span style={{ color: uiApiConnected ? "#00ff99" : "#ff6666" }}>
              {uiApiConnected ? "connected" : "disconnected"}
            </span>
            {" · "}
            Engine: {engineState}
            {" · "}
            Campaign: {snapshot?.campaignStatus ?? "No Data Yet"}
          </p>
          <p style={{ margin: "4px 0 0", color: "rgba(255,255,255,0.45)", fontSize: "12px" }}>
            Worker status: <strong>{statusLabel(snapshot, lifecycle)}</strong>
            {subsystemsActive && snapshot?.eventState ? ` · ${snapshot.eventState}` : ""}
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(90px, 1fr))",
            gap: "10px",
            minWidth: "280px",
            flex: "1 1 320px",
          }}
        >
          <Metric label="Sent" value={snapshot?.queue?.completedJobs ?? snapshot?.emailsSent ?? 0} />
          <Metric label="Failed" value={snapshot?.queue?.failedJobs ?? snapshot?.emailsFailed ?? 0} color="#ff6666" />
          <Metric label="Lead flow" value={snapshot?.leadFlowCount ?? 0} color="#00ccff" />
          <Metric label="Success" value={successRate(snapshot)} small />
        </div>
      </div>

      <div
        style={{
          borderTop: "1px solid rgba(255,255,255,0.08)",
          paddingTop: "16px",
          marginBottom: "16px",
        }}
      >
        <h4 style={{ margin: "0 0 12px", fontSize: "13px", color: "#ccc" }}>
          System Engine Control
        </h4>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onStartEngine);
            }}
            disabled={!canStartEngine}
            style={{
              ...btnBase,
              background: !canStartEngine ? "#444" : "#00cc88",
              color: "#000",
              cursor: !canStartEngine ? "not-allowed" : "pointer",
            }}
          >
            {engineActions.start ? "Starting…" : "Start Engine"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onPauseEngine);
            }}
            disabled={!canPauseEngine}
            style={{
              ...btnBase,
              background: !canPauseEngine ? "#444" : "#ffaa00",
              color: "#000",
              cursor: !canPauseEngine ? "not-allowed" : "pointer",
            }}
          >
            {engineActions.pause ? "Pausing…" : "Pause Engine"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onResumeEngine);
            }}
            disabled={!canResumeEngine}
            style={{
              ...btnBase,
              background: !canResumeEngine ? "#444" : "#00ccff",
              color: "#000",
              cursor: !canResumeEngine ? "not-allowed" : "pointer",
            }}
          >
            {engineActions.resume ? "Resuming…" : "Resume Engine"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onStopEngine);
            }}
            disabled={!canStopEngine}
            style={{
              ...btnBase,
              background: !canStopEngine ? "#444" : "#ff4444",
              color: "#fff",
              cursor: !canStopEngine ? "not-allowed" : "pointer",
            }}
          >
            {engineActions.stop ? "Stopping…" : "Stop Engine"}
          </button>
        </div>
        {masterOffline ? (
          <p style={{ margin: "10px 0 0", fontSize: "11px", color: "#ffaa00" }}>
            Engine offline — subsystems inactive. Click Start Engine to activate the cockpit.
          </p>
        ) : !apiConnected ? (
          <p style={{ margin: "10px 0 0", fontSize: "11px", color: "#ff6666" }}>
            Backend unreachable — controls are disabled until the API reconnects.
          </p>
        ) : engineOff ? (
          <p style={{ margin: "10px 0 0", fontSize: "11px", color: "#ffaa00" }}>
            Engine is off — Start Engine, then use Start Campaign when ready.
          </p>
        ) : engineReady && !campaignRunning ? (
          <p style={{ margin: "10px 0 0", fontSize: "11px", color: "#00ff99" }}>
            Engine ready — Start Campaign to begin outreach.
          </p>
        ) : isPaused ? (
          <p style={{ margin: "10px 0 0", fontSize: "11px", color: "#00ccff" }}>
            Engine paused — Resume to continue campaign activity.
          </p>
        ) : null}
      </div>

      <div
        style={{
          borderTop: "1px solid rgba(255,255,255,0.08)",
          paddingTop: "16px",
        }}
      >
        <h4 style={{ margin: "0 0 12px", fontSize: "13px", color: "#ccc" }}>
          Campaign Controls
        </h4>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "12px",
            marginBottom: "12px",
          }}
        >
          <div>
            <label style={{ display: "block", marginBottom: "6px", color: "#ccc", fontSize: "12px" }}>
              Country
            </label>
            <input
              type="text"
              list="countries"
              value={selectedCountry}
              onChange={(e) => onCountryChange(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={{ display: "block", marginBottom: "6px", color: "#ccc", fontSize: "12px" }}>
              City (optional)
            </label>
            <input
              type="text"
              value={selectedCity}
              onChange={(e) => onCityChange(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div style={{ position: "relative" }}>
            <label style={{ display: "block", marginBottom: "6px", color: "#ccc", fontSize: "12px" }}>
              Industries
            </label>
            <input
              type="text"
              value={industryInputValue}
              onChange={(e) => {
                const industries = e.target.value
                  .split(",")
                  .map((i) => i.trim())
                  .filter(Boolean);
                onIndustriesChange([...new Set(industries)]);
              }}
              style={{ ...inputStyle, marginBottom: 0 }}
            />
            {filteredIndustrySuggestions.length > 0 ? (
              <div style={{
                position: "absolute",
                zIndex: 20,
                top: "64px",
                left: 0,
                right: 0,
                background: "#151820",
                border: "1px solid rgba(255,255,255,0.18)",
                borderRadius: "8px",
                overflow: "hidden",
                boxShadow: "0 10px 24px rgba(0,0,0,0.35)",
              }}>
                {filteredIndustrySuggestions.map((industry) => (
                  <button
                    key={industry}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectIndustrySuggestion(industry)}
                    style={{
                      display: "block",
                      width: "100%",
                      padding: "8px 10px",
                      background: "transparent",
                      border: 0,
                      color: "white",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    {industry}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <datalist id="countries">
          {[
            "United States",
            "Canada",
            "United Kingdom",
            "Australia",
            "Germany",
            "France",
            "South Africa",
            "India",
            "Brazil",
            "Japan",
            "Mexico",
          ].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {actionError ? (
          <p style={{ color: "#ff6666", fontSize: "12px", margin: "0 0 10px" }}>{actionError}</p>
        ) : null}

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onStartCampaign);
            }}
            disabled={!campaignCanStart}
            style={{
              ...btnBase,
              flex: "1 1 140px",
              padding: "14px",
              background: campaignCanStart ? "#00cc88" : "#444",
              color: campaignCanStart ? "#000" : "#888",
              cursor: campaignCanStart ? "pointer" : "not-allowed",
            }}
          >
            {campaignActions.start ? "Starting…" : "Start Campaign"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              invokeAction(onStopCampaign);
            }}
            disabled={!campaignCanStop}
            style={{
              ...btnBase,
              flex: "1 1 140px",
              padding: "14px",
              background: campaignCanStop ? "#ff4444" : "#444",
              color: "#fff",
              cursor: campaignCanStop ? "pointer" : "not-allowed",
            }}
          >
            {campaignActions.stop ? "Stopping…" : "Stop Campaign"}
          </button>
        </div>
        {!campaignCanStart && engineReady && campaignRunning ? (
          <p style={{ margin: "8px 0 0", fontSize: "11px", color: "#888" }}>
            Campaign is running.
          </p>
        ) : !campaignCanStart && engineOff && apiConnected ? (
          <p style={{ margin: "8px 0 0", fontSize: "11px", color: "#888" }}>
            Start the engine before launching a campaign.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  color = "#fff",
  small = false,
}: {
  label: string;
  value: string | number;
  color?: string;
  small?: boolean;
}) {
  return (
    <div
      style={{
        background: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "10px",
        padding: "10px",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: "10px", color: "#888", marginBottom: "4px" }}>{label}</div>
      <div
        style={{
          fontSize: small ? "14px" : "22px",
          fontWeight: "bold",
          color,
        }}
      >
        {value}
      </div>
    </div>
  );
}
