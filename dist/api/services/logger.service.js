// ============================================
// STRUCTURED LOGGING SERVICE
// ============================================
const LOG_LEVELS = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
};
const CURRENT_LOG_LEVEL = process.env.LOG_LEVEL || "info";
function shouldLog(level) {
    return LOG_LEVELS[level] >= LOG_LEVELS[CURRENT_LOG_LEVEL];
}
function formatMessage(level, message) {
    const timestamp = new Date().toISOString();
    return `[${timestamp}] [${level.toUpperCase()}] ${message}`;
}
export const logger = {
    debug: (message) => {
        if (shouldLog("debug")) {
            console.log(formatMessage("debug", message));
        }
    },
    info: (message) => {
        if (shouldLog("info")) {
            console.log(formatMessage("info", message));
        }
    },
    warn: (message) => {
        if (shouldLog("warn")) {
            console.warn(formatMessage("warn", message));
        }
    },
    error: (message) => {
        if (shouldLog("error")) {
            console.error(formatMessage("error", message));
        }
    },
};
// ============================================
// REQUEST LOGGER MIDDLEWARE
// ============================================
export function requestLogger(req, res, next) {
    const start = Date.now();
    res.on("finish", () => {
        const duration = Date.now() - start;
        const message = `${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`;
        if (res.statusCode >= 400) {
            logger.warn(message);
        }
        else {
            logger.info(message);
        }
    });
    next();
}
