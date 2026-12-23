
const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');

const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { logError } = require('../services/errorLogger');

const {
  sendOtpSms,
  canExposeOtp,
} = require('../services/sms.service');

const router = express.Router();

// =====================================================
// CẤU HÌNH OTP
// =====================================================

const OTP_TTL_SECONDS = Number(
  process.env.OTP_TTL_SECONDS || 300
);

const OTP_RESEND_SECONDS = Number(
  process.env.OTP_RESEND_SECONDS || 60
);

const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS_PER_HOUR = 5;

const OTP_SECRET =
  process.env.OTP_SECRET ||
  process.env.JWT_SECRET ||
  'happycare-demo-otp-secret';

const JWT_SECRET =
  process.env.JWT_SECRET ||
  'happycare-demo-secret-change-this';

const JWT_EXPIRES_IN =
  process.env.JWT_EXPIRES_IN || '7d';

// true: demo không gửi SMS thật
// false: gửi SMS thật
const MOCK_OTP_MODE =
  process.env.MOCK_OTP_MODE === 'true';

const PHONE_REGEX = /^0[35789]\d{8}$/;

const VAI_TRO_HOP_LE = [
  'BENH_NHAN',
  'NGUOI_THAN',
];

// =====================================================
// HÀM HỖ TRỢ
// =====================================================

function taoMaOTP() {
  return crypto
    .randomInt(100000, 1000000)
    .toString();
}

function bamOTP(otp) {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(String(otp))
    .digest('hex');
}

function soSanhOTP(otp, maHash) {
  const hashNhap = Buffer.from(bamOTP(otp), 'hex');
  const hashLuu = Buffer.from(String(maHash || ''), 'hex');

  if (hashNhap.length !== hashLuu.length) {
    return false;
  }

  return crypto.timingSafeEqual(hashNhap, hashLuu);
}

function taoToken(user) {
  return jwt.sign(
    {
      sub: String(user.ID),
      ID: user.ID,
      SODIENTHOAI: user.SODIENTHOAI,
      VAI_TRO: user.VAI_TRO,
    },
    JWT_SECRET,
    {
      expiresIn: JWT_EXPIRES_IN,
    }
  );
}

function laySoGiayConLai(thoiGian) {
  if (!thoiGian) return 0;

  const moc = new Date(thoiGian).getTime();

  if (Number.isNaN(moc)) return 0;

  return Math.max(
    0,
    Math.ceil(
      (moc + OTP_RESEND_SECONDS * 1000 - Date.now()) / 1000
    )
  );
}

// =====================================================
// POST /send-otp
// GỬI OTP
// =====================================================

router.post(
  '/send-otp',
  asyncHandler(async (req, res) => {
    const soDienThoai = String(
      req.body.soDienThoai || ''
    ).trim();

    const vaiTro = String(
      req.body.vaiTro || ''
    ).trim().toUpperCase();

    // Kiểm tra số điện thoại
    if (!PHONE_REGEX.test(soDienThoai)) {
      return res.status(400).json({
        success: false,
        message:
          'Số điện thoại không hợp lệ. Vui lòng nhập số điện thoại gồm 10 chữ số.',
      });
    }

    // Kiểm tra vai trò
    if (!VAI_TRO_HOP_LE.includes(vaiTro)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn vai trò hợp lệ.',
      });
    }

    // -------------------------------------------------
    // Kiểm tra vai trò đã đăng ký của tài khoản
    // -------------------------------------------------

    const [accounts] = await pool.execute(
      `
      SELECT
        ID,
        SODIENTHOAI,
        VAI_TRO,
        TRANGTHAI
      FROM TAIKHOAN
      WHERE SODIENTHOAI = ?
      LIMIT 1
      `,
      [soDienThoai]
    );

    const account = accounts[0];

    if (account) {
      if (
        account.VAI_TRO &&
        account.VAI_TRO !== vaiTro
      ) {
        return res.status(403).json({
          success: false,
          message:
            'Số điện thoại này đã đăng ký với vai trò khác. Bạn không thể thay đổi vai trò.',
        });
      }

      if (account.TRANGTHAI !== 'HOAT_DONG') {
        return res.status(403).json({
          success: false,
          message:
            'Tài khoản hiện không hoạt động. Vui lòng liên hệ quản trị viên.',
        });
      }
    }

    // -------------------------------------------------
    // Kiểm tra số lần gửi OTP trong 1 giờ
    // -------------------------------------------------

    const [sendCountRows] = await pool.execute(
      `
      SELECT
        COUNT(*) AS tong,
        MIN(CREATED_AT) AS lanGuiSomNhat
      FROM OTP_XACTHUC
      WHERE SODIENTHOAI = ?
        AND CREATED_AT >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
      `,
      [soDienThoai]
    );

    const tongLanGui = Number(
      sendCountRows[0]?.tong || 0
    );

    if (tongLanGui >= OTP_MAX_SENDS_PER_HOUR) {
      const lanGuiSomNhat = new Date(sendCountRows[0]?.lanGuiSomNhat);
      const retryAfter = Number.isNaN(lanGuiSomNhat.getTime())
        ? 3600
        : Math.max(1, Math.ceil((lanGuiSomNhat.getTime() + 3600 * 1000 - Date.now()) / 1000));

      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        message:
          `Bạn đã gửi OTP quá nhiều lần. Vui lòng thử lại sau ${retryAfter} giây.`,
        retryAfter,
      });
    }

    // -------------------------------------------------
    // Kiểm tra thời gian chờ gửi lại
    // -------------------------------------------------

    const [latestRows] = await pool.execute(
      `
      SELECT
        ID,
        CREATED_AT
      FROM OTP_XACTHUC
      WHERE SODIENTHOAI = ?
      ORDER BY CREATED_AT DESC, ID DESC
      LIMIT 1
      `,
      [soDienThoai]
    );

    const latestOtp = latestRows[0];

    if (latestOtp) {
      const resendAfter = laySoGiayConLai(
        latestOtp.CREATED_AT
      );

      if (resendAfter > 0) {
        return res.status(429).json({
          success: false,
          message:
            `Vui lòng chờ ${resendAfter} giây trước khi gửi lại OTP.`,
          retryAfter: resendAfter,
        });
      }
    }

    // -------------------------------------------------
    // Tạo OTP mới
    // -------------------------------------------------

    const otp = taoMaOTP();
    const maHash = bamOTP(otp);

    const thoiHan = new Date(
      Date.now() + OTP_TTL_SECONDS * 1000
    );

    // Vô hiệu hóa các mã OTP cũ
    await pool.execute(
      `
      UPDATE OTP_XACTHUC
      SET DA_SU_DUNG = 1
      WHERE SODIENTHOAI = ?
        AND DA_SU_DUNG = 0
      `,
      [soDienThoai]
    );

    // Lưu OTP mới
    const [insertResult] = await pool.execute(
      `
      INSERT INTO OTP_XACTHUC (
        SODIENTHOAI,
        VAI_TRO,
        MA_HASH,
        EXPIRES_AT,
        SO_LAN_THU,
        DA_SU_DUNG
      )
      VALUES (?, ?, ?, ?, 0, 0)
      `,
      [
        soDienThoai,
        vaiTro,
        maHash,
        thoiHan,
      ]
    );

    // -------------------------------------------------
    // Gửi SMS hoặc chạy chế độ demo
    // -------------------------------------------------

    if (!MOCK_OTP_MODE) {
      try {
        await sendOtpSms(
          soDienThoai,
          otp,
          Math.ceil(OTP_TTL_SECONDS / 60)
        );
      } catch (error) {
        logError(error, req, { source: 'otp' });
        console.error(
          'Lỗi gửi SMS OTP:',
          error.message
        );

        await pool.execute(
          `
          UPDATE OTP_XACTHUC
          SET DA_SU_DUNG = 1
          WHERE ID = ?
          `,
          [insertResult.insertId]
        );

        return res.status(502).json({
          success: false,
          message:
            'Không gửi được mã OTP. Vui lòng thử lại sau.',
        });
      }
    }

    // -------------------------------------------------
    // Trả kết quả
    // -------------------------------------------------

    const data = {
      expiresIn: OTP_TTL_SECONDS,
      resendAfter: OTP_RESEND_SECONDS,
    };

    // Demo luôn hiển thị OTP
    // Production chỉ hiển thị nếu SMS service cho phép
    if (MOCK_OTP_MODE || canExposeOtp()) {
      data.devOtp = otp;
    }

    if (MOCK_OTP_MODE) {
      console.log(
        `[HAPPYCARE DEMO] OTP của ${soDienThoai}: ${otp}`
      );
    }

    return res.json({
      success: true,
      message: MOCK_OTP_MODE
        ? 'Đã tạo mã OTP demo thành công.'
        : 'Mã OTP đã được gửi đến số điện thoại của bạn.',
      data,
    });
  })
);

// =====================================================
// POST /verify-otp
// XÁC THỰC OTP VÀ ĐĂNG NHẬP
// =====================================================

router.post(
  '/verify-otp',
  asyncHandler(async (req, res) => {
    const soDienThoai = String(
      req.body.soDienThoai || ''
    ).trim();

    const otp = String(
      req.body.otp || ''
    ).trim();

    if (!PHONE_REGEX.test(soDienThoai)) {
      return res.status(400).json({
        success: false,
        message: 'Số điện thoại không hợp lệ.',
      });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: 'Mã OTP phải gồm 6 chữ số.',
      });
    }

    // -------------------------------------------------
    // Lấy OTP mới nhất chưa sử dụng
    // -------------------------------------------------

    const [otpRows] = await pool.execute(
      `
      SELECT
        ID,
        SODIENTHOAI,
        VAI_TRO,
        MA_HASH,
        EXPIRES_AT,
        SO_LAN_THU,
        DA_SU_DUNG
      FROM OTP_XACTHUC
      WHERE SODIENTHOAI = ?
        AND DA_SU_DUNG = 0
      ORDER BY CREATED_AT DESC, ID DESC
      LIMIT 1
      `,
      [soDienThoai]
    );

    const otpRecord = otpRows[0];

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message:
          'Mã OTP không tồn tại hoặc đã được sử dụng. Vui lòng gửi mã mới.',
      });
    }

    // -------------------------------------------------
    // Kiểm tra số lần nhập sai
    // -------------------------------------------------

    if (
      Number(otpRecord.SO_LAN_THU) >= OTP_MAX_ATTEMPTS
    ) {
      await pool.execute(
        `
        UPDATE OTP_XACTHUC
        SET DA_SU_DUNG = 1
        WHERE ID = ?
        `,
        [otpRecord.ID]
      );

      return res.status(429).json({
        success: false,
        message:
          'Bạn đã nhập sai OTP quá 5 lần. Vui lòng gửi mã mới.',
      });
    }

    // -------------------------------------------------
    // Kiểm tra hết hạn
    // -------------------------------------------------

    if (
      new Date(otpRecord.EXPIRES_AT).getTime() <=
      Date.now()
    ) {
      await pool.execute(
        `
        UPDATE OTP_XACTHUC
        SET DA_SU_DUNG = 1
        WHERE ID = ?
        `,
        [otpRecord.ID]
      );

      return res.status(400).json({
        success: false,
        message:
          'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.',
      });
    }

    // -------------------------------------------------
    // Kiểm tra mã OTP
    // -------------------------------------------------

    const hopLe = soSanhOTP(
      otp,
      otpRecord.MA_HASH
    );

    if (!hopLe) {
      logError(new Error('Mã OTP không chính xác.'), req, { source: 'otp' });
      await pool.execute(
        `
        UPDATE OTP_XACTHUC
        SET SO_LAN_THU = SO_LAN_THU + 1
        WHERE ID = ?
        `,
        [otpRecord.ID]
      );

      const soLanConLai =
        OTP_MAX_ATTEMPTS -
        Number(otpRecord.SO_LAN_THU) -
        1;

      return res.status(400).json({
        success: false,
        message:
          `Mã OTP không chính xác. Bạn còn ${soLanConLai} lần thử.`,
      });
    }

    // -------------------------------------------------
    // Xác định vai trò từ OTP đã lưu
    // Không lấy vai trò từ request xác thực
    // -------------------------------------------------

    const vaiTro = otpRecord.VAI_TRO;

    if (!VAI_TRO_HOP_LE.includes(vaiTro)) {
      return res.status(400).json({
        success: false,
        message:
          'Vai trò trong mã OTP không hợp lệ. Vui lòng gửi lại mã.',
      });
    }

    // -------------------------------------------------
    // Bắt đầu transaction tạo hoặc lấy tài khoản
    // -------------------------------------------------

    const connection = await pool.getConnection();

    let account;

    try {
      await connection.beginTransaction();

      // Đánh dấu OTP đã sử dụng
      const [consumeResult] = await connection.execute(
        `
        UPDATE OTP_XACTHUC
        SET DA_SU_DUNG = 1
        WHERE ID = ?
          AND DA_SU_DUNG = 0
        `,
        [otpRecord.ID]
      );

      if (consumeResult.affectedRows !== 1) {
        throw new Error(
          'Mã OTP đã được sử dụng. Vui lòng gửi mã mới.'
        );
      }

      // Tìm tài khoản
      const [accountRows] = await connection.execute(
        `
        SELECT
          ID,
          SODIENTHOAI,
          MA_DANG_NHAP_NHANH,
          HOTEN,
          EMAIL,
          ANHDAIDIEN_URL,
          VAI_TRO,
          TRANGTHAI
        FROM TAIKHOAN
        WHERE SODIENTHOAI = ?
        LIMIT 1
        FOR UPDATE
        `,
        [soDienThoai]
      );

      account = accountRows[0];

      if (account) {
        // Không cho đổi vai trò
        if (
          account.VAI_TRO &&
          account.VAI_TRO !== vaiTro
        ) {
          throw new Error(
            'Tài khoản đã đăng ký với vai trò khác.'
          );
        }

        if (account.TRANGTHAI !== 'HOAT_DONG') {
          throw new Error(
            'Tài khoản hiện không hoạt động.'
          );
        }

        // Nếu tài khoản cũ chưa có vai trò thì gán vai trò
        if (!account.VAI_TRO) {
          await connection.execute(
            `
            UPDATE TAIKHOAN
            SET VAI_TRO = ?
            WHERE ID = ?
              AND VAI_TRO IS NULL
            `,
            [vaiTro, account.ID]
          );

          account.VAI_TRO = vaiTro;
        }
      } else {
        // Tạo tài khoản mới
        const [createResult] = await connection.execute(
          `
          INSERT INTO TAIKHOAN (
            SODIENTHOAI,
            VAI_TRO,
            TRANGTHAI
          )
          VALUES (?, ?, 'HOAT_DONG')
          `,
          [soDienThoai, vaiTro]
        );

        const [newAccountRows] = await connection.execute(
          `
          SELECT
            ID,
            SODIENTHOAI,
            MA_DANG_NHAP_NHANH,
            HOTEN,
            EMAIL,
            ANHDAIDIEN_URL,
            VAI_TRO,
            TRANGTHAI
          FROM TAIKHOAN
          WHERE ID = ?
          LIMIT 1
          `,
          [createResult.insertId]
        );

        account = newAccountRows[0];
      }

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    // -------------------------------------------------
    // Lấy danh sách bệnh nhân
    // -------------------------------------------------

    let benhNhans = [];

    if (vaiTro === 'BENH_NHAN') {
      const [rows] = await pool.execute(
        `
        SELECT
          tt.ID AS THONGTIN_ID,
          tt.MA_BENHNHAN,
          tt.HOTEN,
          tt.EMAIL,
          tt.SODIENTHOAI,
          tt.ANHDAIDIEN_URL,
          tk_bn.MA_DANG_NHAP_NHANH,
          tt.CREATED_AT AS NGAY_LIEN_KET,
          'BENH_NHAN' AS VAI_TRO
        FROM THONGTIN tt
        LEFT JOIN TAIKHOAN tk_bn
          ON tk_bn.ID = tt.CHU_SO_HUU_ID
        WHERE tt.CHU_SO_HUU_ID = ?
        ORDER BY tt.ID ASC
        `,
        [account.ID]
      );

      benhNhans = rows;
    } else {
      const [rows] = await pool.execute(
        `
        SELECT
          tt.ID AS THONGTIN_ID,
          tt.MA_BENHNHAN,
          tt.HOTEN,
          tt.EMAIL,
          tt.SODIENTHOAI,
          tt.ANHDAIDIEN_URL,
          tk_bn.MA_DANG_NHAP_NHANH,
          lk.CREATED_AT AS NGAY_LIEN_KET,
          'NGUOI_THAN' AS VAI_TRO
        FROM LIENKET_BENHNHAN lk
        INNER JOIN THONGTIN tt
          ON tt.ID = lk.THONGTIN_ID
        LEFT JOIN TAIKHOAN tk_bn
          ON tk_bn.ID = tt.CHU_SO_HUU_ID
        WHERE lk.TAIKHOAN_ID = ?
          AND lk.TRANGTHAI = 'DANG_LIEN_KET'
        ORDER BY lk.CREATED_AT DESC
        `,
        [account.ID]
      );

      benhNhans = rows;
    }

    // -------------------------------------------------
    // Kiểm tra bệnh nhân có thể tạo hồ sơ hay không
    // -------------------------------------------------

    let canTaoHoSoBenhNhan = false;

    if (vaiTro === 'BENH_NHAN') {
      const [profileRows] = await pool.execute(
        `
        SELECT COUNT(*) AS tong
        FROM THONGTIN
        WHERE CHU_SO_HUU_ID = ?
        `,
        [account.ID]
      );

      canTaoHoSoBenhNhan =
        Number(profileRows[0]?.tong || 0) === 0;
    }

    // -------------------------------------------------
    // Tạo JWT
    // -------------------------------------------------

    const user = {
      ID: account.ID,
      TAIKHOAN_ID: account.ID,
      SODIENTHOAI: account.SODIENTHOAI,
      MA_DANG_NHAP_NHANH: account.MA_DANG_NHAP_NHANH || null,
      HOTEN: account.HOTEN,
      EMAIL: account.EMAIL,
      ANHDAIDIEN_URL: account.ANHDAIDIEN_URL,
      VAI_TRO: vaiTro,
      TRANGTHAI: account.TRANGTHAI,
    };

    const token = taoToken(user);

    return res.json({
      success: true,
      message: 'Đăng nhập HappyCare thành công.',
      data: {
        token,
        user,
        vaiTro,
        benhNhans,
        canTaoHoSoBenhNhan,
      },
    });
  })
);

// =====================================================
// POST /quick-login
// ĐĂNG NHẬP NHANH BẰNG MÃ 6 SỐ CHO BỆNH NHÂN LỚN TUỔI
// =====================================================

router.post(
  '/quick-login',
  asyncHandler(async (req, res) => {
    const maDangNhap = String(req.body?.maDangNhap || '')
      .replace(/\D/g, '')
      .trim();

    if (!/^\d{6}$/.test(maDangNhap)) {
      return res.status(400).json({
        success: false,
        message: 'Mã đăng nhập nhanh phải gồm đúng 6 chữ số.',
      });
    }

    const [accountRows] = await pool.execute(
      `SELECT
         ID,
         SODIENTHOAI,
         MA_DANG_NHAP_NHANH,
         HOTEN,
         EMAIL,
         ANHDAIDIEN_URL,
         VAI_TRO,
         TRANGTHAI
       FROM TAIKHOAN
       WHERE MA_DANG_NHAP_NHANH = ?
       LIMIT 1`,
      [maDangNhap]
    );

    const account = accountRows[0];

    if (!account || account.VAI_TRO !== 'BENH_NHAN') {
      return res.status(401).json({
        success: false,
        message:
          'Mã đăng nhập 6 số không đúng. Bác hãy nhờ người thân kiểm tra lại mã nhé.',
      });
    }

    if (account.TRANGTHAI !== 'HOAT_DONG') {
      return res.status(403).json({
        success: false,
        message: 'Tài khoản hiện không hoạt động.',
      });
    }

    let [benhNhans] = await pool.execute(
      `SELECT
         tt.ID AS THONGTIN_ID,
         tt.MA_BENHNHAN,
         tt.HOTEN,
         tt.EMAIL,
         tt.SODIENTHOAI,
         tt.ANHDAIDIEN_URL,
         ? AS MA_DANG_NHAP_NHANH,
         tt.CREATED_AT AS NGAY_LIEN_KET,
         'BENH_NHAN' AS VAI_TRO
       FROM THONGTIN tt
       WHERE tt.CHU_SO_HUU_ID = ?
       ORDER BY tt.ID ASC`,
      [account.MA_DANG_NHAP_NHANH, account.ID]
    );

    // Nếu chưa có hồ sơ thì tự khởi tạo để người lớn tuổi vào thẳng ứng dụng
    if (benhNhans.length === 0) {
      const maBN = 'HC-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      await pool.execute(
        `INSERT INTO THONGTIN (CHU_SO_HUU_ID, MA_BENHNHAN, HOTEN)
         VALUES (?, ?, ?)`,
        [account.ID, maBN, account.HOTEN || 'Bệnh nhân']
      );

      const [reloaded] = await pool.execute(
        `SELECT
           tt.ID AS THONGTIN_ID,
           tt.MA_BENHNHAN,
           tt.HOTEN,
           tt.EMAIL,
           tt.SODIENTHOAI,
           tt.ANHDAIDIEN_URL,
           ? AS MA_DANG_NHAP_NHANH,
           tt.CREATED_AT AS NGAY_LIEN_KET,
           'BENH_NHAN' AS VAI_TRO
         FROM THONGTIN tt
         WHERE tt.CHU_SO_HUU_ID = ?
         ORDER BY tt.ID ASC`,
        [account.MA_DANG_NHAP_NHANH, account.ID]
      );
      benhNhans = reloaded;
    }

    const user = {
      ID: account.ID,
      TAIKHOAN_ID: account.ID,
      SODIENTHOAI: account.SODIENTHOAI,
      MA_DANG_NHAP_NHANH: account.MA_DANG_NHAP_NHANH,
      HOTEN: account.HOTEN,
      EMAIL: account.EMAIL,
      ANHDAIDIEN_URL: account.ANHDAIDIEN_URL,
      VAI_TRO: 'BENH_NHAN',
      TRANGTHAI: account.TRANGTHAI,
    };

    const token = taoToken(user);

    return res.json({
      success: true,
      message: 'Đăng nhập nhanh thành công.',
      data: {
        token,
        user,
        vaiTro: 'BENH_NHAN',
        benhNhans,
        canTaoHoSoBenhNhan: false,
      },
    });
  })
);

module.exports = router;
