type SystemEvent = {
  type: string;
  message: string;
  timestamp: number;
};

const events: SystemEvent[] = [];

export const eventStream = {
  emit(type: string, message: string) {
    events.push({
      type,
      message,
      timestamp: Date.now(),
    });

    if (events.length > 500) {
      events.shift();
    }
  },

  getEvents() {
    return events;
  },
};