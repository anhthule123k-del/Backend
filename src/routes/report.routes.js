
const express = require("express");
const pool = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");

const { xacThucTaiKhoan } = require("../middleware/auth.middleware");
const {
  guiThongBaoChoNguoiThanCuaHoSo,
} = require("../services/notification.service");
const {
  truTonKhoTrongGiaoDich,
  baoNguoiThanNeuSapHetThuoc,
} = require("../services/medicationStock.service");

const router = express.Router();

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

// Thời gian cho phép xác nhận uống đúng giờ: 5 phút
const THOI_GIAN_UONG_TRE_PHUT = 5;

function layGioHienTaiVietNam() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return new Date(
    `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}+07:00`
  );
}

function parseGioDuKien(value) {
  if (!value) return null;
  const match = String(value).match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/
  );
  if (!match) return null;

  const [, year, month, day, hour, minute, second = "00"] = match;
  const date = new Date(
    `${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

// TẤT CẢ API BÁO CÁO ĐỀU PHẢI ĐĂNG NHẬP
router.use(xacThucTaiKhoan);

// ======================================================
// 1. HÀM HỖ TRỢ
// ======================================================

function layTaiKhoanId(req) {
  return Number(req.account?.ID);
}

function laBenhNhan(req) {
  return req.account?.VAI_TRO === "BENH_NHAN";
}

function idHopLe(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function danhSachIdHopLe(value) {
  if (!Array.isArray(value)) return null;
  const ids = value.map(idHopLe);
  if (ids.some((id) => id === null)) return null;
  return [...new Set(ids)];
}

function ngayHopLe(value) {
  if (!dateRegex.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function kiemTraAnhXacNhan(value) {
  if (value == null || value === "") {
    return { hopLe: true, url: null };
  }

  const urlString = String(value).trim();

  if (urlString.length > 500) {
    return {
      hopLe: false,
      message: "URL ảnh xác nhận quá dài.",
    };
  }

  try {
    const url = new URL(urlString);

    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("URL không hợp lệ");
    }

    return {
      hopLe: true,
      url: urlString,
    };
  } catch {
    return {
      hopLe: false,
      message: "URL ảnh xác nhận không hợp lệ.",
    };
  }
}

function tinhSoLuongHopLe(soLuong, lieuDung) {
  const num = Number(soLuong);
  if (Number.isInteger(num) && num > 0) {
    return num;
  }

  const match = String(lieuDung || "").match(/\d+/);
  if (match) {
    const parsed = Number(match[0]);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 1;
}

// ======================================================
// 2. KIỂM TRA QUYỀN TRUY CẬP HỒ SƠ
// Chủ sở hữu hoặc người thân đang liên kết
// ======================================================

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
    [thongTinId, accountId, accountId]
  );

  return Number(rows[0]?.CO_QUYEN) === 1;
}

// ======================================================
// 3. KIỂM TRA CHỦ SỞ HỮU HỒ SƠ
// ======================================================

async function laChuSoHuuHoSo(accountId, thongTinId) {
  const [rows] = await pool.execute(
    `SELECT ID
     FROM THONGTIN
     WHERE ID = ?
       AND CHU_SO_HUU_ID = ?
     LIMIT 1`,
    [thongTinId, accountId]
  );

  return rows.length > 0;
}

// ======================================================
// 4. LẤY BÁO CÁO VÀ KIỂM TRA QUYỀN
// ======================================================

async function layBaoCaoCoQuyen(accountId, baoCaoId) {
  const [rows] = await pool.execute(
    `SELECT bc.*
     FROM DSBAOCAO bc
     INNER JOIN THONGTIN tt ON tt.ID = bc.THONGTIN_ID
     WHERE bc.ID = ?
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
    [baoCaoId, accountId, accountId]
  );

  return rows[0] || null;
}

// ======================================================
// 5. TẠO MỘT BẢN GHI BÁO CÁO
// POST /api/bao-cao
// ======================================================

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const thuocId = idHopLe(req.body?.thuocId);
    const ngayUong = String(req.body?.ngayUong || "");

    if (!accountId || accountId <= 0) {
      return res.status(401).json({
        success: false,
        message: "Phiên đăng nhập không hợp lệ.",
      });
    }

    if (!thongTinId) {
      return res.status(400).json({
        success: false,
        message: "thongTinId không hợp lệ.",
      });
    }

    if (!thuocId) {
      return res.status(400).json({
        success: false,
        message: "thuocId không hợp lệ.",
      });
    }

    if (!ngayHopLe(ngayUong)) {
      return res.status(400).json({
        success: false,
        message: "ngayUong phải theo định dạng YYYY-MM-DD.",
      });
    }

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền truy cập hồ sơ này.",
      });
    }

    const [medications] = await pool.execute(
      `SELECT *
       FROM DANHSACHTHUOC
       WHERE ID = ?
         AND THONGTIN_ID = ?
         AND HOATDONG = TRUE
       LIMIT 1`,
      [thuocId, thongTinId]
    );

    if (!medications.length) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy thuốc đang hoạt động của hồ sơ này.",
      });
    }

    const medication = medications[0];
    const soLuongBaoCao = tinhSoLuongHopLe(
      medication.SOLUONG,
      medication.LIEUDUNG
    );

    const [result] = await pool.execute(
      `INSERT INTO DSBAOCAO
       (
         THONGTIN_ID,
         THUOC_ID,
         TENTHUOC,
         SOLUONG,
         MAUTHUOC,
         GIOUONG,
         NGAYUONG,
         TRANGTHAI
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 'CHUA_UONG')`,
      [
        thongTinId,
        thuocId,
        medication.TENTHUOC,
        soLuongBaoCao,
        medication.MAUTHUOC,
        medication.GIOUONG,
        ngayUong,
      ]
    );

    const [rows] = await pool.execute(
      `SELECT bc.*, dt.LIEUDUNG
       FROM DSBAOCAO bc
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
       WHERE bc.ID = ?`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Tạo báo cáo uống thuốc thành công.",
      data: rows[0],
    });
  })
);

// ======================================================
// 6. TẠO LỊCH UỐNG THUỐC CHO TẤT CẢ THUỐC TRONG NGÀY
// POST /api/bao-cao/tao-theo-ngay
// ======================================================

router.post(
  "/tao-theo-ngay",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const ngayUong = String(req.body?.ngayUong || "");

    if (!thongTinId || !ngayHopLe(ngayUong)) {
      return res.status(400).json({
        success: false,
        message: "Cần thongTinId hợp lệ và ngayUong theo định dạng YYYY-MM-DD.",
      });
    }

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền tạo lịch cho hồ sơ này.",
      });
    }

    const [result] = await pool.execute(
      `INSERT IGNORE INTO DSBAOCAO
       (
         THONGTIN_ID,
         THUOC_ID,
         TENTHUOC,
         SOLUONG,
         MAUTHUOC,
         GIOUONG,
         NGAYUONG,
         TRANGTHAI
       )
       SELECT
         THONGTIN_ID,
         ID,
         TENTHUOC,
         COALESCE(NULLIF(SOLUONG, 0), 1),
         MAUTHUOC,
         GIOUONG,
         ?,
         'CHUA_UONG'
       FROM DANHSACHTHUOC
       WHERE THONGTIN_ID = ?
         AND HOATDONG = TRUE
         AND NGAY_BAT_DAU <= ?
         AND (
           THU_TRONG_TUAN IS NULL
           OR JSON_CONTAINS(
             THU_TRONG_TUAN,
             CAST(DAYOFWEEK(?) - 1 AS JSON)
           )
         )`,
      [ngayUong, thongTinId, ngayUong, ngayUong]
    );

    return res.status(201).json({
      success: true,
      message: "Đã tạo lịch uống thuốc.",
      data: {
        createdCount: result.affectedRows,
      },
    });
  })
);

// ======================================================
// XÁC NHẬN MỘT CA UỐNG THUỐC TRONG GIAO DỊCH
// ======================================================

router.post(
  "/ca/xac-nhan",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const reportIds = danhSachIdHopLe(req.body?.baoCaoIds);
    const answer = String(req.body?.traLoi || "");
    const imageUrl = kiemTraAnhXacNhan(req.body?.anhXacNhanUrl);

    if (!thongTinId || !reportIds?.length || reportIds.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Cần hồ sơ hợp lệ và từ 1 đến 50 lịch uống trong ca.",
      });
    }

    if (!["Đã uống đúng", "Chưa uống", "Không chắc"].includes(answer)) {
      return res.status(400).json({
        success: false,
        message: "Câu trả lời xác nhận không hợp lệ.",
      });
    }

    if (!imageUrl.hopLe) {
      return res.status(400).json({ success: false, message: imageUrl.message });
    }

    if (answer === "Đã uống đúng" && !imageUrl.url) {
      return res.status(400).json({
        success: false,
        message: "Cần ảnh xác nhận cho ca thuốc.",
      });
    }

    if (!laBenhNhan(req) || !(await laChuSoHuuHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: "Chỉ bệnh nhân sở hữu hồ sơ mới được xác nhận ca uống.",
      });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const placeholders = reportIds.map(() => "?").join(",");
      const [reports] = await connection.execute(
        `SELECT bc.ID, bc.THUOC_ID, bc.TENTHUOC, bc.TRANGTHAI, bc.SOLUONG,
                TIMESTAMP(bc.NGAYUONG, bc.GIOUONG) AS GIO_DU_KIEN,
                dt.TONG_SO_VIEN, dt.NHOM_TON_KHO_ID
         FROM DSBAOCAO bc
         LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
         WHERE bc.THONGTIN_ID = ? AND bc.ID IN (${placeholders})
         FOR UPDATE`,
        [thongTinId, ...reportIds]
      );

      if (reports.length !== reportIds.length) {
        await connection.rollback();
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đủ lịch uống thuốc của ca này.",
        });
      }

      const [linkedRows] = await pool.execute(
        `SELECT COUNT(DISTINCT lk.TAIKHOAN_ID) AS RECIPIENT_COUNT
         FROM LIENKET_BENHNHAN lk
         INNER JOIN TAIKHOAN tk ON tk.ID = lk.TAIKHOAN_ID
         WHERE lk.THONGTIN_ID = ?
           AND lk.TRANGTHAI = 'DANG_LIEN_KET'
           AND tk.VAI_TRO = 'NGUOI_THAN'
           AND tk.TRANGTHAI = 'HOAT_DONG'`,
        [thongTinId]
      );
      if (!Number(linkedRows[0]?.RECIPIENT_COUNT)) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message: "Chưa có người thân đang liên kết để nhận yêu cầu.",
        });
      }

      if (reports.some((report) => report.TRANGTHAI !== "CHUA_UONG")) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message: "Một hoặc nhiều thuốc trong ca đã được xử lý.",
        });
      }

      let lowStockWarnings = [];
      if (answer === "Đã uống đúng") {
        const nowVietNam = layGioHienTaiVietNam();
        const coThuocChuaDenGio = reports.some((report) => {
          const gioDuKien = parseGioDuKien(report.GIO_DU_KIEN);
          return !gioDuKien ||
            nowVietNam.getTime() < gioDuKien.getTime() - 30 * 60 * 1000;
        });
        if (coThuocChuaDenGio) {
          await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Chưa đến giờ uống ca thuốc này.",
          });
        }

        const stockOutcome = await truTonKhoTrongGiaoDich({
          connection,
          thongTinId,
          reports,
          allowClamp: false,
        });
        if (!stockOutcome.ok) {
          await connection.rollback();
          return res.status(stockOutcome.status).json({
            success: false,
            message: stockOutcome.message,
          });
        }
        lowStockWarnings = stockOutcome.lowStockWarnings || [];

        for (const report of reports) {
          const gioDuKien = parseGioDuKien(report.GIO_DU_KIEN);
          const trangThai =
            gioDuKien &&
            nowVietNam.getTime() >
              gioDuKien.getTime() + THOI_GIAN_UONG_TRE_PHUT * 60 * 1000
              ? "UONG_TRE"
              : "DA_UONG";

          await connection.execute(
            `UPDATE DSBAOCAO
             SET TRANGTHAI = ?,
                 THOIGIAN_XACNHAN = NOW(),
                 ANH_XACNHAN_URL = ?,
                 CAUTRALOI = ?
             WHERE THONGTIN_ID = ? AND ID = ?`,
            [
              trangThai,
              imageUrl.url,
              JSON.stringify({ traLoi: answer }),
              thongTinId,
              report.ID,
            ]
          );
        }

        await connection.execute(
          `INSERT INTO THOI_QUEN_SINH_HOAT
           (THONGTIN_ID, NGAY, SU_KIEN, GIO_THUC_TE, BOI_CANH, GHI_CHU)
           VALUES (?, CURDATE(), 'UONG_THUOC', CURTIME(), 'KHONG_RO', ?)`,
          [thongTinId, `Xác nhận ca (${reports.length} thuốc)`]
        );
      } else {
        await connection.execute(
          `UPDATE DSBAOCAO
           SET CAUTRALOI = ?
           WHERE THONGTIN_ID = ? AND ID IN (${placeholders})`,
          [JSON.stringify({ traLoi: answer }), thongTinId, ...reportIds]
        );
      }

      await connection.commit();
      if (lowStockWarnings.length) {
        void baoNguoiThanNeuSapHetThuoc(thongTinId, lowStockWarnings);
      }
      return res.json({
        success: true,
        message: answer === "Đã uống đúng"
          ? "Đã ghi nhận xác nhận cho cả ca."
          : "Đã lưu câu trả lời; chưa ghi nhận đã uống thuốc.",
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  })
);

router.post(
  "/ca/nho-nguoi-than",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const reportIds = danhSachIdHopLe(req.body?.baoCaoIds);
    if (
      !laBenhNhan(req) ||
      !thongTinId ||
      !reportIds?.length ||
      reportIds.length > 50 ||
      !(await laChuSoHuuHoSo(accountId, thongTinId))
    ) {
      return res.status(400).json({
        success: false,
        message: "Yêu cầu hỗ trợ không hợp lệ.",
      });
    }

    const placeholders = reportIds.map(() => "?").join(",");
    const [reports] = await pool.execute(
      `SELECT ID
       FROM DSBAOCAO
       WHERE THONGTIN_ID = ? AND ID IN (${placeholders})
         AND TRANGTHAI = 'CHUA_UONG'`,
      [thongTinId, ...reportIds]
    );
    if (reports.length !== reportIds.length) {
      return res.status(409).json({
        success: false,
        message: "Một hoặc nhiều lịch uống không còn chờ xác nhận.",
      });
    }

    await pool.execute(
      `UPDATE DSBAOCAO
       SET DA_BAO_NGUOITHAN = TRUE,
           CAUTRALOI = ?
       WHERE THONGTIN_ID = ? AND ID IN (${placeholders})`,
      [JSON.stringify({ yeuCau: "NHỜ NGƯỜI THÂN XÁC NHẬN" }), thongTinId, ...reportIds]
    );
    const notification = await guiThongBaoChoNguoiThanCuaHoSo({
      thongTinId,
      taiKhoanGuiId: accountId,
      baoCaoId: reportIds[0],
      loai: "QUEN_THUOC",
      tieuDe: "Bệnh nhân cần hỗ trợ xác nhận thuốc",
      noiDung: "Bệnh nhân không thể chụp ảnh ca thuốc. Vui lòng liên hệ và xác nhận trực tiếp.",
      mucDo: "CANH_BAO",
      pushData: { type: "MEDICATION_HELP", baoCaoIds: reportIds },
    });
    return res.json({
      success: true,
      message: notification.soNguoiNhan
        ? "Đã gửi yêu cầu xác nhận đến người thân."
        : "Chưa có người thân đang liên kết để nhận yêu cầu.",
      data: { sentCount: notification.soNguoiNhan },
    });
  })
);

router.post(
  "/ca/nguoi-than-duyet",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const reportIds = danhSachIdHopLe(req.body?.baoCaoIds);
    if (
      req.account?.VAI_TRO !== "NGUOI_THAN" ||
      !thongTinId ||
      !reportIds?.length ||
      reportIds.length > 50 ||
      !(await coQuyenTruyCapHoSo(accountId, thongTinId))
    ) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền duyệt ca thuốc này.",
      });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const placeholders = reportIds.map(() => "?").join(",");
      const [reports] = await connection.execute(
        `SELECT bc.ID, bc.THUOC_ID, bc.TENTHUOC, bc.SOLUONG, bc.TRANGTHAI,
                bc.DA_BAO_NGUOITHAN, dt.TONG_SO_VIEN,
                dt.NHOM_TON_KHO_ID
         FROM DSBAOCAO bc
         LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
         WHERE bc.THONGTIN_ID = ? AND bc.ID IN (${placeholders})
         FOR UPDATE`,
        [thongTinId, ...reportIds]
      );
      if (
        reports.length !== reportIds.length ||
        reports.some((report) =>
          report.TRANGTHAI !== "CHUA_UONG" ||
          Number(report.DA_BAO_NGUOITHAN) !== 1
        )
      ) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message: "Một hoặc nhiều lịch uống không còn chờ người thân duyệt.",
        });
      }

      const stockOutcome = await truTonKhoTrongGiaoDich({
        connection,
        thongTinId,
        reports,
        allowClamp: false,
      });
      if (!stockOutcome.ok) {
        await connection.rollback();
        return res.status(stockOutcome.status).json({
          success: false,
          message: stockOutcome.message,
        });
      }
      await connection.execute(
        `UPDATE DSBAOCAO
         SET TRANGTHAI = IF(
               NOW() > DATE_ADD(TIMESTAMP(NGAYUONG, GIOUONG), INTERVAL ? MINUTE),
               'UONG_TRE',
               'DA_UONG'
             ),
             THOIGIAN_XACNHAN = NOW(),
             CAUTRALOI = ?
         WHERE THONGTIN_ID = ? AND ID IN (${placeholders})`,
        [
          THOI_GIAN_UONG_TRE_PHUT,
          JSON.stringify({ duyetNguoiThan: true, khongCoAnh: true }),
          thongTinId,
          ...reportIds,
        ]
      );
      await connection.commit();
      if (stockOutcome.lowStockWarnings?.length) {
        void baoNguoiThanNeuSapHetThuoc(thongTinId, stockOutcome.lowStockWarnings);
      }
      return res.json({
        success: true,
        message: "Đã ghi nhận người thân xác nhận cho cả ca.",
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  })
);

// ======================================================
// 7. LẤY DANH SÁCH BÁO CÁO
// GET /api/bao-cao?thongTinId=1
// ======================================================

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.query.thongTinId);

    const tuNgay = req.query.tuNgay
      ? String(req.query.tuNgay)
      : null;

    const denNgay = req.query.denNgay
      ? String(req.query.denNgay)
      : null;

    if (!thongTinId) {
      return res.status(400).json({
        success: false,
        message: "Cần truyền thongTinId hợp lệ.",
      });
    }

    if (
      (tuNgay && !ngayHopLe(tuNgay)) ||
      (denNgay && !ngayHopLe(denNgay))
    ) {
      return res.status(400).json({
        success: false,
        message: "Ngày lọc phải theo định dạng YYYY-MM-DD.",
      });
    }

    if (tuNgay && denNgay && tuNgay > denNgay) {
      return res.status(400).json({
        success: false,
        message: "Từ ngày không được lớn hơn đến ngày.",
      });
    }

    const duocPhep = await coQuyenTruyCapHoSo(
      accountId,
      thongTinId
    );

    if (!duocPhep) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền xem báo cáo của hồ sơ này.",
      });
    }

    // API GET chỉ đọc dữ liệu, không tự thay đổi trạng thái.
    const conditions = ["bc.THONGTIN_ID = ?"];
    const params = [thongTinId];

    if (tuNgay) {
      conditions.push("bc.NGAYUONG >= ?");
      params.push(tuNgay);
    }

    if (denNgay) {
      conditions.push("bc.NGAYUONG <= ?");
      params.push(denNgay);
    }

    const [rows] = await pool.execute(
      `SELECT bc.*, dt.LIEUDUNG
       FROM DSBAOCAO bc
       INNER JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
       WHERE ${conditions.join(" AND ")}
       ORDER BY bc.NGAYUONG DESC, bc.GIOUONG DESC, bc.ID DESC`,
      params
    );

    return res.json({
      success: true,
      data: rows,
    });
  })
);

// ======================================================
// KIỂM TRA CHỐNG UỐNG TRÙNG LIỀU
// GET /api/bao-cao/kiem-tra-trung-lieu
// ======================================================

async function timLanUongTrungGanNhat({
  thongTinId,
  baoCaoId = null,
  thuocId = null,
  tenThuoc = null,
}) {
  if (baoCaoId) {
    const [selfRows] = await pool.execute(
      `SELECT ID, THUOC_ID, TENTHUOC, GIOUONG, TRANGTHAI, THOIGIAN_XACNHAN,
              TIMESTAMPDIFF(MINUTE, THOIGIAN_XACNHAN, NOW()) AS PHUT_TRUOC
       FROM DSBAOCAO
       WHERE ID = ? AND THONGTIN_ID = ?
       LIMIT 1`,
      [baoCaoId, thongTinId]
    );
    const current = selfRows[0];
    if (
      current &&
      (current.TRANGTHAI === "DA_UONG" || current.TRANGTHAI === "UONG_TRE")
    ) {
      return {
        trungLieu: true,
        mucDo: "NGUY_HIEM",
        lyDo: "DA_UONG_CU_NAY",
        lanUongGanNhat: current,
        thongDiep: `CẨN THẬN UỐNG TRÙNG LIỀU! Bác đã uống ${current.TENTHUOC} (cử ${String(
          current.GIOUONG || ""
        ).slice(0, 5)}) rồi. Tuyệt đối không uống lại!`,
      };
    }
    if (current) {
      thuocId = thuocId || current.THUOC_ID;
      tenThuoc = tenThuoc || current.TENTHUOC;
    }
  }

  const normalizedName = String(tenThuoc || "").trim().toLowerCase();
  if (!thuocId && !normalizedName) {
    return {
      trungLieu: false,
      mucDo: "AN_TOAN",
      lyDo: null,
      lanUongGanNhat: null,
      thongDiep: "Chưa ghi nhận uống thuốc này gần đây.",
    };
  }

  const conditions = [
    "THONGTIN_ID = ?",
    "TRANGTHAI IN ('DA_UONG', 'UONG_TRE')",
    "THOIGIAN_XACNHAN IS NOT NULL",
    "THOIGIAN_XACNHAN >= DATE_SUB(NOW(), INTERVAL 180 MINUTE)",
  ];
  const params = [thongTinId];
  if (baoCaoId) {
    conditions.push("ID <> ?");
    params.push(baoCaoId);
  }

  if (thuocId && normalizedName) {
    conditions.push("(THUOC_ID = ? OR LOWER(TRIM(TENTHUOC)) = ?)");
    params.push(thuocId, normalizedName);
  } else if (thuocId) {
    conditions.push("THUOC_ID = ?");
    params.push(thuocId);
  } else {
    conditions.push("LOWER(TRIM(TENTHUOC)) = ?");
    params.push(normalizedName);
  }

  const [recentRows] = await pool.execute(
    `SELECT ID, THUOC_ID, TENTHUOC, GIOUONG, TRANGTHAI, THOIGIAN_XACNHAN,
            TIMESTAMPDIFF(MINUTE, THOIGIAN_XACNHAN, NOW()) AS PHUT_TRUOC
     FROM DSBAOCAO
     WHERE ${conditions.join(" AND ")}
     ORDER BY THOIGIAN_XACNHAN DESC
     LIMIT 1`,
    params
  );

  if (recentRows.length) {
    const recent = recentRows[0];
    const phutTruoc = Math.max(0, Number(recent.PHUT_TRUOC || 0));
    return {
      trungLieu: true,
      mucDo: "NGUY_HIEM",
      lyDo: "DA_UONG_TRONG_180_PHUT",
      lanUongGanNhat: recent,
      thongDiep: `CẢNH BÁO TRÙNG LIỀU! Bác vừa uống ${recent.TENTHUOC} cách đây ${phutTruoc} phút. Hãy kiểm tra kỹ hoặc hỏi người thân trước khi uống thêm.`,
    };
  }

  return {
    trungLieu: false,
    mucDo: "AN_TOAN",
    lyDo: null,
    lanUongGanNhat: null,
    thongDiep: "An toàn, chưa ghi nhận uống trùng liều trong 3 giờ qua.",
  };
}

router.get(
  "/kiem-tra-trung-lieu",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.query.thongTinId);
    const baoCaoId = req.query.baoCaoId ? idHopLe(req.query.baoCaoId) : null;
    const thuocId = req.query.thuocId ? idHopLe(req.query.thuocId) : null;
    const tenThuoc = req.query.tenThuoc ? String(req.query.tenThuoc).trim() : null;

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền kiểm tra hồ sơ này.",
      });
    }

    const result = await timLanUongTrungGanNhat({
      thongTinId,
      baoCaoId,
      thuocId,
      tenThuoc,
    });

    return res.json({
      success: true,
      data: result,
    });
  })
);

// ======================================================
// HẬU KIỂM SAU KHI UỐNG THUỐC (ĐÚNG GIỜ & SỐ VIÊN CÒN LẠI)
// POST /api/bao-cao/hau-kiem
// ======================================================

router.post(
  "/hau-kiem",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);
    const uongDungGio = String(req.body?.uongDungGio || "DUNG_GIO").toUpperCase();
    const chiTietInput = Array.isArray(req.body?.chiTietKiemTra)
      ? req.body.chiTietKiemTra
      : [];
    const fallbackIds = danhSachIdHopLe(req.body?.baoCaoIds) || [];
    const singleCount =
      req.body?.soVienConLaiBenhNhanBao == null ||
      req.body?.soVienConLaiBenhNhanBao === ""
        ? null
        : Number(req.body.soVienConLaiBenhNhanBao);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền cập nhật hậu kiểm cho hồ sơ này.",
      });
    }

    if (!["DUNG_GIO", "TRE_MOT_CHUT", "KHONG_NHO"].includes(uongDungGio)) {
      return res.status(400).json({
        success: false,
        message: "Trạng thái uống đúng giờ không hợp lệ.",
      });
    }

    const reportIds = chiTietInput.length
      ? chiTietInput.map((item) => idHopLe(item?.baoCaoId)).filter(Boolean)
      : fallbackIds;

    if (!reportIds.length || reportIds.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Danh sách lịch uống hậu kiểm không hợp lệ.",
      });
    }

    const placeholders = reportIds.map(() => "?").join(",");
    const [reports] = await pool.execute(
      `SELECT bc.ID, bc.THUOC_ID, bc.TENTHUOC, bc.GIOUONG, bc.NGAYUONG,
              bc.THOIGIAN_XACNHAN, bc.TRANGTHAI, bc.CAUTRALOI,
              dt.TONG_SO_VIEN,
              TIMESTAMPDIFF(MINUTE, TIMESTAMP(bc.NGAYUONG, bc.GIOUONG), COALESCE(bc.THOIGIAN_XACNHAN, NOW())) AS LECH_PHUT
       FROM DSBAOCAO bc
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
       WHERE bc.THONGTIN_ID = ? AND bc.ID IN (${placeholders})`,
      [thongTinId, ...reportIds]
    );

    if (!reports.length) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy lịch uống thuốc cần hậu kiểm.",
      });
    }

    const countByReportId = new Map();
    for (const item of chiTietInput) {
      const bid = idHopLe(item?.baoCaoId);
      if (!bid) continue;
      const val =
        item?.soVienConLaiBenhNhanBao == null ||
        item?.soVienConLaiBenhNhanBao === ""
          ? null
          : Number(item.soVienConLaiBenhNhanBao);
      countByReportId.set(
        bid,
        val != null && Number.isFinite(val) && val >= 0 ? Math.round(val) : null
      );
    }

    const ketQuaKiemTra = [];
    const canhBaoChenhLech = [];

    for (const report of reports) {
      const benhNhanBao = countByReportId.has(report.ID)
        ? countByReportId.get(report.ID)
        : singleCount != null && Number.isFinite(singleCount) && singleCount >= 0
          ? Math.round(singleCount)
          : null;
      const soVienHeThong =
        report.TONG_SO_VIEN == null ? null : Number(report.TONG_SO_VIEN);
      const chenhLech =
        benhNhanBao != null && soVienHeThong != null
          ? benhNhanBao - soVienHeThong
          : null;
      const lechPhut = Number(report.LECH_PHUT || 0);
      const heThongDungGio = Math.abs(lechPhut) <= 30;

      let existingAnswer = {};
      if (report.CAUTRALOI) {
        try {
          existingAnswer =
            typeof report.CAUTRALOI === "string"
              ? JSON.parse(report.CAUTRALOI)
              : report.CAUTRALOI;
        } catch {
          existingAnswer = {};
        }
      }

      const hauKiem = {
        uongDungGio,
        heThongDungGio,
        lechPhut,
        soVienConLaiBenhNhanBao: benhNhanBao,
        soVienHeThong,
        chenhLech,
        thoiGianKiemTra: new Date().toISOString(),
      };

      await pool.execute(
        `UPDATE DSBAOCAO
         SET CAUTRALOI = ?
         WHERE ID = ? AND THONGTIN_ID = ?`,
        [
          JSON.stringify({ ...existingAnswer, hauKiem }),
          report.ID,
          thongTinId,
        ]
      );

      if (chenhLech !== null && Math.abs(chenhLech) >= 2) {
        canhBaoChenhLech.push({
          tenThuoc: report.TENTHUOC,
          benhNhanBao,
          soVienHeThong,
          chenhLech,
        });
      }

      ketQuaKiemTra.push({
        baoCaoId: report.ID,
        tenThuoc: report.TENTHUOC,
        ...hauKiem,
      });
    }

    if (canhBaoChenhLech.length > 0) {
      const [ttRows] = await pool.execute(
        "SELECT HOTEN FROM THONGTIN WHERE ID = ? LIMIT 1",
        [thongTinId]
      );
      const tenBN = ttRows[0]?.HOTEN?.trim() || `Hồ sơ #${thongTinId}`;
      const nghiTrungLieu = canhBaoChenhLech.some((x) => x.chenhLech <= -2);
      const moTaChiTiet = canhBaoChenhLech
        .map(
          (x) =>
            `${x.tenThuoc}: bác đếm còn ${x.benhNhanBao} (hệ thống dự kiến ${x.soVienHeThong})`
        )
        .join("; ");

      await guiThongBaoChoNguoiThanCuaHoSo({
        thongTinId,
        taiKhoanGuiId: accountId,
        baoCaoId: reports[0].ID,
        loai: nghiTrungLieu ? "CANH_BAO_TRUNG_LIEU" : "DAU_HIEU_BAT_THUONG",
        tieuDe: nghiTrungLieu
          ? `⚠️ Lệch số thuốc (nghi uống dư): ${tenBN}`
          : `🔍 Cần kiểm tra số thuốc còn lại của ${tenBN}`,
        noiDung: nghiTrungLieu
          ? `${tenBN} báo số viên còn lại ít hơn dự kiến (${moTaChiTiet}). Có thể người bệnh vừa uống thêm liều, người thân hãy kiểm tra ngay!`
          : `Sau khi uống thuốc, ${tenBN} báo số viên còn lại chưa khớp tồn kho (${moTaChiTiet}). Vui lòng kiểm tra lại hộp thuốc.`,
        mucDo: nghiTrungLieu ? "KHAN_CAP" : "CANH_BAO",
        pushData: {
          type: nghiTrungLieu ? "POSSIBLE_DOUBLE_DOSE" : "INVENTORY_MISMATCH",
          thongTinId,
        },
      });
    }

    return res.json({
      success: true,
      message: canhBaoChenhLech.length
        ? "Đã ghi nhận câu trả lời. Có chênh lệch số viên so với tồn kho nên đã báo người thân kiểm tra giúp bác."
        : "Đã ghi nhận thông tin hậu kiểm chính xác. Cảm ơn bác!",
      data: {
        coChenhLech: canhBaoChenhLech.length > 0,
        ketQuaKiemTra,
      },
    });
  })
);

// ======================================================
// 8. CẬP NHẬT TRẠNG THÁI UỐNG THUỐC
// PATCH /api/bao-cao/:id/trang-thai
// CHỈ BỆNH NHÂN ĐƯỢC THỰC HIỆN
// ======================================================

router.patch(
  "/:id/trang-thai",
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = idHopLe(req.params.id);

    const yeuCau = String(
      req.body?.trangThai || ""
    ).toUpperCase();

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "ID báo cáo không hợp lệ.",
      });
    }

    if (!laBenhNhan(req)) {
      return res.status(403).json({
        success: false,
        message: "Chỉ tài khoản bệnh nhân mới được thay đổi trạng thái uống thuốc.",
      });
    }

    if (!["CHUA_UONG", "DA_UONG", "BO_LO"].includes(yeuCau)) {
      return res.status(400).json({
        success: false,
        message: "trangThai chỉ được gửi CHUA_UONG, DA_UONG hoặc BO_LO.",
      });
    }

    const baoCao = await layBaoCaoCoQuyen(accountId, id);

    if (!baoCao) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy báo cáo hoặc bạn không có quyền truy cập.",
      });
    }

    const laChu = await laChuSoHuuHoSo(
      accountId,
      baoCao.THONGTIN_ID
    );

    if (!laChu) {
      return res.status(403).json({
        success: false,
        message: "Bạn không phải chủ sở hữu hồ sơ bệnh nhân này.",
      });
    }

    // ==================================================
    // CASE 1: ĐẶT LẠI TRẠNG THÁI
    // ==================================================

    if (yeuCau === "CHUA_UONG") {
      const [result] = await pool.execute(
        `UPDATE DSBAOCAO
         SET TRANGTHAI = 'CHUA_UONG',
             THOIGIAN_XACNHAN = NULL,
             ANH_XACNHAN_URL = NULL
         WHERE ID = ?`,
        [id]
      );

      if (!result.affectedRows) {
        return res.status(404).json({
          success: false,
          message: "Không thể đặt lại trạng thái thuốc.",
        });
      }

      const [rows] = await pool.execute(
        "SELECT * FROM DSBAOCAO WHERE ID = ?",
        [id]
      );

      return res.json({
        success: true,
        message: "Đã đặt lại trạng thái thuốc.",
        data: rows[0],
      });
    }

    // ==================================================
    // CASE 2 VÀ 3: LẤY THỜI GIAN TỪ MYSQL
    // ==================================================

    const [timeRows] = await pool.execute(
      `SELECT
         bc.ID,
         bc.THONGTIN_ID,
         bc.THUOC_ID,
         bc.TENTHUOC,
         bc.SOLUONG,
         bc.TRANGTHAI,
         bc.THOIGIAN_XACNHAN,
         dt.TONG_SO_VIEN,
         dt.NHOM_TON_KHO_ID,
         NOW() AS THOI_GIAN_HIEN_TAI,

         TIMESTAMP(bc.NGAYUONG, bc.GIOUONG) AS THOI_GIAN_DU_KIEN,

         NOW() < DATE_SUB(TIMESTAMP(bc.NGAYUONG, bc.GIOUONG), INTERVAL 30 MINUTE)
           AS CHUA_DEN_GIO,

         NOW() > DATE_ADD(
           TIMESTAMP(bc.NGAYUONG, bc.GIOUONG),
           INTERVAL ? MINUTE
         ) AS UONG_TRE

       FROM DSBAOCAO bc
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
       WHERE bc.ID = ?`,
      [THOI_GIAN_UONG_TRE_PHUT, id]
    );

    if (!timeRows.length) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy báo cáo.",
      });
    }

    const baoCaoHienTai = timeRows[0];

    if (baoCaoHienTai.TRANGTHAI !== "CHUA_UONG") {
      return res.status(409).json({
        success: false,
        duplicateWarning: true,
        message: `Cẩn thận uống trùng liều! Cử thuốc ${baoCaoHienTai.TENTHUOC} đã được xác nhận trước đó rồi.`,
      });
    }

    if (Number(baoCaoHienTai.CHUA_DEN_GIO) === 1) {
      return res.status(400).json({
        success: false,
        message: "Chưa đến giờ uống thuốc.",
        gioUongDuKien: baoCaoHienTai.THOI_GIAN_DU_KIEN,
      });
    }

    // ==================================================
    // CASE 2: BỎ LỠ THUỐC
    // ==================================================

    if (yeuCau === "BO_LO") {
      const [result] = await pool.execute(
        `UPDATE DSBAOCAO
         SET TRANGTHAI = 'BO_LO',
             THOIGIAN_XACNHAN = NULL,
             ANH_XACNHAN_URL = NULL
         WHERE ID = ?
           AND TRANGTHAI = 'CHUA_UONG'`,
        [id]
      );

      if (!result.affectedRows) {
        return res.status(409).json({
          success: false,
          message: "Trạng thái thuốc đã được cập nhật trước đó.",
        });
      }

      const [rows] = await pool.execute(
        "SELECT * FROM DSBAOCAO WHERE ID = ?",
        [id]
      );

      return res.json({
        success: true,
        message: "Đã ghi nhận bỏ lỡ thuốc.",
        data: rows[0],
      });
    }

    // ==================================================
    // CASE 3: XÁC NHẬN ĐÃ UỐNG (KIỂM TRA TRÙNG LIỀU + TRỪ KHO)
    // ==================================================

    const xacNhanKhongTrung = Boolean(req.body?.xacNhanKhongTrung);
    if (!xacNhanKhongTrung) {
      const trungCheck = await timLanUongTrungGanNhat({
        thongTinId: baoCao.THONGTIN_ID,
        baoCaoId: id,
        thuocId: baoCaoHienTai.THUOC_ID,
        tenThuoc: baoCaoHienTai.TENTHUOC,
      });
      if (trungCheck.trungLieu) {
        return res.status(409).json({
          success: false,
          duplicateWarning: true,
          message: trungCheck.thongDiep,
          data: trungCheck,
        });
      }
    }

    const anh = kiemTraAnhXacNhan(
      req.body?.anhXacNhanUrl
    );

    if (!anh.hopLe) {
      return res.status(400).json({
        success: false,
        message: anh.message,
      });
    }

    const trangThaiTuDong =
      Number(baoCaoHienTai.UONG_TRE) === 1
        ? "UONG_TRE"
        : "DA_UONG";

    const connection = await pool.getConnection();
    let lowStockWarnings = [];
    try {
      await connection.beginTransaction();

      const [result] = await connection.execute(
        `UPDATE DSBAOCAO
         SET TRANGTHAI = ?,
             THOIGIAN_XACNHAN = NOW(),
             ANH_XACNHAN_URL = ?
         WHERE ID = ?
           AND TRANGTHAI = 'CHUA_UONG'`,
        [trangThaiTuDong, anh.url, id]
      );

      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message: "Trạng thái thuốc đã được cập nhật trước đó.",
        });
      }

      const stockOutcome = await truTonKhoTrongGiaoDich({
        connection,
        thongTinId: baoCao.THONGTIN_ID,
        reports: [baoCaoHienTai],
        allowClamp: true,
      });
      if (!stockOutcome.ok) {
        await connection.rollback();
        return res.status(stockOutcome.status).json({
          success: false,
          message: stockOutcome.message,
        });
      }
      lowStockWarnings = stockOutcome.lowStockWarnings || [];

      await connection.execute(
        `INSERT INTO THOI_QUEN_SINH_HOAT
         (THONGTIN_ID, NGAY, SU_KIEN, GIO_THUC_TE, BOI_CANH, GHI_CHU)
         VALUES (?, CURDATE(), 'UONG_THUOC', CURTIME(), 'KHONG_RO', ?)`,
        [baoCao.THONGTIN_ID, `Xác nhận nhanh: ${baoCaoHienTai.TENTHUOC}`]
      );

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    if (lowStockWarnings.length) {
      void baoNguoiThanNeuSapHetThuoc(baoCao.THONGTIN_ID, lowStockWarnings);
    }

    const [rows] = await pool.execute(
      `SELECT bc.*, dt.TONG_SO_VIEN
       FROM DSBAOCAO bc
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = bc.THUOC_ID
       WHERE bc.ID = ?`,
      [id]
    );

    return res.json({
      success: true,
      message:
        trangThaiTuDong === "UONG_TRE"
          ? "Đã ghi nhận bệnh nhân uống thuốc trễ."
          : "Đã ghi nhận bệnh nhân uống thuốc.",
      data: rows[0],
    });
  })
);

module.exports = router;
