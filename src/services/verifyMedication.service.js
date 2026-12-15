
function getGeminiUrl() {
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

const PROMPT = `
Bạn là AI hỗ trợ đối chiếu hình ảnh thuốc trong ứng dụng HappyCare.

NHIỆM VỤ:
So sánh 2 ảnh:
- Ảnh 1: ảnh mẫu thuốc do người dùng lưu.
- Ảnh 2: ảnh thuốc hiện tại vừa chụp.

Hãy phân tích hình ảnh một cách thận trọng.

YÊU CẦU:
1. Đánh giá ảnh hiện tại có đủ rõ để phân tích hay không.
2. Ước lượng số viên thuốc nhìn thấy trong ảnh hiện tại.
3. Mô tả hình dạng, màu sắc và đặc điểm nhìn thấy được.
4. Đánh giá sự tương đồng về hình ảnh giữa ảnh mẫu và ảnh hiện tại.
5. Không khẳng định thuốc cùng loại chỉ dựa trên màu sắc hoặc hình dạng.
6. Không xác định chắc chắn thành phần, hoạt chất hay tên thuốc
   nếu ảnh không cung cấp bằng chứng đủ rõ.
7. Không đưa ra hướng dẫn điều trị, liều dùng hoặc khuyên người dùng
   thay đổi liều.
8. Không khẳng định người dùng đã uống thuốc.
9. Nếu ảnh mờ, thiếu sáng, chồng lấn, bị che hoặc không đếm được,
   hãy trả kết quả không chắc chắn.
10. Không được suy đoán số viên bị che khuất.
11. Kết quả chỉ là hỗ trợ quan sát, không phải xác minh y tế.

Chỉ trả về JSON theo schema được cung cấp.
`;

const responseSchema = {
  type: "OBJECT",
  properties: {
    anhDuDieuKien: {
      type: "BOOLEAN",
    },
    soVienQuanSat: {
      type: "INTEGER",
      nullable: true,
    },
    dacDiemQuanSat: {
      type: "STRING",
      nullable: true,
    },
    mucDoTuongDong: {
      type: "STRING",
      enum: [
        "CAO",
        "TRUNG_BINH",
        "THAP",
        "KHONG_XAC_DINH",
      ],
    },
    nhanXet: {
      type: "STRING",
    },
    canhBao: {
      type: "STRING",
      nullable: true,
    },
  },
  required: [
    "anhDuDieuKien",
    "soVienQuanSat",
    "dacDiemQuanSat",
    "mucDoTuongDong",
    "nhanXet",
    "canhBao",
  ],
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// TẢI ẢNH MẪU TỪ CLOUDINARY
async function downloadSampleImage(imageUrl) {
  if (!imageUrl) {
    throw new Error("Không tìm thấy URL ảnh mẫu.");
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(imageUrl);
  } catch {
    throw new Error("URL ảnh mẫu không hợp lệ.");
  }

  // Chỉ chấp nhận HTTPS và URL ảnh Cloudinary
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "res.cloudinary.com"
  ) {
    throw new Error("Ảnh mẫu phải sử dụng URL HTTPS Cloudinary.");
  }

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 15000);

  let response;

  try {
    response = await fetch(parsedUrl.toString(), {
      method: "GET",
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Tải ảnh mẫu quá thời gian chờ.");
    }

    throw new Error("Không thể tải ảnh mẫu từ Cloudinary.");
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error("Không tải được ảnh mẫu từ Cloudinary.");
  }

  const contentType = (
    response.headers.get("content-type") || ""
  )
    .split(";")[0]
    .trim()
    .toLowerCase();

  const allowedMimeTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
  ];

  if (!allowedMimeTypes.includes(contentType)) {
    await response.body?.cancel();

    throw new Error("Ảnh mẫu không đúng định dạng.");
  }

  // Kiểm tra kích thước ảnh nếu server cung cấp Content-Length
  const contentLength = Number(
    response.headers.get("content-length") || 0
  );

  if (contentLength > 5 * 1024 * 1024) {
    await response.body?.cancel();

    throw new Error("Ảnh mẫu vượt quá 5MB.");
  }

  const arrayBuffer = await response.arrayBuffer();

  if (arrayBuffer.byteLength > 5 * 1024 * 1024) {
    throw new Error("Ảnh mẫu vượt quá 5MB.");
  }

  if (arrayBuffer.byteLength === 0) {
    throw new Error("Ảnh mẫu không có dữ liệu.");
  }

  return {
    buffer: Buffer.from(arrayBuffer),
    mimetype: contentType,
  };
}

// GỌI GEMINI VÀ THỬ LẠI KHI LỖI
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
            "x-goog-api-key": process.env.GEMINI_API_KEY,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      result = await response.json();
    } catch (error) {
      const message =
        error.name === "AbortError"
          ? "Gemini phản hồi quá thời gian chờ."
          : error.message;

      if (attempt < maxAttempts) {
        await sleep(attempt * 2000);
        continue;
      }

      throw new Error(message);
    }

    if (response.ok) {
      return result;
    }

    const errorMessage =
      result?.error?.message || "Gemini không xử lý được ảnh.";

    const retryable =
      response.status === 429 ||
      response.status >= 500 ||
      /high demand|overload|temporarily unavailable/i.test(
        errorMessage
      );

    if (retryable && attempt < maxAttempts) {
      await sleep(attempt * 2000);
      continue;
    }

    throw new Error(errorMessage);
  }

  throw new Error("Gemini không xử lý được ảnh.");
}

// ĐỐI CHIẾU ẢNH MẪU VÀ ẢNH HIỆN TẠI
async function verifyMedicationImages(
  sampleImage,
  currentImage
) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY.");
  }

  // Nếu ảnh mẫu là URL, tự tải ảnh về
  if (typeof sampleImage === "string") {
    sampleImage = await downloadSampleImage(sampleImage);
  }

  if (!sampleImage?.buffer || !currentImage?.buffer) {
    throw new Error("Dữ liệu ảnh không hợp lệ.");
  }

  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: PROMPT,
          },
          {
            text: "Ảnh 1 - ảnh mẫu thuốc:",
          },
          {
            inline_data: {
              mime_type: sampleImage.mimetype,
              data: sampleImage.buffer.toString("base64"),
            },
          },
          {
            text: "Ảnh 2 - ảnh thuốc hiện tại:",
          },
          {
            inline_data: {
              mime_type: currentImage.mimetype,
              data: currentImage.buffer.toString("base64"),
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
    throw new Error("Gemini không trả về kết quả.");
  }

  let data;

  try {
    data = JSON.parse(responseText);
  } catch {
    throw new Error("JSON Gemini trả về không hợp lệ.");
  }

  return data;
}

async function verifyMedicationGroup(medications, currentImage) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY.");
  }
  if (!Array.isArray(medications) || !medications.length || !currentImage?.buffer) {
    throw new Error("Dữ liệu ca thuốc không hợp lệ.");
  }

  const parts = [{
    text: `Đối chiếu ảnh duy nhất của một ca thuốc với các ảnh mẫu được cung cấp. Tổng số viên cần chuẩn bị là ${medications.reduce((sum, item) => sum + (Number(item.SOLUONG) || 1), 0)}. Đếm viên nhìn thấy trong ảnh hiện tại, so sánh hình dáng/màu sắc với từng ảnh mẫu nếu có. Một số thuốc có thể không có ảnh mẫu; khi đó chỉ báo cáo số viên và đặc điểm quan sát được. Không kết luận bệnh nhân đã uống thuốc, không xác định thuốc chỉ theo màu/hình và nêu rõ mọi điểm không chắc chắn. Chỉ trả JSON theo schema.` ,
  }];
  let totalSampleBytes = 0;
  for (const medication of medications) {
    parts.push({ text: `Thuốc: ${medication.TENTHUOC}; số viên cần uống: ${Number(medication.SOLUONG) || 1}.` });
    if (medication.ANH_MAU_URL) {
      const sample = await downloadSampleImage(medication.ANH_MAU_URL);
      totalSampleBytes += sample.buffer.byteLength;
      if (totalSampleBytes > 15 * 1024 * 1024) {
        throw new Error("Tổng dung lượng ảnh mẫu của ca vượt quá giới hạn đối chiếu.");
      }
      parts.push({
        text: `Ảnh mẫu cho ${medication.TENTHUOC}:`,
      });
      parts.push({
        inline_data: {
          mime_type: sample.mimetype,
          data: sample.buffer.toString("base64"),
        },
      });
    } else {
      parts.push({ text: `Chưa có ảnh mẫu cho ${medication.TENTHUOC}.` });
    }
  }
  parts.push({ text: "Ảnh hiện tại duy nhất của toàn bộ ca thuốc:" });
  parts.push({
    inline_data: {
      mime_type: currentImage.mimetype,
      data: currentImage.buffer.toString("base64"),
    },
  });

  const result = await callGeminiWithRetry({
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          anhDuDieuKien: { type: "BOOLEAN" },
          soVienQuanSat: { type: "INTEGER", nullable: true },
          soVienDuKien: { type: "INTEGER" },
          mucDoTuongDong: {
            type: "STRING",
            enum: ["CAO", "TRUNG_BINH", "THAP", "KHONG_XAC_DINH"],
          },
          nhanXet: { type: "STRING" },
          canhBao: { type: "STRING", nullable: true },
        },
        required: [
          "anhDuDieuKien",
          "soVienQuanSat",
          "soVienDuKien",
          "mucDoTuongDong",
          "nhanXet",
          "canhBao",
        ],
      },
      temperature: 0,
    },
  });
  const responseText = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("");
  if (!responseText) throw new Error("Gemini không trả về kết quả.");
  try {
    return JSON.parse(responseText);
  } catch {
    throw new Error("JSON Gemini trả về không hợp lệ.");
  }
}

module.exports = {
  verifyMedicationImages,
  verifyMedicationGroup,
};
