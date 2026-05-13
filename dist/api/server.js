import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { campaignRoutes } from "./routes/campaign.routes";
import { metricsRoute } from "./routes/metrics.route";
import eventsRoute from "./routes/events.route";
import healthRoute from "./routes/health.route";
import { logger, requestLogger } from "./services/logger.service";
import { getEmailStatus, sendEmail } from "./services/email.sender";
import { queueEngine } from "./services/queue.engine";
// ============================================
// LOAD ENVIRONMENT VARIABLES
// ============================================
dotenv.config();
console.log(`[ENV] GOOGLE_PLACES_API_KEY loaded: ${process.env.GOOGLE_PLACES_API_KEY ? 'YES' : 'NO'}`);
console.log(`[ENV] API Key length: ${process.env.GOOGLE_PLACES_API_KEY?.length || 0} characters`);
// ============================================
// ENVIRONMENT VALIDATION
// ============================================
function validateEnvironment() {
    const errors = [];
    // Check DATABASE_URL
    if (!process.env.DATABASE_URL) {
        errors.push("DATABASE_URL is not set");
    }
    // Check SESSION_SECRET for dashboard auth (warn if not set)
    if (!process.env.SESSION_SECRET) {
        logger.warn("[ENV] SESSION_SECRET is not set - dashboard will use fallback secret");
    }
    // Check dashboard auth credentials (warn if not set)
    if (!process.env.DASHBOARD_USERNAME || !process.env.DASHBOARD_PASSWORD_HASH) {
        logger.warn("[ENV] DASHBOARD_USERNAME or DASHBOARD_PASSWORD_HASH not set - dashboard login will fail");
    }
    return {
        valid: errors.length === 0,
        errors,
    };
}
const envCheck = validateEnvironment();
if (!envCheck.valid) {
    logger.error("[ENV] Missing required environment variables:");
    envCheck.errors.forEach((err) => logger.error(`  - ${err}`));
    logger.error("[ENV] Server starting anyway with fallback configuration...");
}
// ============================================
// SERVER CONFIGURATION
// ============================================
const PORT = parseInt(process.env.API_PORT || "4000", 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:3000";
const app = express();
queueEngine.startWorker(async (job) => {
    if (job.type !== "SEND_EMAIL") {
        logger.info(`[QUEUE] Skipping unsupported job type: ${job.type}`);
        return;
    }
    const result = await sendEmail(job.payload);
    if (!result.success) {
        throw new Error(result.error);
    }
    logger.info(`[QUEUE] Email sent for job ${job.id}: ${result.messageId}`);
});
// Request logging middleware
app.use(requestLogger);
// CORS configuration
app.use(cors({
    origin: CORS_ORIGIN,
    credentials: true,
}));
app.use(express.json());
// ============================================
// ROUTES
// ============================================
app.use("/events", eventsRoute);
app.use("/health", healthRoute);
app.use("/api/campaign", campaignRoutes);
app.use("/api/metrics", metricsRoute);
// System status endpoint (production health check)
app.get("/", (req, res) => {
    res.json({
        status: "API running 🚀",
        timestamp: new Date().toISOString(),
        version: "1.0.0",
    });
});
// Extended health check with service status
app.get("/api/health/detailed", (req, res) => {
    const emailStatus = getEmailStatus();
    res.json({
        status: "healthy",
        timestamp: new Date().toISOString(),
        services: {
            api: "running",
            email: emailStatus.initialized ? emailStatus.provider : "not configured",
            emailError: emailStatus.error,
        },
        config: {
            port: PORT,
            corsOrigin: CORS_ORIGIN,
            testMode: process.env.TEST_MODE || "true",
        },
    });
});
// ============================================
// ERROR HANDLING
// ============================================
// 404 handler
app.use((req, res) => {
    logger.warn(`[404] ${req.method} ${req.originalUrl}`);
    res.status(404).json({ error: "Not found" });
});
// Global error handler
app.use((err, req, res, next) => {
    logger.error(`[ERROR] ${req.method} ${req.originalUrl}: ${err.message}`);
    // Don't expose stack traces in production
    const isDev = process.env.NODE_ENV === "development";
    res.status(500).json({
        error: "Internal server error",
        message: isDev ? err.message : "Something went wrong",
        ...(isDev && { stack: err.stack }),
    });
});
// ============================================
// SERVER START
// ============================================
const server = app.listen(PORT, () => {
    logger.info(`🚀 API running on http://localhost:${PORT}`);
    logger.info(`📧 Email provider: ${getEmailStatus().provider || "not configured"}`);
    logger.info(`🔧 Test mode: ${process.env.TEST_MODE || "true (default)"}`);
});
// Handle port conflicts gracefully
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        logger.error(`❌ Port ${PORT} is already in use. Please stop the existing server or use a different port.`);
        process.exit(1);
    }
    else {
        logger.error(`❌ Server error: ${err.message}`);
        process.exit(1);
    }
});
