const express = require('express');
const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { xacThucTaiKhoan } = require('../middleware/auth.middleware');
const {
  layTaiKhoanId,
  idHopLe,
  coQuyenTruyCapHoSo,
} = require('../utils/profileAccess');

const router = express.Router();
router.use(xacThucTaiKhoan);

const ALLOWED_GAMES = ['CARD_MATCH', 'WHATS_MISSING'];
const ALLOWED_LEVELS = ['DE', 'TRUNG_BINH', 'NANG_CAO'];
const ALLOWED_SUPPORT = ['NHIEU', 'VUA', 'IT'];
const ALLOWED_STATUS = ['HOAN_THANH', 'TAM_DUNG', 'BO_QUA', 'KHONG_PHAN_HOI'];
const ALLOWED_EMOTIONS = ['VUI', 'BINH_THUONG', 'MET', 'LO_LANG'];

function nonNegInt(val, def = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : def;
}

// =====================================================
// 1. POST /api/tro-choi/phien
// Lưu kết quả 1 lượt chơi Card Match hoặc What's Missing
// =====================================================
router.post(
  '/phien',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền lưu kết quả trò chơi cho hồ sơ này.',
      });
    }

    const troChoi = String(req.body?.troChoi || '').toUpperCase();
    const mucDo = String(req.body?.mucDo || 'DE').toUpperCase();
    const defaultSupport =
      mucDo === 'DE' ? 'NHIEU' : mucDo === 'TRUNG_BINH' ? 'VUA' : 'IT';
    const mucHoTro = String(req.body?.mucHoTro || defaultSupport).toUpperCase();
    const trangThai = String(req.body?.trangThai || 'HOAN_THANH').toUpperCase();
    const camXucRaw = req.body?.camXuc
      ? String(req.body.camXuc).toUpperCase()
      : null;

    if (!ALLOWED_GAMES.includes(troChoi)) {
      return res.status(400).json({
        success: false,
        message: 'Tên trò chơi không hợp lệ (CARD_MATCH hoặc WHATS_MISSING).',
      });
    }

    if (
      !ALLOWED_LEVELS.includes(mucDo) ||
      !ALLOWED_SUPPORT.includes(mucHoTro) ||
      !ALLOWED_STATUS.includes(trangThai)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Mức độ, mức hỗ trợ hoặc trạng thái phiên không hợp lệ.',
      });
    }

    const camXuc =
      camXucRaw && ALLOWED_EMOTIONS.includes(camXucRaw) ? camXucRaw : null;

    const soCapDung = nonNegInt(req.body?.soCapDung);
    const tongMucTieu = nonNegInt(req.body?.tongMucTieu);
    const soLanChonSai = nonNegInt(req.body?.soLanChonSai);
    const soCauBoQua = nonNegInt(req.body?.soCauBoQua);
    const soLanCham = nonNegInt(req.body?.soLanCham);
    const soLanThuLai = nonNegInt(req.body?.soLanThuLai);
    const soLanGoiY = nonNegInt(req.body?.soLanGoiY);
    const thoiGianPhanHoiTbMs = nonNegInt(req.body?.thoiGianPhanHoiTbMs);
    const tongThoiLuongGiay = nonNegInt(req.body?.tongThoiLuongGiay);
    const ghiChu = req.body?.ghiChu
      ? String(req.body.ghiChu).trim().slice(0, 255)
      : null;
    const chiTiet = req.body?.chiTiet ? JSON.stringify(req.body.chiTiet) : null;

    const [insertRes] = await pool.execute(
      `INSERT INTO TROCHOI_PHIENCHOI
       (
         THONGTIN_ID, TAIKHOAN_CHOI_ID, TRO_CHOI, MUC_DO, MUC_HO_TRO,
         SO_CAP_DUNG, TONG_MUC_TIEU, SO_LAN_CHON_SAI, SO_CAU_BO_QUA,
         SO_LAN_CHAM, SO_LAN_THU_LAI, SO_LAN_GOI_Y,
         THOI_GIAN_PHAN_HOI_TB_MS, TONG_THOI_LUONG_GIAY,
         TRANG_THAI, CAM_XUC, GHI_CHU, CHI_TIET
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        thongTinId,
        accountId || null,
        troChoi,
        mucDo,
        mucHoTro,
        soCapDung,
        tongMucTieu,
        soLanChonSai,
        soCauBoQua,
        soLanCham,
        soLanThuLai,
        soLanGoiY,
        thoiGianPhanHoiTbMs,
        tongThoiLuongGiay,
        trangThai,
        camXuc,
        ghiChu,
        chiTiet,
      ]
    );

    const [rows] = await pool.execute(
      `SELECT * FROM TROCHOI_PHIENCHOI WHERE ID = ? LIMIT 1`,
      [insertRes.insertId]
    );

    return res.status(201).json({
      success: true,
      message: 'Đã lưu kết quả lượt chơi cùng Mimi.',
      data: rows[0],
    });
  })
);

// =====================================================
// 2. GET /api/tro-choi/bao-cao?thongTinId=1
// Báo cáo tiến bộ theo ngày/tuần/tháng cho Người thân
// =====================================================
router.get(
  '/bao-cao',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.query.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền xem báo cáo trò chơi của hồ sơ này.',
      });
    }

    const [[counts]] = await pool.execute(
      `SELECT
         COUNT(CASE WHEN DATE(CREATED_AT) = CURDATE() THEN 1 END) AS homNay,
         COUNT(CASE WHEN CREATED_AT >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 END) AS tuanNay,
         COUNT(CASE WHEN CREATED_AT >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 END) AS thangNay,
         COUNT(*) AS tongTatCa
       FROM TROCHOI_PHIENCHOI
       WHERE THONGTIN_ID = ?`,
      [thongTinId]
    );

    // Nhóm theo đúng loại trò chơi & độ khó tương đương theo nguyên tắc đánh giá
    const [grouped] = await pool.execute(
      `SELECT
         TRO_CHOI,
         MUC_DO,
         COUNT(*) AS soLuot,
         SUM(SO_CAP_DUNG) AS tongDung,
         SUM(SO_LAN_CHON_SAI) AS tongSai,
         SUM(SO_CAU_BO_QUA) AS tongBoQua,
         ROUND(AVG(SO_LAN_THU_LAI), 1) AS thuLaiTb,
         ROUND(AVG(SO_LAN_GOI_Y), 1) AS goiYTb,
         ROUND(AVG(THOI_GIAN_PHAN_HOI_TB_MS)) AS phanHoiTbMs,
         ROUND(AVG(TONG_THOI_LUONG_GIAY)) AS thoiLuongTbGiay
       FROM TROCHOI_PHIENCHOI
       WHERE THONGTIN_ID = ?
       GROUP BY TRO_CHOI, MUC_DO
       ORDER BY TRO_CHOI ASC, FIELD(MUC_DO, 'DE', 'TRUNG_BINH', 'NANG_CAO')`,
      [thongTinId]
    );

    const thongKeTheoNhom = grouped.map((row) => {
      const tongDung = Number(row.tongDung || 0);
      const tongSai = Number(row.tongSai || 0);
      // Không tính bỏ qua / không phản hồi là trả lời sai theo nguyên tắc đề xuất
      const mauSo = tongDung + tongSai;
      const tyLeDung = mauSo > 0 ? Math.round((tongDung / mauSo) * 100) : 100;
      return {
        troChoi: row.TRO_CHOI,
        mucDo: row.MUC_DO,
        soLuot: Number(row.soLuot || 0),
        tyLeDung,
        thuLaiTb: Number(row.thuLaiTb || 0),
        goiYTb: Number(row.goiYTb || 0),
        phanHoiTbMs: Number(row.phanHoiTbMs || 0),
        thoiLuongTbGiay: Number(row.thoiLuongTbGiay || 0),
      };
    });

    const [phienGanDay] = await pool.execute(
      `SELECT
         ID, TRO_CHOI, MUC_DO, MUC_HO_TRO,
         SO_CAP_DUNG, TONG_MUC_TIEU, SO_LAN_CHON_SAI, SO_CAU_BO_QUA,
         SO_LAN_CHAM, SO_LAN_THU_LAI, SO_LAN_GOI_Y,
         THOI_GIAN_PHAN_HOI_TB_MS, TONG_THOI_LUONG_GIAY,
         TRANG_THAI, CAM_XUC, GHI_CHU, CREATED_AT
       FROM TROCHOI_PHIENCHOI
       WHERE THONGTIN_ID = ?
       ORDER BY CREATED_AT DESC, ID DESC
       LIMIT 30`,
      [thongTinId]
    );

    const [camXucRows] = await pool.execute(
      `SELECT CAM_XUC, COUNT(*) AS soLan
       FROM TROCHOI_PHIENCHOI
       WHERE THONGTIN_ID = ?
         AND CAM_XUC IS NOT NULL
         AND CREATED_AT >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       GROUP BY CAM_XUC`,
      [thongTinId]
    );

    return res.json({
      success: true,
      data: {
        luotChoi: {
          homNay: Number(counts?.homNay || 0),
          tuanNay: Number(counts?.tuanNay || 0),
          thangNay: Number(counts?.thangNay || 0),
          tongTatCa: Number(counts?.tongTatCa || 0),
        },
        thongKeTheoNhom,
        camXucThang: camXucRows,
        phienGanDay,
        khuyenCaoYTe:
          'Kết quả trò chơi chỉ phản ánh hoạt động rèn luyện trong ứng dụng, không thay thế đánh giá chuyên môn và không tự kết luận bệnh Alzheimer tiến triển hay cải thiện.',
      },
    });
  })
);

module.exports = router;
