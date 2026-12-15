const { logError } = require('../services/errorLogger');

module.exports = function errorHandler(err, req, res, next) {
  console.error(err);
  logError(err, req);

  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: 'Email hoặc số điện thoại đã tồn tại.',
    });
  }

  if (err.code === 'ER_NO_REFERENCED_ROW_2') {
    return res.status(400).json({
      success: false,
      message: 'Dữ liệu tham chiếu không tồn tại.',
    });
  }

  return res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Lỗi máy chủ.',
  });
};
