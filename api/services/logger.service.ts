// ============================================
// STRUCTURED LOGGING SERVICE
// ============================================

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const CURRENT_LOG_LEVEL = (process.env.LOG_LEVEL as LogLevel) || "info";

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[CURRENT_LOG_LEVEL];
}

function formatMessage(level: LogLevel, message: string): string {
  const timestamp = new Date().toISOString();
  return `[${timestamp}] [${level.toUpperCase()}] ${message}`;
}

export const logger = {
  debug: (message: string) => {
    if (shouldLog("debug")) {
      console.log(formatMessage("debug", message));
    }
  },
  
  info: (message: string) => {
    if (shouldLog("info")) {
      console.log(formatMessage("info", message));
    }
  },
  
  warn: (message: string) => {
    if (shouldLog("warn")) {
      console.warn(formatMessage("warn", message));
    }
  },
  
  error: (message: string) => {
    if (shouldLog("error")) {
      console.error(formatMessage("error", message));
    }
  },
};

// ============================================
// REQUEST LOGGER MIDDLEWARE
// ============================================

export function requestLogger(req: any, res: any, next: any) {
  const start = Date.now();
  
  res.on("finish", () => {
    const duration = Date.now() - start;
    const message = `${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`;
    
    if (res.statusCode >= 400) {
      logger.warn(message);
    } else {
      logger.info(message);
    }
  });
  
  next();
}
