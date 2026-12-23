
const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const authRoutes = require('./routes/auth.routes');
const profileRoutes = require('./routes/profile.routes');
const accountRoutes = require('./routes/account.routes');
const medicationRoutes = require('./routes/medication.routes');
const reportRoutes = require('./routes/report.routes');
const donThuocRoutes = require('./routes/donthuoc.routes');
const familyRoutes = require('./routes/family.routes');
const alertRoutes = require('./routes/alert.routes');
const contextRoutes = require('./routes/context.routes');
const voiceReminderRoutes = require('./routes/voiceReminder.routes');
const gameRoutes = require('./routes/game.routes');
const logRoutes = require('./routes/log.routes');

const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Middleware
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: true }));
app.use(express.json({ limit: '20mb' }));
app.use(morgan('dev'));
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

// Kiểm tra API
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'Medication API đang hoạt động.',
  });
});

// Các API
app.use('/api/auth', authRoutes);
app.use('/api/thong-tin', profileRoutes);
app.use('/api/tai-khoan', accountRoutes);
app.use('/api/thuoc', medicationRoutes);
app.use('/api/bao-cao', reportRoutes);
app.use('/api/don-thuoc', donThuocRoutes);
app.use('/api/nguoi-than', familyRoutes);
app.use('/api/canh-bao', alertRoutes);
app.use('/api/boi-canh', contextRoutes);
app.use('/api/loi-nhac', voiceReminderRoutes);
app.use('/api/tro-choi', gameRoutes);
app.use('/api/logs', logRoutes);

// Xử lý lỗi
app.use(notFound);
app.use(errorHandler);

module.exports = app;
