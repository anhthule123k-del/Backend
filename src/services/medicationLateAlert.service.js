const pool = require("../config/db");
const {
  guiExpoPush,
  guiThongBaoChoNguoiThanCuaHoSo,
} = require("./notification.service");

let dangKiemTra = false;

// Yêu cầu thầy: đẩy cảnh báo đến app người thân nếu chưa uống sau 90 phút hẹn lịch của ca thuốc đó
const SO_PHUT_CHO = Number(process.env.LATE_ALERT_MINUTES || 90);

/**
 * Tự động tạo bản ghi DSBAOCAO đầu ngày cho bệnh nhân có thuốc đang hoạt động
 * và thỏa điều kiện ngày bắt đầu + thứ trong tuần.
 */
async function taoBaoCaoTuDongHomNay() {
  await pool.execute(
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
       CURDATE(),
       'CHUA_UONG'
     FROM DANHSACHTHUOC
     WHERE HOATDONG = TRUE
       AND NGAY_BAT_DAU <= CURDATE()
       AND (
         THU_TRONG_TUAN IS NULL
         OR JSON_CONTAINS(
           THU_TRONG_TUAN,
           CAST(DAYOFWEEK(CURDATE()) - 1 AS JSON)
         )
       )`
  );
}

async function guiNhacThuocDenBenhNhan() {
  const [rows] = await pool.execute(
    `SELECT
        bc.ID AS BAOCAO_ID,
        bc.THONGTIN_ID,
        bc.THUOC_ID,
        bc.TENTHUOC,
        bc.SOLUONG,
        bc.GIOUONG,
        pt.EXPO_PUSH_TOKEN
     FROM DSBAOCAO bc
     INNER JOIN push_tokens pt ON pt.THONGTIN_ID = bc.THONGTIN_ID
     INNER JOIN TAIKHOAN tk
       ON tk.ID = pt.TAIKHOAN_ID
      AND tk.VAI_TRO = 'BENH_NHAN'
      AND tk.TRANGTHAI = 'HOAT_DONG'
     WHERE bc.NGAYUONG = CURDATE()
       AND bc.TRANGTHAI = 'CHUA_UONG'
       AND bc.DA_NHAC_BENHNHAN = FALSE
       AND TIMESTAMP(bc.NGAYUONG, bc.GIOUONG) <= NOW()
       AND TIMESTAMP(bc.NGAYUONG, bc.GIOUONG) > DATE_SUB(NOW(), INTERVAL 2 MINUTE)
     ORDER BY bc.THONGTIN_ID ASC, bc.GIOUONG ASC, bc.ID ASC`
  );
  if (!rows.length) return;

  const nhomCa = new Map();
  for (const row of rows) {
    const gioUong = String(row.GIOUONG || "").slice(0, 5);
    const key = `${row.THONGTIN_ID}|${gioUong}`;
    const group = nhomCa.get(key) || {
      thongTinId: row.THONGTIN_ID,
      gioUong,
      items: new Map(),
      tokens: new Set(),
    };
    group.items.set(Number(row.BAOCAO_ID), row);
    if (/^ExponentPushToken\[[^\]]+\]$|^ExpoPushToken\[[^\]]+\]$/.test(row.EXPO_PUSH_TOKEN)) {
      group.tokens.add(row.EXPO_PUSH_TOKEN);
    }
    nhomCa.set(key, group);
  }

  for (const group of nhomCa.values()) {
    if (!group.tokens.size) continue;

    const reportIds = [...group.items.keys()];
    const placeholders = reportIds.map(() => "?").join(",");
    const connection = await pool.getConnection();
    let claimedIds = [];
    try {
      await connection.beginTransaction();
      const [claims] = await connection.execute(
        `SELECT ID
         FROM DSBAOCAO
         WHERE ID IN (${placeholders})
           AND TRANGTHAI = 'CHUA_UONG'
           AND DA_NHAC_BENHNHAN = FALSE
         FOR UPDATE`,
        reportIds
      );
      claimedIds = claims.map((item) => Number(item.ID));
      if (claimedIds.length) {
        const claimPlaceholders = claimedIds.map(() => "?").join(",");
        await connection.execute(
          `UPDATE DSBAOCAO
           SET DA_NHAC_BENHNHAN = TRUE
           WHERE ID IN (${claimPlaceholders})
             AND DA_NHAC_BENHNHAN = FALSE`,
          claimedIds
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (!claimedIds.length) continue;

    const items = claimedIds
      .map((id) => group.items.get(id))
      .filter(Boolean);
    const first = items[0];
    const tenThuoc = items.map((item) => item.TENTHUOC).join(", ");
    const messages = [...group.tokens].map((token) => ({
      to: token,
      sound: "default",
      priority: "high",
      channelId: "nhac-thuoc",
      title: "💊 Đến giờ uống thuốc",
      body: `Đã đến giờ uống ca ${group.gioUong}: ${tenThuoc}. Chạm để xác nhận uống thuốc.`,
      data: {
        happyCareNhacThuoc: true,
        thuocId: String(first.THUOC_ID || ""),
        tenThuoc: String(first.TENTHUOC || ""),
        gio: group.gioUong,
        soLuong: String(first.SOLUONG || ""),
        baoCaoIds: claimedIds.map(String),
      },
    }));

    try {
      const sent = await guiExpoPush(messages);
      if (!sent) {
        await pool.execute(
          `UPDATE DSBAOCAO
           SET DA_NHAC_BENHNHAN = FALSE
           WHERE ID IN (${claimedIds.map(() => "?").join(",")})
             AND TRANGTHAI = 'CHUA_UONG'`,
          claimedIds
        );
      }
    } catch (error) {
      await pool.execute(
        `UPDATE DSBAOCAO
         SET DA_NHAC_BENHNHAN = FALSE
         WHERE ID IN (${claimedIds.map(() => "?").join(",")})
           AND TRANGTHAI = 'CHUA_UONG'`,
        claimedIds
      );
      console.error(
        `Lỗi gửi nhắc thuốc cho hồ sơ #${group.thongTinId} ca ${group.gioUong}:`,
        error.message
      );
    }
  }
}

async function kiemTraThuocTre() {
  if (dangKiemTra) return;

  dangKiemTra = true;

  try {
    await taoBaoCaoTuDongHomNay();
    try {
      await guiNhacThuocDenBenhNhan();
    } catch (error) {
      console.error("Lỗi gửi nhắc thuốc đúng giờ:", error.message);
    }

    const [baoCao] = await pool.execute(
      `SELECT
          bc.ID,
          bc.THONGTIN_ID,
          bc.THUOC_ID,
          bc.TENTHUOC,
          bc.SOLUONG,
          bc.GIOUONG,
          bc.NGAYUONG,
          tt.HOTEN AS TEN_BENH_NHAN,
          tt.SODIENTHOAI AS SDT_BENH_NHAN
       FROM DSBAOCAO bc
       INNER JOIN THONGTIN tt ON tt.ID = bc.THONGTIN_ID
       WHERE bc.NGAYUONG = CURDATE()
         AND bc.TRANGTHAI = 'CHUA_UONG'
         AND bc.DA_BAO_NGUOITHAN = 0
         AND TIMESTAMP(bc.NGAYUONG, bc.GIOUONG)
             <= DATE_SUB(NOW(), INTERVAL ? MINUTE)
       ORDER BY bc.THONGTIN_ID ASC, bc.GIOUONG ASC, bc.ID ASC`,
      [SO_PHUT_CHO]
    );

    if (!baoCao.length) {
      return;
    }

    // Gom các thuốc chưa uống quá 90 phút theo từng ca (THONGTIN_ID + GIOUONG)
    const nhomCa = new Map();
    for (const item of baoCao) {
      const gioHienThi = String(item.GIOUONG || "").slice(0, 5);
      const key = `${item.THONGTIN_ID}|${gioHienThi}`;
      const existing = nhomCa.get(key) || {
        thongTinId: item.THONGTIN_ID,
        gioHienThi,
        tenBenhNhan: item.TEN_BENH_NHAN,
        items: [],
      };
      existing.items.push(item);
      nhomCa.set(key, existing);
    }

    console.log(
      `Đang xử lý ${nhomCa.size} ca thuốc quá giờ ${SO_PHUT_CHO} phút hôm nay.`
    );

    for (const ca of nhomCa.values()) {
      try {
        const ids = ca.items.map((x) => x.ID);
        const placeholders = ids.map(() => "?").join(",");

        const [claim] = await pool.execute(
          `UPDATE DSBAOCAO
           SET DA_BAO_NGUOITHAN = 1
           WHERE ID IN (${placeholders})
             AND THONGTIN_ID = ?
             AND TRANGTHAI = 'CHUA_UONG'
             AND DA_BAO_NGUOITHAN = 0`,
          [...ids, ca.thongTinId]
        );

        if (!claim.affectedRows) continue;

        const tenBN =
          ca.tenBenhNhan?.trim() || `Hồ sơ #${ca.thongTinId}`;
        const danhSachTen = ca.items.map((x) => x.TENTHUOC).join(", ");

        // Đếm số ca thuốc khác nhau quá hạn chưa uống hôm nay của bệnh nhân
        const [overdueShiftsRows] = await pool.execute(
          `SELECT COUNT(DISTINCT TIME_FORMAT(GIOUONG, '%H:%i')) AS soCaTre
           FROM DSBAOCAO
           WHERE THONGTIN_ID = ?
             AND NGAYUONG = CURDATE()
             AND TRANGTHAI IN ('CHUA_UONG', 'BO_LO')
             AND TIMESTAMP(NGAYUONG, GIOUONG)
                 <= DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
          [ca.thongTinId, SO_PHUT_CHO]
        );

        const soCaTre = Number(overdueShiftsRows[0]?.soCaTre || 1);
        const laBatThuong = soCaTre >= 2;

        const loai = laBatThuong ? "DAU_HIEU_BAT_THUONG" : "QUEN_THUOC";
        const mucDo = laBatThuong ? "KHAN_CAP" : "CANH_BAO";
        const tieuDe = laBatThuong
          ? `⚠️ Cảnh báo bất thường: ${tenBN} bỏ lỡ ${soCaTre} ca thuốc`
          : `⏰ Quá ${SO_PHUT_CHO} phút: ${tenBN} chưa uống ca ${ca.gioHienThi}`;
        const noiDung = laBatThuong
          ? `${tenBN} đã quá ${SO_PHUT_CHO} phút mà chưa uống ${soCaTre} ca thuốc hôm nay (ca ${ca.gioHienThi}: ${danhSachTen}). Vui lòng liên hệ kiểm tra ngay!`
          : `${tenBN} chưa xác nhận uống ca thuốc lúc ${ca.gioHienThi} (${danhSachTen}) sau ${SO_PHUT_CHO} phút hẹn lịch. Vui lòng nhắc người bệnh uống thuốc.`;

        const ketQua = await guiThongBaoChoNguoiThanCuaHoSo({
          thongTinId: ca.thongTinId,
          baoCaoId: ca.items[0].ID,
          loai,
          tieuDe,
          noiDung,
          mucDo,
          pushData: {
            type: laBatThuong ? "MEDICATION_ABNORMAL" : "MEDICATION_LATE_90",
            reportId: ca.items[0].ID,
            baoCaoIds: ids,
            gioUong: ca.gioHienThi,
            minutesOverdue: SO_PHUT_CHO,
          },
        });

        console.log(
          `Đã gửi cảnh báo [${loai}] ca ${ca.gioHienThi} (${ids.length} thuốc) tới ${ketQua.soNguoiNhan} người thân.`
        );
      } catch (error) {
        console.error(
          `Lỗi xử lý cảnh báo ca ${ca.gioHienThi} (HS #${ca.thongTinId}):`,
          error.message
        );
      }
    }
  } catch (error) {
    console.error("Lỗi kiểm tra lịch uống thuốc:", error.message);
  } finally {
    dangKiemTra = false;
  }
}

function khoiDongCanhBaoThuocTre() {
  console.log(
    `Đã khởi động hệ thống tự sinh lịch & cảnh báo quên uống ca thuốc sau ${SO_PHUT_CHO} phút.`
  );

  kiemTraThuocTre();

  setInterval(() => {
    kiemTraThuocTre();
  }, 60 * 1000);
}

module.exports = {
  khoiDongCanhBaoThuocTre,
  kiemTraThuocTre,
  SO_PHUT_CHO,
};
