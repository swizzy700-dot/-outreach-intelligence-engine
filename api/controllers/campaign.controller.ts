import { Request, Response } from "express";
import { campaignService, getEventEmitter } from "../services/campaign.service";
import { validateCampaignStart } from "../validation";
import { logger } from "../services/logger.service";
import { queueEngine } from "../services/queue.engine";

export const startCampaign = async (req: Request, res: Response) => {
  try {
    // Validate input
    const validation = validateCampaignStart(req.body);
    if (!validation.success || !validation.data) {
      logger.warn(`[CAMPAIGN] Validation failed: ${validation.errors?.join(", ")}`);
      return res.status(400).json({
        status: "FAILED",
        message: "Invalid campaign configuration",
        data: { errors: validation.errors },
        retryable: false
      });
    }

    // After guard clause, TypeScript knows validation.data is defined
    const campaignData = validation.data;

    logger.info(`[CAMPAIGN] Starting campaign: ${campaignData.name}`);
    const result = await campaignService.startCampaign(campaignData);
    
    // Handle structured response from campaign service
    if (result && typeof result === 'object' && 'status' in result) {
      return res.json(result);
    }
    
    return res.json({ 
      status: "SUCCESS",
      message: "Campaign started successfully",
      data: {
        campaign: campaignData.name,
        leadsCount: campaignData.leads?.length || 0,
      },
      retryable: false
    });
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to start: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to start campaign",
      data: { error: err.message },
      retryable: true
    });
  }
};

export const stopCampaign = (_req: Request, res: Response) => {
  try {
    const result = campaignService.stopCampaign();
    logger.info("[CAMPAIGN] Stopped");
    if (result && typeof result === "object" && "status" in result) {
      return res.json(result);
    }
    return res.json({ 
      status: "SUCCESS",
      message: "Campaign stopped successfully",
      data: null,
      retryable: false
    });
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to stop: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to stop campaign",
      data: { error: err.message },
      retryable: true
    });
  }
};

export const getStatus = (_req: Request, res: Response) => {
  try {
    const result = campaignService.getStatus();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to get status: ${err.message}`);
    return res.status(500).json({
      error: "Failed to get campaign status",
      message: err.message,
    });
  }
};

export const getLogs = (_req: Request, res: Response) => {
  try {
    const result = campaignService.getLogs();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to get logs: ${err.message}`);
    return res.status(500).json({
      error: "Failed to get campaign logs",
      message: err.message,
    });
  }
};

export const getEventEmitterState = (_req: Request, res: Response) => {
  try {
    const eventEmitter = getEventEmitter();
    const state = eventEmitter.getCurrentState();
    return res.json(state);
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to get event emitter state: ${err.message}`);
    return res.status(500).json({
      error: "Failed to get event emitter state",
      message: err.message,
    });
  }
};

export const startEngine = async (_req: Request, res: Response) => {
  try {
    const result = await campaignService.startEngine();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[ENGINE] Failed to start: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to start engine",
      data: { error: err.message },
      retryable: true,
    });
  }
};

export const pauseEngine = (_req: Request, res: Response) => {
  try {
    const result = campaignService.pauseEngine();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[ENGINE] Failed to pause: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to pause engine",
      data: { error: err.message },
      retryable: true,
    });
  }
};

export const resumeEngine = (_req: Request, res: Response) => {
  try {
    const result = campaignService.resumeEngine();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[ENGINE] Failed to resume: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to resume engine",
      data: { error: err.message },
      retryable: true,
    });
  }
};

export const stopEngine = (_req: Request, res: Response) => {
  try {
    const result = campaignService.stopEngine();
    return res.json(result);
  } catch (err: any) {
    logger.error(`[ENGINE] Failed to stop: ${err.message}`);
    return res.status(500).json({
      status: "FAILED",
      message: "Failed to stop engine",
      data: { error: err.message },
      retryable: true,
    });
  }
};

export const getQueueState = (_req: Request, res: Response) => {
  try {
    const state = queueEngine.getState();
    return res.json(state);
  } catch (err: any) {
    logger.error(`[CAMPAIGN] Failed to get queue state: ${err.message}`);
    return res.status(500).json({
      error: "Failed to get queue state",
      message: err.message,
    });
  }
};