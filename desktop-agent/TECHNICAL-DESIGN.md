# Thiết kế kỹ thuật: SmartDesk Remote Agent

**Trạng thái:** Đề xuất trình Leader duyệt  
**Mục tiêu:** Agent chạy trên máy Windows 10/11 của Requester, cho phép chia sẻ màn hình và chỉ điều khiển chuột/bàn phím khi người đang dùng máy tự bật quyền.  
**Nguyên tắc:** Giữ nguyên bảng Prisma hiện tại trong giai đoạn đầu; không xem việc đăng ký thiết bị hoặc chấp thuận phiên là đồng ý điều khiển máy.

Trong tài liệu này, **Requester** là nhân viên gửi yêu cầu hỗ trợ, **Technician** là kỹ thuật viên, **Ticket** là phiếu hỗ trợ, còn **Supervisor/Admin** là người quản lý có quyền xác minh thiết bị.

## 0. Repo hiện có gì?

README ghi rõ nhóm dùng React 19, NestJS 12, Prisma 7, PostgreSQL 17 và Node.js 24. API là các địa chỉ để ứng dụng gửi yêu cầu tới Backend; Frontend gọi chúng dưới đường dẫn `/api/v1`, còn lúc chạy local Vite chuyển tiếp các yêu cầu này tới Backend.

Trong `backend/prisma/schema.prisma`, các model được lưu vào những bảng sau:

- `UserDevice` → `user_devices`, lưu `id`, `ownerId`, `label`, `osName`, `verificationStatus`, `active`. Thiết bị mới mặc định `PENDING`; `VERIFIED` nghĩa là Supervisor/Admin đã đối chiếu trực tiếp, không có nghĩa Agent đã được cài.
- `RemoteSupportSession` → `remote_support_sessions`, nối phiên với `ticketId`, `deviceId`, `requesterId`, `technicianId`, `status` và các mốc thời gian. `status` có các giá trị `REQUESTED`, `APPROVED`, `IN_PROGRESS`, `COMPLETED`, `REJECTED`, `CANCELLED`.
- `Ticket` → `tickets`, có `remoteSupportRequested` và `preferredDeviceId` để lưu yêu cầu hỗ trợ cùng thiết bị Requester chọn.
- `RemoteSupportSettings` → `remote_support_settings`, có `enabled` và `approvalTtlMinutes` (thời hạn Requester chấp thuận phiên).
- `Session` → `sessions`, lưu `userId`, `tokenHash`, `expiresAt`, `revokedAt` của phiên đăng nhập.
- `AuditLog` → `audit_logs`, lưu `actorId`, `action`, `entityType`, `entityId`, `ticketId`, `beforeJson`, `afterJson`, `reason`, `createdAt`. `action` là chuỗi tự do nên có thể ghi thêm loại sự kiện mà không đổi schema.

Repo **chưa có mã Agent**. `GET /api/v1/remote-support/config` hiện trả `screenView: BROWSER`, `osControl: AGENT_REQUIRED`, `agentStatus: NOT_INTEGRATED`. Backend và Frontend hiện hỗ trợ chia sẻ màn hình trên web cùng Laser Pointer; chưa có cầu nối điều khiển Windows.

## 1. Công nghệ chốt

- **Electron + TypeScript:** Electron đóng gói giao diện và chương trình nền thành ứng dụng Windows. TypeScript cùng ngôn ngữ với Frontend/Backend, giúp nhóm chia sẻ kiểu dữ liệu và cách tổ chức mã.
- **Thư viện điều khiển: `@nut-tree-fork/nut-js`, khóa phiên bản `4.2.6` trong lần thử nghiệm đầu.** Thư viện có hàm TypeScript để điều khiển chuột/bàn phím; gói công bố hỗ trợ Windows x64/arm64 (hai loại bộ xử lý phổ biến) và yêu cầu Node từ 16 trở lên, phù hợp để thử với Node.js 24 của nhóm. Phần điều khiển trực tiếp chuột/phím được gọi vào Windows, nên trước khi phát hành vẫn phải đóng gói và thử trên Electron/Windows 10/11 thực tế. Giấy phép của gói là Apache-2.0; cần giữ thông tin giấy phép theo quy trình của nhóm.
- **Vì sao không chọn RobotJS:** Không phải vì kết luận RobotJS không chạy được Node 24; `robotjs@0.9.1` cũng công bố có bản dựng sẵn cho Windows. Nhóm chọn `nut-js` vì bộ hàm TypeScript có sẵn các thao tác ở mức cao và cho phép ứng dụng chờ kết quả mà không phải tự viết lớp bọc quanh từng thao tác. Không cài cả hai thư viện cùng lúc, để chỉ phải đóng gói và kiểm thử một bộ điều khiển.
- **Cách ly quyền:** Mã điều khiển chuột/phím đặt trong tiến trình chính của Electron (phần quản lý cửa sổ và thiết bị); giao diện chỉ gửi lệnh đã định nghĩa qua `preload` (cầu nối giới hạn giữa giao diện và tiến trình chính). Tắt `nodeIntegration` (không cho giao diện gọi thẳng mã hệ thống), bật `contextIsolation` (tách mã giao diện khỏi mã hệ thống), không để trang web gọi trực tiếp thư viện điều khiển.

> Node 24 trong README là phiên bản Node nhóm chạy dự án. Electron đi kèm môi trường Node riêng, vì vậy số phiên bản Node của máy không đủ để kết luận thư viện điều khiển Windows chạy được trong Electron; cần có bước thử đóng gói thật.

## 2. Sơ đồ và luồng từ máy B lên máy A

```text
Máy B: Requester + SmartDesk Remote Agent
        | 1. đăng nhập, nhận phiên chờ, hiện yêu cầu cho người dùng
        | 2. người dùng chấp thuận và bấm Chia sẻ màn hình
        | 3. gửi bản mô tả kết nối và thông tin đường mạng
        v
Backend NestJS (kiểm tra tài khoản, Ticket, thiết bị, trạng thái phiên)
        ^ 4. Technician gửi yêu cầu, bắt đầu phiên, nhận trả lời kết nối
        |
Máy A: Frontend React + Remote Console của Technician
        |
        +==== 5. Hình ảnh đi qua WebRTC trực tiếp giữa B và A ====>
        |
        +<--- 6. Lệnh chuột/phím qua API Backend, chỉ khi được cấp quyền
```

WebRTC là cách trình duyệt/Electron truyền hình ảnh trực tiếp giữa hai máy. Backend không chuyển tiếp từng khung hình; Backend xác nhận ai được vào phiên và chuyển thông tin để hai đầu thiết lập kết nối. STUN giúp hai máy tìm đường kết nối trực tiếp; nếu mạng công ty chặn đường đó, cần bổ sung TURN, tức máy chủ chuyển tiếp hình ảnh. `WebLiveRemoteConsole.tsx` hiện chỉ khai báo STUN, chưa cấu hình TURN.

### Các bước cụ thể

1. **Requester mở Agent trên máy B và đăng nhập.** Agent dùng API đăng nhập có sẵn như mô tả ở mục 3, rồi lấy danh sách máy của tài khoản.
2. **Technician mở Ticket trên máy A.** `TicketRemoteSupportPanel.tsx` tải dữ liệu phiên bằng `GET /api/v1/remote-support/tickets/:ticketId/sessions`. Technician chọn thiết bị đủ điều kiện và gọi:
   - `POST /api/v1/remote-support/tickets/:ticketId/sessions`
   - Nội dung gửi: `{ "deviceId": "<UserDevice.id>" }`
   - Backend kiểm tra Technician đang được giao Ticket, trạng thái Ticket phù hợp, thiết bị thuộc Requester và đang `active`/`VERIFIED`; trả `{ "session": ... }` có `status: "REQUESTED"`.
3. **Agent tìm yêu cầu đúng máy.** Agent gọi `GET /api/v1/remote-support/sessions?status=REQUESTED`; danh sách trả về chỉ thuộc Requester đang đăng nhập. Agent chỉ hiện yêu cầu có `session.deviceId` bằng `UserDevice.id` đã chọn. Người dùng nhìn thấy tên Technician, Ticket, tên máy rồi tự quyết định.
4. **Requester chấp thuận phiên trong Agent.** Khi người dùng bấm Chấp thuận, Agent gọi `POST /api/v1/remote-support/sessions/:id/approve`. Backend chỉ cho Requester sở hữu phiên chấp thuận và thiết bị vẫn phải hoạt động/đã xác minh; phiên chuyển thành `APPROVED` và có `approvalExpiresAt` theo `approvalTtlMinutes` trong `remote_support_settings` (mặc định 15 phút). Chấp thuận này chưa bật chia sẻ màn hình hoặc điều khiển chuột/phím.
5. **Technician bấm Bắt đầu trên web.** Frontend gọi `POST /api/v1/remote-support/sessions/:id/start`; phiên chuyển `IN_PROGRESS`. Các thao tác yêu cầu/bắt đầu/chấp thuận hiện đã được ghi vào `AuditLog`.
6. **Requester bấm Chia sẻ màn hình trên Agent.** Agent xin người dùng chọn màn hình, tạo kết nối WebRTC, rồi gọi `PATCH /api/v1/remote-support/sessions/:id/live-settings` với `{ "streaming": true }`. Sau đó Agent gửi bản mô tả kết nối và thông tin đường mạng bằng `POST /api/v1/remote-support/sessions/:id/webrtc-signal`.
7. **Remote Console nhận hình ảnh.** `WebLiveRemoteConsole.tsx` gọi lặp `GET /api/v1/remote-support/sessions/:id/live` khoảng mỗi 450 ms để hỏi Backend trạng thái và tín hiệu mới. Technician tạo câu trả lời kết nối và gửi lại qua `POST /api/v1/remote-support/sessions/:id/webrtc-signal`; Agent cũng gọi API live để nhận câu trả lời và thông tin đường mạng của Technician. Khi kết nối sẵn sàng, hình ảnh truyền trực tiếp từ máy B sang máy A.

Trong code hiện tại, Requester trên web tự tạo Offer (bản mô tả thông số kết nối); Technician tạo Answer (bản trả lời thông số kết nối). ICE candidate là các đường mạng hai máy lần lượt thử để kết nối. Agent thay phần chia sẻ màn hình phía Requester, nhưng dùng lại các API trao đổi tín hiệu và đọc trạng thái phiên đang kết nối đó. Tín hiệu hiện nằm trong `Map` (bảng dữ liệu tạm trong bộ nhớ) của `RemoteSupportService`, không nằm trong PostgreSQL; bản đầu nên chạy một tiến trình Backend. Nếu chạy nhiều tiến trình, cần một nơi dùng chung để trao đổi tín hiệu và lệnh.

## 3. Đăng nhập và nhận diện đúng máy

### Đăng nhập

1. Người dùng nhập tài khoản SmartDesk trên Agent. Agent gọi `POST /api/v1/auth/login` với email/mật khẩu.
2. `AuthService.login()` kiểm tra tài khoản và tạo dòng trong bảng `Session`; API trả thông tin User và đặt Cookie tên `it_helpdesk_session`. Cookie là vé đăng nhập trình duyệt; `httpOnly` có nghĩa mã giao diện không được đọc vé này. Electron giữ Cookie trong phiên mạng riêng của Agent, rồi gửi kèm các API tiếp theo. Đây là cách cần dùng vì `AuthGuard` hiện chỉ đọc Cookie, không đọc mã Bearer trong `Authorization`.
3. Frontend hiện gọi API bằng `credentials: 'include'` trong `frontend/src/shared/api/client.ts`; Agent cần giữ đúng cách gửi Cookie qua phiên mạng Electron và kiểm tra lại với địa chỉ Backend/HTTPS dùng khi phát hành. Không ghi mật khẩu hay Cookie vào log/tệp cấu hình. Khi đăng xuất, gọi `POST /api/v1/auth/logout`; Backend thu hồi phiên đăng nhập. Nếu Cookie hết hạn/bị thu hồi, Agent phải yêu cầu đăng nhập lại.

### Ghép tài khoản với `UserDevice.id`

1. Agent gọi `GET /api/v1/remote-support/devices/my`; Backend dùng `user.id` lấy các dòng trong `user_devices` có `owner_id` trùng tài khoản. API trả `{ "devices": [...] }`.
2. Agent chỉ cho chọn thiết bị thỏa cả ba điều kiện: `id` đúng UUID của thiết bị, `active === true`, `verificationStatus === "VERIFIED"`. Nếu không có thiết bị phù hợp, dừng và hướng dẫn Requester nhờ Supervisor/Admin xác minh trực tiếp.
3. Nếu chưa có dòng thiết bị, Requester đăng ký bằng API hiện tại `POST /api/v1/remote-support/devices/my` với `{ "label": "...", "osName": "Windows 11" }`. Backend tự gán `ownerId` từ tài khoản đăng nhập, tạo `active: true`, `verificationStatus: "PENDING"` và ghi `DEVICE_REGISTERED`. Agent không tự đổi trạng thái sang `VERIFIED`.
4. Supervisor/Admin đối chiếu trực tiếp người và máy, rồi gọi `PATCH /api/v1/remote-support/devices/:id/verify` với `{ "verificationStatus": "VERIFIED", "verificationMethod": "IN_PERSON", "reason": "..." }`; lý do phải mô tả bằng chứng và có ít nhất 20 ký tự. Backend ghi `DEVICE_VERIFICATION_UPDATED`. Nếu thiết bị chuyển khỏi `VERIFIED`, phiên đang hoạt động trên máy đó bị hủy.
5. Technician gửi `deviceId` trong yêu cầu phiên. Backend chỉ nhận yêu cầu khi Technician đang được giao Ticket, Ticket ở `ASSIGNED` hoặc `IN_PROGRESS`, và `deviceId` thuộc Requester của Ticket, đang `active`/`VERIFIED`. Agent tiếp tục so `session.deviceId` với `UserDevice.id` đã chọn trước khi hiện yêu cầu hoặc chia sẻ màn hình.

Không tin `ownerId` do Agent gửi lên; Backend luôn lấy chủ thiết bị từ Cookie đăng nhập. Không dùng trường `rustdesk_id` cũ. Thiết kế này **không cần sửa bảng Prisma**: `UserDevice.id`, `ownerId`, `active`, `verificationStatus` và `RemoteSupportSession.deviceId` đã đủ để liên kết tài khoản, thiết bị đã được duyệt và phiên đang chạy. Liên kết này xác nhận tài khoản sở hữu dòng thiết bị trong SmartDesk; nó không chứng minh bằng phần cứng rằng một bản Agent cụ thể đang chạy trên máy đó.

## 4. Quay và gửi màn hình máy B

1. Agent hiển thị tên màn hình sẽ chia sẻ và nút **Chia sẻ màn hình**. Không bật quay màn hình ngay khi mở ứng dụng hoặc chỉ vì phiên được chấp thuận.
2. Khi người dùng tự bấm nút, Electron dùng `desktopCapturer.getSources({ types: ['screen'] })` để lấy danh sách màn hình. `desktopCapturer` là API Electron liệt kê màn hình/cửa sổ có thể quay.
3. Electron dùng `session.setDisplayMediaRequestHandler(...)` để chỉ trả về màn hình người dùng đã chọn. Phần giao diện gọi `navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })` để nhận luồng hình ảnh. Đây là API lấy hình ảnh màn hình; người dùng luôn phải thao tác trong Agent để bắt đầu.
4. Agent gắn luồng hình ảnh vào `RTCPeerConnection` bằng `addTrack()`. `RTCPeerConnection` là đối tượng tạo kết nối WebRTC giữa Agent và Remote Console. SDP Offer/Answer là hai bản mô tả thông số kết nối; ICE candidate là các đường mạng mà mỗi phía có thể thử. Chúng được trao đổi qua `POST /api/v1/remote-support/sessions/:id/webrtc-signal`; trạng thái lấy qua `GET /api/v1/remote-support/sessions/:id/live`.
5. Trong lúc chia sẻ, Agent luôn hiện chữ **Đang chia sẻ màn hình** cùng nút **Dừng chia sẻ**. Khi dừng, Agent dừng các video track tại chỗ, đóng kết nối WebRTC, rồi gọi `PATCH /api/v1/remote-support/sessions/:id/live-settings` với `{ "streaming": false }`. Backend hiện đã xóa ảnh dự phòng và tín hiệu WebRTC khi `streaming` chuyển false.

Không dùng `POST /live-frame` để gửi video liên tục. API này nhận ảnh base64 tối đa 1,8 MB mỗi lần và hiện chỉ là ảnh dự phòng khi WebRTC chưa kết nối; WebRTC mới là đường truyền hình ảnh chính.

## 5. Tách quyền Xem/Điều khiển, ngắt khẩn cấp và Audit Log

### Hai nút riêng trên Agent

- **Chia sẻ màn hình — Xem:** mặc định tắt. Requester bấm Chia sẻ màn hình để cấp hình ảnh cho Technician. Đây là quyền `streaming` hiện có.
- **Cho phép điều khiển chuột/bàn phím:** mặc định tắt và bị khóa cho tới khi phiên đã được chấp thuận, đang hoạt động và màn hình đang chia sẻ. Chỉ Requester đang ngồi máy B được tự tay bật/tắt nút này trên Agent. Technician không có nút tự cấp quyền.
- Tắt quyền điều khiển không cần dừng hình ảnh. Dừng chia sẻ màn hình thì Agent đồng thời phải tắt quyền điều khiển.

### Backend cần mở rộng những gì?

**`PATCH /api/v1/remote-support/sessions/:id/live-settings`**

- Controller hiện giới hạn endpoint cho `REQUESTER`. DTO `UpdateLiveControlSettingsDto` chỉ nhận `streaming`; nếu gửi `remoteControlEnabled` hoặc `executeOnHostOs` thì hiện chủ động trả lỗi.
- Mở rộng DTO để nhận `remoteControlEnabled: boolean`, kiểm tra đúng kiểu dữ liệu; Backend chỉ cho Requester sở hữu phiên đổi quyền. Thêm trường `remoteControlEnabled` vào `LiveSessionStateSnapshot` trong bộ nhớ của `RemoteSupportService`, giá trị ban đầu luôn `false`.
- Khi nhận `remoteControlEnabled: true`, Backend chỉ bật khi phiên ở `IN_PROGRESS`, đúng thiết bị đang `active` và `VERIFIED`, đúng Requester và Technician của phiên.
- Khi quyền về false, Backend xóa các lệnh đang chờ trước khi trả lời. Khi `streaming` về false, Backend cũng phải tắt quyền điều khiển và xóa hàng đợi.

**`POST /api/v1/remote-support/sessions/:id/live-input`** và **`GET /api/v1/remote-support/sessions/:id/live?consumeInputs=true`**

- Hiện `SendRemoteInputDto` chỉ chấp nhận `kind: "LASER"`; các trường `key`/`text` bị từ chối. `sendRemoteInput()` chỉ cập nhật vị trí laser và trả `executedOnOs: false`; chưa gửi lệnh nào xuống Windows.
- Mở rộng danh sách lệnh có giới hạn: `MOVE` (di chuyển, cần `xRatio`/`yRatio` từ 0 đến 1), `CLICK` (cần vị trí và nút `LEFT`/`RIGHT`/`MIDDLE`), `SCROLL` (cần lượng cuộn ngang/dọc), `KEY_DOWN`/`KEY_UP` (cần tên phím trong danh sách cho phép) và `TYPE_TEXT` (cần trường `text`, tối đa 256 ký tự); giữ `LASER` cho chấm chỉ dẫn trên ảnh. Agent đổi tỷ lệ tọa độ thành vị trí trên màn hình đã chọn. Giới hạn số lệnh mỗi giây. Không nhận lệnh chạy chương trình hoặc lệnh hệ điều hành. Không ghi nội dung `TYPE_TEXT` vào lịch sử.
- `POST /api/v1/remote-support/sessions/:id/live-input` tiếp tục chỉ dành cho Technician; trong service phải xác nhận đây là Technician được giao Ticket, phiên còn `IN_PROGRESS`, đúng `deviceId`, `streaming === true` và `remoteControlEnabled === true`. Nếu thiếu bất kỳ điều kiện nào, trả lỗi và không xếp lệnh.
- Sau khi hợp lệ, Backend thêm lệnh vào `pendingInputs` của trạng thái phiên đang kết nối. Trường `pendingInputs` và cơ chế Requester lấy/xóa hàng đợi qua `GET /api/v1/remote-support/sessions/:id/live?consumeInputs=true` đã có sẵn trong service; hiện chưa có đoạn nào thêm lệnh điều khiển vào hàng đợi. Agent đăng nhập với Requester lấy lệnh, kiểm tra trạng thái quyền lần nữa rồi mới gọi `nut-js`.
- Dùng hàng đợi trong bộ nhớ phù hợp giai đoạn thử nghiệm ít phiên; đặt giới hạn số lệnh và xóa hàng đợi khi thu hồi quyền, dừng chia sẻ hoặc kết thúc phiên. Hàng đợi này mất khi Backend khởi động lại; sau khởi động, quyền phải trở về tắt.

### Ngắt ngay khi người dùng yêu cầu

1. Khi Requester gạt tắt điều khiển, Agent **khóa bộ nhận lệnh ngay tại máy trước**, hủy lệnh chưa chạy và nhả các phím đang bị giữ. Việc khóa tại máy không chờ Backend trả lời.
2. Agent gọi `PATCH /api/v1/remote-support/sessions/:id/live-settings` với `{ "remoteControlEnabled": false }`. Backend xóa hàng đợi và ghi Audit Log. Nếu API lỗi, Agent vẫn giữ trạng thái khóa, hiện thông báo lỗi và không tự bật lại.
3. Khi Requester bấm Dừng chia sẻ, Agent cũng dừng track hình ảnh, đóng kết nối WebRTC và gọi cùng API với `{ "streaming": false }`. Backend đặt cả quyền xem và điều khiển về tắt, xóa tín hiệu/lệnh đang chờ.
4. Khi Technician hủy/kết thúc phiên, API hiện có là `POST /api/v1/remote-support/sessions/:id/cancel` hoặc `POST /api/v1/remote-support/sessions/:id/complete` (khi hoàn tất, gửi `{ "resultSummary": "..." }`). Backend chuyển trạng thái phiên, ghi Audit Log và xóa trạng thái đang kết nối. Agent tiếp tục gọi `GET /api/v1/remote-support/sessions/:id/live`; nếu Backend báo phiên không còn hợp lệ (403/404/409) hoặc mất liên lạc quá thời hạn chờ, Agent tự khóa điều khiển, dừng chia sẻ và đóng WebRTC.
5. Khi Supervisor/Admin đổi thiết bị khỏi `VERIFIED`, `PATCH /api/v1/remote-support/devices/:id/verify` hiện đã hủy các phiên đang hoạt động và ghi Audit Log `DEVICE_VERIFICATION_UPDATED`. Agent sẽ thấy phiên không còn hợp lệ ở lần kiểm tra tiếp theo và phải ngắt như trên.

### Ghi Audit Log ở đâu?

Controller remote-support chưa có API riêng để Frontend/Agent tự ghi Audit Log. Agent gọi các API remote-support như trên; `RemoteSupportService` xác thực yêu cầu rồi ghi vào bảng `audit_logs` bằng Prisma. Code hiện đã ghi `REMOTE_SESSION_REQUESTED`, `REMOTE_SESSION_APPROVED`, `REMOTE_SESSION_STARTED`, `REMOTE_SESSION_COMPLETED`, `REMOTE_SESSION_CANCELLED`, cùng `DEVICE_REGISTERED` và `DEVICE_VERIFICATION_UPDATED`.

Khi mở rộng `live-settings`, thêm sự kiện:

- `REMOTE_SCREEN_SHARING_STARTED` / `REMOTE_SCREEN_SHARING_STOPPED`
- `REMOTE_CONTROL_GRANTED` / `REMOTE_CONTROL_REVOKED`

Mỗi dòng ghi `actorId`, `ticketId`, `entityType: "REMOTE_SUPPORT_SESSION"`, `entityId` là session id; `beforeJson`/`afterJson` ghi trạng thái trước/sau và `reason` ghi lý do nếu có. Ghi thay đổi quyền vào database trước khi xác nhận bật quyền; nếu không ghi được Audit Log thì không cấp quyền. Khi thu hồi, khóa Agent và xóa hàng đợi trước, sau đó lưu Audit Log; nếu lưu lỗi, báo rõ cho người dùng và vẫn giữ máy ở trạng thái đã khóa.

Không ghi nội dung người dùng gõ vào Audit Log vì có thể chứa mật khẩu hoặc thông tin riêng tư. Lịch sử nên ghi ai cấp/thu hồi quyền, trên phiên/Ticket/thiết bị nào, thời điểm nào và kết quả; nếu cần thống kê thao tác, chỉ lưu loại thao tác và số lượng, không lưu nội dung phím.

## Kết luận xin duyệt

Đề nghị Leader duyệt Electron + TypeScript, thử `@nut-tree-fork/nut-js@4.2.6` trên Node.js 24/Electron đóng gói cho Windows 10/11, dùng `UserDevice.id` và phiên đăng nhập hiện có, **không sửa schema Prisma**. Phần cần làm thêm là giao diện Agent, lưu quyền điều khiển trong trạng thái phiên ở bộ nhớ Backend, kiểm tra/xếp hàng lệnh qua hai API live hiện có, và ghi sự kiện quyền vào `AuditLog`.

## File căn cứ trong repo

- `README.md`: phiên bản công nghệ, hướng dẫn chạy và giới hạn Web Remote Support hiện tại.
- `backend/prisma/schema.prisma`: `Session`, `UserDevice`, `RemoteSupportSession`, `AuditLog`.
- `backend/src/auth/auth.controller.ts`, `auth.guard.ts`, `auth.service.ts`, `session.service.ts`: đăng nhập, Cookie và kiểm tra phiên.
- `backend/src/remote-support/remote-support.controller.ts`, `remote-support.service.ts`, `dto/remote-support.dto.ts`: API, kiểm tra vai trò, trạng thái phiên và giới hạn lệnh hiện tại.
- `frontend/src/features/remote-support/TicketRemoteSupportPanel.tsx`, `WebLiveRemoteConsole.tsx`, `frontend/src/shared/api/remoteSupport.ts`, `types.ts`: luồng giao diện, trao đổi tín hiệu kết nối, gọi API định kỳ và kiểu dữ liệu.
- Tài liệu Electron: [desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer), [session display capture handler](https://www.electronjs.org/docs/latest/api/session#sesetdisplaymediarequesthandlerhandler).
- Gói đề xuất: [@nut-tree-fork/nut-js](https://www.npmjs.com/package/@nut-tree-fork/nut-js), [RobotJS 0.9.1](https://www.npmjs.com/package/robotjs/v/0.9.1).
