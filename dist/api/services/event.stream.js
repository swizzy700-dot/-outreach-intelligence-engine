const events = [];
export const eventStream = {
    emit(type, message) {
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
