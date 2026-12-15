# Medication App Backend

Backend Node.js + Express + MySQL cho ứng dụng React Native Expo nhắc uống thuốc.

## 1. Chuẩn bị

- Node.js 20 trở lên
- MySQL 8.0.16 trở lên
- Postman

## 2. Tạo database

Mở MySQL Workbench hoặc terminal MySQL, chạy toàn bộ file:

```text
sql/schema.sql
```

Database được tạo tên `medication_app` với 3 bảng:

- `THONGTIN`: hồ sơ người dùng
- `DANHSACHTHUOC`: danh sách thuốc hiện tại
- `DSBAOCAO`: bản ghi lịch sử theo ngày và trạng thái

`DSBAOCAO` lưu bản chụp tên/số lượng/màu/giờ uống. Vì vậy báo cáo cũ vẫn giữ đúng nội dung ngay cả khi thuốc bị sửa hoặc xóa.

Nếu đang nâng cấp database đã tồn tại, chạy một lần:

```text
sql/migrations/2026_12_happycare_medication_upgrade.sql
```

Nếu API xác nhận ca thuốc báo thiếu cột `CAUTRALOI`, chạy migration bổ sung:

```text
sql/migrations/2026_12_dsbaocao_cautraloi.sql
```

## 3. Cài và chạy backend

```bash
npm install
cp .env.example .env
```

Sửa mật khẩu MySQL trong `.env`, sau đó:

```bash
npm run dev
```

Kiểm tra:

```text
GET http://localhost:3000/api/health
```

## 4. API

### Thông tin cá nhân

**POST `/api/thong-tin`**

```json
{
  "hoTen": "Anh Thư",
  "email": "example@gmail.com",
  "soDienThoai": "0123456789",
  "anhDaiDienUrl": "https://example.com/avatar.jpg"
}
```

**GET `/api/thong-tin/1`**

**PUT `/api/thong-tin/1`** dùng body giống POST.

### Danh sách thuốc

**POST `/api/thuoc`**

```json
{
  "thongTinId": 1,
  "tenThuoc": "Aspirin",
  "soLuong": 1,
  "tongSoVien": 30,
  "mauThuoc": "Trắng",
  "gioUong": "08:00",
  "ngayBatDau": "2026-12-13",
  "thuTrongTuan": [1, 2, 3, 4, 5, 6, 0],
  "truocSauAn": "SAU",
  "ghiChu": "Uống với nhiều nước"
}
```

`soLuong` là số viên mỗi lần uống; `tongSoVien` là tồn kho hiện tại. Ngày trong tuần dùng quy ước JavaScript: Chủ nhật `0`, thứ Hai `1`, ..., thứ Bảy `6`. `truocSauAn` nhận `TRUOC`, `SAU` hoặc `KHONG`.

**GET `/api/thuoc?thongTinId=1`**

**GET `/api/thuoc/1`**

**PUT `/api/thuoc/1`** dùng body giống POST.

**DELETE `/api/thuoc/1`**

### Báo cáo

Tạo một dòng báo cáo cho một thuốc:

**POST `/api/bao-cao`**

```json
{
  "thongTinId": 1,
  "thuocId": 1,
  "ngayUong": "2026-08-04"
}
```

Tạo báo cáo của toàn bộ thuốc đang hoạt động trong một ngày:

**POST `/api/bao-cao/tao-theo-ngay`**

```json
{
  "thongTinId": 1,
  "ngayUong": "2026-08-04"
}
```

Lấy báo cáo:

```text
GET /api/bao-cao?thongTinId=1
GET /api/bao-cao?thongTinId=1&tuNgay=2026-08-01&denNgay=2026-08-31
```

Cập nhật trạng thái:

**PATCH `/api/bao-cao/1/trang-thai`**

```json
{
  "trangThai": "DA_UONG"
}
```

Giá trị hợp lệ:

- `CHUA_UONG`
- `DA_UONG`
- `UONG_TRE`

Đối chiếu một ảnh cho toàn bộ ca. Gửi multipart form gồm `anhHienTai` và `thuocIds` (mảng ID JSON):

**POST `/api/thuoc/ca/doi-chieu-anh`**

Ảnh mẫu từng thuốc là tùy chọn; khi thiếu ảnh mẫu, AI chỉ hỗ trợ đếm và mô tả ảnh hiện tại.

Xác nhận đồng thời toàn bộ lịch uống của một ca (ảnh đã tải lên và câu trả lời trắc nghiệm):

**POST `/api/bao-cao/ca/xac-nhan`**

```json
{
  "thongTinId": 1,
  "baoCaoIds": [10, 11],
  "traLoi": "Đã uống đúng",
  "anhXacNhanUrl": "https://example.com/confirmation.jpg"
}
```

Chỉ câu trả lời `Đã uống đúng` mới cập nhật báo cáo và trừ tồn kho; hai lựa chọn còn lại chỉ được lưu câu trả lời. Xác nhận theo ca được thực hiện trong một transaction.

Nếu không thể chụp ảnh, bệnh nhân có thể gọi **POST `/api/bao-cao/ca/nho-nguoi-than`** với `thongTinId` và `baoCaoIds`. Người thân liên kết duyệt qua **POST `/api/bao-cao/ca/nguoi-than-duyet`**.

### Ghi log lỗi

`POST /api/logs/client` nhận log frontend và lưu tại `logs/error.log`. Log xoay vòng khi vượt 5MB và lưu bản cũ tối đa 7 ngày. API giới hạn 60 yêu cầu/15 phút cho mỗi IP.

## 5. Kết nối từ Expo

Không dùng `localhost` trên điện thoại thật. Dùng IP LAN của máy chạy backend, ví dụ:

```ts
const API_BASE_URL = 'http://192.168.1.10:3000/api';
```

Android Emulator thường dùng:

```ts
const API_BASE_URL = 'http://10.0.2.2:3000/api';
```

Ví dụ thêm thuốc:

```ts
await fetch(`${API_BASE_URL}/thuoc`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    thongTinId: 1,
    tenThuoc,
    soLuong: Number(soLuong),
    mauThuoc: mauSac,
    gioUong: gioUong.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  }),
});
```

## 6. Lưu ý kỹ thuật

- Số điện thoại dùng `VARCHAR(10)`, không dùng kiểu số, để không mất số `0` đầu.
- Giờ uống dùng `TIME`, không lưu chuỗi tùy ý.
- URL ảnh chỉ là đường dẫn. Upload file ảnh cần một dịch vụ lưu file riêng.
- Backend hiện chưa có đăng nhập/JWT. Chỉ nên dùng cho prototype hoặc mạng nội bộ trước khi bổ sung xác thực.
