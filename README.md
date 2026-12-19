# SmartDesk (IT Helpdesk Management System)

Dự án Học kỳ Doanh nghiệp — Nhóm 5
Hệ thống quản lý yêu cầu hỗ trợ IT cho doanh nghiệp.

## 1. Công nghệ

| Thành phần | Công nghệ                                  | Cổng local |
| ---------- | ------------------------------------------ | ---------- |
| Frontend   | React 19, TypeScript, Vite 8, Ant Design 6 | 5174       |
| Backend    | NestJS 12, TypeScript, Node.js 24          | 3000       |
| Database   | PostgreSQL 17, Docker Compose              | 5433       |
| ORM        | Prisma 7                                   | —          |

## 2. Yêu cầu môi trường

Trên Windows cần có:

- Node.js 24 LTS và npm.
- Git.
- Docker Desktop đang chạy Linux containers.
- PowerShell hoặc terminal VS Code.

Kiểm tra:

```powershell
node --version
npm --version
docker version
docker compose version
```

## 3. Cấu trúc repository

```text
it-helpdesk/
├── frontend/             # React + Vite
├── backend/              # NestJS + Prisma
│   ├── prisma/
│   │   └── schema.prisma
│   ├── prisma7.config.ts
│   └── src/
├── desktop-agent/        # Electron SmartDesk Remote Agent for Windows
├── compose.yaml
├── .env.example
├── .gitignore
└── README.md
```

Frontend được tổ chức trong `src/app/` (router, providers, workspace menu),
`src/shared/` (AppShell, AuthContext, API client, Ticket UI và types),
`src/features/` (AI, Requester, Technician, Supervisor, Administrator) và
`src/pages/` (Landing Page công khai và Login chung). Xem [Frontend README](frontend/README.md) để biết
route và trạng thái các workspace.

## 4. Cài đặt lần đầu

```powershell
git clone https://github.com/hbaoz9/it-helpdesk.git
cd it-helpdesk
git switch develop
```

### 4.1. Cài dependencies

Frontend:

```powershell
cd frontend
npm ci
cd ..
```

Backend:

```powershell
cd backend
npm ci
cd ..
```

Sử dụng `npm ci` để cài đúng phiên bản từ `package-lock.json`.

### 4.2. Tạo file môi trường local

Chạy đoạn PowerShell dưới đây tại thư mục gốc repository.

**Lưu ý: Chỉ chạy đoạn script này một lần khi setup dự án trên máy mới. Không chỉnh sửa $password hay thay thủ công CHANGE_ME. Script sẽ tự tạo hai file .env với cùng mật khẩu. Nếu đã có .env hoặc database đang sử dụng, không chạy lại; giữ nguyên cấu hình hiện tại.**

```powershell
if ((Test-Path .env) -or (Test-Path backend/.env)) {
    throw "File .env da ton tai. Khong ghi de."
}

$password = [guid]::NewGuid().ToString("N")
$authSecret = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$utf8 = [System.Text.UTF8Encoding]::new($false)

$rootEnv = @"
POSTGRES_DB=it_helpdesk
POSTGRES_USER=helpdesk
POSTGRES_PASSWORD=$password
"@

$backendEnv = @"
DATABASE_URL="postgresql://helpdesk:$($password)@127.0.0.1:5433/it_helpdesk?schema=public"
"@

$backendEnv = $backendEnv + "AUTH_SESSION_SECRET=$authSecret`n"

[System.IO.File]::WriteAllText(
    "$PWD\.env", $rootEnv, $utf8
)

[System.IO.File]::WriteAllText(
    "$PWD\backend\.env", $backendEnv, $utf8
)

Remove-Variable password,authSecret,rootEnv,backendEnv
```

Đoạn lệnh tạo cùng một mật khẩu ngẫu nhiên cho Docker PostgreSQL và kết nối Prisma.

**Không commit hoặc chia sẻ hai file `.env` thật.** Mỗi thành viên sử dụng môi trường local riêng.

### 4.3. Khởi động PostgreSQL

Tại thư mục gốc:

```powershell
docker compose up -d db
docker compose ps
```

Kỳ vọng container PostgreSQL có trạng thái `healthy`.

Database được lưu trong Docker named volume `it-helpdesk_pgdata`.

Không chạy `docker compose down -v` nếu muốn giữ dữ liệu.

### 4.4. Sinh Prisma Client

```powershell
cd backend
npx prisma validate --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
cd ..
```

Prisma Client được sinh từ schema và không commit vào Git.
Migration cũng tạo các role và danh mục mặc định để tạo Ticket.
`AUTH_SESSION_SECRET` được tạo cùng file `backend/.env`; không chia sẻ giá trị này.

Sau lần clone đầu tiên, cũng cần chạy `prisma generate` mỗi khi schema thay đổi.

## 5. Chạy ứng dụng

Mở hai terminal PowerShell, cả hai sử dụng Node 24.

**Terminal Frontend:**

```powershell
cd frontend
npm run dev
```

Truy cập: http://localhost:5174

**Terminal Backend:**

```powershell
cd backend
npm run start:dev
```

Frontend gọi API qua Vite proxy `/api` tới backend tại cổng 3000.
Backend API có prefix `/api/v1` (ví dụ `GET http://localhost:3000/api/v1/health`).

Trang `/` giới thiệu SmartDesk; đăng nhập tại `/login`. Không có đăng ký công khai. Tài khoản và vai trò do nhóm quản trị cấp nội bộ. Để tạo bốn tài khoản thử nghiệm trên database local đã chuẩn bị, chạy `npm run db:seed` trong `backend/` (không chạy trên dữ liệu cần giữ). Các tài khoản seed là `requester@helpdesk.local`, `technician@helpdesk.local`, `supervisor@helpdesk.local`, `admin@helpdesk.local`; mật khẩu mặc định `Helpdesk@LocalTest123` hoặc giá trị `SEED_TEST_PASSWORD` đã cấu hình. Đổi mật khẩu khi dùng ngoài môi trường local.

Nhấn `Ctrl + C` để dừng từng server.

## 6. Kiểm thử

Frontend:

```powershell
cd frontend
npm run lint
npm run build
npm test
```

Backend:

```powershell
cd backend
npm run lint
npm run build
npm run test -- src/remote-support/remote-support.spec.ts src/tickets/tickets.spec.ts
npm run test:e2e -- test/app.e2e-spec.ts
```

Desktop Agent:

```powershell
cd desktop-agent
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run package:win` tạo bộ cài Windows NSIS. Cần chạy thử Agent đã đóng gói trên Windows để xác nhận chia sẻ màn hình và điều khiển chuột/bàn phím native.

Kiểm tra dependencies:

```powershell
npm audit
```

Các lệnh kiểm tra được chạy tại thư mục tương ứng.

### AI Assistant (Requester)

Sau khi chuẩn bị Backend, thêm `GEMINI_API_KEY` vào `backend/.env` theo `backend/.env.example`. `GEMINI_MODEL` không bắt buộc; mặc định là `gemini-3.8-flash`. Tạo key trong Google AI Studio và kiểm tra model được cấp quyền cho project. Giữ API key trên server, không đưa vào biến `VITE_*` hoặc commit Git. Khởi động lại Backend sau khi cấu hình.

Requester đăng nhập và chọn **Hỏi SmartDesk AI** trong workspace, hoặc chọn **Mở trợ lý AI** ngay trên biểu mẫu tạo yêu cầu. Mở hoặc đóng trợ lý không làm mất nội dung đang nhập. AI chỉ hỗ trợ chẩn đoán ban đầu, không thay thế kỹ thuật viên.

Chọn **Tạo yêu cầu từ gợi ý** để mở bản nháp hoặc điền gợi ý vào biểu mẫu đang mở. Nếu gợi ý sẽ thay thế tiêu đề hoặc mô tả đã nhập, người dùng có thể xác nhận hoặc giữ nguyên nội dung hiện tại. AI không tự gửi Ticket: người dùng kiểm tra, chỉnh sửa và bấm **Gửi yêu cầu** khi sẵn sàng.

API `POST /api/v1/ai/assist` nhận `{ "description": "..." }` (20–2000 ký tự), trả `summary`, `quickChecks` (2–4 bước), `suggestedTitle`, `suggestedDescription`, `escalationAdvice`.

Endpoint cần Session và role `REQUESTER`. Giới hạn 10 lượt mỗi người dùng trong một giờ trên mỗi tiến trình Backend; triển khai nhiều instance cần rate limiter dùng chung. Thiếu key, key/model không hợp lệ hoặc Gemini tạm ngừng trả 503; timeout trả 504; lỗi provider khác trả 502; hết quota hoặc vượt giới hạn trả 429. Không có kết quả AI giả khi provider chưa cấu hình. Có thể chạy test không cần key bằng `npm run test -- src/ai/ai.spec.ts` trong `backend/`. Demo live cần key hợp lệ, quota khả dụng và kết nối tới Gemini. Free Tier có giới hạn theo project và model; kiểm tra hạn mức hiện tại trong Google AI Studio.

### SmartDesk QuickReport — tem QR tài sản

- **LAN phát triển:** Chỉ trên mạng đã được phép, cấu hình biến môi trường frontend `VITE_PUBLIC_APP_ORIGIN` bằng origin mà điện thoại truy cập được (ví dụ `http://192.168.1.20:5174`; thay IP ví dụ bằng IP LAN thực tế). Chạy frontend từ thư mục frontend bằng `npm run dev -- --host 192.168.1.20` với cùng IP. Điện thoại cần cùng mạng và truy cập được frontend. Giữ API qua proxy Vite hiện có; không cần công khai Backend hay mở firewall cho tính năng này.
- **Production:** Đặt `VITE_PUBLIC_APP_ORIGIN=https://helpdesk.example.com` (thay bằng HTTPS origin thực tế) trước khi build frontend. Hosting phải hỗ trợ tải trực tiếp route SPA và chuyển `/api` tới Backend cùng origin. Không dùng origin có path, query, thông tin đăng nhập hoặc loopback. Khởi động lại Vite sau khi đổi cấu hình phát triển; build lại khi đổi cấu hình production.
- Admin mở **Kho tài sản → Chi tiết → Tem QR**. Chọn **In / Lưu PDF**, đặt giấy **A4**, tỷ lệ **100%**, tắt header/footer của trình duyệt. Tem **70 × 45 mm** chỉ in nội dung tem; có thể chọn **Lưu dưới dạng PDF** trong hộp thoại.
- Quét bằng camera điện thoại, đăng nhập tài khoản có vai trò Requester và kiểm tra tài sản điền sẵn. Người dùng phải tự xác nhận gửi Ticket. QR không cấp quyền; Backend vẫn kiểm tra tài sản khi điền sẵn và khi gửi.

## 7. Lỗi thường gặp

**Không chạy được Node 24:** Kiểm tra `node --version` và PATH trong terminal. Nếu đang dùng trình quản lý nhiều phiên bản Node, chọn Node 24 cho terminal làm dự án HKDN.

**Port 5174 hoặc 3000 đã được sử dụng:** Kiểm tra tiến trình chiếm cổng, không tự ý đổi cổng hoặc tắt tiến trình của dự án khác.

**PostgreSQL không kết nối được:** Kiểm tra Docker Desktop, `docker compose ps` và hai file `.env`.

**Backend báo thiếu `AUTH_SESSION_SECRET`:** Thêm một giá trị bí mật ngẫu nhiên dài ít nhất 32 byte vào `backend/.env`. Không dùng chung giá trị này giữa môi trường hoặc commit file `.env`.

**Prisma Client chưa tồn tại:** Chạy lại `npx prisma generate --config prisma7.config.ts` trong thư mục Backend.

**Sai mật khẩu PostgreSQL:** Với volume đã có dữ liệu, thay đổi `POSTGRES_PASSWORD` trong `.env` không tự đổi mật khẩu tài khoản hiện tại trong database.

### SmartDesk Web Remote Support

Requester đăng ký thiết bị bằng tên và hệ điều hành; hệ thống cấp UUID nội bộ. Thiết bị tự khai báo có trạng thái `PENDING`, không chứng minh quyền sở hữu hay sự hiện diện của SmartDesk Remote Agent. Supervisor hoặc Administrator chỉ đánh dấu `VERIFIED` sau khi đối chiếu trực tiếp người dùng và thiết bị, ghi lý do ít nhất 20 ký tự. Thao tác được ghi Audit Log. Trường kết nối và cấu hình máy chủ cũ được giữ trong cơ sở dữ liệu để bảo toàn lịch sử nhưng không dùng trong runtime mới.

Quy trình: Technician được phân công gửi yêu cầu trên Ticket → Requester chấp thuận/từ chối trong Agent → Technician bắt đầu → Requester tự chọn và chia sẻ màn hình từ Agent → Technician xem và chỉ dẫn bằng Laser Pointer → Requester tự bật quyền điều khiển nếu cần → Technician hoàn tất với tóm tắt kết quả hoặc hủy. Chấp thuận phiên, chia sẻ màn hình và quyền điều khiển chuột/bàn phím là ba lựa chọn riêng. Requester có thể dừng chia sẻ hoặc thu hồi quyền bất kỳ lúc nào.

### SmartDesk Remote Agent (Windows)

Mã Agent nằm trong `desktop-agent/`, dùng Electron + TypeScript và `@nut-tree-fork/nut-js@4.2.6`. Agent đăng nhập bằng API/Cookie SmartDesk hiện có, chỉ chọn `UserDevice.id` đang `active` và `verificationStatus: VERIFIED`, rồi lấy yêu cầu phiên thuộc đúng thiết bị. Không cần thêm bảng hay migration Prisma. Quyền điều khiển mặc định tắt; Agent chỉ thực hiện các lệnh di chuyển, bấm, cuộn, phím và gõ chữ đã giới hạn khi Requester bật quyền. Nội dung gõ không được lưu vào Audit Log. Không nhận lệnh chạy chương trình hoặc lệnh hệ điều hành.

Để chạy trên Windows 10/11, trước hết khởi động PostgreSQL, Backend và Frontend như hướng dẫn ở trên. Sau đó trong terminal riêng:

```powershell
cd desktop-agent
npm ci
npm run lint
npm test
npm run dev
```

Trong Agent nhập Backend mặc định `http://localhost:3000/api/v1` và tài khoản Requester. Khi phát hành, chỉ dùng địa chỉ Backend HTTPS; Agent từ chối HTTP cho máy chủ bên ngoài localhost. Đóng gói bộ cài Windows bằng `npm run package:win`. Kiểm tra thật trên Windows cần xác nhận native chuột/bàn phím của `nut-js`, chia sẻ màn hình Electron, WebRTC và nút dừng/thu hồi quyền; lint, build hay test tự động không thay thế bước chạy thử đó.

WebRTC truyền hình ảnh trực tiếp; API `live-frame` chỉ gửi ảnh JPEG dự phòng khi kết nối trực tiếp chưa sẵn sàng. Agent hiện cấu hình STUN công cộng, chưa có TURN (máy chủ chuyển tiếp hình ảnh), nên một số mạng công ty có thể không thiết lập được WebRTC trực tiếp. Khi đó cần cấu hình TURN trước khi cam kết hoạt động qua mọi loại mạng.

`GET /api/v1/remote-support/config` vẫn trả `screenView: BROWSER`, `osControl: AGENT_REQUIRED` và `agentStatus: INTEGRATED`. `agentStatus` chỉ báo phần tích hợp phần mềm đã có trong mã nguồn, **không** cho biết Agent đã cài hay đang trực tuyến trên máy nào. Các phiên, thiết bị và lịch sử tiếp tục dùng `UserDevice`, `RemoteSupportSession`, `AuditLog` hiện tại; quyền xem/điều khiển và hàng đợi lệnh live chỉ giữ trong bộ nhớ Backend, nên giai đoạn này cần chạy một tiến trình Backend. Khởi động lại Backend sẽ xóa trạng thái live; Requester phải chia sẻ và cấp quyền lại.

Kiểm thử thủ công: xác minh thiết bị trực tiếp bằng Supervisor/Admin, để Technician được phân công gửi yêu cầu, chấp thuận trên Agent, bấm bắt đầu trên web, rồi chia sẻ màn hình từ Agent. Kiểm tra xem hình và Laser Pointer trên Remote Console; chỉ sau khi Requester tự bật quyền mới thử chuột, phím, cuộn và gõ. Tắt quyền khi đang giữ phím, dừng chia sẻ, ngắt mạng, đổi thiết bị khỏi `VERIFIED`, hoàn tất phiên với tóm tắt; xác nhận Agent khóa điều khiển, nhả phím đang giữ và Backend ghi Audit Log tương ứng.

## 8. Quy tắc làm việc nhóm

- Nhánh tích hợp: `develop`.
- Mỗi chức năng được triển khai trên nhánh `feature/*`.
- Tạo Pull Request để review trước khi merge.
- Không commit mật khẩu, `node_modules`, `dist` hoặc generated Prisma Client.
- Không tự ý thay đổi phiên bản công nghệ và cấu hình dùng chung.
- Chỉ tạo Prisma migrations khi schema nghiệp vụ đã được thống nhất.
