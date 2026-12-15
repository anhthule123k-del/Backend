
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { logError } = require('../services/errorLogger');

const VALID_ROLES = ['BENH_NHAN', 'NGUOI_THAN'];

async function xacThucTaiKhoan(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';

    // 1. Kiểm tra Authorization
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Bạn chưa đăng nhập.',
      });
    }

    // 2. Lấy token
    const token = authHeader.slice(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Token không hợp lệ.',
      });
    }

    // 3. Kiểm tra JWT_SECRET
    if (!process.env.JWT_SECRET) {
      throw new Error('Thiếu JWT_SECRET trong .env');
    }

    // 4. Xác thực JWT
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    const accountId = Number(decoded.sub ?? decoded.ID);

    if (
      !Number.isSafeInteger(accountId) ||
      accountId <= 0
    ) {
      return res.status(401).json({
        success: false,
        message: 'Thông tin tài khoản trong token không hợp lệ.',
      });
    }

    // 5. Lấy thông tin mới nhất từ database
    const [accounts] = await pool.execute(
      `SELECT
         ID,
         SODIENTHOAI,
         HOTEN,
         EMAIL,
         ANHDAIDIEN_URL,
         VAI_TRO,
         TRANGTHAI,
         CREATED_AT,
         UPDATED_AT
       FROM TAIKHOAN
       WHERE ID = ?
       LIMIT 1`,
      [accountId]
    );

    // 6. Kiểm tra tài khoản
    if (
      !accounts.length ||
      accounts[0].TRANGTHAI !== 'HOAT_DONG'
    ) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản không tồn tại hoặc đã bị khóa.',
      });
    }

    const account = accounts[0];

    // 7. Kiểm tra vai trò
    if (
      account.VAI_TRO !== null &&
      !VALID_ROLES.includes(account.VAI_TRO)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Vai trò tài khoản không hợp lệ.',
      });
    }

    // 8. Gắn thông tin tài khoản vào request
    // Vai trò lấy từ DATABASE, không lấy từ Frontend.
    req.account = {
      ID: Number(account.ID),
      TAIKHOAN_ID: Number(account.ID),

      SODIENTHOAI: account.SODIENTHOAI,
      HOTEN: account.HOTEN,
      EMAIL: account.EMAIL,
      ANHDAIDIEN_URL: account.ANHDAIDIEN_URL,

      VAI_TRO: account.VAI_TRO,

      TRANGTHAI: account.TRANGTHAI,
      CREATED_AT: account.CREATED_AT,
      UPDATED_AT: account.UPDATED_AT,
    };

    console.log('[BACKEND AUTH SUCCESS]', {
      accountId: req.account.ID,
      vaiTro: req.account.VAI_TRO,
      method: req.method,
      url: req.originalUrl,
    });

    next();

  } catch (error) {
    console.error('[BACKEND AUTH ERROR]', error.message);

    if (
      error.name === 'TokenExpiredError' ||
      error.name === 'JsonWebTokenError'
    ) {
      logError(error, req, { source: 'auth' });
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
      });
    }

    logError(error, req, { source: 'auth' });
    next(error);
  }
}

module.exports = {
  xacThucTaiKhoan,
};
