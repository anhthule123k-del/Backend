
const express = require('express');
const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const multer = require('multer');

const { xacThucTaiKhoan } = require('../middleware/auth.middleware');

const {
  verifyMedicationImages,
  verifyMedicationGroup,
} = require('../services/verifyMedication.service');
const {
  guiThongBaoChoTaiKhoan,
} = require('../services/notification.service');

const router = express.Router();

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

// =====================================================
// 1. XÁC THỰC TÀI KHOẢN
// =====================================================

router.use(xacThucTaiKhoan);

function layTaiKhoanId(req) {
  return Number(req.account?.ID);
}

function laBenhNhan(req) {
  return req.account?.VAI_TRO === 'BENH_NHAN';
}

function laNguoiThan(req) {
  return req.account?.VAI_TRO === 'NGUOI_THAN';
}
// =====================================================
// 2. KIỂM TRA QUYỀN TRUY CẬP HỒ SƠ
// Chủ sở hữu hoặc người thân đang liên kết
// =====================================================

async function coQuyenTruyCapHoSo(accountId, thongTinId) {
  const [rows] = await pool.execute(
    `SELECT EXISTS (
       SELECT 1
       FROM THONGTIN tt
       WHERE tt.ID = ?
         AND (
           tt.CHU_SO_HUU_ID = ?
           OR EXISTS (
             SELECT 1
             FROM LIENKET_BENHNHAN lk
             WHERE lk.THONGTIN_ID = tt.ID
               AND lk.TAIKHOAN_ID = ?
               AND lk.TRANGTHAI = 'DANG_LIEN_KET'
           )
         )
     ) AS CO_QUYEN`,
    [thongTinId, accountId, accountId],
  );

  return Number(rows[0]?.CO_QUYEN) === 1;
}

// =====================================================
// 3. KIỂM TRA CHỦ SỞ HỮU HỒ SƠ
// =====================================================

async function laChuSoHuuHoSo(accountId, thongTinId) {
  const [rows] = await pool.execute(
    `SELECT ID
     FROM THONGTIN
     WHERE ID = ?
       AND CHU_SO_HUU_ID = ?
     LIMIT 1`,
    [thongTinId, accountId],
  );

  return rows.length > 0;
}

// =====================================================
// 4. LẤY THUỐC KÈM KIỂM TRA QUYỀN TRUY CẬP
// =====================================================

async function layThuocCoQuyen(accountId, thuocId) {
  const [rows] = await pool.execute(
    `SELECT dt.*
     FROM DANHSACHTHUOC dt
     INNER JOIN THONGTIN tt ON tt.ID = dt.THONGTIN_ID
     WHERE dt.ID = ?
       AND (
         tt.CHU_SO_HUU_ID = ?
         OR EXISTS (
           SELECT 1
           FROM LIENKET_BENHNHAN lk
           WHERE lk.THONGTIN_ID = tt.ID
             AND lk.TAIKHOAN_ID = ?
             AND lk.TRANGTHAI = 'DANG_LIEN_KET'
         )
       )
     LIMIT 1`,
    [thuocId, accountId, accountId],
  );

  return rows[0] || null;
}

// =====================================================
// 5. KIỂM TRA DỮ LIỆU THUỐC
// =====================================================

function validateMedication(body) {
  const thongTinId = Number(body.thongTinId);

  const tenThuoc = String(body.tenThuoc || '').trim();

  const soLuong =
    body.soLuong == null || body.soLuong === ''
      ? null
      : Number(body.soLuong);
  const tongSoVien =
    body.tongSoVien == null || body.tongSoVien === ''
      ? null
      : Number(body.tongSoVien);
  const nhomTonKhoId = body.nhomTonKhoId
    ? String(body.nhomTonKhoId).trim()
    : null;

  const mauThuoc = body.mauThuoc
    ? String(body.mauThuoc).trim()
    : null;

  const lieuDung = body.lieuDung
    ? String(body.lieuDung).trim()
    : null;

  const lanMoiNgay =
    body.lanMoiNgay == null || body.lanMoiNgay === ''
      ? null
      : Number(body.lanMoiNgay);

  const gioUong = String(body.gioUong || '').slice(0, 5);
  const ngayBatDau = String(body.ngayBatDau || '').trim();
  const thuTrongTuan = body.thuTrongTuan == null
    ? null
    : body.thuTrongTuan;
  const truocSauAn = String(body.truocSauAn || 'KHONG').toUpperCase();
  const ghiChu = body.ghiChu ? String(body.ghiChu).trim() : null;
  const nhomThuoc = body.nhomThuoc ? String(body.nhomThuoc).trim() : null;
  const congDung = body.congDung ? String(body.congDung).trim() : null;
  const chongChiDinh = body.chongChiDinh ? String(body.chongChiDinh).trim() : null;
  const tacDungPhu = body.tacDungPhu ? String(body.tacDungPhu).trim() : null;
  const luuY = body.luuY ? String(body.luuY).trim() : null;

  if (!Number.isSafeInteger(thongTinId) || thongTinId <= 0) {
    return {
      error: 'thongTinId không hợp lệ.',
    };
  }

  if (!tenThuoc) {
    return {
      error: 'Tên thuốc không được để trống.',
    };
  }

  if (tenThuoc.length > 150) {
    return {
      error: 'Tên thuốc không được vượt quá 150 ký tự.',
    };
  }

  if (
    soLuong !== null &&
    (!Number.isInteger(soLuong) || soLuong <= 0)
  ) {
    return {
      error: 'Số lượng thuốc phải là số nguyên lớn hơn 0.',
    };
  }

  if (
    tongSoVien !== null &&
    (!Number.isInteger(tongSoVien) || tongSoVien < 0)
  ) {
    return { error: 'Tổng số viên phải là số nguyên không âm.' };
  }

  if (
    nhomTonKhoId !== null &&
    (nhomTonKhoId.length > 64 || !/^[a-zA-Z0-9-]+$/.test(nhomTonKhoId))
  ) {
    return { error: 'Mã nhóm tồn kho không hợp lệ.' };
  }

  const parsedStartDate = /^\d{4}-\d{2}-\d{2}$/.test(ngayBatDau)
    ? new Date(`${ngayBatDau}T00:00:00Z`)
    : null;
  if (
    !parsedStartDate ||
    Number.isNaN(parsedStartDate.getTime()) ||
    parsedStartDate.toISOString().slice(0, 10) !== ngayBatDau
  ) {
    return { error: 'Ngày bắt đầu phải theo định dạng YYYY-MM-DD.' };
  }

  if (
    thuTrongTuan !== null &&
    (!Array.isArray(thuTrongTuan) ||
      thuTrongTuan.length === 0 ||
      thuTrongTuan.some((day) => !Number.isInteger(day) || day < 0 || day > 6))
  ) {
    return { error: 'Vui lòng chọn ít nhất một ngày uống hợp lệ trong tuần.' };
  }

  if (!['TRUOC', 'SAU', 'KHONG'].includes(truocSauAn)) {
    return { error: 'Thời điểm uống so với bữa ăn không hợp lệ.' };
  }

  if (!timeRegex.test(gioUong)) {
    return {
      error: 'Giờ uống phải theo định dạng HH:mm, ví dụ 08:30.',
    };
  }

  if (
    lanMoiNgay !== null &&
    (!Number.isInteger(lanMoiNgay) || lanMoiNgay <= 0)
  ) {
    return {
      error: 'Số lần uống mỗi ngày phải là số nguyên lớn hơn 0.',
    };
  }

  return {
    value: {
      thongTinId,
      tenThuoc,
      soLuong,
      tongSoVien,
      nhomTonKhoId,
      mauThuoc,
      lieuDung,
      lanMoiNgay,
      gioUong,
      ngayBatDau,
      thuTrongTuan: thuTrongTuan ? [...new Set(thuTrongTuan)] : null,
      truocSauAn,
      ghiChu,
      nhomThuoc,
      congDung,
      chongChiDinh,
      tacDungPhu,
      luuY,
    },
  };
}

// =====================================================
// 6. THÊM THUỐC
// Chỉ người thân được quản lý thuốc
// =====================================================

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);

    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân được thêm thuốc.',
      });
    }

    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập không hợp lệ.',
      });
    }

    const validation = validateMedication(req.body);

    if (validation.error) {
      return res.status(400).json({
        success: false,
        message: validation.error,
      });
    }

    const {
      thongTinId,
      tenThuoc,
      soLuong,
      tongSoVien,
      nhomTonKhoId,
      mauThuoc,
      lieuDung,
      lanMoiNgay,
      gioUong,
      ngayBatDau,
      thuTrongTuan,
      truocSauAn,
      ghiChu,
      nhomThuoc,
      congDung,
      chongChiDinh,
      tacDungPhu,
      luuY,
    } = validation.value;

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId,
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền thêm thuốc vào hồ sơ này.',
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO DANHSACHTHUOC
       (
         THONGTIN_ID,
         TENTHUOC,
         SOLUONG,
         TONG_SO_VIEN,
         NHOM_TON_KHO_ID,
         MAUTHUOC,
         GIOUONG,
         LIEUDUNG,
         LANMOINGAY,
         NGAY_BAT_DAU,
         THU_TRONG_TUAN,
         TRUOC_SAU_AN,
         GHI_CHU,
         NHOM_THUOC,
         CONGDUNG,
         CHONG_CHI_DINH,
         TAC_DUNG_PHU,
         LUU_Y
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        thongTinId,
        tenThuoc,
        soLuong,
        tongSoVien,
        nhomTonKhoId,
        mauThuoc,
        `${gioUong}:00`,
        lieuDung,
        lanMoiNgay,
        ngayBatDau,
        thuTrongTuan ? JSON.stringify(thuTrongTuan) : null,
        truocSauAn,
        ghiChu,
        nhomThuoc,
        congDung,
        chongChiDinh,
        tacDungPhu,
        luuY,
      ],
    );

    const [rows] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE ID = ?`,
      [result.insertId],
    );

    // Nếu Người thân thêm thuốc, gửi thông báo để máy Bệnh nhân đồng bộ lịch nhắc
    if (req.account?.VAI_TRO === 'NGUOI_THAN') {
      const [ttRows] = await pool.execute(
        `SELECT CHU_SO_HUU_ID FROM THONGTIN WHERE ID = ? LIMIT 1`,
        [thongTinId]
      );
      if (ttRows[0]?.CHU_SO_HUU_ID) {
        const tenNT = req.account.HOTEN?.trim() || 'Người thân';
        await guiThongBaoChoTaiKhoan({
          taiKhoanNhanIds: [Number(ttRows[0].CHU_SO_HUU_ID)],
          taiKhoanGuiId: accountId,
          thongTinId,
          loai: 'CAP_NHAT_THUOC',
          tieuDe: '💊 Lịch uống thuốc mới từ người thân',
          noiDung: `${tenNT} vừa thêm thuốc "${tenThuoc}" (${lieuDung || 'theo chỉ định'}) vào lúc ${gioUong}.`,
          mucDo: 'THONG_TIN',
          pushData: { type: 'MEDICATION_SYNC', thongTinId },
        });
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Thêm thuốc thành công.',
      data: rows[0],
    });
  }),
);

// =====================================================
// 7. LẤY DANH SÁCH THUỐC
// =====================================================

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = Number(req.query.thongTinId);

    if (
      !Number.isSafeInteger(accountId) ||
      accountId <= 0 ||
      !Number.isSafeInteger(thongTinId) ||
      thongTinId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Cần truyền thongTinId hợp lệ.',
      });
    }

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId,
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem thuốc của hồ sơ này.',
      });
    }

    const [rows] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE THONGTIN_ID = ?
         AND HOATDONG = TRUE
       ORDER BY GIOUONG ASC, ID ASC`,
      [thongTinId],
    );

    return res.json({
      success: true,
      data: rows,
    });
  }),
);

// =====================================================
// 7B. QUẢN LÝ TỒN KHO THUỐC (NGƯỜI THÂN XEM & NẠP KHO)
// GET /api/thuoc/ton-kho?thongTinId=1
// PATCH /api/thuoc/:id/ton-kho
// =====================================================

router.get(
  '/ton-kho',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = Number(req.query.thongTinId);

    if (
      !Number.isSafeInteger(accountId) ||
      accountId <= 0 ||
      !Number.isSafeInteger(thongTinId) ||
      thongTinId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Cần truyền thongTinId hợp lệ.',
      });
    }

    if (!(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem tồn kho hồ sơ này.',
      });
    }

    const [rows] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE THONGTIN_ID = ?
         AND HOATDONG = TRUE
       ORDER BY TENTHUOC ASC, GIOUONG ASC`,
      [thongTinId],
    );

    const grouped = new Map();
    for (const row of rows) {
      const key = row.NHOM_TON_KHO_ID
        ? `group:${row.NHOM_TON_KHO_ID}`
        : `name:${String(row.TENTHUOC || '').trim().toLowerCase()}`;
      const existing = grouped.get(key) || {
        key,
        thuocDaiDienId: Number(row.ID),
        nhomTonKhoId: row.NHOM_TON_KHO_ID || null,
        tenThuoc: row.TENTHUOC,
        lieuDung: row.LIEUDUNG || '',
        tongSoVien: row.TONG_SO_VIEN == null ? null : Number(row.TONG_SO_VIEN),
        tongLieuMoiNgay: 0,
        soBuoiMoiNgay: 0,
        cacGioUong: [],
        anhMauUrl: row.ANH_MAU_URL || null,
        thuocIds: [],
      };

      existing.thuocIds.push(Number(row.ID));
      existing.tongLieuMoiNgay += Number(row.SOLUONG) || 1;
      existing.soBuoiMoiNgay += 1;
      const gio = String(row.GIOUONG || '').slice(0, 5);
      if (gio && !existing.cacGioUong.includes(gio)) {
        existing.cacGioUong.push(gio);
      }
      if (!existing.anhMauUrl && row.ANH_MAU_URL) {
        existing.anhMauUrl = row.ANH_MAU_URL;
      }
      if (existing.tongSoVien == null && row.TONG_SO_VIEN != null) {
        existing.tongSoVien = Number(row.TONG_SO_VIEN);
      }
      grouped.set(key, existing);
    }

    const items = Array.from(grouped.values()).map((item) => {
      const soNgayConLai =
        item.tongSoVien != null && item.tongLieuMoiNgay > 0
          ? Math.floor(item.tongSoVien / item.tongLieuMoiNgay)
          : null;
      let trangThaiKho = 'CHUA_THEO_DOI';
      if (item.tongSoVien != null) {
        if (item.tongSoVien === 0) trangThaiKho = 'DA_HET';
        else if (item.tongSoVien <= 5 || (soNgayConLai !== null && soNgayConLai <= 3)) {
          trangThaiKho = 'SAP_HET';
        } else {
          trangThaiKho = 'DU_DUNG';
        }
      }
      return {
        ...item,
        soNgayConLai,
        trangThaiKho,
      };
    });

    return res.json({
      success: true,
      data: {
        items,
        tongQuan: {
          tongLoaiThuoc: items.length,
          daHet: items.filter((x) => x.trangThaiKho === 'DA_HET').length,
          sapHet: items.filter((x) => x.trangThaiKho === 'SAP_HET').length,
          duDung: items.filter((x) => x.trangThaiKho === 'DU_DUNG').length,
        },
      },
    });
  }),
);

router.patch(
  '/:id/ton-kho',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);
    const mode = String(req.body?.mode || 'SET').toUpperCase();
    const soVien = Number(req.body?.tongSoVien);

    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân mới được cập nhật tồn kho thuốc.',
      });
    }

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    if (!['SET', 'ADD'].includes(mode) || !Number.isInteger(soVien) || soVien < 0) {
      return res.status(400).json({
        success: false,
        message: 'Số viên cập nhật phải là số nguyên không âm.',
      });
    }

    const thuoc = await layThuocCoQuyen(accountId, id);
    if (!thuoc) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    const currentStock = thuoc.TONG_SO_VIEN == null ? 0 : Number(thuoc.TONG_SO_VIEN);
    const nextStock = mode === 'ADD' ? currentStock + soVien : soVien;

    if (thuoc.NHOM_TON_KHO_ID) {
      await pool.execute(
        `UPDATE DANHSACHTHUOC
         SET TONG_SO_VIEN = ?
         WHERE THONGTIN_ID = ?
           AND NHOM_TON_KHO_ID = ?`,
        [nextStock, thuoc.THONGTIN_ID, thuoc.NHOM_TON_KHO_ID],
      );
    } else {
      await pool.execute(
        `UPDATE DANHSACHTHUOC
         SET TONG_SO_VIEN = ?
         WHERE ID = ?`,
        [nextStock, id],
      );
    }

    return res.json({
      success: true,
      message: mode === 'ADD'
        ? `Đã nạp thêm ${soVien} đơn vị. Tồn kho hiện tại: ${nextStock}.`
        : `Đã cập nhật tồn kho thành ${nextStock}.`,
      data: {
        id,
        tongSoVien: nextStock,
      },
    });
  }),
);

// =====================================================
// 8. LƯU ẢNH MẪU THUỐC
// Bệnh nhân và người thân đều được lưu
// =====================================================

router.put(
  '/:id/anh-mau',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);

    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân được quản lý ảnh mẫu thuốc.',
      });
    }

    const anhMauUrl = String(
      req.body?.anhMauUrl || '',
    ).trim();

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    if (!anhMauUrl) {
      return res.status(400).json({
        success: false,
        message: 'URL ảnh mẫu không được để trống.',
      });
    }

    if (anhMauUrl.length > 500) {
      return res.status(400).json({
        success: false,
        message: 'URL ảnh mẫu quá dài.',
      });
    }

    let parsedUrl;

    try {
      parsedUrl = new URL(anhMauUrl);
    } catch {
      return res.status(400).json({
        success: false,
        message: 'URL ảnh mẫu không hợp lệ.',
      });
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return res.status(400).json({
        success: false,
        message: 'URL ảnh mẫu không hợp lệ.',
      });
    }

    const thuoc = await layThuocCoQuyen(accountId, id);

    if (!thuoc) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    const [result] = await pool.execute(
      `UPDATE DANHSACHTHUOC
       SET ANH_MAU_URL = ?
       WHERE ID = ?`,
      [anhMauUrl, id],
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: 'Không thể lưu ảnh mẫu thuốc.',
      });
    }

    const [rows] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE ID = ?`,
      [id],
    );

    return res.json({
      success: true,
      message: 'Đã lưu ảnh mẫu thuốc.',
      data: rows[0],
    });
  }),
);

// =====================================================
// 9. ĐỐI CHIẾU ẢNH THUỐC
// CHỈ TÀI KHOẢN BENH_NHAN ĐƯỢC SỬ DỤNG
// =====================================================

router.post(
  '/ca/doi-chieu-anh',
  upload.single('anhHienTai'),
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    if (!laBenhNhan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ tài khoản bệnh nhân mới được đối chiếu ca thuốc.',
      });
    }

    let medicationIds;
    try {
      medicationIds = JSON.parse(String(req.body?.thuocIds || '[]'));
    } catch {
      return res.status(400).json({ success: false, message: 'Danh sách thuốc không hợp lệ.' });
    }
    if (!Array.isArray(medicationIds) || !medicationIds.length || medicationIds.length > 20) {
      return res.status(400).json({ success: false, message: 'Ca thuốc phải có từ 1 đến 20 loại thuốc.' });
    }
    const ids = [...new Set(medicationIds.map(Number))];
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      return res.status(400).json({ success: false, message: 'ID thuốc không hợp lệ.' });
    }
    if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
      return res.status(400).json({ success: false, message: 'Vui lòng chụp ảnh ca thuốc định dạng JPEG, PNG hoặc WEBP.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    const [medications] = await pool.execute(
      `SELECT ID, THONGTIN_ID, TENTHUOC, SOLUONG, ANH_MAU_URL
       FROM DANHSACHTHUOC
       WHERE ID IN (${placeholders}) AND HOATDONG = TRUE`,
      ids,
    );
    if (medications.length !== ids.length) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đủ thuốc trong ca.' });
    }
    const thongTinId = Number(medications[0].THONGTIN_ID);
    if (
      medications.some((medication) => Number(medication.THONGTIN_ID) !== thongTinId) ||
      !(await laChuSoHuuHoSo(accountId, thongTinId))
    ) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền đối chiếu ca thuốc này.' });
    }

    const data = await verifyMedicationGroup(medications, {
      buffer: req.file.buffer,
      mimetype: req.file.mimetype,
    });
    return res.json({
      success: true,
      message: 'Đã hoàn thành đối chiếu ảnh cả ca.',
      data,
    });
  }),
);

router.post(
  '/:id/doi-chieu-anh',
  upload.single('anhHienTai'),
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);

    // Kiểm tra vai trò tài khoản
    if (!laBenhNhan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ tài khoản bệnh nhân mới được đối chiếu ảnh thuốc.',
      });
    }

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    const thuoc = await layThuocCoQuyen(accountId, id);

    if (!thuoc) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    // Kiểm tra chủ sở hữu hồ sơ
    const laChu = await laChuSoHuuHoSo(
      accountId,
      thuoc.THONGTIN_ID,
    );

    if (!laChu) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không phải chủ sở hữu hồ sơ bệnh nhân này.',
      });
    }

    const anhHienTai = req.file;

    if (!anhHienTai) {
      return res.status(400).json({
        success: false,
        message: 'Bạn chưa gửi ảnh thuốc hiện tại.',
      });
    }

    const allowedMimeTypes = [
      'image/jpeg',
      'image/png',
      'image/webp',
    ];

    if (!allowedMimeTypes.includes(anhHienTai.mimetype)) {
      return res.status(400).json({
        success: false,
        message: 'Ảnh phải có định dạng JPEG, PNG hoặc WEBP.',
      });
    }

    if (!thuoc.ANH_MAU_URL) {
      return res.status(400).json({
        success: false,
        message: 'Thuốc chưa có ảnh mẫu. Vui lòng lưu ảnh mẫu trước.',
      });
    }

    const data = await verifyMedicationImages(
      thuoc.ANH_MAU_URL,
      {
        buffer: anhHienTai.buffer,
        mimetype: anhHienTai.mimetype,
      },
    );

    return res.json({
      success: true,
      message: 'Đã hoàn thành đối chiếu hình ảnh.',
      data,
    });
  }),
);

// =====================================================
// 10. CHI TIẾT THUỐC
// =====================================================

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    const thuoc = await layThuocCoQuyen(accountId, id);

    if (!thuoc) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    return res.json({
      success: true,
      data: thuoc,
    });
  }),
);

// =====================================================
// 11. CẬP NHẬT THUỐC
// Không được chuyển thuốc sang hồ sơ khác
// =====================================================

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);

    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân được sửa thông tin thuốc.',
      });
    }

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    const thuocCu = await layThuocCoQuyen(accountId, id);

    if (!thuocCu) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    const validation = validateMedication(req.body);

    if (validation.error) {
      return res.status(400).json({
        success: false,
        message: validation.error,
      });
    }

    const {
      thongTinId,
      tenThuoc,
      soLuong,
      tongSoVien,
      nhomTonKhoId,
      mauThuoc,
      lieuDung,
      lanMoiNgay,
      gioUong,
      ngayBatDau,
      thuTrongTuan,
      truocSauAn,
      ghiChu,
      nhomThuoc,
      congDung,
      chongChiDinh,
      tacDungPhu,
      luuY,
    } = validation.value;

    // Không cho chuyển thuốc sang hồ sơ bệnh nhân khác
    if (Number(thuocCu.THONGTIN_ID) !== thongTinId) {
      return res.status(400).json({
        success: false,
        message: 'Không được chuyển thuốc sang hồ sơ bệnh nhân khác.',
      });
    }

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId,
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền cập nhật thuốc trong hồ sơ này.',
      });
    }

    const [result] = await pool.execute(
      `UPDATE DANHSACHTHUOC
       SET TENTHUOC = ?,
           SOLUONG = ?,
           TONG_SO_VIEN = ?,
           NHOM_TON_KHO_ID = ?,
           MAUTHUOC = ?,
           GIOUONG = ?,
           LIEUDUNG = ?,
           LANMOINGAY = ?,
           NGAY_BAT_DAU = ?,
           THU_TRONG_TUAN = ?,
           TRUOC_SAU_AN = ?,
           GHI_CHU = ?,
           NHOM_THUOC = ?,
           CONGDUNG = ?,
           CHONG_CHI_DINH = ?,
           TAC_DUNG_PHU = ?,
           LUU_Y = ?
       WHERE ID = ?
         AND THONGTIN_ID = ?`,
      [
        tenThuoc,
        soLuong,
        tongSoVien,
        nhomTonKhoId,
        mauThuoc,
        `${gioUong}:00`,
        lieuDung,
        lanMoiNgay,
        ngayBatDau,
        thuTrongTuan ? JSON.stringify(thuTrongTuan) : null,
        truocSauAn,
        ghiChu,
        nhomThuoc,
        congDung,
        chongChiDinh,
        tacDungPhu,
        luuY,
        id,
        thongTinId,
      ],
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: 'Không thể cập nhật thuốc.',
      });
    }

    if (nhomTonKhoId) {
      await pool.execute(
        `UPDATE DANHSACHTHUOC
         SET TENTHUOC = ?,
             SOLUONG = ?,
             TONG_SO_VIEN = ?,
             MAUTHUOC = ?,
             LIEUDUNG = ?,
             LANMOINGAY = ?,
             NGAY_BAT_DAU = ?,
             THU_TRONG_TUAN = ?,
             TRUOC_SAU_AN = ?,
             GHI_CHU = ?,
             NHOM_THUOC = ?,
             CONGDUNG = ?,
             CHONG_CHI_DINH = ?,
             TAC_DUNG_PHU = ?,
             LUU_Y = ?
         WHERE THONGTIN_ID = ?
           AND NHOM_TON_KHO_ID = ?`,
        [
          tenThuoc,
          soLuong,
          tongSoVien,
          mauThuoc,
          lieuDung,
          lanMoiNgay,
          ngayBatDau,
          thuTrongTuan ? JSON.stringify(thuTrongTuan) : null,
          truocSauAn,
          ghiChu,
          nhomThuoc,
          congDung,
          chongChiDinh,
          tacDungPhu,
          luuY,
          thongTinId,
          nhomTonKhoId,
        ],
      );
    }

    const medicationIds = nhomTonKhoId
      ? (
          await pool.execute(
            `SELECT ID
             FROM DANHSACHTHUOC
             WHERE THONGTIN_ID = ? AND NHOM_TON_KHO_ID = ?`,
            [thongTinId, nhomTonKhoId],
          )
        )[0].map((row) => Number(row.ID)).filter(Boolean)
      : [id];

    if (medicationIds.length) {
      const placeholders = medicationIds.map(() => '?').join(',');
      await pool.execute(
        `UPDATE DSBAOCAO
         SET TENTHUOC = ?,
             SOLUONG = ?,
             MAUTHUOC = ?,
             GIOUONG = ?
         WHERE THONGTIN_ID = ?
           AND THUOC_ID IN (${placeholders})
           AND NGAYUONG >= CURDATE()
           AND TRANGTHAI = 'CHUA_UONG'`,
        [
          tenThuoc,
          soLuong,
          mauThuoc,
          `${gioUong}:00`,
          thongTinId,
          ...medicationIds,
        ],
      );
    }

    if (laNguoiThan(req)) {
      const [profileRows] = await pool.execute(
        'SELECT CHU_SO_HUU_ID FROM THONGTIN WHERE ID = ? LIMIT 1',
        [thongTinId],
      );
      if (profileRows[0]?.CHU_SO_HUU_ID) {
        await guiThongBaoChoTaiKhoan({
          taiKhoanNhanIds: [Number(profileRows[0].CHU_SO_HUU_ID)],
          taiKhoanGuiId: accountId,
          thongTinId,
          loai: 'CAP_NHAT_THUOC',
          tieuDe: '💊 Lịch uống thuốc đã được cập nhật',
          noiDung: `${tenThuoc} đã được người thân cập nhật. Lịch nhắc sẽ đồng bộ trên điện thoại bệnh nhân.`,
          mucDo: 'THONG_TIN',
          pushData: { type: 'MEDICATION_SYNC', thongTinId },
        });
      }
    }

    const [rows] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE ID = ?`,
      [id],
    );

    return res.json({
      success: true,
      message: 'Cập nhật thuốc thành công.',
      data: rows[0],
    });
  }),
);

// =====================================================
// 12. XÓA THUỐC
// =====================================================

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = Number(req.params.id);

    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân được xóa thuốc.',
      });
    }

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'ID thuốc không hợp lệ.',
      });
    }

    const thuoc = await layThuocCoQuyen(accountId, id);

    if (!thuoc) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thuốc hoặc bạn không có quyền truy cập.',
      });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      let medicationIds = [id];
      if (thuoc.NHOM_TON_KHO_ID) {
        const [groupRows] = await connection.execute(
          `SELECT ID
           FROM DANHSACHTHUOC
           WHERE THONGTIN_ID = ? AND NHOM_TON_KHO_ID = ?
           FOR UPDATE`,
          [thuoc.THONGTIN_ID, thuoc.NHOM_TON_KHO_ID],
        );
        medicationIds = groupRows.map((row) => Number(row.ID)).filter(Boolean);
      }

      if (medicationIds.length) {
        const placeholders = medicationIds.map(() => '?').join(',');
        await connection.execute(
          `DELETE FROM DSBAOCAO
           WHERE THONGTIN_ID = ? AND THUOC_ID IN (${placeholders})`,
          [thuoc.THONGTIN_ID, ...medicationIds],
        );
      }

      let result;
      if (thuoc.NHOM_TON_KHO_ID) {
        [result] = await connection.execute(
          `DELETE FROM DANHSACHTHUOC
           WHERE THONGTIN_ID = ? AND NHOM_TON_KHO_ID = ?`,
          [thuoc.THONGTIN_ID, thuoc.NHOM_TON_KHO_ID],
        );
      } else {
        [result] = await connection.execute(
          `DELETE FROM DANHSACHTHUOC
           WHERE ID = ?`,
          [id],
        );
      }

      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({
          success: false,
          message: 'Không thể xóa thuốc.',
        });
      }

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    const [profileRows] = await pool.execute(
      'SELECT CHU_SO_HUU_ID FROM THONGTIN WHERE ID = ? LIMIT 1',
      [thuoc.THONGTIN_ID],
    );
    if (profileRows[0]?.CHU_SO_HUU_ID) {
      await guiThongBaoChoTaiKhoan({
        taiKhoanNhanIds: [Number(profileRows[0].CHU_SO_HUU_ID)],
        taiKhoanGuiId: accountId,
        thongTinId: thuoc.THONGTIN_ID,
        loai: 'CAP_NHAT_THUOC',
        tieuDe: '💊 Lịch uống thuốc đã thay đổi',
        noiDung: `Người thân vừa xóa thuốc "${thuoc.TENTHUOC}". Lịch hôm nay đã được đồng bộ.`,
        mucDo: 'THONG_TIN',
        pushData: { type: 'MEDICATION_SYNC', thongTinId: thuoc.THONGTIN_ID },
      });
    }

    return res.status(204).send();
  }),
);

module.exports = router;
