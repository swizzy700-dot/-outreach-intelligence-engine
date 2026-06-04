import express from "express";
import { eventStream, setBroadcastFunction } from "../services/event.stream";

const router = express.Router();

// REST endpoint for historical events (backward compatibility)
router.get("/", (_req, res) => {
  res.json({
    events: eventStream.getEvents(),
  });
});

// SSE endpoint for real-time event streaming
router.get("/stream", (req, res) => {
  // Set SSE headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  
  // Send initial connection message
  res.write(`data: ${JSON.stringify({ type: "connected", message: "SSE connection established" })}\n\n`);

  // Store the response object to send events
  const clients: any[] = (global as any).ssecClients || [];
  clients.push(res);
  (global as any).ssecClients = clients;

  // Send current events as initial state
  const currentEvents = eventStream.getEvents();
  currentEvents.forEach(event => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  // Cleanup on client disconnect
  req.on("close", () => {
    const index = clients.indexOf(res);
    if (index !== -1) {
      clients.splice(index, 1);
    }
  });
});

// Helper function to broadcast events to all SSE clients
function broadcastEvent(event: any) {
  const clients: any[] = (global as any).ssecClients || [];
  clients.forEach((client: any) => {
    try {
      client.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch (err) {
      // Client disconnected, will be cleaned up on next tick
    }
  });
}

// Initialize global clients array and set broadcast function
if (!(global as any).ssecClients) {
  (global as any).ssecClients = [];
}

// Register broadcast function with event stream
setBroadcastFunction(broadcastEvent);

export default router;