type SystemEvent = {
  id: string;
  type: string;
  message: string;
  timestamp: number;
  sequence: number;
};

const events: SystemEvent[] = [];
let eventSequence = 0;

export const eventStream = {
  emit(type: string, message: string) {
    const id = `evt_${++eventSequence}_${Date.now()}`;
    events.push({
      id,
      type,
      message,
      timestamp: Date.now(),
      sequence: eventSequence,
    });

    if (events.length > 500) {
      events.shift();
    }
  },

  getEvents() {
    return events;
  },
};