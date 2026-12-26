# TEC · Trợ lý giọng nói cá nhân cho Windows và Android

> **Một TEC, một trí nhớ, nhiều thiết bị.**

TEC giúp người dùng nói tiếng Việt để mở ứng dụng, nhập văn bản, tìm thông tin và thực hiện công việc trên thiết bị đã chọn. Mỗi thiết bị tự xử lý các lệnh cơ bản. Khi được ghép nối, các thiết bị có thể chia sẻ dữ liệu và chuyển yêu cầu cho nhau.

**Trạng thái dự án** · Đã thống nhất định hướng, chưa triển khai. Các chức năng và sơ đồ dưới đây mô tả thiết kế mục tiêu. Các ô kiểm dùng để nghiệm thu khi có bản chạy thực tế.

**Bản đầu tiên** · TEC 0.1 trên Windows. Không yêu cầu tài khoản, máy chủ bên ngoài hay API key. Android bắt đầu từ 0.2.

[Trải nghiệm](#experience) · [Kiến trúc](#architecture) · [Công nghệ](#stack) · [Mã nguồn](#source) · [Ghép nối](#pairing) · [Dữ liệu](#sync) · [Bảo mật](#security) · [Chi phí](#cost) · [Phát hành](#release) · [Lộ trình](#roadmap) · [Bắt đầu](#start)

<a id="experience"></a>
## 1. Trải nghiệm và phạm vi chức năng

### Một ngày với TEC

| Tình huống | Người dùng nói | Kết quả mong đợi |
|---|---|---|
| Sáng ở bàn làm việc | “Hey TEC, bắt đầu làm việc thôi.” | PC chạy quy trình đã lưu, mở đúng dự án, kiểm tra từng dịch vụ và báo bước nào gặp lỗi. |
| Đang soạn tài liệu | “TEC, ghi lại đoạn sau…” | TEC chuyển lời nói thành văn bản, cho xem lại rồi nhập vào đúng ô đang chọn. |
| Xem tin | “Hôm nay Newsday có tin gì mới?” | TEC đọc tiêu đề, nguồn và giờ đăng từ nguồn khả dụng. Nếu chỉ có tiêu đề, TEC nói rõ giới hạn đó. |
| Ngoài đường, mất kết nối với PC | “Nhớ giúp anh chiều mua ổ SSD.” | Android lưu ngay tại máy và chờ đồng bộ. |
| Trở về nhà | “TEC, đọc lại ghi chú lúc trưa.” | Sau khi hai máy kết nối lại, PC đọc đúng ghi chú từ Android. |
| Liên lạc | “Nhắn mẹ là hôm nay con về trễ 30 phút.” | TEC xác định người nhận, hiển thị bản nháp và chờ xác nhận. Nếu ứng dụng không hỗ trợ gửi, người dùng tự bấm gửi. |

### Danh mục chức năng

| Nhóm | Chức năng dự kiến | Phụ thuộc |
|---|---|---|
| Hội thoại | Nhấn để nói, gọi “Hey TEC”, nhận tiếng Việt xen tên ứng dụng tiếng Anh, đọc phản hồi, ngắt lời, tắt mic | Mic, mô hình nhận giọng nói và giọng đọc cục bộ |
| Thiết bị | Mở ứng dụng, quản lý cửa sổ, điều chỉnh âm lượng, điều khiển media, tìm file, xem tài nguyên | Quyền và khả năng riêng của hệ điều hành |
| Văn bản | Đọc chính tả, ghi chú, nhập vào ô đang chọn, soạn tin nhắn, email và báo cáo | Đọc chính tả chạy tại máy. Viết lại theo ý cần mô hình ngôn ngữ hoặc mẫu có sẵn |
| Internet | Mở Google, YouTube, Maps, website, tra thời tiết, đọc RSS, tổng hợp tin có nguồn | Mạng và nguồn dữ liệu hợp lệ. Mở trang tìm kiếm khác với tự thu thập kết quả |
| Cá nhân | Tên gọi, cách xưng hô, ngôn ngữ, liên hệ được chọn, sở thích, lịch sử, nhắc việc, bản tin sáng | Người dùng có thể xem, sửa, xóa và chọn phạm vi chia sẻ |
| Tự động hóa | Lệnh tùy chỉnh, quy trình nhiều bước, mở môi trường làm việc, kiểm tra kết quả | Chỉ chạy công cụ và tham số được cấp quyền |
| Đa thiết bị | Ghép nối, tiếp tục hội thoại, chuyển lệnh, chia sẻ file được chọn, dùng GPU của PC | Thiết bị đích phải hỗ trợ tác vụ và đang kết nối |

### Giao diện

- **Chế độ thu gọn trên màn hình** dùng biểu tượng chuyển động nhẹ. Mỗi trạng thái có chữ hoặc biểu tượng riêng để người dùng không phải dựa vào màu sắc.
- **Cửa sổ hội thoại** hiển thị lời vừa nhận, thiết bị đích, tiến độ từng bước, nút dừng và nội dung cần xác nhận.
- **Bảng điều khiển** quản lý lịch sử, trí nhớ, lệnh, quy trình, thiết bị, quyền, kết nối AI và ngân sách.
- **Android** ưu tiên nút nhấn để nói và trạng thái kết nối. Chỉ bật nghe nền khi thiết bị, quyền và điều kiện pin cho phép.

```mermaid
stateDiagram-v2
    [*] --> Idle
    state "Sẵn sàng" as Idle
    state "Đang nghe" as Listening
    state "Đang xử lý" as Thinking
    state "Chờ xác nhận" as Confirm
    state "Đang thực hiện" as Running
    state "Đang phản hồi" as Speaking
    state "Cần xử lý lỗi" as Failed
    Idle --> Listening : Nhấn nói hoặc gọi TEC
    Listening --> Thinking : Nói xong
    Thinking --> Confirm : Cần cấp quyền
    Confirm --> Idle : Từ chối hoặc hết hạn
    Confirm --> Running : Đồng ý
    Thinking --> Running : Đã được phép
    Running --> Speaking : Đã kiểm tra kết quả
    Running --> Failed : Không xác minh được
    Failed --> Idle : Báo lỗi và dừng
    Speaking --> Listening : Người dùng ngắt lời
    Speaking --> Idle : Hoàn tất
```

<a id="architecture"></a>
## 2. Kiến trúc xử lý một yêu cầu

```mermaid
flowchart TD
    A["Nút nói hoặc Hey TEC"] --> B["Phát hiện tiếng nói và chuyển thành chữ tại máy"]
    B --> C["TEC Core xác định ý định và thiết bị đích"]
    C --> D{"Có lệnh đã biết?"}
    D -->|Có| E["Bộ lệnh Rust"]
    D -->|Không| F{"Có mô hình cục bộ phù hợp?"}
    F -->|Có| G["AI tại máy hoặc PC đã ghép nối"]
    F -->|Không| H{"Cho phép Cloud AI và còn ngân sách?"}
    H -->|Có| I["Gửi phần ngữ cảnh cần thiết đến OpenAI"]
    H -->|Không| J["Hỏi lại hoặc báo giới hạn"]
    E --> K["Kiểm tra công cụ, quyền, tham số và xác nhận"]
    G --> K
    I --> K
    K -->|Được phép| L["Thực thi tại thiết bị đích"]
    K -->|Từ chối| J
    L --> M["Kiểm tra kết quả thực tế"]
    M --> N["Hiển thị và đọc phản hồi"]
    J --> N
```

**Quy tắc định tuyến**

1. Ưu tiên lệnh Rust cho yêu cầu rõ ràng. Các cách nói “mở Chrome”, “bật Chrome lên” và “mở trình duyệt Chrome giúp anh” cùng ánh xạ tới `open_application`.
2. Khi thiếu đối tượng hoặc có nhiều liên hệ trùng tên, hỏi lại trước khi thao tác. Không tự gửi dữ liệu lên Cloud chỉ vì câu lệnh chưa rõ.
3. Dùng mô hình cục bộ nếu đã cài và đủ tài nguyên. Với yêu cầu phức tạp, chỉ gọi Cloud khi người dùng cho phép và ngân sách còn đủ.
4. Mô hình chỉ đề xuất hành động có cấu trúc. Thiết bị đích kiểm tra quyền và thực thi bằng công cụ đã đăng ký. Không chuyển văn bản do AI sinh trực tiếp cho shell.
5. Ưu tiên API chính thức, Intent, deep link hoặc CLI được cấu hình sẵn. Tiếp theo là giao diện có cấu trúc như Windows UI Automation. Phân tích ảnh màn hình là tùy chọn nâng cao, cần sự đồng ý riêng.

**Ba lớp dễ nhầm lẫn**

| Yêu cầu | Cách TEC thực hiện |
|---|---|
| “Tìm thời tiết Hà Nội trên Google.” | Mã hóa truy vấn rồi mở trình duyệt. Không gọi API AI. |
| “Hà Nội chiều nay có mưa không?” | Tra dịch vụ thời tiết, kiểm tra địa điểm và thời điểm dự báo rồi đọc kết quả. |
| “Xem dự báo và lịch hôm nay để gợi ý giờ đi chạy.” | Kết hợp dữ liệu đã được cấp quyền với quy tắc hoặc mô hình suy luận. |

<a id="stack"></a>
## 3. Công nghệ và ranh giới nền tảng

| Thành phần | Lựa chọn | Ghi chú |
|---|---|---|
| Lõi dùng chung | Rust, Cargo workspace, Tokio | Xử lý lệnh, định tuyến, dữ liệu, đồng bộ và kiểm tra quyền |
| Ứng dụng | Tauri 2, React, TypeScript, Vite, Tailwind CSS | Dùng chung thành phần giao diện phù hợp. WebGL là tùy chọn sau khi đo tải |
| Windows | Windows API, UI Automation, CPAL | Cửa sổ, ứng dụng, âm thanh và nhập liệu |
| Android | Kotlin, Tauri mobile plugin, Intent, Android TTS | Truy cập chức năng native. Cân nhắc IME cho nhập liệu liên ứng dụng |
| Giọng nói | Whisper.cpp đa ngôn ngữ, VAD và TTS cục bộ | Thử Silero VAD, giọng Việt và mô hình đánh thức trước khi chốt |
| Lưu trữ | SQLite riêng trên từng máy | Dữ liệu người dùng, phiên bản schema, nhật ký thay đổi và hàng đợi đồng bộ |
| Mạng nội bộ | Axum, WebSocket qua TLS, mDNS, Android NSD, QR | Ghép nối, tìm lại thiết bị và truyền sự kiện |
| AI cục bộ | Ứng viên llama.cpp hoặc Ollama trên PC | Đánh giá Qwen, Gemma, Llama hoặc Phi theo tiếng Việt, độ trễ, RAM và giấy phép |
| Cloud AI | OpenAI Responses API qua lớp tích hợp riêng | Tùy chọn từ 0.7. Có thể thêm nhà cung cấp khác. Chưa cần hội thoại âm thanh Cloud liên tục |
| Hạ tầng thương mại | Rust, Axum, PostgreSQL | Tài khoản, danh bạ thiết bị, chuyển tiếp lệnh, hạn mức và gói dịch vụ từ 0.9 |

**Giới hạn cần kiểm thử**

- Windows UI Automation phụ thuộc vào thành phần mà mỗi ứng dụng công bố. Nếu không xác định được đúng cửa sổ hoặc ô nhập, TEC giữ bản nháp.
- Android ưu tiên Intent và tích hợp được hỗ trợ. Không thiết kế trợ lý phổ thông dựa trên Accessibility API để tự lập kế hoạch và tùy ý điều khiển ứng dụng khác.
- Không giả định Messenger cho phép gửi từ tài khoản cá nhân qua Messenger Platform. Bản nháp và mở giao diện chia sẻ là phương án dự phòng.
- Cần kiểm tra việc nghe nền, quyền mạng LAN, pin, giọng Việt ngoại tuyến và giấy phép phân phối từng mô hình trên thiết bị thực.

<a id="source"></a>
## 4. Một kho mã nguồn, hai ứng dụng

Thư mục dự án trên máy phát triển là `D:\MyP\TEC`. Cấu trúc dưới đây là đề xuất khi khởi tạo repository. Chỉ tạo module khi có chức năng sử dụng nó.

```text
TEC/
├── TEC.md
├── Cargo.toml
├── package.json
├── apps/
│   ├── desktop/          # Giao diện Windows và src-tauri
│   └── mobile/           # Giao diện Android và src-tauri
├── crates/
│   ├── tec-core/         # Điều phối yêu cầu và trạng thái
│   ├── tec-commands/     # Bộ lệnh và quy tắc nhận dạng
│   ├── tec-voice/        # Thu âm, nhận lời nói, đọc phản hồi
│   ├── tec-ai/           # Định tuyến mô hình và hạn mức
│   ├── tec-memory/       # Ngữ cảnh và trí nhớ
│   ├── tec-database/     # SQLite và nâng cấp schema
│   ├── tec-protocol/     # Hợp đồng dữ liệu, phiên bản, khả năng
│   ├── tec-network/      # Kết nối trực tiếp hoặc qua dịch vụ
│   ├── tec-sync/         # Nhật ký thay đổi và xử lý xung đột
│   └── tec-security/     # Danh tính, quyền và ghép nối
├── platforms/
│   ├── windows/          # Bộ thực thi Windows
│   └── android/          # Plugin Kotlin và bộ thực thi Android
├── packages/
│   ├── shared-ui/
│   ├── shared-types/
│   └── design-system/
└── services/
    └── cloud/            # Chỉ cần ở giai đoạn thương mại
```

```mermaid
flowchart TB
    Repo["Cùng một phiên bản mã nguồn"] --> Core["Rust dùng chung và giao thức TEC"]
    Repo --> UI["Thành phần giao diện dùng chung"]
    Core --> W["Ứng dụng Windows"]
    Core --> A["Ứng dụng Android"]
    UI --> W
    UI --> A
    W --> WA["Windows API và UI Automation"]
    A --> AA["Kotlin và Android Intents"]
    WA --> EXE["Bộ cài Windows"]
    AA --> APK["APK ký phát hành"]
```

**Phân biệt ba luồng** · Git quản lý mã nguồn. Bộ cài cập nhật phần mềm. Giao thức đồng bộ chỉ trao đổi dữ liệu và lệnh có cấu trúc giữa các thiết bị. Thiết bị không gửi mã nguồn hoặc chương trình thực thi cho nhau qua luồng đồng bộ.

<a id="pairing"></a>
## 5. Một TEC trên nhiều thiết bị

**TEC Space** là không gian dữ liệu cá nhân. Mỗi Space có `space_id` riêng. Mỗi bản cài có `device_id` và khóa riêng. Máy Windows đầu tiên có thể tạo Space và đứng ra ghép nối mà chưa cần email hay mật khẩu.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant W as TEC Windows
    participant A as TEC Android
    U->>W: Tạo Space và chọn liên kết thiết bị
    W->>W: Tạo phiên ghép nối ngắn hạn
    W-->>U: Hiện mã QR dùng một lần
    U->>A: Quét QR khi cùng mạng LAN
    A->>W: Kết nối bảo mật và trao đổi danh tính
    W-->>U: Hiện thiết bị và mã đối chiếu
    A-->>U: Hiện cùng mã đối chiếu
    alt Người dùng xác nhận và phiên còn hiệu lực
        U->>W: Duyệt thiết bị và chọn quyền
        W->>A: Cấp tư cách thành viên và phạm vi truy cập
        W->>W: Vô hiệu hóa phiên ghép nối
        A->>W: Trao đổi phiên bản và khả năng
        W-->>A: Đồng bộ dữ liệu được phép
    else Từ chối hoặc hết hạn
        W-->>A: Đóng phiên và không chia sẻ dữ liệu
    end
```

- QR chứa thông tin kết nối, tham chiếu xác thực máy chủ và bí mật **dùng một lần**, đề xuất hết hạn sau 2 phút. Không nhúng khóa riêng lâu dài hoặc API key.
- Dùng thư viện và giao thức bảo mật đã được kiểm chứng. Xác thực danh tính ở cả hai đầu. Địa chỉ IP và tên máy chỉ hỗ trợ tìm kiếm.
- Sau lần đầu, tìm lại thiết bị qua mDNS hoặc Android NSD. Nếu mạng chặn khám phá, cho phép nhập địa chỉ hoặc quét QR kết nối lại và vẫn kiểm tra danh tính.
- Windows chỉ mở dịch vụ cần thiết trong mạng riêng, giới hạn phạm vi tường lửa. Không tự mở cổng router ra Internet.
- Danh sách thiết bị hiển thị trạng thái kết nối, lần đồng bộ cuối, quyền, khả năng AI và nút thu hồi. Thu hồi chặn kết nối tương lai, không bảo đảm xóa được dữ liệu đã nằm trên máy mất kết nối.

### Từ mạng nội bộ đến sản phẩm thương mại

```mermaid
flowchart TB
    W["Windows · Rust Core và SQLite"] <--> L["Cùng LAN · kết nối trực tiếp"]
    A["Android · Rust Core và SQLite"] <--> L
    W <--> V["Khác mạng · VPN riêng khi thử nghiệm"]
    A <--> V
    W <--> C["TEC Cloud · tài khoản và chuyển tiếp"]
    A <--> C
    C <--> P["Laptop đã ghép nối"]
```

| Giai đoạn | Đường kết nối | Khi PC tắt |
|---|---|---|
| LAN từ 0.3 | Android kết nối trực tiếp đến dịch vụ Windows. Không cần thuê máy chủ | Android tiếp tục lưu dữ liệu, dùng chức năng cục bộ và chờ đồng bộ |
| Từ xa ở 0.8 | Thử mạng riêng như Tailscale qua Wi-Fi khác hoặc 4G/5G | Không điều khiển PC hoặc dùng GPU của PC |
| Cloud từ 0.9 | Liên kết Space có sẵn với tài khoản. Ưu tiên LAN, dùng dịch vụ chuyển tiếp khi cần | Dữ liệu đã được cho phép lưu trên Cloud có thể tiếp tục đồng bộ. File chỉ lưu trên PC vẫn không truy cập được |

Giao thức đồng bộ dùng chung cho cả ba đường truyền. Khi chuyển lên Cloud, giữ nguyên định danh Space và dữ liệu hiện có. Sao lưu Cloud và khôi phục khóa là hai tính năng cần thiết kế và kiểm thử riêng trước khi mở cho khách hàng.

<a id="sync"></a>
## 6. Dữ liệu, đồng bộ và xung đột

| Nhóm | Ví dụ | Quy tắc |
|---|---|---|
| Dùng chung theo lựa chọn | Hồ sơ, cách xưng hô, trí nhớ, ghi chú, hội thoại, nhắc việc, nguồn tin, quy trình | Chỉ gửi cho thiết bị có quyền. Liên hệ và hội thoại nhạy cảm cần lựa chọn rõ ràng |
| Riêng từng thiết bị | Đường dẫn, phím tắt, quyền hệ điều hành, mic, loa, mô hình, GPU | Chỉ công bố khả năng cần thiết. Lệnh dùng tên logic và ánh xạ sang ứng dụng tại máy đích |
| Bí mật | Khóa thiết bị, token đăng nhập, API key | Lưu trong kho bảo mật nền tảng, không đưa vào SQLite dùng chung, QR, Git hoặc log |
| Tạm thời | Âm thanh thô, ảnh màn hình, nội dung clipboard | Không lưu hoặc đồng bộ mặc định. Hỏi trước khi gửi ra ngoài thiết bị |

### Đồng bộ khi ngoại tuyến

```mermaid
sequenceDiagram
    participant P as PC
    participant A as Android
    P-->>A: Hai máy cùng có ghi chú A, B, C
    Note over P,A: Mất kết nối
    P->>P: Thêm D và ghi sự kiện vào SQLite
    A->>A: Thêm E và ghi sự kiện vào SQLite
    Note over P,A: Kết nối lại và xác thực
    A->>P: Gửi mốc đã nhận theo từng thiết bị
    P-->>A: Gửi thay đổi D và mốc của PC
    A-->>P: Gửi thay đổi E
    P->>P: Ghi giao dịch và loại sự kiện đã nhận
    A->>A: Ghi giao dịch và loại sự kiện đã nhận
    P-->>A: Xác nhận sau khi lưu
    A-->>P: Xác nhận sau khi lưu
    Note over P,A: Cả hai cùng có A, B, C, D, E
```

**Hợp đồng dữ liệu đề xuất cho 0.1–0.4**

- Bản ghi có ID ổn định, Space, thiết bị tạo và phiên bản. Mỗi thay đổi mang `event_id`, `origin_device_id`, `origin_seq`, `entity_id`, `base_revision`, thao tác và dữ liệu cần thiết.
- Ghi thay đổi và sự kiện chờ gửi trong cùng giao dịch SQLite. Đồng bộ phần thiếu theo mốc liên tục của từng nguồn. Chỉ xác nhận sau khi lưu thành công.
- Nhận lại cùng `event_id` không tạo bản sao. Không dùng đồng hồ của hai máy làm căn cứ duy nhất để phân xử xung đột.
- Gửi sự kiện thay đổi thay vì chép đè file SQLite. Thiết bị mới nhận dữ liệu ban đầu theo quyền rồi tiếp tục từ mốc tương ứng.

| Tình huống | Cách xử lý |
|---|---|
| Hai máy thêm ghi chú hoặc tin nhắn | Hợp nhất theo ID, giữ thứ tự trong từng luồng |
| Cùng sửa một ghi chú từ cùng phiên bản | Bảo toàn hai bản nếu không tự hợp nhất an toàn. Cho người dùng chọn |
| Một máy xóa, máy kia sửa offline | Giữ dấu xóa và bản sửa để xử lý xung đột. Không tự khôi phục mục đã xóa |
| Cập nhật trí nhớ mâu thuẫn | Hỏi người dùng xác nhận thông tin đúng |
| Một lời nhắc có trên nhiều thiết bị | Thiết bị được chỉ định phát thông báo. Kiểm thử tránh thông báo trùng |
| Cả PC và điện thoại cùng nghe “Hey TEC” | Khi có kết nối, ưu tiên máy vừa tương tác hoặc có tiếng nói rõ hơn. Nếu mất liên lạc, không tự thực hiện lệnh từ xa |

<a id="security"></a>
## 7. Lệnh liên thiết bị và an toàn

> “TEC, mở Chrome trên PC.”

```json
{
  "protocol_version": 1,
  "request_id": "req_example_001",
  "space_id": "space_example",
  "source_device_id": "phone_example",
  "target_device_id": "pc_example",
  "action": "open_application",
  "arguments": { "application": "chrome" },
  "issued_at": "2026-12-27T08:00:00+07:00",
  "expires_at": "2026-12-27T08:00:30+07:00"
}
```

Đây là ví dụ về cấu trúc lệnh, không phải bằng chứng xác thực. Máy nhận phải đối chiếu với danh tính của kết nối, tư cách thành viên và quyền hiện hành.

```mermaid
flowchart TD
    A["Android yêu cầu mở Chrome trên PC"] --> B{"Đúng thiết bị, còn kết nối và hỗ trợ lệnh?"}
    B -->|Không| C["Báo giới hạn, không chuyển sang máy khác"]
    B -->|Có| D{"Đúng quyền và còn hạn?"}
    D -->|Không| E["Từ chối và ghi lý do"]
    D -->|Có| F{"Đã xử lý request_id?"}
    F -->|Có| G["Trả trạng thái đã lưu"]
    F -->|Chưa| H["Kiểm tra tham số và xác nhận nếu cần"]
    H -->|Được phép| I["PC thực thi và kiểm tra cửa sổ"]
    H -->|Từ chối| E
    I --> J["Trả kết quả hoặc trạng thái chưa xác minh"]
```

| Mức độ | Quyền mặc định |
|---|---|
| Đọc thời tiết, mở ứng dụng trong danh sách, chỉnh âm lượng | Tự thực hiện trong phạm vi đã cấp |
| Đọc tài liệu, màn hình, danh bạ, thông báo | Xin quyền theo thiết bị và phạm vi. Gửi dữ liệu lên Cloud cần quyền riêng |
| Soạn tin nhắn, email | Tạo bản nháp. Kiểm tra người nhận và nội dung trước khi gửi |
| Gửi tin, chia sẻ file, xóa dữ liệu, cài phần mềm, tắt máy | Xác nhận từng thao tác, hiển thị rõ đích và tác động |
| Truy xuất mật khẩu, thanh toán, chạy lệnh shell tùy ý | Chặn trong phạm vi phiên bản đầu |

**Nguyên tắc vận hành**

- “Hey TEC” chỉ kích hoạt nghe. Giọng nói không thay cho xác thực người dùng với thao tác nhạy cảm.
- Dữ liệu đọc từ trang web, email hoặc tài liệu không tự cấp quyền thực thi. Mỗi bước trong quy trình phải qua cùng bộ kiểm tra.
- Phân biệt hàng đợi đồng bộ dữ liệu với lệnh điều khiển. Không tự phát lại lệnh có tác động sau khi kết nối trở lại. Nếu mất phản hồi sau khi gửi, truy vấn trạng thái trước khi thử lại.
- Cho phép dừng tác vụ, tắt mic và xem nhật ký đã loại bỏ bí mật. Nếu ứng dụng đích chưa xác nhận kết quả, báo “Chưa xác minh được” thay vì báo thành công.

<a id="cost"></a>
## 8. AI và kiểm soát chi phí

| Chế độ | Khi dùng | Dữ liệu rời thiết bị |
|---|---|---|
| Local Only | Mặc định cho AI trong bản đầu | Không gửi nội dung tới AI Cloud. Lệnh tìm web hoặc tra thời tiết vẫn gửi truy vấn cần thiết tới dịch vụ tương ứng |
| Hybrid | Sau khi người dùng bật từ 0.7 | Ưu tiên Rust, mô hình tại máy hoặc PC đã ghép nối. Chỉ gửi ngữ cảnh cần thiết tới AI Cloud khi được phép |
| Cloud Only | Tùy chọn cho yêu cầu dùng mô hình | Dùng nhà cung cấp đã chọn cho suy luận. Mic chờ, kiểm tra quyền và thực thi vẫn ở thiết bị |

**Mục tiêu 0.1** là không phát sinh phí API AI hoặc hosting bắt buộc. Mô hình, thiết bị, điện, Internet, dữ liệu bên thứ ba và chi phí phát hành có thể phát sinh riêng.

- Gói ChatGPT và API có cơ chế tính phí riêng. API key không tự đem lịch sử hoặc trí nhớ ChatGPT vào TEC.
- Cho phép người dùng tự cấu hình khóa riêng (BYOK). Không đóng gói khóa nhà phát triển vào ứng dụng hay sao chép khóa PC sang Android.
- Ngân sách thử nghiệm gợi ý là **5 USD/tháng** khi bật Cloud. Hiển thị số yêu cầu, token vào/ra, lượt dùng công cụ và chi phí ước tính theo từng thiết bị.
- Trước mỗi lần gọi, kiểm tra phần ngân sách còn lại và giới hạn đầu ra. Khi chạm hạn mức, chặn yêu cầu Cloud mới và giữ lệnh Local. Nếu nhiều thiết bị dùng chung ngân sách, cần một nơi duy nhất cấp hạn mức hoặc phân bổ riêng trước khi offline.
- Chi phí ước tính bằng tiền token vào, token ra, công cụ, âm thanh và hình ảnh cộng lại. Đọc đơn giá hiện hành của nhà cung cấp, đối chiếu hóa đơn trước khi chốt giá bán.

**Hướng thương mại cần kiểm chứng** · Bản Local miễn phí, giấy phép cá nhân dùng khóa riêng, gói thuê bao cho đồng bộ từ xa và AI có hạn mức. Chưa chốt giá hoặc cam kết sử dụng không giới hạn.

<a id="release"></a>
## 9. Phiên bản và phát hành

| Phiên bản | Mục đích | Quy tắc |
|---|---|---|
| `app_version` | Phiên bản ứng dụng Windows hoặc Android | Cho phép hai máy cập nhật ở thời điểm khác nhau |
| `protocol_version` | Hợp đồng lệnh và dữ liệu | Khi kết nối, đàm phán phiên bản và danh sách khả năng chung |
| `schema_version` | Cấu trúc SQLite tại máy | Nâng cấp tại từng thiết bị. Sao lưu trước thay đổi có rủi ro và kiểm tra khôi phục |

Ví dụ Windows 0.2.0 và Android 0.1.8 có thể trao đổi phần chức năng chung nếu tương thích giao thức. Nếu không còn phiên bản giao thức chung, dừng đồng bộ, hướng dẫn cập nhật và giữ dữ liệu cục bộ. Đây là ví dụ minh họa cách đánh số.

1. Gắn phiên bản mã nguồn đã kiểm thử. Build riêng bộ cài Windows và APK Android từ mã nguồn tương ứng.
2. Với Android, duy trì `applicationId` ổn định, tăng `versionCode` và ký bằng khóa phát hành tương thích. Giữ bản sao khóa an toàn ngoài Git. Tách bản phát triển khỏi bản phát hành.
3. Giai đoạn cá nhân cài APK trực tiếp và cập nhật tại chỗ. Kiểm tra dữ liệu, quyền và liên kết sau nâng cấp. Khi phân phối rộng, kiểm tra quy định xác minh nhà phát triển Android tại thị trường đích.
4. Khi thương mại hóa, ký gói cập nhật, xác minh nguồn và tính toàn vẹn trước khi cài. Có cách khôi phục nếu nâng cấp lỗi.
5. Không đưa cơ sở dữ liệu cá nhân, bản thu âm, tệp cấu hình bí mật hoặc khóa ký vào repository.

<a id="roadmap"></a>
## 10. Lộ trình phát triển

```mermaid
flowchart TB
    subgraph Local["Chạy độc lập"]
        A["0.1 Windows"] --> B["0.2 Android"]
    end
    subgraph Shared["Dùng chung trong LAN"]
        C["0.3 Ghép nối"] --> D["0.4 Đồng bộ"] --> E["0.5 Chuyển lệnh"]
    end
    subgraph AI["Nâng cấp AI"]
        F["0.6 AI cục bộ"] --> G["0.7 Cloud tùy chọn"]
    end
    subgraph Product["Phân phối"]
        H["0.8 Từ xa"] --> I["0.9 Beta"] --> J["1.0 Phát hành"]
    end
    B --> C
    E --> F
    G --> H
```

Mỗi phiên bản kế thừa chức năng đã nghiệm thu. Chỉ đánh dấu hoàn thành sau khi có kết quả chạy thực tế trên nền tảng đích.

| Bản | Phạm vi triển khai | Điều kiện qua mốc |
|---|---|---|
| **0.1** | Windows, giao diện giọng nói, lệnh Rust, ghi chú, tìm kiếm và thông tin trực tuyến | Chạy được kịch bản ở mục 11 khi không có API key. Mất Internet vẫn dùng được lệnh cục bộ |
| **0.2** | APK Android, dùng chung lõi Rust, nút nói, giọng đọc, Intent, ghi chú và cài đặt | Cài trên điện thoại thật, chạy độc lập khi PC tắt, cập nhật APK giữ được ghi chú. Ghi nhận giới hạn nghe nền |
| **0.3** | Tạo Space, QR, xác nhận hai đầu, tìm máy, quản lý và thu hồi thiết bị | Ghép được PC với Android, tự kết nối lại sau đổi IP. QR đã dùng, QR hết hạn và máy bị thu hồi đều bị từ chối |
| **0.4** | Đồng bộ hồ sơ, trí nhớ, hội thoại, ghi chú, nhắc việc và lệnh tùy chỉnh | Tạo dữ liệu ở cả hai bên khi offline. Kết nối lại không mất hoặc nhân đôi dữ liệu. Thử sửa đồng thời và xóa khi offline |
| **0.5** | Chọn thiết bị đích, chạy quy trình, điều khiển ứng dụng, chia sẻ file được chọn, hỗ trợ bản nháp | Từ điện thoại mở đúng app trên PC. Thử sai quyền, sai máy, lệnh trùng, hết hạn và PC offline. Không tự gửi tin |
| **0.6** | AI cục bộ, phân tích yêu cầu, tóm tắt và soạn thảo. Android dùng mô hình trên PC đã ghép nối | Đo độ trễ, RAM, GPU và chất lượng tiếng Việt. Tắt PC giữa yêu cầu không làm treo Android hoặc tự chuyển Cloud |
| **0.7** | OpenAI tùy chọn, BYOK, Hybrid, giới hạn chi phí và quyền dữ liệu | Thử API key sai, mất mạng, cạn ngân sách. Xác minh Local Only không gọi AI Cloud và log không chứa khóa |
| **0.8** | Điều khiển từ xa qua mạng riêng, xử lý mất kết nối và đổi đường truyền | Thử Android dùng 4G/5G, PC ở nhà. Chuyển Wi-Fi sang mạng di động không lặp thao tác. Thiết bị bị thu hồi không truy cập lại |
| **0.9** | TEC Cloud thử nghiệm, tài khoản, liên kết Space cũ, chuyển tiếp lệnh, cập nhật có chữ ký, đo chi phí, thử gói dịch vụ | Liên kết và khôi phục Space thử nghiệm, cô lập dữ liệu giữa tài khoản, kiểm tra mất thiết bị, nâng cấp và phục hồi |
| **1.0** | Phát hành Windows và Android, onboarding, hỗ trợ, quyền riêng tư, thanh toán cho gói trả phí | Hoàn thành kiểm thử đầu cuối, rà soát bảo mật, giấy phép, quy định phân phối, chi phí thực tế và quy trình hỗ trợ |

<a id="start"></a>
## 11. Bắt đầu triển khai TEC 0.1

**Cột mốc chạy đầu tiên** · Trên Windows, bấm nút nói, đọc “TEC, mở Chrome”, thấy đúng ứng dụng mở và nghe phản hồi đã xác minh. Không cần đợi hoàn thành ghép nối hoặc tích hợp AI Cloud.

### Thứ tự công việc

- [ ] **01 · Khởi tạo** — Tạo Cargo workspace và ứng dụng Windows Tauri 2. Ghi lại phiên bản công cụ, lệnh chạy và lệnh kiểm thử sau khi chạy thành công.
- [ ] **02 · Hợp đồng dữ liệu** — Tạo Space cục bộ, ID thiết bị, SQLite, phiên bản schema, ID sự kiện và cấu trúc yêu cầu. Chưa mở dịch vụ LAN.
- [ ] **03 · Lệnh đầu tiên** — Nhận lệnh văn bản, ánh xạ tên ứng dụng theo danh sách cho phép, mở Chrome và xác minh đúng tiến trình hoặc cửa sổ. Xử lý trường hợp chưa cài.
- [ ] **04 · Giọng nói** — Thu âm khi bấm nút, nhận tiếng Việt bằng Whisper.cpp, hiển thị bản nhận dạng, phát giọng Việt, cho phép ngắt và tắt mic.
- [ ] **05 · Giao diện** — Thêm cửa sổ thu gọn, biểu tượng chuyển động, trạng thái nghe, xử lý, xác nhận, thành công và lỗi. Thử “Hey TEC” sau khi nút nói hoạt động ổn định.
- [ ] **06 · Công cụ offline** — Âm lượng, tìm file trong thư mục được phép, đọc chính tả, lưu và đọc lại ghi chú, hồ sơ cá nhân, bí danh và chuỗi lệnh tùy chỉnh.
- [ ] **07 · Công cụ online** — Mở Google, YouTube và website, kết nối một nguồn thời tiết và một nguồn RSS hợp lệ. Hiển thị nguồn, thời điểm và lỗi khi mất mạng.
- [ ] **08 · Kiểm thử và đóng gói** — Chạy các ca bên dưới trên Windows thật, ghi kết quả và tạo bộ cài thử nghiệm. Kiểm tra lại sau khởi động máy.

### Kịch bản nghiệm thu 0.1

| Điều kiện | Thao tác | Kết quả cần quan sát |
|---|---|---|
| Đã tải tài nguyên giọng nói, ngắt mạng | “Hey TEC, mở Chrome.” | Chrome mở nếu đã cài. Chỉ báo thành công sau khi xác minh. Nút nhấn nói vẫn dùng được khi tắt đánh thức |
| Mic bị từ chối | Bấm nút nói | Hiển thị cách cấp quyền và cho phép nhập chữ |
| Không có API key | “Chỉnh âm lượng thành 35 phần trăm.” | Đọc lại mức âm lượng thực tế từ Windows |
| Đang nhập văn bản | Đọc một câu tiếng Việt rồi đổi cửa sổ trước khi chèn | Giữ bản nháp, không nhập nhầm cửa sổ |
| Đang offline | Tạo ghi chú, thay đổi cách xưng hô, khởi động lại TEC | Ghi chú và tùy chọn vẫn còn |
| Có Internet | Tìm YouTube, hỏi thời tiết, đọc tin mới | Mở đúng truy vấn. Dữ liệu có nguồn và thời điểm. Không suy đoán nếu nguồn lỗi |
| Mất Internet | Hỏi thời tiết rồi yêu cầu mở ứng dụng | Báo chưa có dữ liệu mới, lệnh mở ứng dụng vẫn hoạt động |
| Lệnh tùy chỉnh nhiều bước | Mở hai ứng dụng, trong đó một ứng dụng chưa cài | Báo kết quả riêng từng bước, cho phép dừng |
| Chế độ Local Only | Kiểm tra kết nối ra ngoài khi chạy nhóm lệnh offline | Không truyền âm thanh, văn bản hoặc ảnh tới dịch vụ AI |

**Các số liệu cần ghi trước khi chọn mô hình** · Thời gian từ lúc nói xong tới phản hồi đầu tiên, tỷ lệ nhận đúng ý định, tỷ lệ kích hoạt nhầm, CPU và RAM khi chờ, pin trên Android và số lần phải sửa bản nhận dạng. Thử riêng tiếng Việt có tên ứng dụng tiếng Anh và môi trường nhiều tiếng ồn. Chốt ngưỡng sau khi có số đo trên thiết bị mục tiêu.

## 12. Tài liệu kỹ thuật tham khảo

- [Tauri 2](https://v2.tauri.app/start/) · [Plugin di động](https://v2.tauri.app/develop/plugins/develop-mobile/) · [Microsoft UI Automation](https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32)
- [Whisper.cpp](https://github.com/ggml-org/whisper.cpp) · [Android SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer) · [Android Intents](https://developer.android.com/guide/components/intents-common)
- [Android NSD](https://developer.android.com/reference/android/net/nsd/NsdManager) · [Windows Firewall](https://learn.microsoft.com/windows/security/operating-system-security/network-security/windows-firewall/configure-with-command-line)
- [Cập nhật ứng dụng Android](https://developer.android.com/google/play/app-updates) · [Xác minh nhà phát triển Android](https://developer.android.com/developer-verification) · [Chính sách Accessibility API](https://support.google.com/googleplay/android-developer/answer/10964491)
- [OpenAI API](https://developers.openai.com/api/docs/quickstart) · [Giá API](https://developers.openai.com/api/docs/pricing) · [An toàn API key](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)
