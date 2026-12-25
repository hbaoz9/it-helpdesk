# SmartDesk Remote Agent

## Quick demo packaging

Run `npm run package:unpacked` for a Windows unpacked build without deleting
existing release artifacts. Launch `release/win-unpacked/SmartDesk Remote Agent.exe`
and keep the entire folder together. Packaging does not start services; live
use still requires an authorized backend and verified device. Session, screen
and control consent remain separate. Packaging is not a remote-session smoke test.

Tài liệu này hướng dẫn cài đặt và dùng SmartDesk Remote Agent (ứng dụng chạy trên máy tính của nhân viên cần hỗ trợ). Ứng dụng này đăng nhập bằng tài khoản SmartDesk của Requester (nhân viên gửi phiếu hỗ trợ), nhận yêu cầu hỗ trợ cho đúng máy đã xác minh, chia sẻ màn hình khi người dùng chủ động bấm nút, và chỉ bật chuột/bàn phím từ xa khi người dùng tự cấp quyền.

## Yêu cầu

- Máy chạy Windows 10 hoặc Windows 11.
- Tài khoản SmartDesk có vai trò `REQUESTER` (người gửi yêu cầu).
- Máy chủ Backend (dịch vụ xử lý dữ liệu SmartDesk) và cơ sở dữ liệu PostgreSQL đang chạy.
- Máy của Requester phải có UserDevice (thiết bị đã đăng ký trong SmartDesk) ở trạng thái `VERIFIED` (đã được người có quyền kiểm tra trực tiếp) và đang hoạt động.

## Địa chỉ máy chủ

Ở màn hình đăng nhập, nhập địa chỉ máy chủ, email và mật khẩu. Chỉ nhập địa chỉ gốc; ứng dụng tự thêm `/api/v1` (đường dẫn API phiên bản 1) nếu địa chỉ chưa có phần này.

- Chạy tất cả trên cùng một máy: `http://localhost:3000` (`localhost` là chính máy đang chạy Agent). Không cần bật cờ HTTP thử nghiệm.
- Thử trên hai máy trong cùng mạng nội bộ: nhập `http://<IP-máy-A>:3000`, thay phần `<IP-máy-A>` bằng địa chỉ IPv4 riêng của máy A đang chạy Backend (dịch vụ xử lý dữ liệu). Ví dụ: `http://192.168.1.25:3000`.

Vì HTTP (cách gửi dữ liệu không mã hóa) có thể để lộ mật khẩu, Cookie (vé đăng nhập) và lệnh điều khiển, địa chỉ HTTP dạng IP chỉ được chấp nhận khi bật cờ thử nghiệm `SMARTDESK_ALLOW_INSECURE_LAN=true`. Chỉ bật cờ này trong mạng nội bộ riêng mà bạn tin cậy, chỉ trong lúc thử nghiệm; đừng dùng trên Wi-Fi công cộng hoặc khi phát hành thật. Khi không bật cờ, Agent vẫn chỉ chấp nhận HTTPS (cách gửi dữ liệu đã mã hóa) cho máy chủ bên ngoài và HTTP cho `localhost`.

## Chạy chế độ phát triển

Mở PowerShell (cửa sổ nhập lệnh của Windows) tại thư mục `desktop-agent/`, rồi chạy:

```powershell
npm ci
npm run dev
```

`npm ci` cài đúng các gói đã khóa trong tệp cấu hình; `npm run dev` biên dịch và mở ứng dụng thử nghiệm. Nếu cần kết nối máy A bằng địa chỉ HTTP mạng nội bộ, bật cờ trước khi chạy:

```powershell
$env:SMARTDESK_ALLOW_INSECURE_LAN = 'true'
npm run dev
```

Để chạy trên cùng một máy với máy chủ, không cần đặt cờ trên.

## Tạo bộ cài Windows

Trong PowerShell (cửa sổ nhập lệnh của Windows), tại `desktop-agent/`, chạy:

```powershell
npm ci
npm run package:win
```

Sau khi chạy xong, bộ cài nằm ở:

```text
desktop-agent/release/SmartDesk-Agent-<version>-x64.exe
```

Chép bộ cài này sang máy Requester, mở tệp và làm theo hướng dẫn cài đặt. Nếu muốn dùng thư mục `release/win-unpacked/` thay cho bộ cài, phải chép **toàn bộ thư mục** sang máy kia; không chép riêng `SmartDesk Remote Agent.exe` vì tệp chạy cần các tệp đi kèm trong thư mục đó.

Khi dùng bộ chạy đã đóng gói với địa chỉ HTTP của máy A, mở PowerShell tại thư mục đã cài ứng dụng, bật cờ rồi mở Agent:

```powershell
$env:SMARTDESK_ALLOW_INSECURE_LAN = 'true'
& '.\SmartDesk Remote Agent.exe'
```

Không cần bật cờ nếu Agent và Backend cùng chạy trên một máy hoặc nếu máy chủ dùng HTTPS.

## Cách dùng cơ bản cho Requester

1. Mở Agent và nhập địa chỉ máy chủ, email cùng mật khẩu SmartDesk.
2. Chọn máy tính của bạn trong danh sách. Chỉ máy đang hoạt động và có trạng thái `VERIFIED` (đã được xác minh) mới được nhận yêu cầu. Nếu chưa thấy máy, đăng ký máy trong SmartDesk rồi nhờ Supervisor/Admin (người quản lý có quyền) xác minh trực tiếp.
3. Khi có phiếu hỗ trợ mới, đọc mã phiếu, tên kỹ thuật viên và tên máy. Bấm **Chấp thuận** nếu đồng ý, hoặc **Từ chối** nếu không đồng ý.
4. Chấp thuận phiên không tự chia sẻ màn hình. Chỉ sau khi kỹ thuật viên bấm **Bắt đầu phiên**, hãy chọn **Chọn màn hình**, chọn màn hình muốn chia sẻ rồi bấm **Bắt đầu chia sẻ màn hình**.
5. Quyền điều khiển chuột/bàn phím ban đầu luôn tắt. Chỉ bấm nút quyền điều khiển khi bạn hiểu và đồng ý cho kỹ thuật viên thao tác trên máy. Bạn có thể bấm nút đó lần nữa để thu hồi quyền ngay.
6. Bấm **Dừng chia sẻ** để ngắt hình ảnh và đồng thời khóa quyền điều khiển. Bấm **Kết thúc phiên** nếu bạn muốn hủy phiên từ phía mình; kỹ thuật viên cũng có thể hoàn tất phiên và ghi tóm tắt kết quả.
7. Bấm **Đăng xuất** khi dùng xong. Mật khẩu không được lưu; vé đăng nhập được giữ riêng trong ứng dụng và bị xóa khi đăng xuất.

## Giới hạn cần biết

- Agent chỉ cho tài khoản `REQUESTER` (người gửi yêu cầu) đăng nhập và chỉ dùng máy `UserDevice` (thiết bị đã đăng ký) thuộc tài khoản đó, đang hoạt động và đã xác minh.
- Chia sẻ màn hình, quyền điều khiển và chấp thuận phiên là ba lựa chọn riêng. Tắt quyền hoặc dừng chia sẻ sẽ khóa lệnh điều khiển tại máy trước khi chờ máy chủ phản hồi.
- WebRTC (cách truyền hình ảnh trực tiếp giữa hai máy) hiện dùng STUN (dịch vụ giúp hai máy tìm đường kết nối) nhưng chưa cấu hình TURN (máy chủ chuyển tiếp hình ảnh). Một số mạng công ty có thể chặn đường truyền trực tiếp; khi đó ảnh dự phòng có thể chậm hoặc không đủ mượt.
- Màn hình bảo vệ của Windows như UAC (màn hình hỏi quyền quản trị) không được bảo đảm sẽ chia sẻ. Không dùng Agent để thao tác với mật khẩu, dữ liệu nhạy cảm hoặc cửa sổ quản trị.
- Kiểm tra tự động không thay thế việc thử chia sẻ màn hình và điều khiển chuột/bàn phím thật trên Windows.

## Kiểm tra lại trên hai máy Windows

1. Cài Agent mới trên máy Requester và dùng frontend/backend cùng bản sửa trên máy kỹ thuật viên. Với dữ liệu QA, bấm **Đọc cấu hình**: HTTP LAN chỉ xem cục bộ, không có nút gửi. Với HTTPS tin cậy và thiết bị đã liên kết tài sản, thử xem rồi đồng bộ bằng thao tác đồng ý riêng. Kiểm tra tên máy mặc định không được đọc và trường thiếu hiển thị là không có dữ liệu.
2. Hủy hoặc hoàn tất phiên lúc đang chọn màn hình, đang kết nối WebRTC, và đang điều khiển. Kiểm tra hình dừng, chuột/bàn phím bị khóa, không còn phím bị giữ và Agent nhận được yêu cầu mới mà không cần khởi động lại. Kiểm tra nhật ký phiên/cấp-thu hồi quyền.
3. Dùng nội dung thử có chuyển động, mở **Chẩn đoán kết nối** ở màn hình kỹ thuật viên. Ghi kênh hình (WebRTC hoặc ảnh dự phòng), độ phân giải, FPS, bitrate, mất gói, RTT, thời gian giải mã và bộ đệm. Quay cả hai màn hình cùng lúc để đo độ trễ hình thực; RTT không phải độ trễ hình. Mục tiêu khoảng 720p, 20–30 FPS và dưới 300 ms trên đường LAN trực tiếp nếu thiết bị/mạng đáp ứng.
4. Thử di chuột nhanh, bấm, cuộn và nhấn/nhả phím trên nội dung QA. Thu hồi quyền trong lúc thao tác, xác nhận lệnh dừng ngay trên máy Requester; cấp lại quyền và thử tiếp. Thử cả màn hình phụ hoặc DPI khác nếu dùng khi bảo vệ.
