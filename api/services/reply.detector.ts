const repliedLeads = new Set<string>();

export const replyDetector = {
  markReplied(email: string) {
    repliedLeads.add(email);
  },

  hasReplied(email: string) {
    return repliedLeads.has(email);
  },
};