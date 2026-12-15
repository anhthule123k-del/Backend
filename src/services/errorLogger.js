const fs = require("node:fs");
const path = require("node:path");

const LOG_DIRECTORY = path.resolve(__dirname, "../../logs");
const LOG_FILE = path.join(LOG_DIRECTORY, "error.log");
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function rotateAndPrune() {
  fs.mkdirSync(LOG_DIRECTORY, { recursive: true });
  const cutoff = Date.now() - MAX_AGE_MS;

  if (fs.existsSync(LOG_FILE)) {
    const stats = fs.statSync(LOG_FILE);
    if (stats.size >= MAX_FILE_BYTES || stats.mtimeMs < cutoff) {
      const archive = path.join(LOG_DIRECTORY, `error.log.${Date.now()}`);
      fs.renameSync(LOG_FILE, archive);
    }
  }

  for (const file of fs.readdirSync(LOG_DIRECTORY)) {
    if (!/^error\.log\.\d+$/.test(file)) continue;
    const fullPath = path.join(LOG_DIRECTORY, file);
    if (fs.statSync(fullPath).mtimeMs < cutoff) fs.unlinkSync(fullPath);
  }
}

function logError(error, req, metadata = {}) {
  const err = error instanceof Error ? error : new Error(String(error));
  const record = {
    timestamp: new Date().toISOString(),
    method: req?.method || metadata.method || null,
    path: req?.originalUrl || req?.url || metadata.path || null,
    userId: req?.account?.ID || metadata.userId || null,
    role: req?.account?.VAI_TRO || metadata.role || null,
    message: err.message,
    stack: err.stack || null,
    source: metadata.source || "backend",
    context: metadata.context || null,
  };

  try {
    rotateAndPrune();
    const line = `${JSON.stringify(record)}\n`;
    fs.appendFileSync(LOG_FILE, line, "utf8");
    if (fs.statSync(LOG_FILE).size > MAX_FILE_BYTES) {
      const archive = path.join(LOG_DIRECTORY, `error.log.${Date.now()}`);
      fs.renameSync(LOG_FILE, archive);
    }
  } catch (loggingError) {
    console.error("Không thể ghi error.log:", loggingError);
  }
}

module.exports = { logError };
