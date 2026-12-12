import { useEffect, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  ArrowRightOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  CustomerServiceOutlined,
  RobotOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { motion, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import LandingBrandLogo from './LandingBrandLogo';
import {
  IconAiSpark,
  IconAssetAudit,
  IconDispatchNodes,
  IconRemoteShield,
  IconSlaPulse,
  IconStepProcess,
  IconStepResolved,
  IconStepSend,
  IconStepTech,
  IconStepUser,
  IconTicketBento,
} from './LandingIcons';

interface LandingSectionsProps {
  destination: string;
  ctaButtonLabel: string;
}

type BentoVariant = 'navy' | 'sky' | 'ice' | 'clean' | 'glass' | 'slate';

interface FeatureBentoItem {
  key: string;
  spanClass: string;
  variant: BentoVariant;
  icon: ReactNode;
  badge: string;
  title: string;
  description: string;
  visual: ReactNode;
}

const BENTO_FEATURES: ReadonlyArray<FeatureBentoItem> = [
  {
    key: 'tickets',
    spanClass: 'sd-bento-span-7',
    variant: 'navy',
    icon: <IconTicketBento />,
    badge: 'TICKET ENGINE',
    title: 'Quản lý Ticket tập trung',
    description:
      'Chuẩn hóa tiếp nhận sự cố, tự động tính ưu tiên P1–P4 từ ma trận Impact × Urgency 3×3.',
    visual: (
      <div className="sd-bento-micro sd-micro-matrix" aria-hidden="true">
        <span className="sd-matrix-chip is-dim">Impact: Cao</span>
        <span className="sd-matrix-op">×</span>
        <span className="sd-matrix-chip is-dim">Urgency: Cao</span>
        <span className="sd-matrix-op">→</span>
        <span className="sd-matrix-chip is-p1">P1 · Critical</span>
      </div>
    ),
  },
  {
    key: 'sla',
    spanClass: 'sd-bento-span-5',
    variant: 'sky',
    icon: <IconSlaPulse />,
    badge: 'SLA 24/7',
    title: 'Giám sát hạn cam kết thực',
    description:
      'Đo lường hạn phản hồi đầu và giải quyết, cảnh báo sớm ngưỡng sắp quá hạn.',
    visual: (
      <div className="sd-bento-micro sd-micro-sla" aria-hidden="true">
        <div className="sd-micro-sla-head">
          <span>ON_TRACK</span>
          <strong>98.4%</strong>
        </div>
        <div className="sd-micro-sla-bar">
          <span style={{ width: '86%' }} />
        </div>
      </div>
    ),
  },
  {
    key: 'remote',
    spanClass: 'sd-bento-span-4',
    variant: 'ice',
    icon: <IconRemoteShield />,
    badge: 'REMOTE AGENT',
    title: 'Hỗ trợ từ xa 3 lớp quyền',
    description:
      'Xem màn hình WebRTC, Laser Pointer và điều khiển trên thiết bị đã xác minh.',
    visual: (
      <div className="sd-bento-micro sd-micro-pills" aria-hidden="true">
        <span>VERIFIED</span>
        <span>WebRTC</span>
        <span>Thu hồi tức thì</span>
      </div>
    ),
  },
  {
    key: 'assignment',
    spanClass: 'sd-bento-span-4',
    variant: 'clean',
    icon: <IconDispatchNodes />,
    badge: 'SMART DISPATCH',
    title: 'Điều phối & cân tải đội IT',
    description:
      'Phân loại Triage nhanh và giao việc theo khối lượng Ticket đang mở của từng Kỹ thuật viên.',
    visual: (
      <div className="sd-bento-micro sd-micro-load" aria-hidden="true">
        <div>
          <small>Mạng</small>
          <span><i style={{ width: '58%' }} /></span>
        </div>
        <div>
          <small>Hệ thống</small>
          <span><i style={{ width: '38%' }} /></span>
        </div>
      </div>
    ),
  },
  {
    key: 'ai',
    spanClass: 'sd-bento-span-4',
    variant: 'glass',
    icon: <IconAiSpark />,
    badge: 'AI ASSISTANT',
    title: 'Trợ lý AI chẩn đoán sớm',
    description:
      'Gợi ý bước tự kiểm tra nhanh bằng tiếng Việt và tạo sẵn bản nháp Ticket.',
    visual: (
      <div className="sd-bento-micro sd-micro-pills" aria-hidden="true">
        <span>Phân tích triệu chứng</span>
        <span>Tạo nháp 1 chạm</span>
      </div>
    ),
  },
  {
    key: 'assets-audit',
    spanClass: 'sd-bento-span-12',
    variant: 'slate',
    icon: <IconAssetAudit />,
    badge: 'IT ASSETS & AUDIT LOGS',
    title: 'Liên kết Tài sản CNTT & Nhật ký kiểm toán bất biến',
    description:
      'Gắn thiết bị đang cấp phát trực tiếp vào Ticket và lưu vết Trước / Sau cho mọi thao tác quản trị.',
    visual: (
      <div className="sd-bento-micro sd-micro-pills is-inline" aria-hidden="true">
        <span>Vòng đời Cấp phát – Bảo trì</span>
        <span>Phân quyền RBAC 4 vai trò</span>
        <span>Audit Trail Trước / Sau</span>
      </div>
    ),
  },
];

interface WorkflowStep {
  step: string;
  roleCode: string;
  title: string;
  summary: string;
  statusFlow: string;
  icon: ReactNode;
}

const WORKFLOW_STEPS: ReadonlyArray<WorkflowStep> = [
  {
    step: '01',
    roleCode: 'REQUESTER',
    title: 'Mô tả sự cố',
    summary: 'Kiểm tra nhanh cùng AI & chọn thiết bị.',
    statusFlow: 'Khởi tạo yêu cầu',
    icon: <IconStepUser />,
  },
  {
    step: '02',
    roleCode: 'SUBMIT TICKET',
    title: 'Định tuyến SLA',
    summary: 'Tự động gán mức P1–P4 và tính hạn SLA.',
    statusFlow: 'NEW → TRIAGED',
    icon: <IconStepSend />,
  },
  {
    step: '03',
    roleCode: 'TECHNICIAN',
    title: 'Phân công xử lý',
    summary: 'Giao đúng kỹ thuật viên theo tải thực tế.',
    statusFlow: 'ASSIGNED',
    icon: <IconStepTech />,
  },
  {
    step: '04',
    roleCode: 'PROCESS REQUEST',
    title: 'Khắc phục & Remote',
    summary: 'Trao đổi trực tiếp hoặc hỗ trợ màn hình.',
    statusFlow: 'IN_PROGRESS',
    icon: <IconStepProcess />,
  },
  {
    step: '05',
    roleCode: 'RESOLVED',
    title: 'Nghiệm thu kết quả',
    summary: 'Chốt biên bản xử lý, SLA & Audit Log.',
    statusFlow: 'RESOLVED → CLOSED',
    icon: <IconStepResolved />,
  },
];

type PreviewTabKey = 'tickets' | 'technician' | 'supervisor' | 'ai';

interface PreviewTabMeta {
  key: PreviewTabKey;
  label: string;
  roleBadge: string;
  icon: ReactNode;
  heading: string;
  summary: string;
  bullets: string[];
}

const PREVIEW_TABS: ReadonlyArray<PreviewTabMeta> = [
  {
    key: 'tickets',
    label: 'Ticket Management',
    roleBadge: 'Requester Workspace',
    icon: <CustomerServiceOutlined />,
    heading: 'Gửi yêu cầu rõ ràng, theo dõi minh bạch từng bước',
    summary:
      'Chọn danh mục sự cố, gắn tài sản đang sử dụng và theo dõi trực tiếp tiến độ phản hồi từ đội ngũ IT.',
    bullets: [
      'Liên kết trực tiếp thiết bị được cấp phát vào phiếu hỗ trợ',
      'Theo dõi minh bạch trạng thái và phản hồi công khai',
      'Đăng ký thiết bị sẵn sàng cho phiên hỗ trợ từ xa',
    ],
  },
  {
    key: 'technician',
    label: 'Technician Workspace',
    roleBadge: 'Technician Workbench',
    icon: <ToolOutlined />,
    heading: 'Xử lý kỹ thuật gắn liền cam kết SLA & Remote Console',
    summary:
      'Danh sách việc được giao ưu tiên theo cảnh báo SLA, tách bạch ghi chú nội bộ và kết nối WebRTC trực tiếp.',
    bullets: [
      'Lọc nhanh các phiếu sắp chạm hạn (AT_RISK) hoặc quá hạn',
      'Tự động chốt mốc phản hồi đầu tiên khi tiếp nhận xử lý',
      'Xem màn hình WebRTC & Laser Pointer ngay trong Ticket',
    ],
  },
  {
    key: 'supervisor',
    label: 'Supervisor Dashboard',
    roleBadge: 'Dispatch & SLA Control',
    icon: <BarChartOutlined />,
    heading: 'Điều phối hàng đợi tập trung và kiểm soát sức khỏe SLA',
    summary:
      'Nắm bắt tức thì hàng đợi chờ phân loại, tỷ lệ đúng hạn toàn hệ thống và mức tải của từng Kỹ thuật viên.',
    bullets: [
      'Phân loại (Triage), gán người và điều chỉnh ưu tiên có lý do',
      'Quan sát trực quan khối lượng việc đang mở theo nhân sự',
      'Đồng bộ thông báo và nhật ký kiểm toán theo thời gian thực',
    ],
  },
  {
    key: 'ai',
    label: 'AI Assistant',
    roleBadge: 'Guided Diagnostics',
    icon: <RobotOutlined />,
    heading: 'Chẩn đoán nhanh triệu chứng và tạo sẵn bản nháp Ticket',
    summary:
      'Trợ lý AI gợi ý các bước tự kiểm tra an toàn và điền sẵn tiêu đề, mô tả có cấu trúc cho biểu mẫu gửi yêu cầu.',
    bullets: [
      'Đề xuất 2–4 bước kiểm tra cơ bản sát ngữ cảnh tiếng Việt',
      'Tư vấn thời điểm cần chuyển phiếu lên kỹ thuật chuyên trách',
      'Khởi tạo bản nháp để người dùng xác nhận trước khi gửi',
    ],
  },
];

export default function LandingSections({
  destination,
  ctaButtonLabel,
}: LandingSectionsProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<PreviewTabKey>('tickets');
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);
  const [workflowPaused, setWorkflowPaused] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion || workflowPaused) return undefined;
    const timer = window.setInterval(() => {
      setActiveWorkflowIdx((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, 2300);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, workflowPaused]);

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex =
      (currentIndex + delta + PREVIEW_TABS.length) % PREVIEW_TABS.length;
    const nextTab = PREVIEW_TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.key);
      const nextBtn = document.getElementById(`sd-tab-${nextTab.key}`);
      nextBtn?.focus();
    }
  };

  const activePreview =
    PREVIEW_TABS.find((item) => item.key === activeTab) ?? PREVIEW_TABS[0];
  const workflowProgressPercent =
    ((activeWorkflowIdx + 1) / WORKFLOW_STEPS.length) * 100;

  return (
    <>
      {/* 6. FEATURES SECTION — ASYMMETRIC BENTO GRID (SKY-AZURE WAVE THEME) */}
      <section
        className="sd-section sd-features-section"
        id="nang-luc"
        aria-labelledby="sd-features-title"
      >
        <div className="sd-silk-wave-bg" aria-hidden="true">
          <svg
            viewBox="0 0 1440 560"
            fill="none"
            preserveAspectRatio="none"
            className="sd-silk-wave-svg"
          >
            <defs>
              <linearGradient id="sdFeatWaveA" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.1" />
                <stop offset="55%" stopColor="#bfdafe" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#7eb8ff" stopOpacity="0.32" />
              </linearGradient>
              <linearGradient id="sdFeatWaveB" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#9ecaff" stopOpacity="0.34" />
                <stop offset="60%" stopColor="#dcebff" stopOpacity="0.5" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.9" />
              </linearGradient>
            </defs>
            <path
              d="M-80 120 C 310 -30, 740 310, 1520 90 L 1520 560 L -80 560 Z"
              fill="url(#sdFeatWaveA)"
            />
            <path
              d="M-80 120 C 310 -30, 740 310, 1520 90"
              stroke="rgba(255, 255, 255, 0.92)"
              strokeWidth="2"
            />
            <path
              d="M-60 390 C 420 220, 920 520, 1500 310 L 1500 560 L -60 560 Z"
              fill="url(#sdFeatWaveB)"
            />
            <path
              d="M-60 390 C 420 220, 920 520, 1500 310"
              stroke="rgba(255, 255, 255, 0.95)"
              strokeWidth="2.2"
            />
          </svg>
        </div>
        <div className="sd-container">
          <div className="sd-section-header">
            <span className="sd-eyebrow-badge">NĂNG LỰC CỐT LÕI</span>
            <h2 id="sd-features-title">
              Thiết kế tinh gọn cho vận hành IT chuẩn xác
            </h2>
            <p>
              Tích hợp trọn vẹn từ chẩn đoán AI, điều phối SLA đến hỗ trợ màn
              hình từ xa.
            </p>
          </div>

          <div className="sd-bento-grid">
            {BENTO_FEATURES.map((item, index) => (
              <motion.article
                key={item.key}
                className={`sd-bento-card ${item.spanClass} is-${item.variant}`}
                initial={
                  prefersReducedMotion ? false : { opacity: 0, y: 20 }
                }
                whileInView={
                  prefersReducedMotion ? undefined : { opacity: 1, y: 0 }
                }
                viewport={{ once: true, amount: 0.18 }}
                transition={{
                  duration: 0.45,
                  delay: (index % 3) * 0.06,
                  ease: [0.22, 1, 0.36, 1],
                }}
              >
                <div className="sd-bento-body">
                  <div className="sd-bento-head">
                    <span className="sd-duotone-icon">{item.icon}</span>
                    <span className="sd-bento-tag">{item.badge}</span>
                  </div>
                  <div className="sd-bento-copy">
                    <h3>{item.title}</h3>
                    <p>{item.description}</p>
                  </div>
                </div>
                {item.visual}
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* 7. WORKFLOW SECTION — ANIMATED LIVE PIPELINE RUNNER (SKY-AZURE WAVE STAGE) */}
      <section
        className="sd-section sd-workflow-section"
        id="quy-trinh"
        aria-labelledby="sd-workflow-title"
      >
        <div className="sd-wf-bg-glow" aria-hidden="true">
          <svg
            viewBox="0 0 1440 520"
            fill="none"
            preserveAspectRatio="none"
            className="sd-silk-wave-svg"
          >
            <defs>
              <linearGradient id="sdWfWaveA" x1="0%" y1="0%" x2="100%" y2="85%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
                <stop offset="48%" stopColor="#b4d5ff" stopOpacity="0.58" />
                <stop offset="100%" stopColor="#5da6ff" stopOpacity="0.42" />
              </linearGradient>
              <linearGradient id="sdWfWaveB" x1="100%" y1="10%" x2="0%" y2="95%">
                <stop offset="0%" stopColor="#6eb1ff" stopOpacity="0.36" />
                <stop offset="52%" stopColor="#cfe5ff" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.92" />
              </linearGradient>
            </defs>
            <path
              d="M-100 70 C 340 280, 860 -40, 1540 190 L 1540 520 L -100 520 Z"
              fill="url(#sdWfWaveA)"
            />
            <path
              d="M-100 70 C 340 280, 860 -40, 1540 190"
              stroke="rgba(255, 255, 255, 0.95)"
              strokeWidth="2.4"
            />
            <path
              d="M-80 340 C 380 170, 960 460, 1520 260 L 1520 520 L -80 520 Z"
              fill="url(#sdWfWaveB)"
            />
            <path
              d="M-80 340 C 380 170, 960 460, 1520 260"
              stroke="rgba(255, 255, 255, 0.96)"
              strokeWidth="2.2"
            />
          </svg>
        </div>
        <div className="sd-container sd-wf-container">
          <div className="sd-section-header is-centered">
            <span className="sd-eyebrow-badge">
              QUY TRÌNH VẬN HÀNH CHUẨN HÓA
            </span>
            <h2 id="sd-workflow-title">
              5 bước khép kín từ yêu cầu đến giải quyết
            </h2>
            <p>
              Luồng trạng thái tự động đồng bộ quyền hạn RBAC và cam kết SLA theo
              thời gian thực.
            </p>
          </div>

          <div
            className="sd-wf-stage"
            onMouseEnter={() => setWorkflowPaused(true)}
            onMouseLeave={() => setWorkflowPaused(false)}
          >
            {/* Thanh dẫn xung ánh sáng chạy qua 5 bước */}
            <div className="sd-wf-rail" aria-hidden="true">
              <motion.div
                className="sd-wf-rail-active"
                animate={{ width: `${workflowProgressPercent}%` }}
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.55,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </div>

            <ol className="sd-wf-cards">
              {WORKFLOW_STEPS.map((item, idx) => {
                const isActive = idx === activeWorkflowIdx;
                const isCompleted = idx < activeWorkflowIdx;
                return (
                  <motion.li
                    key={item.step}
                    className={`sd-wf-card${isActive ? ' is-active' : ''}${isCompleted ? ' is-done' : ''}`}
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 18 }
                    }
                    whileInView={
                      prefersReducedMotion ? undefined : { opacity: 1, y: 0 }
                    }
                    viewport={{ once: true, amount: 0.25 }}
                    transition={{
                      duration: 0.4,
                      delay: idx * 0.07,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    onMouseEnter={() => setActiveWorkflowIdx(idx)}
                    onFocus={() => {
                      setWorkflowPaused(true);
                      setActiveWorkflowIdx(idx);
                    }}
                    onBlur={() => setWorkflowPaused(false)}
                    tabIndex={0}
                  >
                    {isActive && !prefersReducedMotion && (
                      <motion.span
                        layoutId="sd-wf-spotlight"
                        className="sd-wf-spotlight-ring"
                        aria-hidden="true"
                        transition={{
                          type: 'spring',
                          stiffness: 260,
                          damping: 26,
                        }}
                      />
                    )}

                    <div className="sd-wf-card-top">
                      <span className="sd-wf-node-icon">
                        {item.icon}
                        {isActive && !prefersReducedMotion && (
                          <span className="sd-wf-ping" aria-hidden="true" />
                        )}
                      </span>
                      <span className="sd-wf-num">{item.step}</span>
                    </div>

                    <span className="sd-wf-role-tag">{item.roleCode}</span>
                    <h3>{item.title}</h3>
                    <p>{item.summary}</p>
                    <span className="sd-wf-state-pill">{item.statusFlow}</span>
                  </motion.li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* 8. PRODUCT PREVIEW SECTION */}
      <section
        className="sd-section sd-preview-section"
        id="giao-dien"
        aria-labelledby="sd-preview-title"
      >
        <div className="sd-container">
          <div className="sd-section-header">
            <span className="sd-eyebrow-badge">KHÔNG GIAN LÀM VIỆC THỰC TẾ</span>
            <h2 id="sd-preview-title">
              Giao diện chuyên biệt cho từng vai trò
            </h2>
            <p>
              Mỗi vai trò sở hữu bảng điều khiển tối ưu riêng, kết nối chung một
              nguồn dữ liệu trực tuyến.
            </p>
          </div>

          <div
            className="sd-preview-tabs"
            role="tablist"
            aria-label="Xem giao diện các phân hệ SmartDesk"
          >
            {PREVIEW_TABS.map((tab, index) => {
              const selected = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  id={`sd-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`sd-panel-${tab.key}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`sd-preview-tab-btn${selected ? ' is-active' : ''}`}
                >
                  <span aria-hidden="true">{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div
            id={`sd-panel-${activePreview.key}`}
            role="tabpanel"
            aria-labelledby={`sd-tab-${activePreview.key}`}
            className="sd-preview-stage"
          >
            <div className="sd-preview-info">
              <span className="sd-preview-role-pill">
                {activePreview.roleBadge}
              </span>
              <h3>{activePreview.heading}</h3>
              <p>{activePreview.summary}</p>
              <ul className="sd-preview-checklist">
                {activePreview.bullets.map((bullet) => (
                  <li key={bullet}>
                    <CheckCircleOutlined aria-hidden="true" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
              <Link to={destination} className="sd-inline-link">
                <span>Trải nghiệm trên hệ thống</span>
                <ArrowRightOutlined />
              </Link>
            </div>

            <div
              className="sd-preview-window"
              aria-label={`Mô phỏng giao diện ${activePreview.label}`}
            >
              <div className="sd-window-bar">
                <div className="sd-ws-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="sd-window-url">
                  smartdesk.internal / {activePreview.key}
                </span>
                <span className="sd-window-tag">{activePreview.roleBadge}</span>
              </div>

              <div className="sd-window-content">
                {activePreview.key === 'tickets' && (
                  <div className="sd-mock-pane">
                    <div className="sd-mock-header-row">
                      <strong>Yêu cầu hỗ trợ của tôi</strong>
                      <span className="sd-mock-action-pill">
                        + Tạo yêu cầu mới
                      </span>
                    </div>
                    <div className="sd-mock-table">
                      <div className="sd-mock-row">
                        <div>
                          <span className="sd-mock-code">INC-2026-0142</span>
                          <strong>Không thể kết nối VPN phân hệ nội bộ</strong>
                          <small>Tài sản: AST-LAP-089 · Danh mục: Mạng &amp; VPN</small>
                        </div>
                        <div className="sd-mock-badges">
                          <span className="sd-badge is-amber">IN_PROGRESS</span>
                          <span className="sd-mini-chip is-priority">P2</span>
                        </div>
                      </div>
                      <div className="sd-mock-row">
                        <div>
                          <span className="sd-mock-code">INC-2026-0138</span>
                          <strong>Lỗi đồng bộ máy in mạng tầng 3</strong>
                          <small>Tài sản: AST-PRT-012 · Danh mục: Thiết bị văn phòng</small>
                        </div>
                        <div className="sd-mock-badges">
                          <span className="sd-badge is-green">RESOLVED</span>
                          <span className="sd-mini-chip">P3</span>
                        </div>
                      </div>
                      <div className="sd-mock-row">
                        <div>
                          <span className="sd-mock-code">INC-2026-0131</span>
                          <strong>Cấp quyền truy cập thư mục dự án lưu trữ</strong>
                          <small>Danh mục: Tài khoản &amp; Phân quyền</small>
                        </div>
                        <div className="sd-mock-badges">
                          <span className="sd-badge is-slate">CLOSED</span>
                          <span className="sd-mini-chip">P4</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activePreview.key === 'technician' && (
                  <div className="sd-mock-pane">
                    <div className="sd-mock-kpi-strip">
                      <div>
                        <small>Đang xử lý</small>
                        <strong>04 Ticket</strong>
                      </div>
                      <div>
                        <small>Sắp chạm hạn SLA</small>
                        <strong className="is-warn">01 AT_RISK</strong>
                      </div>
                      <div>
                        <small>Phiên hỗ trợ từ xa</small>
                        <strong className="is-ok">Sẵn sàng (WebRTC)</strong>
                      </div>
                    </div>
                    <div className="sd-mock-detail-box">
                      <div className="sd-mock-detail-top">
                        <span>INC-2026-0142 · Ưu tiên P2</span>
                        <span className="sd-badge is-green">SLA: ON_TRACK</span>
                      </div>
                      <strong>Phiên hỗ trợ từ xa — Thiết bị đã xác minh (VERIFIED)</strong>
                      <p>
                        Người yêu cầu đã chấp thuận phiên qua SmartDesk Remote
                        Agent. Đang xem màn hình trực tiếp &amp; hướng dẫn bằng
                        Laser Pointer.
                      </p>
                      <div className="sd-chip-row">
                        <span className="sd-mini-chip">✓ Phản hồi đầu: 04 phút</span>
                        <span className="sd-mini-chip">✓ Ghi chú kỹ thuật nội bộ</span>
                      </div>
                    </div>
                  </div>
                )}

                {activePreview.key === 'supervisor' && (
                  <div className="sd-mock-pane">
                    <div className="sd-mock-kpi-strip">
                      <div>
                        <small>Hàng đợi Triage</small>
                        <strong>03 Chờ duyệt</strong>
                      </div>
                      <div>
                        <small>Tuân thủ SLA</small>
                        <strong className="is-ok">96.4% Đúng hạn</strong>
                      </div>
                      <div>
                        <small>Kỹ thuật viên trực</small>
                        <strong>05 Hoạt động</strong>
                      </div>
                    </div>
                    <div className="sd-mock-workload">
                      <span className="sd-mock-subhead">
                        Phân bổ khối lượng công việc Kỹ thuật viên
                      </span>
                      <div className="sd-workload-bar-row">
                        <span>Nhóm Hạ tầng Mạng</span>
                        <div className="sd-wl-track">
                          <div style={{ width: '62%' }} />
                        </div>
                        <small>3 đang mở</small>
                      </div>
                      <div className="sd-workload-bar-row">
                        <span>Nhóm Phần mềm &amp; ERP</span>
                        <div className="sd-wl-track">
                          <div style={{ width: '44%' }} />
                        </div>
                        <small>2 đang mở</small>
                      </div>
                      <div className="sd-workload-bar-row">
                        <span>Nhóm Thiết bị Đầu cuối</span>
                        <div className="sd-wl-track">
                          <div style={{ width: '78%' }} />
                        </div>
                        <small>4 đang mở</small>
                      </div>
                    </div>
                  </div>
                )}

                {activePreview.key === 'ai' && (
                  <div className="sd-mock-pane">
                    <div className="sd-mock-ai-prompt">
                      <small>Mô tả sự cố từ nhân viên</small>
                      <p>
                        “Máy tính báo lỗi chứng chỉ khi đăng nhập VPN nội bộ từ
                        sáng nay, không mở được phân hệ kế toán.”
                      </p>
                    </div>
                    <div className="sd-mock-ai-result">
                      <div className="sd-mock-detail-top">
                        <strong>
                          <RobotOutlined /> Kết quả phân tích &amp; Gợi ý kiểm tra
                        </strong>
                        <span className="sd-badge is-blue">Bản nháp sẵn sàng</span>
                      </div>
                      <ul>
                        <li>1. Kiểm tra đồng bộ ngày giờ hệ thống Windows.</li>
                        <li>2. Thử kết nối lại cổng VPN dự phòng của đơn vị.</li>
                        <li>3. Khởi tạo phiếu Mạng &amp; VPN nếu vẫn báo lỗi chứng chỉ.</li>
                      </ul>
                      <div className="sd-mock-ai-footer">
                        <span>Tiêu đề gợi ý: Lỗi xác thực chứng chỉ VPN nội bộ</span>
                        <span className="sd-mock-action-pill">
                          Tạo yêu cầu từ gợi ý →
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 9. FINAL CTA & FOOTER */}
      <section className="sd-cta-section" aria-labelledby="sd-final-cta-title">
        <div className="sd-container">
          <div className="sd-cta-banner">
            <div className="sd-cta-copy">
              <span className="sd-cta-eyebrow">SMARTDESK WORKSPACE</span>
              <h2 id="sd-final-cta-title">
                Quản lý hỗ trợ IT hiệu quả hơn cùng SmartDesk.
              </h2>
              <p>
                Đăng nhập bằng tài khoản nội bộ được cấp phát để truy cập không
                gian làm việc phù hợp với vai trò của bạn.
              </p>
            </div>
            <div className="sd-cta-actions">
              <Link to={destination} className="sd-btn-cta-light">
                <span>{ctaButtonLabel}</span>
                <ArrowRightOutlined />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="sd-footer">
        <div className="sd-container sd-footer-inner">
          <div className="sd-footer-brand-col">
            <Link to="/" className="sd-footer-brand-link" aria-label="SmartDesk Trang chủ">
              <LandingBrandLogo compact />
            </Link>
            <p>
              Nền tảng quản lý yêu cầu dịch vụ và hỗ trợ kỹ thuật CNTT nội bộ
              tập trung, minh bạch theo thời gian thực.
            </p>
          </div>

          <nav className="sd-footer-nav" aria-label="Điều hướng cuối trang">
            <a href="#tong-quan">Tổng quan</a>
            <a href="#nang-luc">Năng lực</a>
            <a href="#quy-trinh">Quy trình</a>
            <a href="#giao-dien">Giao diện</a>
            <Link to={destination}>{ctaButtonLabel}</Link>
          </nav>
        </div>
        <div className="sd-container sd-footer-bottom">
          <span>SmartDesk — IT Service Desk Management System</span>
          <span>Phân quyền RBAC · Giám sát SLA 24/7 · Hỗ trợ từ xa an toàn</span>
        </div>
      </footer>
    </>
  );
}
