function getGeminiUrl() {
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

const PROMPT = `
Bạn là hệ thống OCR hỗ trợ đọc đơn thuốc và cung cấp thông tin
tham khảo cơ bản về thuốc.

NHIỆM VỤ:
1. Đọc chính xác thông tin thuốc có trên ảnh đơn thuốc.
2. Trích xuất từng loại thuốc thành JSON.
3. Cung cấp thông tin tham khảo về công dụng, nhóm thuốc,
   tác dụng phụ thường gặp và lưu ý sử dụng dựa trên
   kiến thức dược lý đáng tin cậy.

PHẦN 1: TRÍCH XUẤT THÔNG TIN TỪ ĐƠN THUỐC

Mỗi thuốc cần các trường:

- tenThuoc
- hoatChat
- nongDo
- lieuDung
- tongSoLuong
- donViTong
- lanMoiNgay
- truocSauAn
- ghiChu
- thoiGianUong

QUY TẮC LIỀU DÙNG:

1. lieuDung là LIỀU MỖI LẦN UỐNG.
   Đây là lượng thuốc cần dùng trong một lần uống,
   theo nội dung ghi trên đơn.

2. Ví dụ:
   - "Uống 1 viên/lần" => "1 viên/lần"
   - "2 viên x 2 lần/ngày" => "2 viên/lần"
   - "Uống 1/2 viên" => "1/2 viên/lần"
   - "5ml mỗi lần" => "5 ml/lần"
   - "1 gói/lần" => "1 gói/lần"

3. Không lấy tổng số viên cấp phát làm liều mỗi lần.

4. Nếu đơn chỉ ghi tổng số lượng mà không ghi liều mỗi lần,
   lieuDung phải là null.

5. lanMoiNgay là số lần uống trong một ngày.
   Chỉ trích xuất khi đọc được từ đơn.
   Không suy đoán.

6. thoiGianUong là danh sách thời điểm uống cụ thể
   được ghi trên đơn.
   Ví dụ: ["Sáng", "Tối"].
   Nếu không ghi cụ thể, trả mảng rỗng.

7. Chỉ trích xuất thông tin kê đơn thực sự đọc được từ ảnh.

8. Không tự kê đơn, suy đoán liều hoặc tần suất.

9. Không tự suy đoán giờ uống.

10. Không tự suy đoán trước hay sau ăn.

11. Nếu không đọc được thông tin, trả null.

12. truocSauAn chỉ được TRUOC, SAU hoặc KHONG.
    KHONG sử dụng khi đơn không ghi rõ.

13. tongSoLuong là tổng số lượng cấp phát của thuốc.
     Chỉ trích xuất tổng số lượng nếu đơn ghi rõ số lượng cấp phát.
     Ví dụ:
     - "Số lượng: 30 viên" => tongSoLuong = 30
     - "1 hộp x 10 vỉ x 10 viên" => tongSoLuong = 100
     - "Cấp: 2 gói" => tongSoLuong = 2
     - "Cấp: 1 chai" => tongSoLuong = 1
     - "Cấp: 2 ống" => tongSoLuong = 2
     - "60 ml" => tongSoLuong = 60

14. donViTong ghi đơn vị tương ứng của tongSoLuong:
     Ví dụ "viên", "gói", "chai", "ống", "ml", "lọ", "tuýp", "túi", "vỉ", "hộp".
     Nếu đơn ghi "ống" hoặc "chai", phải trả đúng "ống" hoặc "chai";
     không được đổi sang "viên" nếu đơn không ghi viên.
     Với dạng "hộp x vỉ x viên", donViTong nên trả "viên"
     vì tongSoLuong đã quy đổi sang tổng số viên.
     Nếu không đọc được tổng số lượng, trả cả tongSoLuong và donViTong là null.

15. ghiChu chỉ chứa lời dặn hoặc ghi chú của bác sĩ đối với từng thuốc.
    Chỉ trích xuất nội dung ghi chú thực tế đọc được trên đơn,
    ví dụ "Uống sau ăn", "Tránh rượu bia", "Không nhai viên".

16. ghiChu không được ghép hoạt chất, nồng độ, liều dùng,
    số lần uống, trước/sau ăn, tổng số lượng hoặc thông tin tham khảo.

17. Nếu đơn không có lời dặn hoặc ghi chú riêng cho thuốc, ghiChu = null.

PHẦN 2: THÔNG TIN THAM KHẢO VỀ THUỐC

Các trường:

- congDung
- nhomThuoc
- tacDungPhu
- luuY

QUY TẮC:

18. Dựa vào tên thuốc, hoạt chất và nồng độ/hàm lượng
    đã nhận diện để cung cấp thông tin tham khảo.

19. congDung:
    Mô tả ngắn gọn thuốc thường được sử dụng để làm gì.
    Không khẳng định thuốc có tác dụng điều trị một bệnh
    cụ thể của bệnh nhân nếu chưa có thông tin.

20. nhomThuoc:
    Nêu nhóm dược lý nếu xác định được.

21. tacDungPhu:
    Nêu một số tác dụng phụ thường gặp hoặc tác dụng phụ
    đáng lưu ý nếu xác định được.
    Không tự tạo ra tác dụng phụ.

22. luuY:
    Nêu lưu ý sử dụng cơ bản, thận trọng hoặc cảnh báo
    quan trọng nếu xác định được.
    Không tự đưa ra liều điều trị.
    Không thay thế hướng dẫn của bác sĩ hoặc dược sĩ.

23. Không được nhầm thuốc có tên gần giống nhau.
    Nếu không xác định được chính xác thuốc dựa trên
    tên, hoạt chất và hàm lượng, các trường thông tin
    tham khảo phải trả null.

24. Không bịa thông tin khi không chắc chắn.
    Nếu không xác định được, trả null.

25. Thông tin tham khảo không được thay đổi,
    bổ sung hoặc suy đoán thông tin kê đơn.

26. Nếu ảnh không phải đơn thuốc,
    trả về mảng rỗng.

27. Chỉ trả nội dung JSON.
`;

const responseSchema = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      tenThuoc: {
        type: "STRING",
      },
      hoatChat: {
        type: "STRING",
        nullable: true,
      },
      nongDo: {
        type: "STRING",
        nullable: true,
      },
      lieuDung: {
        type: "STRING",
        nullable: true,
      },
      tongSoLuong: {
        type: "INTEGER",
        nullable: true,
      },
      donViTong: {
        type: "STRING",
        nullable: true,
      },
      lanMoiNgay: {
        type: "INTEGER",
        nullable: true,
      },
      truocSauAn: {
        type: "STRING",
        enum: ["TRUOC", "SAU", "KHONG"],
        nullable: true,
      },
      ghiChu: {
        type: "STRING",
        nullable: true,
      },
      congDung: {
        type: "STRING",
        nullable: true,
      },
      thoiGianUong: {
        type: "ARRAY",
        items: {
          type: "STRING",
        },
      },
      nhomThuoc: {
        type: "STRING",
        nullable: true,
      },
      tacDungPhu: {
        type: "STRING",
        nullable: true,
      },
      luuY: {
        type: "STRING",
        nullable: true,
      },
    },
    required: [
      "tenThuoc",
      "hoatChat",
      "nongDo",
      "lieuDung",
      "tongSoLuong",
      "donViTong",
      "lanMoiNgay",
      "truocSauAn",
      "ghiChu",
      "congDung",
      "thoiGianUong",
      "nhomThuoc",
      "tacDungPhu",
      "luuY",
    ],
  },
};

// Chờ trước khi thử lại
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Gọi Gemini, tự thử lại khi lỗi tạm thời
async function callGeminiWithRetry(
  requestBody,
  maxAttempts = 3
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response;
    let result;

    try {
      const controller = new AbortController();

      const timeout = setTimeout(() => {
        controller.abort();
      }, 25000);

      try {
        response = await fetch(getGeminiUrl(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key":
              process.env.GEMINI_API_KEY,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      result = await response.json();
    } catch (error) {
      const isTimeout =
        error.name === "AbortError";

      const message = isTimeout
        ? "Gemini phản hồi quá thời gian chờ."
        : error.message;

      if (attempt < maxAttempts) {
        console.warn(
          `Gemini lỗi lần ${attempt}/${maxAttempts}: ${message}. Đang thử lại...`
        );

        await sleep(attempt * 2000);
        continue;
      }

      throw new Error(message);
    }

    if (response.ok) {
      return result;
    }

    const errorMessage =
      result?.error?.message ||
      "Gemini không xử lý được ảnh.";

    const retryable =
      response.status === 429 ||
      response.status >= 500 ||
      /high demand|overload|temporarily unavailable/i
        .test(errorMessage);

    if (retryable && attempt < maxAttempts) {
      console.warn(
        `Gemini trả lỗi lần ${attempt}/${maxAttempts}: ${errorMessage}. Đang thử lại...`
      );

      await sleep(attempt * 2000);
      continue;
    }

    console.error("Gemini error:", result);

    throw new Error(errorMessage);
  }

  throw new Error(
    "Gemini không xử lý được ảnh sau nhiều lần thử."
  );
}

async function extractMedicationFromPrescription(
  imageBase64,
  mimeType
) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      "Chưa cấu hình GEMINI_API_KEY trong .env"
    );
  }

  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: PROMPT,
          },
          {
            inline_data: {
              mime_type: mimeType,
              data: imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
      temperature: 0,
    },
  };

  const result = await callGeminiWithRetry(
    requestBody,
    3
  );

  const responseText =
    result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("");

  if (!responseText) {
    throw new Error(
      "Gemini không trả về kết quả."
    );
  }

  let medications;

  try {
    medications = JSON.parse(responseText);
  } catch (error) {
    throw new Error(
      "Dữ liệu Gemini trả về không hợp lệ."
    );
  }

  if (!Array.isArray(medications)) {
    throw new Error(
      "Kết quả OCR không phải danh sách thuốc."
    );
  }

  return medications;
}

module.exports = {
  extractMedicationFromPrescription,
};