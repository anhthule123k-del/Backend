# HappyCare - Ứng dụng nhắc uống thuốc

HappyCare là ứng dụng mobile được xây dựng bằng React Native và Expo để hỗ trợ bệnh nhân, người thân và người chăm sóc trong việc quản lý thuốc, lịch uống thuốc, tồn kho, cảnh báo và xác nhận uống thuốc.

Repository gồm 2 phần:

- `Fonend/Thuu/Thu`: ứng dụng Expo/React Native.
- `Backend/medication-backend-starter`: API Node.js, Express và MySQL.

## 1. Chức năng chính

### Quản lý tài khoản

- Đăng nhập bằng số điện thoại và mã OTP.
- Bệnh nhân có thể đăng nhập nhanh bằng mã 6 số do người thân tạo.
- Hỗ trợ 2 vai trò: bệnh nhân và người thân.
- Chọn hoặc tạo hồ sơ bệnh nhân.
- Lưu phiên đăng nhập trên thiết bị bằng AsyncStorage.

### Quản lý thuốc

- Thêm, xem, sửa và vô hiệu hóa thuốc.
- Nhập tên thuốc, liều dùng, số lượng uống, giờ uống và ngày bắt đầu.
- Chọn các ngày trong tuần cần uống.
- Chọn trước ăn, sau ăn hoặc không liên quan đến bữa ăn.
- Lưu ghi chú của bác sĩ và thông tin tham khảo về thuốc.
- Theo dõi tồn kho theo số lượng hoặc đơn vị thực tế: viên, gói, chai, ống, ml, lọ, tuýp, túi, vỉ hoặc hộp.

### Quét đơn thuốc bằng AI

- Chụp đơn thuốc bằng camera hoặc chọn ảnh từ thư viện.
- Gửi ảnh đến API backend để OCR bằng Gemini.
- Tự nhận diện:
  - Tên thuốc.
  - Hoạt chất và nồng độ.
  - Liều dùng mỗi lần.
  - Số lần uống trong ngày.
  - Giờ uống được ghi trên đơn.
  - Trước/sau ăn.
  - Tổng số lượng cấp phát.
  - Đơn vị tồn kho.
  - Ghi chú/lời dặn của bác sĩ.
- Người dùng phải kiểm tra lại kết quả OCR trước khi lưu.

### Lịch uống và xác nhận

- Tạo báo cáo uống thuốc theo ngày.
- Hiển thị lịch uống trên màn hình trang chủ.
- Xác nhận đã uống đúng, chưa uống hoặc không chắc.
- Có thể xác nhận theo từng ca hoặc cả ca cùng lúc.
- Trừ tồn kho khi xác nhận đã uống đúng.
- Cảnh báo khi gần hết hoặc đã hết thuốc.

### Đối chiếu ảnh thuốc

- Chụp ảnh thuốc trước khi uống.
- Đối chiếu số lượng với lịch uống.
- Hỗ trợ đính kèm ảnh xác nhận.
- Khi thuốc chưa có ảnh mẫu, ứng dụng vẫn hỗ trợ mô tả và đếm thuốc trong ảnh hiện tại.

### Người thân

- Tạo liên kết và mã cho bệnh nhân.
- Theo dõi danh sách người cần chăm sóc.
- Thêm hoặc cập nhật thuốc cho bệnh nhân.
- Nhận thông báo liên quan đến lịch uống và liên kết hồ sơ.
- Xem và phản hồi các cảnh báo.

### Cảnh báo và thông báo

- Nhắc uống thuốc theo giờ bằng thông báo local hoặc Expo push notification.
- Cảnh báo bệnh nhân uống trễ.
- Cảnh báo gần hết hoặc hết thuốc.
- Gửi SOS và tìm người thân khẩn cấp.
- Có thể đọc hướng dẫn bằng âm thanh nội bộ của ứng dụng.

### Ghi log lỗi

- Ghi log lỗi backend vào file `error.log`.
- Hàng đợi log lỗi frontend được lưu trong AsyncStorage.
- Tự đồng bộ log frontend sang backend khi có kết nối.

## 2. Công nghệ sử dụng

### Frontend

- Expo SDK 58
- React Native 0.88
- React 19
- Expo Router
- TypeScript
- AsyncStorage
- Expo Camera
- Expo Image Picker
- Expo Notifications
- Expo Speech
- Expo FileSystem
- Expo Clipboard
- Expo Vector Icons

### Backend

- Node.js
- Express 5
- MySQL 8
- MySQL2
- JWT
- Multer
- Helmet
- Morgan
- CORS
- Express Rate Limit
- Google Gemini API

## 3. Yêu cầu môi trường

### Máy phát triển

- Windows 10/11 hoặc hệ điều hành tương thích Expo.
- Node.js 20 trở lên.
- npm 10 trở lên.
- Git.
- Android Studio hoặc thiết bị Android thật để test.
- MySQL 8.0.16 trở lên.
- API key Gemini nếu dùng tính năng quét đơn thuốc.

### Thiết bị test

- Máy phát triển và điện thoại phải truy cập được cùng mạng LAN.
- Đối với Android Emulator, backend có thể dùng địa chỉ `10.0.2.2`.
- Đối với điện thoại thật, Expo Go và backend phải dùng IP LAN của máy.
- Expo Notification và một số API native không hoạt động đầy đủ trên web.

## 4. Cấu trúc thư mục

```text
DANCKH/
├── Fonend/Thuu/Thu/
│   ├── app/
│   │   ├── (tabs)/              # Các màn hình chính trong thanh tab
│   │   ├── _layout.tsx          # Root layout và AuthProvider
│   │   ├── index.tsx            # Điểm vào ứng dụng
│   │   ├── login.tsx            # Đăng nhập
│   │   ├── verify-otp.tsx       # Xác thực OTP
│   │   └── chon-benh-nhan.tsx   # Chọn hồ sơ bệnh nhân
│   ├── components/
│   │   ├── ErrorBoundary.tsx
│   │   └── happycare-logo.tsx
│   ├── services/
│   │   ├── api.ts               # Gọi API và đồng bộ log lỗi
│   │   ├── auth.tsx             # Phiên đăng nhập và vai trò
│   │   ├── notifications.ts     # Nhắc thuốc và push nội bộ
│   │   ├── registerPushNotifications.ts
│   │   ├── speech.ts            # Phát âm/đọc hướng dẫn
│   │   └── thoiGianUong.ts      # Giờ uống mặc định
│   ├── assets/
│   └── package.json
│
└── Backend/medication-backend-starter/
    ├── sql/
    │   ├── schema.sql
    │   └── migrations/
    ├── src/
    │   ├── routes/
    │   ├── services/
    │   ├── middleware/
    │   ├── config/
    │   └── server.js
    ├── logs/
    ├── .env
    ├── .env.example
    └── package.json
```

## 5. Cài đặt database

Từ thư mục backend:

```powershell
cd C:\Users\pc\DANCKH-day-du\DANCKH\Backend\medication-backend-starter
```

Tạo database và các bảng mới bằng MySQL Workbench hoặc terminal:

```sql
SOURCE C:/Users/pc/DANCKH-day-du/DANCKH/Backend/medication-backend-starter/sql/schema.sql;
```

Nếu database đã tồn tại nhưng chưa có cột mới, chạy migration:

```sql
SOURCE C:/Users/pc/DANCKH-day-du/DANCKH/Backend/medication-backend-starter/sql/migrations/2026_12_happycare_medication_upgrade.sql;
```

Migration bổ sung các trường cần thiết cho:

- Tồn kho hiện tại.
- Nhóm tồn kho.
- Ngày bắt đầu uống.
- Thứ trong tuần.
- Trước/sau ăn.
- Ghi chú.
- Nhóm thuốc.
- Chống chỉ định.
- Tác dụng phụ.
- Lưu ý.

## 6. Cấu hình backend

Tại thư mục backend:

```powershell
Copy-Item .env.example .env
npm install
```

Ví dụ nội dung `.env`:

```env
PORT=3000

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=mat_khau_mysql
DB_NAME=medication_app

OTP_SECRET=chuoi_bi_mat_rieng_dai_va_ngau_nhien
OTP_TTL_SECONDS=300
OTP_RESEND_SECONDS=60
SMS_PROVIDER=console

JWT_SECRET=chuoi_bi_mat_jwt_rieng
JWT_EXPIRES_IN=7d

GEMINI_API_KEY=api_key_gemini
GEMINI_MODEL=gemini-3.5-flash-lite

ESMS_API_KEY=
ESMS_SECRET_KEY=
ESMS_SMS_TYPE=8
ESMS_BRANDNAME=

TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM=
TWILIO_MESSAGING_SERVICE_SID=
```

Các lưu ý:

- Không commit file `.env` hoặc key Gemini/JWT thật lên Git.
- `SMS_PROVIDER=console` chỉ in mã OTP ra terminal để phát triển.
- `esms` hoặc `twilio` cần cấu hình thông tin nhà cung cấp tương ứng.
- Đổi `JWT_SECRET` và `OTP_SECRET` trước khi triển khai.

Chạy backend:

```powershell
npm run dev
```

Hoặc chạy bằng Node:

```powershell
npm start
```

Kiểm tra API:

```text
http://localhost:3000/api/health
```

Kiểm tra cú pháp backend:

```powershell
npm run check
```

## 7. Cài đặt và chạy frontend

Tại thư mục frontend:

```powershell
cd C:\Users\pc\DANCKH-day-du\DANCKH\Fonend\Thuu\Thu
npm install
```

Chạy Expo:

```powershell
npm start
```

Các tùy chọn chạy:

```text
a  - Android
w  - Web
r  - Reload app
```

Chạy Android bằng script Expo:

```powershell
npx expo start --android
```

Chạy kiểm tra lint:

```powershell
npm run lint
```

## 8. Cấu hình địa chỉ API

Frontend tự tìm địa chỉ API trong `services/api.ts`.

Ưu tiên lấy `EXPO_PUBLIC_API_URL`:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.33:3000/api
```

Ví dụ khi chạy điện thoại thật:

```text
http://192.168.1.33:3000/api
```

Lấy địa chỉ IP LAN trên Windows:

```powershell
ipconfig
```

Dùng dòng IPv4 trong mục adapter Wi-Fi hoặc Ethernet.

Trường hợp Android Emulator:

```text
http://10.0.2.2:3000/api
```

Không dùng `localhost` khi chạy trên điện thoại thật hoặc emulator.

## 9. Luồng sử dụng cơ bản

### Bệnh nhân

1. Mở ứng dụng.
2. Chọn vai trò Bệnh nhân.
3. Đăng nhập bằng mã 6 số hoặc OTP.
4. Chọn hồ sơ bệnh nhân.
5. Xem lịch uống thuốc trên trang chủ.
6. Xác nhận trạng thái uống thuốc.
7. Nhận cảnh báo khi có thuốc trễ hoặc tồn kho thấp.

### Người thân

1. Chọn vai trò Người thân.
2. Đăng nhập bằng số điện thoại và OTP.
3. Tạo hoặc chọn hồ sơ người bệnh.
4. Thêm thuốc thủ công hoặc quét đơn thuốc.
5. Kiểm tra liều dùng, giờ uống, đơn vị và tổng số lượng.
6. Lưu thuốc.
7. Theo dõi lịch uống, báo cáo và cảnh báo.

## 10. Quét đơn thuốc

Khi quét đơn, backend nhận ảnh dưới dạng Base64 và gửi cho Gemini OCR.

API liên quan:

```text
POST /api/don-thuoc/quet
```

Quy tắc xử lý:

- `lieuDung`: liều mỗi lần uống.
- `lanMoiNgay`: số lần uống trong một ngày.
- `tongSoLuong`: tổng số lượng cấp phát.
- `donViTong`: đơn vị của tổng số lượng.
- `ghiChu`: chỉ chứa lời dặn hoặc ghi chú của bác sĩ.
- Không suy đoán liều dùng nếu đơn không ghi rõ.
- Người dùng luôn phải kiểm tra lại kết quả trước khi lưu.

Giới hạn ảnh:

- Định dạng hỗ trợ: JPEG, PNG và WebP.
- Độ dài Base64 tối đa: 8 MB.

## 11. API chính

Một số nhóm API của hệ thống:

| Nhóm | Đường dẫn |
|---|---|
| Đăng nhập/OTP | `/api/auth/*` |
| Hồ sơ | `/api/thong-tin/*` |
| Tài khoản | `/api/tai-khoan/*` |
| Quản lý thuốc | `/api/thuoc/*` |
| Đơn thuốc/OCR | `/api/don-thuoc/*` |
| Báo cáo uống thuốc | `/api/bao-cao/*` |
| Người thân/liên kết | `/api/nguoi-than/*` |
| Cảnh báo | `/api/canh-bao/*` |
| Log lỗi frontend | `/api/logs/client` |
| Kiểm tra server | `/api/health` |

Địa chỉ đầy đủ có dạng:

```text
http://<IP_LAN>:3000/api/<đường-dẫn>
```

## 12. Lưu trữ và log

### Log backend

Log lỗi backend được lưu tại:

```text
Backend/medication-backend-starter/logs/error.log
```

- Tự xoay file khi đạt 5 MB.
- Tự xoay file khi log quá 7 ngày.
- File cũ được đặt tên `error.log.<timestamp>`.

### Log frontend

Frontend lưu hàng đợi lỗi trong AsyncStorage với tối đa 20 bản ghi. Khi backend khởi động lại hoặc thiết bị có mạng, app thử đồng bộ log frontend sang API.

## 13. Xử lý lỗi thường gặp

### Không kết nối được backend

- Kiểm tra backend đã chạy chưa.
- Kiểm tra IP trong `EXPO_PUBLIC_API_URL`.
- Kiểm tra máy và điện thoại cùng mạng LAN.
- Tắt tạm firewall hoặc cho phép cổng `3000`.
- Android Emulator dùng `10.0.2.2`.

### Unknown column trong MySQL

Chạy migration:

```sql
SOURCE C:/Users/pc/DANCKH-day-du/DANCKH/Backend/medication-backend-starter/sql/migrations/2026_12_happycare_medication_upgrade.sql;
```

Sau đó khởi động lại backend.

### Không nhận diện được đơn thuốc

- Kiểm tra `GEMINI_API_KEY`.
- Kiểm tra ảnh rõ nét, không bị mờ hoặc cắt mất nội dung.
- Đảm bảo ảnh là đơn thuốc hỗ trợ JPEG, PNG hoặc WebP.
- Kiểm tra dung lượng ảnh không vượt 8 MB.
- Kiểm tra backend còn kết nối Gemini và tài khoản API còn hạn mức.

### Không gửi được OTP

- Với môi trường phát triển, đặt `SMS_PROVIDER=console`.
- Mở terminal backend để xem mã OTP.
- Kiểm tra `OTP_SECRET`, `OTP_TTL_SECONDS` và `OTP_RESEND_SECONDS`.
- Nếu dùng SMS thật, kiểm tra thông tin eSMS hoặc Twilio.

### Không nhận được thông báo

- Không test push notification hoàn toàn trên web.
- Kiểm tra quyền thông báo của thiết bị.
- Kiểm tra Expo project ID và thông tin đăng ký push.
- Kiểm tra thiết bị đã đăng ký push token trong backend.

### Ứng dụng không mở trên thiết bị

```powershell
npm start -- --clear
```

Nếu lỗi cache hoặc dependency:

```powershell
Remove-Item -Recurse -Force node_modules
Remove-Item package-lock.json
npm install
npm start -- --clear
```

Chỉ chạy lệnh xóa trên thư mục frontend.

## 14. Kiểm tra trước khi bàn giao

- Backend chạy được tại cổng `3000`.
- `/api/health` trả về `success: true`.
- Database đã chạy `schema.sql` hoặc migration mới.
- Frontend có thể gọi API bằng IP LAN.
- Đăng nhập OTP/mã nhanh hoạt động.
- Thêm và sửa thuốc hoạt động.
- Quét đơn thuốc nhận diện đúng tên và liều dùng.
- Tổng số lượng hiển thị cùng đơn vị.
- Ghi chú của bác sĩ chỉ chứa lời dặn/ghi chú thật.
- Lịch uống và báo cáo được tạo đúng ngày.
- Thông báo local hoạt động trên thiết bị thật.
- Tồn kho trừ chính xác khi xác nhận đã uống.
- Không commit secret trong `.env`, log hoặc mã nguồn.

## 15. Bảo mật

HappyCare xử lý dữ liệu sức khỏe và tài khoản cá nhân. Khi triển khai thật cần bổ sung:

- HTTPS cho API.
- JWT hoặc cơ chế xác thực/session bảo mật hơn.
- Khóa và quyền truy cập MySQL hạn chế.
- Bảo mật file `.env` và khóa Gemini.
- Giới hạn upload và thời gian lưu ảnh.
- Xóa dữ liệu cá nhân theo chính sách.
- Kiểm tra quyền truy cập từng hồ sơ bệnh nhân.
- Sao lưu database định kỳ.
- Lưu log mà không ghi mật khẩu hoặc OTP.

## 16. Lệnh hữu ích

### Backend

```powershell
npm install
npm run dev
npm start
npm run check
```

### Frontend

```powershell
npm install
npm start
npm run lint
npx expo start --android
npx expo start --clear
```

