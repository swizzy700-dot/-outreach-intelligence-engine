"use client";

import { useEffect, useState } from "react";

export default function EventFeed() {
  const [events, setEvents] = useState<any[]>([]);

  useEffect(() => {
    const interval = setInterval(async () => {
      const res = await fetch(
        "http://localhost:4000/events"
      );

      const data = await res.json();

      setEvents(data.events || []);
    }, 3000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div>
      <h2>Live Event Feed</h2>

      {events.map((event, index) => (
        <div key={index}>
          <strong>{event.type}</strong>
          <p>{event.message}</p>
        </div>
      ))}
    </div>
  );
}