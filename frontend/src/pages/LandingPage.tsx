import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DesktopOutlined,
  FileTextOutlined,
  LaptopOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import { Link } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import { useAuth } from '../shared/auth/useAuth';
import './LandingPage.css';

const capabilities = [
  {
    icon: <FileTextOutlined />,
    title: 'Quản lý yêu cầu hỗ trợ',
    description: 'Tiếp nhận, phân loại và theo dõi toàn bộ quá trình xử lý Ticket.',
  },
  {
    icon: <DesktopOutlined />,
    title: 'Hỗ trợ từ xa',
    description: 'Kết nối hỗ trợ khi cần, với sự chấp thuận và cấp quyền từ người sử dụng.',
  },
  {
    icon: <LaptopOutlined />,
    title: 'Quản lý tài sản CNTT',
    description: 'Theo dõi thiết bị, quá trình cấp phát, bảo trì và lịch sử tài sản.',
  },
  {
    icon: <ClockCircleOutlined />,
    title: 'Điều phối và giám sát SLA',
    description: 'Hỗ trợ phân công công việc, theo dõi ưu tiên và thời hạn xử lý.',
  },
];

const steps = [
  { title: 'Gửi yêu cầu', description: 'Nhân viên mô tả sự cố và mức ảnh hưởng.' },
  { title: 'Phân công', description: 'Supervisor phân loại và giao kỹ thuật viên.' },
  { title: 'Xử lý', description: 'Technician cập nhật tiến độ và hỗ trợ khi cần.' },
  { title: 'Hoàn tất', description: 'Ghi nhận kết quả và xác nhận hoàn thành.' },
];

export default function LandingPage() {
  const { user } = useAuth();
  const destination = user ? homePath(user.roles) : '/login';
  const action = user ? 'Vào workspace' : 'Truy cập hệ thống';

  return (
    <div className="landing">
      <header className="landing-header">
        <Link className="landing-brand" to="/" aria-label="SmartDesk, trang chủ">
          <span className="landing-mark">S</span>
          <span><strong>SmartDesk</strong><small>IT SERVICE DESK</small></span>
        </Link>
        <nav aria-label="Điều hướng chính">
          <a href="#nang-luc">Năng lực</a>
          <a href="#quy-trinh">Quy trình</a>
          <Link to="/huong-dan">Hướng dẫn</Link>
        </nav>
        <Link className="landing-header-action" to={destination}>
          {action} <ArrowRightOutlined />
        </Link>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <span className="landing-kicker">CỔNG HỖ TRỢ CÔNG NGHỆ THÔNG TIN</span>
              <h1 id="landing-title">Trung tâm hỗ trợ CNTT nội bộ</h1>
              <p>Tiếp nhận sự cố, theo dõi tiến độ xử lý và kết nối với bộ phận IT trên một hệ thống thống nhất.</p>
              <div className="landing-hero-actions">
                <Link to={destination}><Button type="primary" size="large">{action} <ArrowRightOutlined /></Button></Link>
                <Link to="/huong-dan">Hướng dẫn sử dụng</Link>
              </div>
              <p className="landing-access-note"><CheckCircleOutlined /> Tài khoản được cấp trong nội bộ đơn vị.</p>
            </div>

            <div className="landing-hero-visual" aria-label="Minh họa tiến trình xử lý yêu cầu hỗ trợ">
              <div className="landing-visual-top">
                <span className="landing-visual-dot" />
                <strong>SmartDesk Workspace</strong>
                <span className="landing-visual-caption">MINH HỌA</span>
              </div>
              <div className="landing-visual-body">
                <div className="landing-visual-title">Theo dõi yêu cầu trên một màn hình</div>
                <div className="landing-demo-ticket">
                  <div className="landing-demo-ticket-top">
                    <span className="landing-demo-code">INC-DEMO-001</span>
                    <span className="landing-demo-status">Đang xử lý</span>
                  </div>
                  <h3>Không truy cập được tài khoản công việc</h3>
                  <p>Yêu cầu được ghi nhận và chuyển đến bộ phận IT.</p>
                  <div className="landing-demo-meta">
                    <span>Ưu tiên: Trung bình</span>
                    <span><TeamOutlined /> Đã phân công</span>
                  </div>
                </div>
                <div className="landing-demo-progress" aria-hidden="true">
                  <div className="is-complete"><CheckCircleOutlined /><span>Đã tiếp nhận</span></div>
                  <div className="is-current"><ClockCircleOutlined /><span>Đang xử lý</span></div>
                  <div><CheckCircleOutlined /><span>Chờ hoàn tất</span></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-section" id="nang-luc" aria-labelledby="capabilities-title">
          <div className="landing-section-heading">
            <span className="landing-kicker">NĂNG LỰC CỐT LÕI</span>
            <h2 id="capabilities-title">Các công cụ cho quy trình hỗ trợ IT</h2>
            <p>Quản lý công việc, tài sản và việc hỗ trợ người dùng từ một hệ thống tập trung.</p>
          </div>
          <div className="landing-capabilities">
            {capabilities.map((item) => (
              <article key={item.title}>
                <span className="landing-card-icon" aria-hidden="true">{item.icon}</span>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-process" id="quy-trinh" aria-labelledby="process-title">
          <div className="landing-process-inner">
            <div className="landing-section-heading">
              <span className="landing-kicker">QUY TRÌNH HỖ TRỢ</span>
              <h2 id="process-title">Từ yêu cầu đến kết quả</h2>
              <p>Mỗi bước đều có người phụ trách và trạng thái để theo dõi.</p>
            </div>
            <div className="landing-steps">
              {steps.map((step, index) => (
                <div key={step.title}>
                  <b>{String(index + 1).padStart(2, '0')}</b>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="landing-footer-brand">
            <span className="landing-mark">S</span>
            <span><strong>SmartDesk</strong><small>Hệ thống hỗ trợ CNTT nội bộ</small></span>
          </div>
          <Link to="/huong-dan">Hướng dẫn sử dụng</Link>
          <span className="landing-copyright">© 2026 SmartDesk</span>
        </div>
      </footer>
    </div>
  );
}
