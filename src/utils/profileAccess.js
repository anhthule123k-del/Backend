const pool = require('../config/db');

function layTaiKhoanId(req) {
  return Number(req.account?.ID);
}

function laBenhNhan(req) {
  return req.account?.VAI_TRO === 'BENH_NHAN';
}

function laNguoiThan(req) {
  return req.account?.VAI_TRO === 'NGUOI_THAN';
}

function idHopLe(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function layGioHienTaiVietNam() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );

  return new Date(
    `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}+07:00`
  );
}

function layNgayHomNayVietNam() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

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

module.exports = {
  layTaiKhoanId,
  laBenhNhan,
  laNguoiThan,
  idHopLe,
  layGioHienTaiVietNam,
  layNgayHomNayVietNam,
  coQuyenTruyCapHoSo,
  laChuSoHuuHoSo,
};
