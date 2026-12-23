require('dotenv').config();
const pool = require('../src/config/db');

async function apply() {
  const [columns] = await pool.execute(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'DSBAOCAO'
       AND COLUMN_NAME = 'DA_NHAC_BENHNHAN'`
  );

  if (!columns.length) {
    await pool.execute(
      `ALTER TABLE DSBAOCAO
       ADD COLUMN DA_NHAC_BENHNHAN BOOLEAN NOT NULL DEFAULT FALSE
       AFTER DA_BAO_NGUOITHAN`
    );
    console.log('Added DSBAOCAO.DA_NHAC_BENHNHAN');
  } else {
    console.log('DSBAOCAO.DA_NHAC_BENHNHAN already exists');
  }

  await pool.end();
}

apply().catch(async (error) => {
  console.error('Patient reminder migration failed:', error);
  await pool.end();
  process.exitCode = 1;
});
