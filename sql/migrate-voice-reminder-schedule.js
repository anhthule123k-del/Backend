require('dotenv').config();
const pool = require('../src/config/db');

async function migrateVoiceReminderSchedule() {
  const [[databaseRow]] = await pool.query('SELECT DATABASE() AS databaseName');
  if (!databaseRow?.databaseName) {
    throw new Error('Không xác định được database hiện tại. Kiểm tra DB_NAME trong .env.');
  }

  const [tableRows] = await pool.execute(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'LOI_NHAC_GIONG_NOI'`
  );
  if (!tableRows.length) {
    throw new Error(
      `Không tìm thấy bảng LOI_NHAC_GIONG_NOI trong database ${databaseRow.databaseName}. Chạy schema/migration khởi tạo trước.`
    );
  }

  const [columnRows] = await pool.execute(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'LOI_NHAC_GIONG_NOI'
       AND COLUMN_NAME = 'GIOUONG'`
  );

  if (!columnRows.length) {
    await pool.execute(
      'ALTER TABLE LOI_NHAC_GIONG_NOI ADD COLUMN GIOUONG TIME NULL AFTER THUOC_ID'
    );
    console.log('Đã thêm cột LOI_NHAC_GIONG_NOI.GIOUONG.');
  } else {
    console.log('Cột LOI_NHAC_GIONG_NOI.GIOUONG đã tồn tại.');
  }

  const [result] = await pool.execute(
    `UPDATE LOI_NHAC_GIONG_NOI ln
     INNER JOIN DANHSACHTHUOC dt ON dt.ID = ln.THUOC_ID
     SET ln.GIOUONG = dt.GIOUONG
     WHERE ln.GIOUONG IS NULL`
  );

  console.log(
    `Migration hoàn tất trên database ${databaseRow.databaseName}; đã gán giờ cho ${result.affectedRows} lời nhắc cũ.`
  );
}

migrateVoiceReminderSchedule()
  .catch((error) => {
    console.error('Không thể cập nhật lịch lời nhắc:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
