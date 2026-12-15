USE medication_app;

SET @cautraloi_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'DSBAOCAO'
    AND COLUMN_NAME = 'CAUTRALOI'
);

SET @cautraloi_migration = IF(
  @cautraloi_exists = 0,
  'ALTER TABLE DSBAOCAO ADD COLUMN CAUTRALOI JSON NULL AFTER TRANGTHAI',
  'SELECT ''DSBAOCAO.CAUTRALOI already exists'' AS message'
);

PREPARE cautraloi_statement FROM @cautraloi_migration;
EXECUTE cautraloi_statement;
DEALLOCATE PREPARE cautraloi_statement;
