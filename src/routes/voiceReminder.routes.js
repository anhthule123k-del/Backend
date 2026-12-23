const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { xacThucTaiKhoan } = require('../middleware/auth.middleware');
const {
  layTaiKhoanId,
  laNguoiThan,
  idHopLe,
  coQuyenTruyCapHoSo,
} = require('../utils/profileAccess');

const router = express.Router();
router.use(xacThucTaiKhoan);

function layBuoiTheoGio(gioUong) {
  const gio = Number(String(gioUong || '').slice(0, 2));
  if (gio < 11) return 'SANG';
  if (gio < 14) return 'TRUA';
  if (gio < 18) return 'CHIEU';
  return 'TOI';
}

const AUDIO_DIR = path.join(__dirname, '..', '..', 'uploads', 'audio');
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, AUDIO_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.m4a';
    const safeExt = ['.m4a', '.mp3', '.wav', '.aac', '.ogg', '.webm', '.3gp'].includes(ext)
      ? ext
      : '.m4a';
    cb(null, `voice_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const uploadAudio = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

// =====================================================
// 1. GET /api/loi-nhac?thongTinId=1
// =====================================================
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const thongTinId = idHopLe(req.query.thongTinId);

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền xem lời nhắc của hồ sơ này.',
      });
    }

    const [rows] = await pool.execute(
      `SELECT ln.*, dt.TENTHUOC, tk.HOTEN AS TEN_NGUOI_TAO
       FROM LOI_NHAC_GIONG_NOI ln
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = ln.THUOC_ID
       LEFT JOIN TAIKHOAN tk ON tk.ID = ln.NGUOI_TAO_ID
       WHERE ln.THONGTIN_ID = ?
         AND ln.HOAT_DONG = TRUE
         AND NOT (
           ln.THUOC_ID IS NOT NULL
           AND EXISTS (
             SELECT 1
             FROM LOI_NHAC_GIONG_NOI ln_buoi
             WHERE ln_buoi.THONGTIN_ID = ln.THONGTIN_ID
               AND ln_buoi.BUOI = ln.BUOI
               AND ln_buoi.THUOC_ID IS NULL
               AND ln_buoi.GIOUONG IS NULL
               AND ln_buoi.HOAT_DONG = TRUE
           )
         )
       ORDER BY ln.CREATED_AT DESC, ln.ID DESC`,
      [thongTinId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  })
);

// =====================================================
// 2. POST /api/loi-nhac/upload-audio
// Người thân tải file ghi âm giọng nói của mình lên server
// =====================================================
router.post(
  '/upload-audio',
  uploadAudio.single('audio'),
  asyncHandler(async (req, res) => {
    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân mới được tải file ghi âm lời nhắc.',
      });
    }

    let relativeUrl = null;
    let audioSize = 0;

    if (req.file) {
      relativeUrl = `/uploads/audio/${req.file.filename}`;
      audioSize = req.file.size;
    } else if (req.body?.audioBase64) {
      const rawBase64 = String(req.body.audioBase64)
        .replace(/^data:[^;]+;base64,/i, '')
        .replace(/\s/g, '');

      const audioBuffer = Buffer.from(rawBase64, 'base64');
      if (
        !rawBase64 ||
        audioBuffer.length === 0 ||
        audioBuffer.length > 10 * 1024 * 1024
      ) {
        return res.status(400).json({
          success: false,
          message: 'Tệp ghi âm không hợp lệ hoặc vượt quá 10 MB.',
        });
      }

      const filename = `voice_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.m4a`;
      await fs.promises.writeFile(path.join(AUDIO_DIR, filename), audioBuffer);
      relativeUrl = `/uploads/audio/${filename}`;
      audioSize = audioBuffer.length;
    }

    if (!relativeUrl) {
      return res.status(400).json({
        success: false,
        message: 'Chưa nhận được tệp ghi âm.',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Đã lưu file ghi âm lời nhắc.',
      data: {
        audioPath: relativeUrl,
        size: audioSize,
      },
    });
  })
);

// =====================================================
// 3. POST /api/loi-nhac/tao-loi-ai
// Gợi ý kịch bản lời dặn thân tình cá nhân hóa bằng AI
// =====================================================
router.post(
  '/tao-loi-ai',
  asyncHandler(async (req, res) => {
    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân được tạo lời dặn cá nhân hóa.',
      });
    }

    const xưngHo = String(req.body?.xungHo || 'Bác').trim();
    const tenNguoiThan = String(req.body?.tenNguoiThan || req.account?.HOTEN || 'con').trim();
    const tenThuoc = String(req.body?.tenThuoc || '').trim();
    const buoi = String(req.body?.buoi || 'CHUNG').toUpperCase();
    const buoiText =
      buoi === 'SANG'
        ? 'buổi sáng'
        : buoi === 'TRUA'
          ? 'buổi trưa'
          : buoi === 'CHIEU'
            ? 'buổi chiều'
            : buoi === 'TOI'
              ? 'buổi tối'
              : 'đúng giờ';

    let loiNhan = `${xưngHo} ơi, ${tenNguoiThan} dặn ${xưngHo.toLowerCase()} nè: đã đến giờ uống thuốc ${
      tenThuoc ? `${tenThuoc} ` : ''
    }${buoiText} rồi. ${xưngHo} uống cùng một ly nước ấm, uống xong bấm nút màu xanh lá để ${tenNguoiThan} yên tâm nha!`;

    if (process.env.GEMINI_API_KEY) {
      try {
        const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        const prompt = `Viết 1 lời nhắc uống thuốc ngắn gọn (tối đa 45 chữ), giọng nói ấm áp, tình cảm gia đình Việt Nam cho người bệnh lớn tuổi bị hay quên.
Cách xưng hô với bệnh nhân: "${xưngHo}". Người dặn: "${tenNguoiThan}". Buổi uống: ${buoiText}. Tên thuốc (nếu có): "${tenThuoc || 'thuốc theo đơn'}".
Chỉ trả đúng nội dung lời nói tự nhiên để phát âm thanh, không thêm dấu ngoặc kép hay giải thích.`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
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
                generationConfig: { temperature: 0.5, maxOutputTokens: 150 },
              }),
              signal: controller.signal,
            }
          );
          if (response.ok) {
            const data = await response.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (text) loiNhan = text;
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fallback giữ lời dặn mặc định
      }
    }

    return res.json({
      success: true,
      data: { noiDungText: loiNhan },
    });
  })
);

// =====================================================
// 4. POST /api/loi-nhac
// Lưu lời nhắc giọng nói (ghi âm hoặc văn bản AI) vào CSDL
// =====================================================
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    if (!laNguoiThan(req)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ người thân mới được tạo lời nhắc cá nhân hóa.',
      });
    }

    const thongTinId = idHopLe(req.body?.thongTinId);
    const buoi = String(req.body?.buoi || 'CHUNG').toUpperCase();
    const tieuDe = String(req.body?.tieuDe || '').trim().slice(0, 150) || 'Lời dặn uống thuốc của người thân';
    const noiDungText = req.body?.noiDungText ? String(req.body.noiDungText).trim() : null;
    const audioUrl = req.body?.audioUrl ? String(req.body.audioUrl).trim().slice(0, 500) : null;
    const thoiLuongGiay =
      req.body?.thoiLuongGiay != null && Number.isFinite(Number(req.body.thoiLuongGiay))
        ? Math.max(0, Math.round(Number(req.body.thoiLuongGiay)))
        : null;
    const loaiGiong = audioUrl ? 'GHI_AM_NGUOI_THAN' : 'AI_VAN_BAN';

    if (!thongTinId || !(await coQuyenTruyCapHoSo(accountId, thongTinId))) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền thêm lời nhắc cho hồ sơ này.',
      });
    }

    if (!['SANG', 'TRUA', 'CHIEU', 'TOI', 'CHUNG'].includes(buoi)) {
      return res.status(400).json({
        success: false,
        message: 'Buổi áp dụng không hợp lệ.',
      });
    }

    const rawThuocIds = Array.isArray(req.body?.thuocIds)
      ? req.body.thuocIds
      : req.body?.thuocId
        ? [req.body.thuocId]
        : [];
    const thuocIds = rawThuocIds.map((id) => idHopLe(id));
    if (
      thuocIds.length > 50 ||
      thuocIds.some((id) => !id) ||
      new Set(thuocIds).size !== thuocIds.length ||
      (buoi === 'CHUNG' && thuocIds.length > 0)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Phạm vi lời nhắc không hợp lệ.',
      });
    }

    if (!audioUrl && !noiDungText) {
      return res.status(400).json({
        success: false,
        message: 'Cần có file ghi âm hoặc nội dung lời dặn.',
      });
    }

    let targets = [{ thuocId: null, gioUong: null }];
    if (thuocIds.length) {
      const placeholders = thuocIds.map(() => '?').join(',');
      const [medications] = await pool.execute(
        `SELECT ID, GIOUONG
         FROM DANHSACHTHUOC
         WHERE THONGTIN_ID = ?
           AND HOATDONG = TRUE
           AND ID IN (${placeholders})`,
        [thongTinId, ...thuocIds]
      );

      if (
        medications.length !== thuocIds.length ||
        medications.some((medication) =>
          layBuoiTheoGio(medication.GIOUONG) !== buoi
        )
      ) {
        return res.status(400).json({
          success: false,
          message: 'Thuốc được chọn không thuộc hồ sơ hoặc không cùng buổi.',
        });
      }

      targets = medications.map((medication) => ({
        thuocId: Number(medication.ID),
        gioUong: String(medication.GIOUONG).slice(0, 8),
      }));
    }

    const connection = await pool.getConnection();
    const insertedIds = [];
    try {
      await connection.beginTransaction();

      if (!thuocIds.length && buoi !== 'CHUNG') {
        await connection.execute(
          `UPDATE LOI_NHAC_GIONG_NOI
           SET HOAT_DONG = FALSE
           WHERE THONGTIN_ID = ?
             AND BUOI = ?
             AND THUOC_ID IS NOT NULL
             AND HOAT_DONG = TRUE`,
          [thongTinId, buoi]
        );
      }

      for (const target of targets) {
        await connection.execute(
          `UPDATE LOI_NHAC_GIONG_NOI
           SET HOAT_DONG = FALSE
           WHERE THONGTIN_ID = ?
             AND THUOC_ID <=> ?
             AND BUOI = ?
             AND GIOUONG <=> ?
             AND HOAT_DONG = TRUE`,
          [thongTinId, target.thuocId, buoi, target.gioUong]
        );

        const [insertRes] = await connection.execute(
          `INSERT INTO LOI_NHAC_GIONG_NOI
           (THONGTIN_ID, THUOC_ID, GIOUONG, BUOI, NGUOI_TAO_ID, TIEU_DE,
            NOI_DUNG_TEXT, AUDIO_URL, THOI_LUONG_GIAY, LOAI_GIONG)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            thongTinId,
            target.thuocId,
            target.gioUong,
            buoi,
            accountId,
            tieuDe,
            noiDungText,
            audioUrl,
            thoiLuongGiay,
            loaiGiong,
          ]
        );
        insertedIds.push(insertRes.insertId);
      }

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    const placeholders = insertedIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT ln.*, dt.TENTHUOC, tk.HOTEN AS TEN_NGUOI_TAO
       FROM LOI_NHAC_GIONG_NOI ln
       LEFT JOIN DANHSACHTHUOC dt ON dt.ID = ln.THUOC_ID
       LEFT JOIN TAIKHOAN tk ON tk.ID = ln.NGUOI_TAO_ID
       WHERE ln.ID IN (${placeholders})
       ORDER BY ln.ID DESC`,
      insertedIds
    );

    return res.status(201).json({
      success: true,
      message: thuocIds.length
        ? targets.length > 1
          ? `Đã lưu lời nhắc cho ${targets.length} thuốc trong ca.`
          : 'Đã lưu lời nhắc cá nhân hóa thành công.'
        : buoi === 'CHUNG'
          ? 'Đã lưu lời nhắc dự phòng cho mọi buổi.'
          : `Đã lưu lời nhắc áp dụng cho tất cả thuốc buổi ${buoi}.`,
      data: rows.length === 1 ? rows[0] : rows,
    });
  })
);

// =====================================================
// 5. DELETE /api/loi-nhac/:id
// =====================================================
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const accountId = layTaiKhoanId(req);
    const id = idHopLe(req.params.id);

    if (!laNguoiThan(req) || !id) {
      return res.status(403).json({
        success: false,
        message: 'Không có quyền xóa lời nhắc này.',
      });
    }

    const [rows] = await pool.execute(
      `SELECT * FROM LOI_NHAC_GIONG_NOI WHERE ID = ? LIMIT 1`,
      [id]
    );
    const item = rows[0];
    if (!item || !(await coQuyenTruyCapHoSo(accountId, item.THONGTIN_ID))) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy lời nhắc.',
      });
    }

    await pool.execute(
      `UPDATE LOI_NHAC_GIONG_NOI SET HOAT_DONG = FALSE WHERE ID = ?`,
      [id]
    );

    return res.json({
      success: true,
      message: 'Đã xóa lời nhắc cá nhân hóa.',
    });
  })
);

module.exports = router;
