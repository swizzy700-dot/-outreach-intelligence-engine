import { campaignService } from "../services/campaign.service";
import { validateCampaignStart } from "../validation";
import { logger } from "../services/logger.service";
export const startCampaign = async (req, res) => {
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
        const result = await campaignService.start(campaignData);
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
    }
    catch (err) {
        logger.error(`[CAMPAIGN] Failed to start: ${err.message}`);
        return res.status(500).json({
            status: "FAILED",
            message: "Failed to start campaign",
            data: { error: err.message },
            retryable: true
        });
    }
};
export const stopCampaign = (_req, res) => {
    try {
        campaignService.stop();
        logger.info("[CAMPAIGN] Stopped");
        return res.json({
            status: "SUCCESS",
            message: "Campaign stopped successfully",
            data: null,
            retryable: false
        });
    }
    catch (err) {
        logger.error(`[CAMPAIGN] Failed to stop: ${err.message}`);
        return res.status(500).json({
            status: "FAILED",
            message: "Failed to stop campaign",
            data: { error: err.message },
            retryable: true
        });
    }
};
export const getStatus = (_req, res) => {
    try {
        const result = campaignService.getStatus();
        return res.json(result);
    }
    catch (err) {
        logger.error(`[CAMPAIGN] Failed to get status: ${err.message}`);
        return res.status(500).json({
            error: "Failed to get campaign status",
            message: err.message,
        });
    }
};
export const getLogs = (_req, res) => {
    try {
        const result = campaignService.getLogs();
        return res.json(result);
    }
    catch (err) {
        logger.error(`[CAMPAIGN] Failed to get logs: ${err.message}`);
        return res.status(500).json({
            error: "Failed to get campaign logs",
            message: err.message,
        });
    }
};
