import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  BookOutlined,
  ClockCircleOutlined,
  DesktopOutlined,
  QuestionCircleOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import { useAuth } from '../shared/auth/useAuth';
import './HelpPage.css';

const guides = [
  {
    id: 'requester',
    title: 'Người yêu cầu (Requester)',
    description: 'Gửi và theo dõi yêu cầu hỗ trợ.',
    icon: <UserOutlined />,
    steps: [
      'Đăng nhập bằng tài khoản nội bộ đã được cấp.',
      'Mở Tạo yêu cầu, mô tả sự cố, chọn danh mục và mức ảnh hưởng.',
      'Theo dõi trạng thái tại Yêu cầu của tôi; phản hồi khi kỹ thuật viên cần thêm thông tin.',
      'Xem kết quả xử lý và xác nhận hoàn tất theo trạng thái Ticket.',
    ],
  },
  {
    id: 'technician',
    title: 'Kỹ thuật viên (Technician)',
    description: 'Tiếp nhận và xử lý các Ticket được phân công.',
    icon: <ToolOutlined />,
    steps: [
      'Mở Việc được giao và chọn Ticket cần xử lý.',
      'Kiểm tra nội dung, lịch sử và mức ưu tiên trước khi tiếp nhận.',
      'Cập nhật trạng thái, trao đổi với người yêu cầu hoặc ghi chú nội bộ.',
      'Nếu cần hỗ trợ từ xa, gửi yêu cầu phiên; chỉ thao tác khi người dùng đồng ý và cấp quyền.',
      'Ghi nhận kết quả xử lý để hoàn tất công việc.',
    ],
  },
  {
    id: 'supervisor',
    title: 'Người điều phối (Supervisor)',
    description: 'Phân loại, phân công và theo dõi tiến độ.',
    icon: <TeamOutlined />,
    steps: [
      'Mở Hàng đợi Ticket để xem các yêu cầu cần điều phối.',
      'Đánh giá nội dung, mức ưu tiên và phân công kỹ thuật viên phù hợp.',
      'Theo dõi tiến độ, thời hạn SLA và các yêu cầu có nguy cơ quá hạn.',
      'Kiểm tra kết quả xử lý và điều chỉnh phân công khi nghiệp vụ cho phép.',
    ],
  },
  {
    id: 'admin',
    title: 'Quản trị hệ thống (Administrator)',
    description: 'Quản lý cấu hình và quyền truy cập.',
    icon: <SafetyCertificateOutlined />,
    steps: [
      'Quản lý tài khoản, trạng thái hoạt động và vai trò người dùng.',
      'Kiểm tra danh mục sự cố và cấu hình chính sách SLA.',
      'Đối chiếu thông tin trước khi xác minh thiết bị hỗ trợ từ xa.',
      'Theo dõi Audit Log và các nghiệp vụ quản lý tài sản theo phân quyền.',
    ],
  },
];

const questions = [
  {
    question: 'Tôi không có tài khoản hoặc quên mật khẩu thì sao?',
    answer: 'SmartDesk không mở đăng ký công khai. Tài khoản và việc cấp lại quyền truy cập được thực hiện theo quy trình của đơn vị sử dụng hệ thống.',
  },
  {
    question: 'Vì sao tôi không nhìn thấy một Ticket?',
    answer: 'Dữ liệu Ticket được giới hạn theo vai trò và phạm vi được phân công. Người yêu cầu xem Ticket của mình; kỹ thuật viên xem các công việc được giao.',
  },
  {
    question: 'Vì sao Remote Agent chưa hiển thị yêu cầu hỗ trợ?',
    answer: 'Hãy kiểm tra Agent đã đăng nhập bằng tài khoản Requester, thiết bị đã được xác minh và đang hoạt động, đồng thời Ticket đã có yêu cầu phiên hỗ trợ từ kỹ thuật viên được phân công.',
  },
  {
    question: 'Chấp thuận phiên hỗ trợ có tự bật chia sẻ màn hình không?',
    answer: 'Không. Chấp thuận phiên, bắt đầu chia sẻ màn hình và cấp quyền điều khiển chuột/bàn phím là các bước riêng. Người yêu cầu có thể dừng chia sẻ hoặc thu hồi quyền điều khiển.',
  },
  {
    question: 'SLA trên SmartDesk dùng để làm gì?',
    answer: 'SLA hỗ trợ theo dõi mục tiêu phản hồi và giải quyết yêu cầu, giúp bộ phận điều phối nhận biết tiến độ và các trường hợp cần ưu tiên.',
  },
];

export default function HelpPage() {
  const { user } = useAuth();
  const destination = user ? homePath(user.roles) : '/login';

  return (
    <div className="help-page">
      <header className="help-header">
        <Link to="/" className="help-brand">
          <span className="help-brand-icon">S</span>
          <strong>SmartDesk</strong>
        </Link>
        <div className="help-header-actions">
          <Link to="/"><ArrowLeftOutlined /> Trang chủ</Link>
          <Link className="help-login" to={destination}>
            {user ? 'Vào workspace' : 'Đăng nhập'} <ArrowRightOutlined />
          </Link>
        </div>
      </header>

      <main className="help-main">
        <section className="help-intro">
          <div className="help-intro-icon"><BookOutlined /></div>
          <span className="help-kicker">TÀI LIỆU NGƯỜI DÙNG</span>
          <h1>Hướng dẫn sử dụng SmartDesk</h1>
          <p>Tra cứu nhanh cách sử dụng các chức năng chính theo vai trò. Nội dung hướng dẫn dành cho môi trường hỗ trợ CNTT nội bộ.</p>
        </section>

        <nav className="help-jump-nav" aria-label="Chọn hướng dẫn theo vai trò">
          {guides.map((guide) => (
            <a href={`#${guide.id}`} key={guide.id}>{guide.icon}<span>{guide.title.split(' (')[0]}</span></a>
          ))}
          <a href="#cau-hoi"><QuestionCircleOutlined /><span>Câu hỏi thường gặp</span></a>
        </nav>

        <section aria-labelledby="help-roles-title" className="help-roles">
          <div className="help-heading">
            <span className="help-kicker">BẮT ĐẦU</span>
            <h2 id="help-roles-title">Hướng dẫn theo vai trò</h2>
            <p>Chọn đúng khu vực làm việc và thực hiện lần lượt các bước cơ bản.</p>
          </div>
          <div className="help-guides">
            {guides.map((guide) => (
              <article className="help-guide" id={guide.id} key={guide.id}>
                <div className="help-guide-heading">
                  <span className="help-guide-icon" aria-hidden="true">{guide.icon}</span>
                  <div><h3>{guide.title}</h3><p>{guide.description}</p></div>
                </div>
                <ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              </article>
            ))}
          </div>
        </section>

        <section id="cau-hoi" className="help-faq" aria-labelledby="faq-title">
          <div className="help-heading">
            <span className="help-kicker">GIẢI ĐÁP NHANH</span>
            <h2 id="faq-title">Câu hỏi thường gặp</h2>
          </div>
          <div className="help-faq-list">
            {questions.map((item) => (
              <details key={item.question}>
                <summary>{item.question}<span aria-hidden="true">+</span></summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
          <div className="help-security-note">
            <ClockCircleOutlined />
            <p>Hỗ trợ từ xa chỉ được thực hiện khi người dùng chủ động chấp thuận và cấp quyền cần thiết. Không cung cấp mật khẩu hay dữ liệu nhạy cảm trong phiên hỗ trợ.</p>
          </div>
        </section>
      </main>

      <footer className="help-footer">
        <strong>SmartDesk</strong>
        <span>Hệ thống hỗ trợ CNTT nội bộ</span>
        <span>© 2026 SmartDesk</span>
      </footer>
    </div>
  );
}
