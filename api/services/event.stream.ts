import {
  TelemetryRouter,
  routeEventTypeToStream,
  type TelemetryEvent,
} from "./telemetry.router";

// Import the broadcast function (will be available after routes initialization)
export function setBroadcastFunction(fn: (event: any) => void) {
  TelemetryRouter.setBroadcastFunction(fn);
}

export const eventStream = {
  emit(type: string, message: string, data?: any) {
    return TelemetryRouter.emit({
      stream: routeEventTypeToStream(type),
      event_type: type,
      message,
      payload: data,
      timestamp: data?.timestamp,
    });
  },

  getEvents(): TelemetryEvent[] {
    return TelemetryRouter.getEvents();
  },
};
