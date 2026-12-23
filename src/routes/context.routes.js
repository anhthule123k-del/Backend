const express = require('express');
const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { xacThucTaiKhoan } = require('../middleware/auth.middleware');
const {
  layTaiKhoanId,
  idHopLe,
  layGioHienTaiVietNam,
  coQuyenTruyCapHoSo,
} = require('../utils/profileAccess');

const router = express.Router();
router.use(xacThucTaiKhoan);

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function normalizeTimeToSql(val, fallback) {
  const s = String(val || '').trim();
  if (!timeRegex.test(s)) return fallback;
  return s.length === 5 ? `${s}:00` : s.slice(0, 8);
}

function timeToMinutes(timeStr) {
  const [h, m] = String(timeStr || '00:00')
    .slice(0, 5)
    .split(':')
    .map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToHHMM(mins) {
  const normalized = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = String(Math.floor(normalized / 60)).padStart(2, '0');
  const m = String(normalized % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isInSleepWindow(nowMins, wakeStr, sleepStr) {
  const wake = timeToMinutes(wakeStr);
  const sleep = timeToMinutes(sleepStr);
  if (sleep === wake) return false;
  if (sleep > wake) {
    // Ví dụ ngủ từ 22:00 -> dậy 06:00 hôm sau
    return nowMins >= sleep || nowMins < wake;
  }
  return nowMins >= sleep && nowMins < wake;
}

async function ensureRoutineRow(thongTinId) {
  await pool.execute(
    `INSERT IGNORE INTO CAIDAT_GIOAN (THONGTIN_ID) VALUES (?)`,
    [thongTinId]
  );
  const [rows] = await pool.execute(
    `SELECT * FROM CAIDAT_GIOAN WHERE THONGTIN_ID = ? LIMIT 1`,
    [thongTinId]
  );
  return rows[0];
}

// =====================================================
// 1. GET /api/boi-canh/thoi-quen?thongTinId=1
// =====================================================
router.get(
  '/thoi-quen',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.query.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền truy cập thói quen hồ sơ này.',
      });
    }

    const caiDat = await ensureRoutineRow(thongTinId);
    const [lichSuGanDay] = await pool.execute(
      `SELECT ID, NGAY, SU_KIEN, GIO_THUC_TE, BOI_CANH, TOC_DO_KMH, GHI_CHU, CREATED_AT
       FROM THOI_QUEN_SINH_HOAT
       WHERE THONGTIN_ID = ?
       ORDER BY NGAY DESC, GIO_THUC_TE DESC, ID DESC
       LIMIT 30`,
      [thongTinId]
    );

    return res.json({
      success: true,
      data: {
        caiDat,
        lichSuGanDay,
      },
    });
  })
);

// =====================================================
// 2. PUT /api/boi-canh/thoi-quen
// =====================================================
router.put(
  '/thoi-quen',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền cập nhật thói quen hồ sơ này.',
      });
    }

    const cur = await ensureRoutineRow(thongTinId);

    const gioSang = normalizeTimeToSql(req.body?.gioSang, cur.GIO_SANG);
    const gioTrua = normalizeTimeToSql(req.body?.gioTrua, cur.GIO_TRUA);
    const gioToi = normalizeTimeToSql(req.body?.gioToi, cur.GIO_TOI);
    const gioThucDay = normalizeTimeToSql(req.body?.gioThucDay, cur.GIO_THUC_DAY);
    const gioDiNgu = normalizeTimeToSql(req.body?.gioDiNgu, cur.GIO_DI_NGU);
    const gioAnSang = normalizeTimeToSql(req.body?.gioAnSang, cur.GIO_AN_SANG);
    const gioAnTrua = normalizeTimeToSql(req.body?.gioAnTrua, cur.GIO_AN_TRUA);
    const gioAnChieu = normalizeTimeToSql(req.body?.gioAnChieu, cur.GIO_AN_CHIEU);
    const gioAnToi = normalizeTimeToSql(req.body?.gioAnToi, cur.GIO_AN_TOI);

    const viDoNha =
      req.body?.viDoNha == null || req.body?.viDoNha === ''
        ? cur.VI_DO_NHA
        : Number(req.body.viDoNha);
    const kinhDoNha =
      req.body?.kinhDoNha == null || req.body?.kinhDoNha === ''
        ? cur.KINH_DO_NHA
        : Number(req.body.kinhDoNha);
    const banKinhNhaMet =
      req.body?.banKinhNhaMet != null && Number(req.body.banKinhNhaMet) >= 50
        ? Math.min(5000, Math.round(Number(req.body.banKinhNhaMet)))
        : cur.BAN_KINH_NHA_MET || 250;
    const batCanhBaoBoiCanh =
      req.body?.batCanhBaoBoiCanh == null
        ? Number(cur.BAT_CANH_BAO_BOI_CANH ?? 1)
        : req.body.batCanhBaoBoiCanh
          ? 1
          : 0;

    await pool.execute(
      `UPDATE CAIDAT_GIOAN
       SET GIO_SANG = ?,
           GIO_TRUA = ?,
           GIO_TOI = ?,
           GIO_THUC_DAY = ?,
           GIO_DI_NGU = ?,
           GIO_AN_SANG = ?,
           GIO_AN_TRUA = ?,
           GIO_AN_CHIEU = ?,
           GIO_AN_TOI = ?,
           VI_DO_NHA = ?,
           KINH_DO_NHA = ?,
           BAN_KINH_NHA_MET = ?,
           BAT_CANH_BAO_BOI_CANH = ?
       WHERE THONGTIN_ID = ?`,
      [
        gioSang,
        gioTrua,
        gioToi,
        gioThucDay,
        gioDiNgu,
        gioAnSang,
        gioAnTrua,
        gioAnChieu,
        gioAnToi,
        Number.isFinite(viDoNha) ? viDoNha : null,
        Number.isFinite(kinhDoNha) ? kinhDoNha : null,
        banKinhNhaMet,
        batCanhBaoBoiCanh,
        thongTinId,
      ]
    );

    const updated = await ensureRoutineRow(thongTinId);
    return res.json({
      success: true,
      message: 'Đã lưu thói quen sinh hoạt & cài đặt bối cảnh.',
      data: updated,
    });
  })
);

// =====================================================
// 3. POST /api/boi-canh/ghi-nhan-su-kien
// =====================================================
router.post(
  '/ghi-nhan-su-kien',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền ghi nhận sự kiện.',
      });
    }

    const suKien = String(req.body?.suKien || 'THUC_DAY').toUpperCase();
    const boiCanh = String(req.body?.boiCanh || 'KHONG_RO').toUpperCase();
    const allowedSuKien = [
      'THUC_DAY',
      'AN_SANG',
      'AN_TRUA',
      'AN_TOI',
      'DI_NGU',
      'UONG_THUOC',
      'DI_CHUYEN',
      'NGHI_NGOI',
    ];
    const allowedBoiCanh = ['O_NHA', 'DANG_DI_CHUYEN', 'DANG_NGU', 'KHONG_RO'];

    if (!allowedSuKien.includes(suKien) || !allowedBoiCanh.includes(boiCanh)) {
      return res.status(400).json({
        success: false,
        message: 'Loại sự kiện hoặc bối cảnh không hợp lệ.',
      });
    }

    const nowVN = layGioHienTaiVietNam();
    const ngay = `${nowVN.getFullYear()}-${String(nowVN.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(nowVN.getDate()).padStart(2, '0')}`;
    const defaultTime = `${String(nowVN.getHours()).padStart(2, '0')}:${String(
      nowVN.getMinutes()
    ).padStart(2, '0')}:00`;
    const gioThucTe = normalizeTimeToSql(req.body?.gioThucTe, defaultTime);
    const tocDoKmh =
      req.body?.tocDoKmh != null && Number.isFinite(Number(req.body.tocDoKmh))
        ? Math.max(0, Number(req.body.tocDoKmh))
        : null;
    const ghiChu = req.body?.ghiChu
      ? String(req.body.ghiChu).trim().slice(0, 255)
      : null;

    await pool.execute(
      `INSERT INTO THOI_QUEN_SINH_HOAT
       (THONGTIN_ID, NGAY, SU_KIEN, GIO_THUC_TE, BOI_CANH, TOC_DO_KMH, GHI_CHU)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [thongTinId, ngay, suKien, gioThucTe, boiCanh, tocDoKmh, ghiChu]
    );

    return res.status(201).json({
      success: true,
      message: 'Đã ghi nhận thói quen sinh hoạt.',
    });
  })
);

// =====================================================
// 4. POST /api/boi-canh/kiem-tra
// Đánh giá xem thời điểm hiện tại có phù hợp để nhắc thuốc không
// =====================================================
router.post(
  '/kiem-tra',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền kiểm tra bối cảnh hồ sơ này.',
      });
    }

    const caiDat = await ensureRoutineRow(thongTinId);
    const batBoiCanh = Number(caiDat.BAT_CANH_BAO_BOI_CANH ?? 1) === 1;

    const nowVN = layGioHienTaiVietNam();
    const nowMins = nowVN.getHours() * 60 + nowVN.getMinutes();

    const speedKmh =
      req.body?.speedKmh != null && Number.isFinite(Number(req.body.speedKmh))
        ? Number(req.body.speedKmh)
        : 0;
    const lat =
      req.body?.latitude != null && Number.isFinite(Number(req.body.latitude))
        ? Number(req.body.latitude)
        : null;
    const lng =
      req.body?.longitude != null && Number.isFinite(Number(req.body.longitude))
        ? Number(req.body.longitude)
        : null;

    let khoangCachNhaMet = null;
    if (
      lat != null &&
      lng != null &&
      caiDat.VI_DO_NHA != null &&
      caiDat.KINH_DO_NHA != null
    ) {
      khoangCachNhaMet = Math.round(
        distanceMeters(lat, lng, Number(caiDat.VI_DO_NHA), Number(caiDat.KINH_DO_NHA))
      );
    }

    let trangThaiBoiCanh = 'TINH_TAO_TAI_NHA';
    let nenNhacNgay = true;
    let lyDoTamHoan = null;

    if (batBoiCanh) {
      if (isInSleepWindow(nowMins, caiDat.GIO_THUC_DAY, caiDat.GIO_DI_NGU)) {
        trangThaiBoiCanh = 'DANG_NGU';
        nenNhacNgay = false;
        lyDoTamHoan = `Đang trong khung giờ nghỉ ngơi (${String(
          caiDat.GIO_DI_NGU
        ).slice(0, 5)} - ${String(caiDat.GIO_THUC_DAY).slice(
          0,
          5
        )}). Tạm hoãn chuông để tránh làm bác giật mình.`;
      } else if (
        speedKmh >= 6 ||
        (khoangCachNhaMet != null &&
          khoangCachNhaMet > Number(caiDat.BAN_KINH_NHA_MET || 250) &&
          speedKmh >= 2.5)
      ) {
        trangThaiBoiCanh = 'DANG_DI_CHUYEN';
        nenNhacNgay = false;
        lyDoTamHoan =
          'Phát hiện người bệnh đang di chuyển ngoài đường. Hệ thống tạm hoãn nhắc 15 phút để đảm bảo an toàn và đợi lúc dừng nghỉ.';
      }
    }

    return res.json({
      success: true,
      data: {
        nenNhacNgay,
        trangThaiBoiCanh,
        lyDoTamHoan,
        hoanPhut: nenNhacNgay ? 0 : 15,
        khoangCachNhaMet,
        tocDoKmh: speedKmh,
      },
    });
  })
);

// =====================================================
// 5. POST /api/boi-canh/ai-phan-tich
// AI học thói quen sinh hoạt & đề xuất khung giờ tỉnh táo nhất
// =====================================================
router.post(
  '/ai-phan-tich',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.body?.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền phân tích hồ sơ này.',
      });
    }

    const caiDat = await ensureRoutineRow(thongTinId);

    const [doseLogs] = await pool.execute(
      `SELECT GIOUONG, THOIGIAN_XACNHAN, TRANGTHAI
       FROM DSBAOCAO
       WHERE THONGTIN_ID = ?
         AND NGAYUONG >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
         AND THOIGIAN_XACNHAN IS NOT NULL
       ORDER BY THOIGIAN_XACNHAN DESC
       LIMIT 100`,
      [thongTinId]
    );

    const [habitLogs] = await pool.execute(
      `SELECT SU_KIEN, GIO_THUC_TE, BOI_CANH
       FROM THOI_QUEN_SINH_HOAT
       WHERE THONGTIN_ID = ?
         AND NGAY >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
       ORDER BY CREATED_AT DESC
       LIMIT 100`,
      [thongTinId]
    );

    // Tính trung bình giờ phản hồi thực tế theo từng buổi
    const buckets = { sang: [], trua: [], chieu: [], toi: [] };
    for (const row of doseLogs) {
      if (!row.THOIGIAN_XACNHAN) continue;
      const d = new Date(row.THOIGIAN_XACNHAN);
      if (Number.isNaN(d.getTime())) continue;
      const mins = d.getHours() * 60 + d.getMinutes();
      if (mins < 10 * 60 + 30) buckets.sang.push(mins);
      else if (mins < 14 * 60 + 30) buckets.trua.push(mins);
      else if (mins < 18 * 60) buckets.chieu.push(mins);
      else buckets.toi.push(mins);
    }

    const avgOrDefault = (arr, defStr) => {
      if (!arr.length) return String(defStr).slice(0, 5);
      const sum = arr.reduce((a, b) => a + b, 0);
      return minutesToHHMM(sum / arr.length);
    };

    const wakeMins = timeToMinutes(caiDat.GIO_THUC_DAY);
    const sleepMins = timeToMinutes(caiDat.GIO_DI_NGU);
    const breakfastMins = timeToMinutes(caiDat.GIO_AN_SANG);

    // Khung giờ tỉnh táo nhất buổi sáng: sau thức dậy ~30-45 phút và gần bữa ăn sáng
    const recommendedMorning = buckets.sang.length >= 2
      ? avgOrDefault(buckets.sang, caiDat.GIO_SANG)
      : minutesToHHMM(Math.max(wakeMins + 30, breakfastMins));
    const recommendedNoon = buckets.trua.length >= 2
      ? avgOrDefault(buckets.trua, caiDat.GIO_TRUA)
      : String(caiDat.GIO_AN_TRUA || '12:00').slice(0, 5);
    const recommendedAfternoon = buckets.chieu.length >= 2
      ? avgOrDefault(buckets.chieu, caiDat.GIO_AN_CHIEU)
      : String(caiDat.GIO_AN_CHIEU || '17:30').slice(0, 5);
    const recommendedEvening = buckets.toi.length >= 2
      ? avgOrDefault(buckets.toi, caiDat.GIO_TOI)
      : minutesToHHMM(Math.min(timeToMinutes(caiDat.GIO_AN_TOI) + 30, sleepMins - 60));

    let nhanXetAI =
      `Dựa trên giờ thức dậy (${String(caiDat.GIO_THUC_DAY).slice(0, 5)}), lịch ăn uống và ${doseLogs.length} lần xác nhận thuốc trong 14 ngày qua, thời điểm người bệnh tỉnh táo và dễ hợp tác nhất là buổi sáng quanh ${recommendedMorning}, buổi trưa ${recommendedNoon} và buổi tối ${recommendedEvening} (trước giờ ngủ ${String(caiDat.GIO_DI_NGU).slice(0, 5)}).`;

    if (process.env.GEMINI_API_KEY) {
      try {
        const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        const prompt = `Bạn là trợ lý AI chăm sóc người bệnh Alzheimer trong app HappyCare.
Dữ liệu 14 ngày của bệnh nhân:
- Giờ thức dậy cài đặt: ${String(caiDat.GIO_THUC_DAY).slice(0, 5)}, giờ ngủ: ${String(caiDat.GIO_DI_NGU).slice(0, 5)}
- Giờ ăn sáng/trưa/chiều/tối: ${String(caiDat.GIO_AN_SANG).slice(0, 5)} / ${String(caiDat.GIO_AN_TRUA).slice(0, 5)} / ${String(caiDat.GIO_AN_CHIEU).slice(0, 5)} / ${String(caiDat.GIO_AN_TOI).slice(0, 5)}
- Số lần xác nhận uống thuốc gần đây: ${doseLogs.length} (trung bình sáng ${recommendedMorning}, trưa ${recommendedNoon}, chiều ${recommendedAfternoon}, tối ${recommendedEvening})
- Số nhật ký thói quen sinh hoạt: ${habitLogs.length}
Hãy viết 2-3 câu ngắn gọn bằng tiếng Việt gợi ý cho người thân khung giờ tỉnh táo nhất để nhắc uống thuốc và tránh khung giờ ngủ hoặc đi lại ngoài đường.`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': process.env.GEMINI_API_KEY,
              },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.3, maxOutputTokens: 250 },
              }),
              signal: controller.signal,
            }
          );
          if (response.ok) {
            const data = await response.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (text) nhanXetAI = text;
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fallback giữ nhận xét thống kê
      }
    }

    const aiResult = {
      goiYKhungGio: {
        sang: recommendedMorning,
        trua: recommendedNoon,
        chieu: recommendedAfternoon,
        toi: recommendedEvening,
      },
      khungGioTranhNhac: {
        nguTu: String(caiDat.GIO_DI_NGU).slice(0, 5),
        den: String(caiDat.GIO_THUC_DAY).slice(0, 5),
      },
      soMauPhanTich: doseLogs.length + habitLogs.length,
      nhanXetAI,
      capNhatLuc: new Date().toISOString(),
    };

    await pool.execute(
      `UPDATE CAIDAT_GIOAN SET AI_GOI_Y_GIO = ? WHERE THONGTIN_ID = ?`,
      [JSON.stringify(aiResult), thongTinId]
    );

    return res.json({
      success: true,
      message: 'Đã phân tích thói quen sinh hoạt thành công.',
      data: aiResult,
    });
  })
);

module.exports = router;
