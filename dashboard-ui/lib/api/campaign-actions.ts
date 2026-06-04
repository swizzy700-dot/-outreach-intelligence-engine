import {
  startCampaign,
  stopCampaign,
  type CampaignConfig,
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

export async function postStartCampaign(
  config: CampaignConfig,
): Promise<ActionResult> {
  console.log("[API ACTION] POST /api/campaign/start", config);
  try {
    const response = await startCampaign(config);
    console.log("[API ACTION] POST /api/campaign/start response", response);

    if (isFailureResponse(response)) {
      return {
        ok: false,
        response,
        error: response.message ?? "Campaign start failed",
      };
    }

    return { ok: true, response };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[API ACTION] POST /api/campaign/start error", message);
    return { ok: false, error: message };
  }
}

export async function postStopCampaign(): Promise<ActionResult> {
  console.log("[API ACTION] POST /api/campaign/stop");
  try {
    const response = await stopCampaign();
    console.log("[API ACTION] POST /api/campaign/stop response", response);

    if (isFailureResponse(response)) {
      return {
        ok: false,
        response,
        error: response.message ?? "Campaign stop failed",
      };
    }

    return { ok: true, response };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[API ACTION] POST /api/campaign/stop error", message);
    return { ok: false, error: message };
  }
}
