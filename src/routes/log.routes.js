const express = require("express");
const jwt = require("jsonwebtoken");
const { rateLimit } = require("express-rate-limit");
const pool = require("../config/db");
const { logError } = require("../services/errorLogger");

const router = express.Router();
const limitClientLogs = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/client", limitClientLogs, async (req, res, next) => {
  try {
    const message = String(req.body?.message || "").trim().slice(0, 2000);
    if (!message) {
      return res.status(400).json({
        success: false,
        message: "Thông tin lỗi không được để trống.",
      });
    }

    let userId = null;
    let role = null;
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (token && process.env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const accountId = Number(decoded.sub ?? decoded.ID);
        if (Number.isSafeInteger(accountId) && accountId > 0) {
          const [accounts] = await pool.execute(
            "SELECT ID, VAI_TRO FROM TAIKHOAN WHERE ID = ? LIMIT 1",
            [accountId]
          );
          userId = accounts[0]?.ID || null;
          role = accounts[0]?.VAI_TRO || null;
        }
      } catch {
        // Expired or invalid sessions still need to report client-side failures.
      }
    }

    const clientStack = String(req.body?.stack || "").slice(0, 8000);
    const error = new Error(message);
    if (clientStack) error.stack = `${error.stack || message}\nClient stack:\n${clientStack}`;
    logError(error, req, {
      source: "frontend",
      userId,
      role,
      context: String(req.body?.context || "").slice(0, 300),
    });
    return res.status(202).json({ success: true, message: "Đã nhận log lỗi." });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
