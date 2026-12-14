import { useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  CustomerServiceOutlined,
  DesktopOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { Link } from 'react-router-dom';

interface HeroScrollStoryProps {
  destination: string;
  actionLabel: string;
}

interface StorySceneMeta {
  index: number;
  code: string;
  label: string;
  caption: string;
  targetRatio: number;
}

const STORY_SCENES: ReadonlyArray<StorySceneMeta> = [
  {
    index: 0,
    code: '01',
    label: 'Khởi đầu',
    caption: 'Không gian hỗ trợ IT hợp nhất, sẵn sàng tiếp nhận yêu cầu.',
    targetRatio: 0.04,
  },
  {
    index: 1,
    code: '02',
    label: 'Gửi Ticket',
    caption: 'Nhân viên tạo yêu cầu kèm gợi ý chẩn đoán nhanh từ AI.',
    targetRatio: 0.25,
  },
  {
    index: 2,
    code: '03',
    label: 'Phân công',
    caption: 'Tự động tính ưu tiên P1–P4 và điều phối đúng Kỹ thuật viên.',
    targetRatio: 0.46,
  },
  {
    index: 3,
    code: '04',
    label: 'Theo dõi SLA',
    caption: 'Giám sát thời hạn phản hồi, xử lý và phiên hỗ trợ theo thời gian thực.',
    targetRatio: 0.67,
  },
  {
    index: 4,
    code: '05',
    label: 'Giải quyết',
    caption: 'Nghiệm thu kết quả, đạt cam kết SLA và đồng bộ nhật ký hệ thống.',
    targetRatio: 0.92,
  },
];

function subscribeCompactViewport(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const mql = window.matchMedia('(max-width: 960px)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getCompactViewportSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 960px)').matches;
}

function getServerCompactSnapshot(): boolean {
  return false;
}

export default function HeroScrollStory({
  destination,
  actionLabel,
}: HeroScrollStoryProps) {
  const runwayRef = useRef<HTMLElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const isCompactViewport = useSyncExternalStore(
    subscribeCompactViewport,
    getCompactViewportSnapshot,
    getServerCompactSnapshot,
  );

  const staticMode = Boolean(prefersReducedMotion) || isCompactViewport;
  const [activeScene, setActiveScene] = useState(0);

  const { scrollYProgress } = useScroll({
    target: runwayRef,
    offset: ['start start', 'end end'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    mass: 0.35,
  });

  useMotionValueEvent(smoothProgress, 'change', (v) => {
    const next =
      v < 0.16 ? 0 : v < 0.36 ? 1 : v < 0.56 ? 2 : v < 0.78 ? 3 : 4;
    setActiveScene((prev) => (prev === next ? prev : next));
  });

  // Scene 1 (0 - 15%): Ambient 3D geometric blocks & workspace frame shell
  const stageRotateX = useTransform(
    smoothProgress,
    [0, 0.5, 0.88, 1],
    [9, 6, 2, 0],
  );
  const stageRotateY = useTransform(
    smoothProgress,
    [0, 0.45, 0.88, 1],
    [-11, -7, -2, 0],
  );
  const ambientGlowScale = useTransform(
    smoothProgress,
    [0, 0.5, 1],
    [0.92, 1.08, 1],
  );
  const introHintOpacity = useTransform(smoothProgress, [0, 0.14], [1, 0]);
  const introHintY = useTransform(smoothProgress, [0, 0.14], [0, -18]);
  const prismFloatY = useTransform(smoothProgress, [0, 0.5, 1], [0, -22, -8]);

  // Scene 2 (15 - 35%): Request Ticket Card glides in from outside right
  const ticketOpacity = useTransform(smoothProgress, [0.11, 0.23], [0, 1]);
  const ticketX = useTransform(
    smoothProgress,
    [0.11, 0.26, 0.82, 1],
    [88, 0, 0, 0],
  );
  const ticketY = useTransform(
    smoothProgress,
    [0.11, 0.26, 0.42, 0.82, 1],
    [48, 0, -14, -18, -14],
  );
  const ticketScale = useTransform(
    smoothProgress,
    [0.11, 0.26, 0.58, 0.85, 1],
    [0.92, 1, 0.96, 0.98, 1],
  );

  // Scene 3 (35 - 55%): Connection conduit + Technician Assignment Card
  const connectorOpacity = useTransform(smoothProgress, [0.31, 0.38], [0, 1]);
  const connectorLength = useTransform(smoothProgress, [0.32, 0.48], [0, 1]);

  const assignOpacity = useTransform(smoothProgress, [0.34, 0.46], [0, 1]);
  const assignX = useTransform(
    smoothProgress,
    [0.34, 0.48, 0.84, 1],
    [-64, 0, 0, 0],
  );
  const assignY = useTransform(
    smoothProgress,
    [0.34, 0.48, 0.84, 1],
    [42, 0, -4, 0],
  );
  const assignScale = useTransform(
    smoothProgress,
    [0.34, 0.48, 0.78, 1],
    [0.93, 1, 0.98, 1],
  );

  // Scene 4 (55 - 75%): Progress Tracking + Scroll-driven SLA Monitoring bar
  const slaCardOpacity = useTransform(smoothProgress, [0.53, 0.65], [0, 1]);
  const slaCardY = useTransform(smoothProgress, [0.53, 0.67, 1], [54, 0, 0]);
  const slaBarScaleX = useTransform(smoothProgress, [0.56, 0.78], [0.18, 1]);

  // Scene 5 (75 - 100%): Resolution Convergence & Workspace Header Reveal
  const workspaceChromeOpacity = useTransform(
    smoothProgress,
    [0.05, 0.22, 0.76, 0.9],
    [0.42, 0.68, 0.88, 1],
  );
  const resolutionOpacity = useTransform(smoothProgress, [0.75, 0.87], [0, 1]);
  const resolutionY = useTransform(smoothProgress, [0.75, 0.88], [28, 0]);
  const resolutionScale = useTransform(
    smoothProgress,
    [0.75, 0.88],
    [0.94, 1],
  );

  const railFillScaleX = useTransform(smoothProgress, [0, 1], [0.06, 1]);

  const jumpToScene = (ratio: number) => {
    const el = runwayRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const absoluteTop = window.scrollY + rect.top;
    const scrollableDistance = Math.max(0, el.offsetHeight - window.innerHeight);
    window.scrollTo({
      top: absoluteTop + scrollableDistance * ratio,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  };

  if (staticMode) {
    return (
      <section
        className="sd-hero-static"
        id="tong-quan"
        aria-labelledby="sd-hero-heading"
      >
        <div className="sd-hero-static-inner">
          <div className="sd-hero-copy">
            <div className="sd-eyebrow-row">
              <span className="sd-eyebrow">INTELLIGENT IT SUPPORT</span>
              <span className="sd-scene-pill">Nền tảng ITSM Tập trung</span>
            </div>
            <h1 id="sd-hero-heading">
              Hỗ trợ IT rõ ràng hơn, từ yêu cầu đầu tiên đến khi giải quyết.
            </h1>
            <p className="sd-hero-desc">
              SmartDesk kết nối nhân viên với đội ngũ IT trong một nền tảng
              thống nhất. Gửi yêu cầu, theo dõi tiến độ và phối hợp xử lý dễ
              dàng.
            </p>
            <div className="sd-hero-ctas">
              <Link to={destination} className="sd-btn-primary">
                <span>{actionLabel}</span>
                <ArrowRightOutlined />
              </Link>
              <a href="#nang-luc" className="sd-btn-secondary">
                Khám phá SmartDesk
              </a>
            </div>
          </div>

          <div
            className="sd-static-story-stack"
            aria-label="Minh họa hành trình xử lý yêu cầu trên SmartDesk"
          >
            <div className="sd-story-card is-static">
              <div className="sd-card-head">
                <span className="sd-card-icon is-blue">
                  <SendOutlined />
                </span>
                <div className="sd-card-title-group">
                  <span className="sd-card-code">INC-2026-0142 · Bước 1</span>
                  <strong>Gửi yêu cầu hỗ trợ IT</strong>
                </div>
                <span className="sd-badge is-blue">NEW → TRIAGED</span>
              </div>
              <p className="sd-card-body-text">
                Không thể kết nối VPN phân hệ nội bộ · Đã đính kèm bước kiểm tra
                nhanh từ Trợ lý AI.
              </p>
              <div className="sd-chip-row">
                <span className="sd-mini-chip">Danh mục: Hạ tầng Mạng</span>
                <span className="sd-mini-chip is-priority">Ưu tiên: P2</span>
              </div>
            </div>

            <div className="sd-story-card is-static">
              <div className="sd-card-head">
                <span className="sd-card-icon is-indigo">
                  <TeamOutlined />
                </span>
                <div className="sd-card-title-group">
                  <span className="sd-card-code">Điều phối · Bước 2</span>
                  <strong>Phân công Kỹ thuật viên phụ trách</strong>
                </div>
                <span className="sd-badge is-cyan">ASSIGNED</span>
              </div>
              <p className="sd-card-body-text">
                Nhóm Kỹ thuật Hạ tầng tiếp nhận yêu cầu dựa trên tải công việc
                thực tế và mức cam kết SLA.
              </p>
            </div>

            <div className="sd-story-card is-static">
              <div className="sd-card-head">
                <span className="sd-card-icon is-sky">
                  <ClockCircleOutlined />
                </span>
                <div className="sd-card-title-group">
                  <span className="sd-card-code">Theo dõi SLA · Bước 3</span>
                  <strong>Xử lý &amp; Giám sát tiến độ 24/7</strong>
                </div>
                <span className="sd-badge is-amber">IN_PROGRESS</span>
              </div>
              <div className="sd-sla-meter">
                <div className="sd-sla-meter-labels">
                  <span>Cam kết SLA P2 · Đúng hạn (ON_TRACK)</span>
                  <strong>Phản hồi trong 04 phút</strong>
                </div>
                <div className="sd-sla-track">
                  <div
                    className="sd-sla-fill"
                    style={{ transform: 'scaleX(0.84)' }}
                  />
                </div>
              </div>
            </div>

            <div className="sd-resolution-banner is-static">
              <CheckCircleFilled className="sd-res-icon" />
              <div>
                <strong>RESOLVED · Yêu cầu đã được giải quyết đúng hạn</strong>
                <span>
                  Ghi nhận giải pháp khắc phục, đồng bộ SLA và lưu vết Audit Log.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const currentMeta = STORY_SCENES[activeScene] ?? STORY_SCENES[0];

  return (
    <section
      ref={runwayRef}
      className="sd-hero-runway"
      id="tong-quan"
      aria-labelledby="sd-hero-heading"
    >
      <div className="sd-hero-sticky">
        <div className="sd-hero-bg-decor" aria-hidden="true">
          <motion.div
            className="sd-hero-orb is-primary"
            style={{ scale: ambientGlowScale }}
          />
          <div className="sd-hero-orb is-secondary" />
          <div className="sd-hero-grid-mesh" />
        </div>

        <div className="sd-hero-container">
          {/* Cột trái: Nội dung giới thiệu, CTA và thanh điều hướng phân cảnh */}
          <div className="sd-hero-copy">
            <div className="sd-eyebrow-row">
              <span className="sd-eyebrow">INTELLIGENT IT SUPPORT</span>
              <span className="sd-scene-pill" aria-live="polite">
                {currentMeta.code} / 05 · {currentMeta.label}
              </span>
            </div>

            <h1 id="sd-hero-heading">
              Hỗ trợ IT rõ ràng hơn, từ yêu cầu đầu tiên đến khi giải quyết.
            </h1>

            <p className="sd-hero-desc">
              SmartDesk kết nối nhân viên với đội ngũ IT trong một nền tảng
              thống nhất. Gửi yêu cầu, theo dõi tiến độ và phối hợp xử lý dễ
              dàng.
            </p>

            <div className="sd-hero-ctas">
              <Link to={destination} className="sd-btn-primary">
                <span>{actionLabel}</span>
                <ArrowRightOutlined />
              </Link>
              <a href="#nang-luc" className="sd-btn-secondary">
                Khám phá SmartDesk
              </a>
            </div>

            <div
              className="sd-story-rail"
              aria-label="Tiến độ câu chuyện vận hành SmartDesk"
            >
              <div className="sd-story-rail-track" aria-hidden="true">
                <motion.div
                  className="sd-story-rail-fill"
                  style={{ scaleX: railFillScaleX }}
                />
              </div>
              <div className="sd-story-steps-nav">
                {STORY_SCENES.map((scene) => {
                  const isCurrent = scene.index === activeScene;
                  const isPassed = scene.index < activeScene;
                  return (
                    <button
                      key={scene.code}
                      type="button"
                      onClick={() => jumpToScene(scene.targetRatio)}
                      className={`sd-story-step-btn${isCurrent ? ' is-active' : ''}${isPassed ? ' is-passed' : ''}`}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      <span className="sd-step-num">{scene.code}</span>
                      <span className="sd-step-lbl">{scene.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="sd-story-caption">{currentMeta.caption}</p>
            </div>
          </div>

          {/* Cột phải: Sân khấu 3D Floating Workspace điều khiển theo cuộn trang */}
          <div className="sd-stage-perspective" aria-hidden="true">
            <motion.div
              className="sd-stage-3d"
              style={{
                rotateX: stageRotateX,
                rotateY: stageRotateY,
              }}
            >
              {/* Khối 3D trang trí ở Scene 1 */}
              <motion.div
                className="sd-floating-prism is-top-right"
                style={{ y: prismFloatY }}
              >
                <RobotOutlined />
                <span>AI Triage Ready</span>
              </motion.div>

              <motion.div
                className="sd-floating-prism is-bottom-left"
                style={{ y: prismFloatY }}
              >
                <SafetyCertificateOutlined />
                <span>RBAC &amp; SLA 24/7</span>
              </motion.div>

              {/* Khung nền Workspace hé lộ dần và hội tụ hoàn chỉnh ở Scene 5 */}
              <motion.div
                className="sd-workspace-shell"
                style={{ opacity: workspaceChromeOpacity }}
              >
                <div className="sd-ws-topbar">
                  <div className="sd-ws-dots">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="sd-ws-title">
                    <CustomerServiceOutlined />
                    <span>SmartDesk Unified Service Workspace</span>
                  </div>
                  <span className="sd-ws-live-pill">
                    <span className="sd-live-pulse" />
                    Trực tuyến
                  </span>
                </div>

                {/* Gợi ý mở đầu ở Scene 1 (0 - 15%) khi chưa hiện các card chính */}
                <motion.div
                  className="sd-scene1-placeholder"
                  style={{ opacity: introHintOpacity, y: introHintY }}
                >
                  <div className="sd-cube-cluster">
                    <div className="sd-iso-tile is-main">
                      <ThunderboltOutlined />
                    </div>
                    <div className="sd-iso-tile is-sub-a">
                      <SendOutlined />
                    </div>
                    <div className="sd-iso-tile is-sub-b">
                      <DesktopOutlined />
                    </div>
                  </div>
                  <strong>Cuộn trang để theo dõi vòng đời xử lý Ticket</strong>
                  <span>
                    Các lớp giao diện Requester, Điều phối viên và SLA sẽ xuất
                    hiện theo từng bước vận hành.
                  </span>
                </motion.div>
              </motion.div>

              {/* SCENE 2 (15 - 35%): Card Gửi yêu cầu hỗ trợ (Requester Ticket) */}
              <motion.div
                className="sd-story-card sd-layer-ticket"
                style={{
                  opacity: ticketOpacity,
                  x: ticketX,
                  y: ticketY,
                  scale: ticketScale,
                }}
              >
                <div className="sd-card-head">
                  <span className="sd-card-icon is-blue">
                    <SendOutlined />
                  </span>
                  <div className="sd-card-title-group">
                    <span className="sd-card-code">
                      REQUESTER · INC-2026-0142
                    </span>
                    <strong>Không thể kết nối VPN phân hệ nội bộ</strong>
                  </div>
                  <span className="sd-badge is-blue">NEW → TRIAGED</span>
                </div>
                <div className="sd-chip-row">
                  <span className="sd-mini-chip">Danh mục: Mạng &amp; VPN</span>
                  <span className="sd-mini-chip">
                    Thiết bị: Laptop Kế toán (VERIFIED)
                  </span>
                  <span className="sd-mini-chip is-priority">
                    Ưu tiên: P2 · Cao
                  </span>
                </div>
              </motion.div>

              {/* ĐƯỜNG DẪN KẾTỐI REQUESTER -> TECHNICIAN (Scene 3) */}
              <motion.svg
                className="sd-routing-svg"
                viewBox="0 0 420 74"
                fill="none"
                style={{ opacity: connectorOpacity }}
              >
                <path
                  d="M 76 8 C 76 42, 336 30, 336 66"
                  stroke="#dbeafe"
                  strokeWidth="2.5"
                  strokeDasharray="5 5"
                />
                <motion.path
                  d="M 76 8 C 76 42, 336 30, 336 66"
                  stroke="url(#sdRouteGrad)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  style={{ pathLength: connectorLength }}
                />
                <defs>
                  <linearGradient
                    id="sdRouteGrad"
                    x1="76"
                    y1="8"
                    x2="336"
                    y2="66"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#2563eb" />
                    <stop offset="1" stopColor="#0ea5e9" />
                  </linearGradient>
                </defs>
              </motion.svg>

              {/* SCENE 3 (35 - 55%): Card Phân công & Tiếp nhận của Technician */}
              <motion.div
                className="sd-story-card sd-layer-assign"
                style={{
                  opacity: assignOpacity,
                  x: assignX,
                  y: assignY,
                  scale: assignScale,
                }}
              >
                <div className="sd-card-head">
                  <span className="sd-card-icon is-indigo">
                    <TeamOutlined />
                  </span>
                  <div className="sd-card-title-group">
                    <span className="sd-card-code">
                      DISPATCH &amp; TECHNICIAN
                    </span>
                    <strong>Nhóm Kỹ thuật Hạ tầng Mạng tiếp nhận</strong>
                  </div>
                  <span className="sd-badge is-cyan">ASSIGNED</span>
                </div>
                <div className="sd-assign-meta">
                  <span>Tải hiện tại: 02 Ticket đang mở</span>
                  <span>·</span>
                  <span>Hạn phản hồi đầu tiên: 60 phút</span>
                </div>
              </motion.div>

              {/* SCENE 4 (55 - 75%): Card Tiến độ xử lý & Giám sát SLA theo cuộn trang */}
              <motion.div
                className="sd-story-card sd-layer-sla"
                style={{
                  opacity: slaCardOpacity,
                  y: slaCardY,
                }}
              >
                <div className="sd-card-head">
                  <span className="sd-card-icon is-sky">
                    <ClockCircleOutlined />
                  </span>
                  <div className="sd-card-title-group">
                    <span className="sd-card-code">
                      PROGRESS &amp; SLA MONITORING
                    </span>
                    <strong>Đang xử lý &amp; Hỗ trợ từ xa trực tiếp</strong>
                  </div>
                  <span className="sd-badge is-amber">IN_PROGRESS</span>
                </div>

                <div className="sd-mini-timeline">
                  <span className="is-done">✓ Phản hồi đầu (04p)</span>
                  <span className="is-done">✓ Chấp thuận phiên Agent</span>
                  <span className="is-current">● Kiểm tra cấu hình DNS/VPN</span>
                </div>

                <div className="sd-sla-meter">
                  <div className="sd-sla-meter-labels">
                    <span>Tiến độ xử lý trong cam kết SLA (ON_TRACK)</span>
                    <strong>Còn 06h 42p</strong>
                  </div>
                  <div className="sd-sla-track">
                    <motion.div
                      className="sd-sla-fill"
                      style={{ scaleX: slaBarScaleX }}
                    />
                  </div>
                </div>
              </motion.div>

              {/* SCENE 5 (75 - 100%): Hoàn tất giải quyết & Hội tụ Workspace */}
              <motion.div
                className="sd-resolution-banner sd-layer-resolution"
                style={{
                  opacity: resolutionOpacity,
                  y: resolutionY,
                  scale: resolutionScale,
                }}
              >
                <CheckCircleFilled className="sd-res-icon" />
                <div className="sd-res-content">
                  <strong>
                    RESOLVED · Đã khắc phục sự cố &amp; Đạt chuẩn SLA (MET)
                  </strong>
                  <span>
                    Cập nhật chứng chỉ VPN hoàn tất · Đã đồng bộ biên bản xử lý
                    vào Ticket &amp; Nhật ký Audit.
                  </span>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
