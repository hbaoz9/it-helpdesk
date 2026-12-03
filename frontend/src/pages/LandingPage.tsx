import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  CodeOutlined,
  CustomerServiceOutlined,
  DesktopOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import { useAuth } from '../shared/auth/useAuth';
import SmartDeskLogo from '../shared/components/SmartDeskLogo';
import './LandingPage.css';

export default function LandingPage() {
  const { user } = useAuth();
  const destination = user ? homePath(user.roles) : '/login';
  const action = user ? 'Vào workspace' : 'Đăng nhập';

  return (
    <div className="landing">
      <div className="landing-header-wrap">
        <header className="landing-header">
          <Link className="landing-brand" to="/">
            <SmartDeskLogo size={36} variant="sidebar" />
            <span>
              <strong>SmartDesk</strong>
              <small>IT SERVICE OPS</small>
            </span>
          </Link>
          <nav aria-label="Điều hướng chính">
            <a href="#nang-luc">Năng lực</a>
            <a href="#quy-trinh">Quy trình</a>
          </nav>
          <Link className="landing-header-action" to={destination}>
            {action} <ArrowRightOutlined />
          </Link>
        </header>
      </div>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <span className="landing-kicker">
              <span className="landing-kicker-dot" aria-hidden="true" />
              NỀN TẢNG VẬN HÀNH IT NỘI BỘ
            </span>
            <h1>
              Hỗ trợ IT rõ ràng hơn, từ yêu cầu đầu tiên đến khi giải quyết.
            </h1>
            <p>
              SmartDesk kết nối nhân viên với đội ngũ IT trong một không gian
              vận hành thống nhất: chẩn đoán sự cố AI, kiểm soát SLA, quản lý
              tài sản và hỗ trợ từ xa trực tiếp.
            </p>
            <div className="landing-hero-actions">
              <Link className="landing-btn-primary" to={destination}>
                {action} <ArrowRightOutlined />
              </Link>
              <a className="landing-btn-secondary" href="#nang-luc">
                Khám phá SmartDesk
              </a>
            </div>
          </div>

          <div className="landing-console-bezel" aria-hidden="true">
            <div className="landing-hero-visual">
              <div className="landing-visual-top">
                <span className="landing-visual-dot" />
                smartdesk://ops-console
                <span>● LIVE</span>
              </div>
              <div className="landing-visual-body">
                <div className="landing-visual-ticket-head">
                  <span className="landing-visual-code">INC-2026-0142</span>
                  <span className="landing-visual-sla">
                    SLA P1 · Phản hồi &lt; 15m
                  </span>
                </div>
                <div className="landing-visual-row">
                  <span className="landing-visual-icon">
                    <SendOutlined />
                  </span>
                  <span>
                    <strong>Khai báo &amp; Gắn Tài sản</strong>
                    <small>Tự động tính mức ưu tiên theo Impact × Urgency</small>
                  </span>
                  <span className="landing-visual-pill">01</span>
                </div>
                <div className="landing-visual-row">
                  <span className="landing-visual-icon">
                    <DesktopOutlined />
                  </span>
                  <span>
                    <strong>Hỗ trợ Từ xa Dual-Consent</strong>
                    <small>Live Screen 60 FPS WebRTC &amp; RustDesk xác thực</small>
                  </span>
                  <span className="landing-visual-pill">02</span>
                </div>
                <div className="landing-visual-row">
                  <span className="landing-visual-icon">
                    <SafetyCertificateOutlined />
                  </span>
                  <span>
                    <strong>Audit &amp; Nghiệm thu SLA</strong>
                    <small>Lưu vết toàn bộ thao tác xử lý minh bạch</small>
                  </span>
                  <span className="landing-visual-pill">03</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-section" id="nang-luc">
          <div className="landing-section-heading">
            <span className="landing-section-label">NĂNG LỰC CỐT LÕI</span>
            <h2>Thiết kế cho tốc độ xử lý của đội ngũ kỹ thuật</h2>
            <p>
              Nhân viên và đội IT có đầy đủ ngữ cảnh hệ thống để phối hợp chính
              xác ngay trên một mặt phẳng điều hành.
            </p>
          </div>
          <div className="landing-bento">
            <div className="landing-bento-bezel">
              <article className="landing-bento-card landing-bento-card--dark">
                <span className="landing-card-icon">
                  <CodeOutlined />
                </span>
                <h3>Chẩn đoán AI &amp; Dựng nháp Ticket</h3>
                <p>
                  Gợi ý từng bước kiểm tra nhanh tại chỗ và chuyển toàn bộ ngữ
                  cảnh sang biểu mẫu tạo Ticket chỉ với 1 cú nhấp.
                </p>
                <div className="landing-mini-terminal">
                  <div className="landing-mini-terminal-box">
                    &gt; Kiểm tra kết nối cổng TCP 9100 máy in...
                    <br />
                    &gt; Đã tạo nháp sự cố · Gợi ý danh mục: Mạng &amp; Kết nối
                  </div>
                </div>
              </article>
            </div>

            <div className="landing-bento-bezel">
              <article className="landing-bento-card">
                <span className="landing-card-icon">
                  <CustomerServiceOutlined />
                </span>
                <h3>Quản lý Ticket &amp; Tài sản</h3>
                <p>
                  Liên kết trực tiếp yêu cầu hỗ trợ với mã tài sản thiết bị,
                  lịch sử cấp phát và bảo trì toàn công ty.
                </p>
                <div style={{ marginTop: 18 }}>
                  <span className="landing-status">ASSET-LINKED ITSM</span>
                </div>
              </article>
            </div>

            <div className="landing-bento-bezel">
              <article className="landing-bento-card">
                <span className="landing-card-icon">
                  <ClockCircleOutlined />
                </span>
                <h3>SLA &amp; Live Remote 60 FPS</h3>
                <p>
                  Ma trận SLA tự động P1–P4 kết hợp chia sẻ màn hình WebRTC 60
                  FPS và điều phối RustDesk có kiểm soát quyền.
                </p>
                <div style={{ marginTop: 18 }}>
                  <span className="landing-status">DUAL-CONSENT SECURITY</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-process" id="quy-trinh">
          <div className="landing-section-heading">
            <span className="landing-section-label">QUY TRÌNH VẬN HÀNH</span>
            <h2>Từ sự cố đến giải pháp</h2>
          </div>
          <div className="landing-steps">
            <div className="landing-bento-bezel">
              <div className="landing-step-card">
                <b>STEP 01</b>
                <h3>Gửi yêu cầu</h3>
                <p>Mô tả sự cố, gắn mã tài sản và đánh giá mức ảnh hưởng.</p>
              </div>
            </div>
            <div className="landing-bento-bezel">
              <div className="landing-step-card">
                <b>STEP 02</b>
                <h3>Điều phối &amp; SLA</h3>
                <p>Hệ thống áp chính sách SLA và phân công kỹ thuật viên.</p>
              </div>
            </div>
            <div className="landing-bento-bezel">
              <div className="landing-step-card">
                <b>STEP 03</b>
                <h3>Xử lý &amp; Nghiệm thu</h3>
                <p>Hỗ trợ từ xa trực tiếp, ghi nhận kết quả và đóng yêu cầu.</p>
              </div>
            </div>
          </div>
        </section>

        <div className="landing-cta-wrap">
          <section className="landing-cta">
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <SmartDeskLogo size={40} variant="sidebar" />
              <div>
                <h2>Sẵn sàng bắt đầu với SmartDesk?</h2>
                <p>
                  Sử dụng tài khoản được doanh nghiệp cấp để truy cập không gian
                  làm việc của bạn.
                </p>
              </div>
            </div>
            <Link className="landing-btn-light" to={destination}>
              {action} <ArrowRightOutlined />
            </Link>
          </section>
        </div>
      </main>

      <div className="landing-footer-wrap">
        <footer className="landing-footer">
          <div className="landing-brand">
            <SmartDeskLogo size={26} variant="light" />
            <strong>SmartDesk</strong>
          </div>
          <span>Hệ thống quản lý dịch vụ hỗ trợ CNTT nội bộ.</span>
        </footer>
      </div>
    </div>
  );
}
