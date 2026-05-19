"use client";

import { useEffect, useState, useRef } from "react";

const MAX_EVENTS_TO_DISPLAY = 50;

async function fetchWithRetry(url: string, maxAttempts = 3) {
  let lastError: Error | null = null;
  let delay = 500;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return res;
      }
      if (res.status >= 500) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      throw new Error(`HTTP error! status: ${res.status}`);
    } catch (err) {
      lastError = err as Error;
      if (attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2;
      }
    }
  }

  throw lastError || new Error("Failed to fetch after retries");
}

export default function EventFeed() {
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const seenEventIds = useRef(new Set<string>());

  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetchWithRetry("http://localhost:4000/events", 3);
        const data = await res.json();

        // Deduplication: only add new events
        const allEvents = data.events || [];
        const newEvents = allEvents.filter((event: any) => {
          const eventId = event.id || `${event.timestamp}-${event.type}`;
          const isNew = !seenEventIds.current.has(eventId);
          if (isNew) {
            seenEventIds.current.add(eventId);
          }
          return isNew;
        });

        if (newEvents.length > 0) {
          setEvents(prev => [...prev, ...newEvents].slice(-MAX_EVENTS_TO_DISPLAY));
        }

        setError(null);
      } catch (err) {
        console.error("Event feed error:", err);
        setError("Failed to load events");
      }
    }, 3000);

    return () => clearInterval(interval);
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
      <h2 style={{ margin: 0, fontSize: "18px", marginBottom: "15px" }}>Live Event Feed</h2>

      {error ? (
        <div style={{ color: "#ff6666", padding: "10px", fontSize: "14px" }}>{error}</div>
      ) : events.length === 0 ? (
        <div style={{ color: "#888", padding: "10px", fontSize: "14px" }}>No events yet</div>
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
                }}
              >
                <div style={{
                  fontWeight: "bold",
                  color: "#00ccff",
                  marginBottom: "3px",
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                }}>
                  {event.type}
                </div>
                <div style={{ color: "#bbb", wordBreak: "break-word", lineHeight: "1.4" }}>
                  {event.message}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}