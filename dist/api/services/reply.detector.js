const repliedLeads = new Set();
export const replyDetector = {
    markReplied(email) {
        repliedLeads.add(email);
    },
    hasReplied(email) {
        return repliedLeads.has(email);
    },
};
