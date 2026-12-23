const pool = require("../config/db");
const { logError } = require("./errorLogger");

const EXPO_URL = "https://exp.host/--/api/v2/push/send";

async function guiExpoPush(messages) {
  if (!messages.length) return true;

  let success = true;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);

    try {
      const response = await fetch(EXPO_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "gzip",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(chunk),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        success = false;
        logError(new Error(`Expo Push HTTP ${response.status}: ${errText}`), null, {
          source: "push",
        });
        console.warn("Expo Push HTTP warning:", response.status, errText);
        continue;
      }

      const result = await response.json();
      const tickets = Array.isArray(result?.data) ? result.data : [];
      const errors = tickets.filter((ticket) => ticket?.status === "error");
      if (tickets.length !== chunk.length || errors.length) {
        success = false;
        const message = `Expo Push returned ${errors.length} error ticket(s) for ${chunk.length} message(s).`;
        logError(new Error(message), null, { source: "push" });
        console.warn(message, errors);
      }
    } catch (error) {
      success = false;
      logError(error, null, { source: "push" });
      console.warn("Không thể gửi Expo Push (vẫn lưu DB):", error.message);
    }
  }
  return success;
}

/**
 * Lưu thông báo vào bảng THONGBAO_HETHONG và bắn Expo Push Notification (nếu có token).
 */
async function guiThongBaoChoTaiKhoan({
  taiKhoanNhanIds = [],
  taiKhoanGuiId = null,
  thongTinId = null,
  baoCaoId = null,
  loai,
  tieuDe,
  noiDung,
  mucDo = "THONG_TIN",
  pushData = {},
}) {
  const uniqueIds = [
    ...new Set(
      taiKhoanNhanIds
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0)
    ),
  ];

  if (!uniqueIds.length) {
    return { sentCount: 0 };
  }

  for (const nhanId of uniqueIds) {
    await pool.execute(
      `INSERT INTO THONGBAO_HETHONG
       (
         TAIKHOAN_NHAN_ID,
         TAIKHOAN_GUI_ID,
         THONGTIN_ID,
         BAOCAO_ID,
         LOAI,
         TIEU_DE,
         NOI_DUNG,
         MUC_DO
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nhanId,
        taiKhoanGuiId || null,
        thongTinId || null,
        baoCaoId || null,
        loai,
        tieuDe,
        noiDung,
        mucDo,
      ]
    );
  }

  // Lấy Expo Push Token của các tài khoản nhận
  try {
    const placeholders = uniqueIds.map(() => "?").join(",");
    const [tokenRows] = await pool.execute(
      `SELECT DISTINCT EXPO_PUSH_TOKEN
       FROM push_tokens
       WHERE TAIKHOAN_ID IN (${placeholders})`,
      uniqueIds
    );

    const tokens = tokenRows
      .map((row) => row.EXPO_PUSH_TOKEN)
      .filter(
        (token) =>
          typeof token === "string" &&
          /^ExponentPushToken\[.+\]$|^ExpoPushToken\[.+\]$/.test(token)
      );

    if (tokens.length > 0) {
      const messages = tokens.map((token) => ({
        to: token,
        sound: "default",
        priority: mucDo === "KHAN_CAP" ? "high" : "default",
        channelId: "nhac-thuoc",
        title: tieuDe,
        body: noiDung,
        data: {
          loai,
          mucDo,
          thongTinId,
          baoCaoId,
          ...pushData,
        },
      }));

      await guiExpoPush(messages);
    }
  } catch (error) {
    logError(error, null, { source: "push" });
    console.warn("Lỗi truy vấn/gửi push token:", error.message);
  }

  return { sentCount: uniqueIds.length };
}

/**
 * Gửi thông báo/cảnh báo đến tất cả Người thân đang liên kết với hồ sơ bệnh nhân.
 */
async function guiThongBaoChoNguoiThanCuaHoSo({
  thongTinId,
  taiKhoanGuiId = null,
  baoCaoId = null,
  loai,
  tieuDe,
  noiDung,
  mucDo = "CANH_BAO",
  pushData = {},
}) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT lk.TAIKHOAN_ID, tk.SODIENTHOAI, tk.HOTEN
     FROM LIENKET_BENHNHAN lk
     INNER JOIN TAIKHOAN tk ON tk.ID = lk.TAIKHOAN_ID
     WHERE lk.THONGTIN_ID = ?
       AND lk.TRANGTHAI = 'DANG_LIEN_KET'
       AND tk.VAI_TRO = 'NGUOI_THAN'
       AND tk.TRANGTHAI = 'HOAT_DONG'`,
    [thongTinId]
  );

  const taiKhoanNhanIds = rows.map((r) => r.TAIKHOAN_ID);

  if (taiKhoanNhanIds.length > 0) {
    await guiThongBaoChoTaiKhoan({
      taiKhoanNhanIds,
      taiKhoanGuiId,
      thongTinId,
      baoCaoId,
      loai,
      tieuDe,
      noiDung,
      mucDo,
      pushData,
    });
  }

  return {
    soNguoiNhan: taiKhoanNhanIds.length,
    nguoiThans: rows,
  };
}

module.exports = {
  guiExpoPush,
  guiThongBaoChoTaiKhoan,
  guiThongBaoChoNguoiThanCuaHoSo,
};
