import { queueEngine } from "./queue.engine";

export type FollowUpState = {
  leadId: string;
  email: string;
  step: number; // 0 = initial, 1 = follow-up 1, etc.
  lastSentAt: number;
  status: "active" | "stopped" | "completed";
};

class FollowUpEngine {
  private states: Record<string, FollowUpState> = {};

  // 🧠 INIT FOLLOW-UP AFTER FIRST EMAIL
  startFollowUp(leadId: string, email: string) {
    this.states[leadId] = {
      leadId,
      email,
      step: 1,
      lastSentAt: Date.now(),
      status: "active",
    };

    this.scheduleNext(leadId);
  }

  // ⏳ SCHEDULE NEXT FOLLOW-UP
  private scheduleNext(leadId: string) {
    const state = this.states[leadId];
    if (!state || state.status !== "active") return;

    let delay = 0;

    // 🧠 smart timing logic
    if (state.step === 1) delay = 2 * 24 * 60 * 60 * 1000; // 2 days
    if (state.step === 2) delay = 4 * 24 * 60 * 60 * 1000; // 4 days
    if (state.step >= 3) {
      state.status = "completed";
      return;
    }

    queueEngine.addJob({
      id: `${leadId}-followup-${state.step}`,
      type: "FOLLOW_UP",
      payload: {
        email: state.email,
        step: state.step,
      },
      runAt: Date.now() + delay,
    });
  }

  // 🧠 CALL AFTER EMAIL SENT
  onEmailSent(leadId: string, email: string) {
    if (!this.states[leadId]) {
      this.startFollowUp(leadId, email);
    }
  }

  // 🛑 STOP IF NEEDED (e.g reply detected later)
  stop(leadId: string) {
    if (this.states[leadId]) {
      this.states[leadId].status = "stopped";
    }
  }
  
  // 🛑 STOP ALL FOLLOW-UPS
  stopAll() {
    Object.keys(this.states).forEach(leadId => {
      if (this.states[leadId]) {
        this.states[leadId].status = "stopped";
      }
    });
  }

  getState(leadId: string) {
    return this.states[leadId];
  }
}

export const followUpEngine = new FollowUpEngine();