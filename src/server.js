require("dotenv").config();

const app = require("./app");
const pool = require("./config/db");
const { logError } = require("./services/errorLogger");
const {
  khoiDongCanhBaoThuocTre,
} = require("./services/medicationLateAlert.service");

const port = Number(process.env.PORT || 3000);

async function start() {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();

    app.listen(port, "0.0.0.0", () => {
      console.log(`API đang chạy tại http://0.0.0.0:${port}`);

      // Khởi động bộ kiểm tra thuốc trễ.
      khoiDongCanhBaoThuocTre();
    });
  } catch (error) {
    logError(error, null, { source: "startup" });
    console.error("Không thể kết nối MySQL:", error.message);
    process.exit(1);
  }
}

start();