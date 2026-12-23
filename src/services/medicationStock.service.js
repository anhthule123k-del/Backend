const pool = require('../config/db');
const {
  guiThongBaoChoNguoiThanCuaHoSo,
} = require('./notification.service');

const NGUONG_SAP_HET_VIEN = 5;

/**
 * Trừ tồn kho đồng bộ theo NHOM_TON_KHO_ID hoặc từng THUOC_ID trong transaction.
 * Nếu allowClamp = true (xác nhận nhanh), khi kho nhỏ hơn liều vẫn kẹp về 0 thay vì chặn 409.
 */
async function truTonKhoTrongGiaoDich({
  connection,
  thongTinId,
  reports,
  allowClamp = false,
}) {
  const requirements = new Map();

  for (const report of reports) {
    if (report.THUOC_ID == null || report.TONG_SO_VIEN == null) continue;
    const key = report.NHOM_TON_KHO_ID
      ? `group:${report.NHOM_TON_KHO_ID}`
      : `medication:${report.THUOC_ID}`;
    const existing = requirements.get(key) || {
      groupId: report.NHOM_TON_KHO_ID || null,
      medicationId: Number(report.THUOC_ID),
      tenThuoc: report.TENTHUOC || '',
      quantity: 0,
    };
    existing.quantity += Number(report.SOLUONG) || 1;
    requirements.set(key, existing);
  }

  const lowStockWarnings = [];

  for (const reqItem of requirements.values()) {
    if (reqItem.groupId) {
      const [stockRows] = await connection.execute(
        `SELECT TONG_SO_VIEN, TENTHUOC
         FROM DANHSACHTHUOC
         WHERE THONGTIN_ID = ? AND NHOM_TON_KHO_ID = ?
         FOR UPDATE`,
        [thongTinId, reqItem.groupId]
      );
      const stocks = stockRows
        .map((row) => row.TONG_SO_VIEN)
        .filter((v) => v != null)
        .map(Number);
      if (!stocks.length) continue;

      const currentStock = stocks[0];
      const allStocksMatch = stocks.every((s) => s === currentStock);

      if (!allowClamp && (currentStock < reqItem.quantity || !allStocksMatch)) {
        return {
          ok: false,
          status: 409,
          message:
            'Số thuốc còn lại không đủ hoặc tồn kho trong đơn chưa đồng bộ. Vui lòng liên hệ người thân.',
        };
      }

      const nextStock = Math.max(0, currentStock - reqItem.quantity);
      await connection.execute(
        `UPDATE DANHSACHTHUOC
         SET TONG_SO_VIEN = ?
         WHERE THONGTIN_ID = ? AND NHOM_TON_KHO_ID = ?`,
        [nextStock, thongTinId, reqItem.groupId]
      );

      if (nextStock <= NGUONG_SAP_HET_VIEN) {
        lowStockWarnings.push({
          tenThuoc: reqItem.tenThuoc || stockRows[0]?.TENTHUOC || 'Thuốc',
          soVienConLai: nextStock,
        });
      }
    } else {
      const [medRows] = await connection.execute(
        `SELECT TONG_SO_VIEN, TENTHUOC
         FROM DANHSACHTHUOC
         WHERE ID = ?
         FOR UPDATE`,
        [reqItem.medicationId]
      );
      if (!medRows.length || medRows[0].TONG_SO_VIEN == null) continue;

      const currentStock = Number(medRows[0].TONG_SO_VIEN);
      if (!allowClamp && currentStock < reqItem.quantity) {
        return {
          ok: false,
          status: 409,
          message:
            'Số thuốc còn lại không đủ để ghi nhận ca này. Vui lòng liên hệ người thân.',
        };
      }

      const nextStock = Math.max(0, currentStock - reqItem.quantity);
      await connection.execute(
        `UPDATE DANHSACHTHUOC
         SET TONG_SO_VIEN = ?
         WHERE ID = ?`,
        [nextStock, reqItem.medicationId]
      );

      if (nextStock <= NGUONG_SAP_HET_VIEN) {
        lowStockWarnings.push({
          tenThuoc: reqItem.tenThuoc || medRows[0].TENTHUOC || 'Thuốc',
          soVienConLai: nextStock,
        });
      }
    }
  }

  return { ok: true, lowStockWarnings };
}

/**
 * Gửi thông báo cho người thân nếu thuốc vừa uống chạm ngưỡng sắp hết / đã hết.
 */
async function baoNguoiThanNeuSapHetThuoc(thongTinId, lowStockWarnings = []) {
  if (!lowStockWarnings.length) return;
  try {
    const [ttRows] = await pool.execute(
      'SELECT HOTEN FROM THONGTIN WHERE ID = ? LIMIT 1',
      [thongTinId]
    );
    const tenBN = ttRows[0]?.HOTEN?.trim() || `Hồ sơ #${thongTinId}`;

    for (const item of lowStockWarnings) {
      const daHet = item.soVienConLai <= 0;
      await guiThongBaoChoNguoiThanCuaHoSo({
        thongTinId,
        loai: 'SAP_HET_THUOC',
        tieuDe: daHet
          ? `⚠️ Đã hết thuốc: ${item.tenThuoc}`
          : `📦 Sắp hết thuốc: ${item.tenThuoc} (còn ${item.soVienConLai})`,
        noiDung: daHet
          ? `Thuốc ${item.tenThuoc} của ${tenBN} đã hết trong kho. Vui lòng mua bổ sung và cập nhật tồn kho.`
          : `Thuốc ${item.tenThuoc} của ${tenBN} chỉ còn ${item.soVienConLai} đơn vị. Hãy chuẩn bị bổ sung sớm.`,
        mucDo: daHet ? 'KHAN_CAP' : 'CANH_BAO',
        pushData: {
          type: 'LOW_STOCK',
          thongTinId,
          tenThuoc: item.tenThuoc,
          soVienConLai: item.soVienConLai,
        },
      });
    }
  } catch (err) {
    console.warn('Không thể gửi cảnh báo sắp hết thuốc:', err.message);
  }
}

module.exports = {
  truTonKhoTrongGiaoDich,
  baoNguoiThanNeuSapHetThuoc,
};
