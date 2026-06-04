import {
  pauseEngine,
  resumeEngine,
  startEngine,
  stopEngine,
  type CampaignActionResponse,
} from "./client";

export type ActionResult = {
  ok: boolean;
  response?: CampaignActionResponse;
  error?: string;
};

function isFailureResponse(response: CampaignActionResponse): boolean {
  const status = response.status?.toUpperCase() ?? "";
  return status === "FAILED";
}

async function runEnginePost(
  label: string,
  request: () => Promise<CampaignActionResponse>,
): Promise<ActionResult> {
  console.log(`[ENGINE ACTION] POST ${label}`);
  try {
    const response = await request();
    console.log(`[ENGINE ACTION] ${label} response`, response);

    if (isFailureResponse(response)) {
      return {
        ok: false,
        response,
        error: response.message ?? `${label} failed`,
      };
    }

    return { ok: true, response };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[ENGINE ACTION] ${label} error`, message);
    return { ok: false, error: message };
  }
}

export function postStartEngine(): Promise<ActionResult> {
  return runEnginePost("/api/campaign/engine/start", startEngine);
}

export function postPauseEngine(): Promise<ActionResult> {
  return runEnginePost("/api/campaign/engine/pause", pauseEngine);
}

export function postResumeEngine(): Promise<ActionResult> {
  return runEnginePost("/api/campaign/engine/resume", resumeEngine);
}

export function postStopEngine(): Promise<ActionResult> {
  return runEnginePost("/api/campaign/engine/stop", stopEngine);
}
