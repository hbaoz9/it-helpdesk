import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import smartDeskLogoImg from '../../../assets/smartdesk-logo.png';
import type { LoginVisualState } from '../loginVisualState';

export interface LaptopScreenProps {
  visualState: LoginVisualState;
  typingPulse?: number;
}

interface ScreenStatusMeta {
  code: string;
  dotClass: string;
}

const STATUS_META: Record<LoginVisualState, ScreenStatusMeta> = {
  idle: { code: 'STANDBY', dotClass: 'is-sky' },
  'email-focus': { code: 'WELCOME', dotClass: 'is-sky' },
  'email-typing': { code: 'ACCOUNT INPUT', dotClass: 'is-active' },
  'email-ready': { code: 'ACCOUNT READY', dotClass: 'is-ok' },
  'password-focus': { code: 'SECURITY SHIELD', dotClass: 'is-shield' },
  'password-visible': { code: 'VISIBILITY MODE', dotClass: 'is-peek' },
  submitting: { code: 'VERIFYING', dotClass: 'is-active' },
  success: { code: 'AUTHORIZED', dotClass: 'is-ok' },
  error: { code: 'AUTH ALERT', dotClass: 'is-alert' },
};

export function LaptopScreen({
  visualState,
  typingPulse = 0,
}: LaptopScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const isSecurityFamily =
    visualState === 'password-focus' || visualState === 'password-visible';
  const statusMeta = STATUS_META[visualState];

  const transition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <div
      className={`il-screen-viewport is-state-${visualState}`}
      data-visual-state={visualState}
    >
      {/* Top glossy OS telemetry bar */}
      <div className="il-screen-topbar" aria-hidden="true">
        <span className="il-screen-os-brand">SmartDesk Workspace</span>
        <span className="il-screen-os-pill">
          <i className={`il-os-dot ${statusMeta.dotClass}`} />
          <span>{statusMeta.code}</span>
        </span>
      </div>

      {/* Security Privacy Curtain Overlay (activates smoothly in password states) */}
      <AnimatePresence>
        {isSecurityFamily && (
          <motion.div
            key="privacy-curtain"
            className={`il-privacy-curtain${visualState === 'password-visible' ? ' is-peeking' : ''}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: '-18%' }}
            animate={{ opacity: 1, y: '0%' }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: '-14%' }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
            }
            aria-hidden="true"
          >
            <div className="il-privacy-grid-lines" />
            {visualState === 'password-visible' && (
              <div className="il-peek-light-cone" />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main dynamic screen stage */}
      <div className="il-screen-stage">
        <AnimatePresence mode="wait">
          {visualState === 'idle' && (
            <motion.div
              key="idle"
              className="il-screen-card is-idle"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              transition={transition}
            >
              <div className="il-idle-logo-halo">
                <img
                  src={smartDeskLogoImg}
                  alt=""
                  width={68}
                  height={68}
                  className="il-idle-logo-img"
                />
              </div>
              <span className="il-idle-kicker">INTELLIGENT IT SUPPORT</span>
              <span className="il-idle-sub">Sẵn sàng kết nối phiên làm việc</span>
            </motion.div>
          )}

          {visualState === 'email-focus' && (
            <motion.div
              key="email-focus"
              className="il-screen-card"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={transition}
            >
              <div className="il-emblem-circle is-sky">
                <svg viewBox="0 0 24 24" fill="none" width="26" height="26" aria-hidden="true">
                  <circle cx="12" cy="8.2" r="3.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M5.5 19.2C6.9 16.2 9.2 14.8 12 14.8C14.8 14.8 17.1 16.2 18.5 19.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </div>
              <strong className="il-screen-title">
                Xin chào! Bạn đang sử dụng SmartDesk.
              </strong>
              <div className="il-mock-input-bar" aria-hidden="true">
                <span className="il-mock-placeholder">Nhập email doanh nghiệp</span>
                <span className="il-blinking-caret" />
              </div>
            </motion.div>
          )}

          {visualState === 'email-typing' && (
            <motion.div
              key="email-typing"
              className="il-screen-card"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={transition}
            >
              <motion.div
                className="il-emblem-circle is-sky"
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: typingPulse % 2 === 0 ? 1.05 : 0.98 }
                }
                transition={{ duration: 0.14 }}
              >
                <svg viewBox="0 0 24 24" fill="none" width="26" height="26" aria-hidden="true">
                  <rect x="3" y="5.5" width="18" height="13" rx="3" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M4.5 7.5L12 12.8L19.5 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </motion.div>
              <strong className="il-screen-title">Tài khoản đang được nhập...</strong>
              <div className="il-typing-pill" aria-hidden="true">
                <span className="il-typing-dot" />
                <span className="il-typing-dot" />
                <span className="il-typing-dot" />
                <span className="il-blinking-caret" />
              </div>
            </motion.div>
          )}

          {visualState === 'email-ready' && (
            <motion.div
              key="email-ready"
              className="il-screen-card"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              transition={transition}
            >
              <div className="il-emblem-circle is-ready">
                <svg viewBox="0 0 24 24" fill="none" width="26" height="26" aria-hidden="true">
                  <circle cx="10.5" cy="8.2" r="3.4" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M4.5 18.8C5.7 16.1 7.9 14.8 10.5 14.8C12 14.8 13.4 15.2 14.5 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="M15.2 13.6L17.1 15.5L20.5 12.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <strong className="il-screen-title">Tài khoản đã sẵn sàng</strong>
              <span className="il-screen-desc">
                Tiếp tục nhập mật khẩu để đăng nhập an toàn.
              </span>
            </motion.div>
          )}

          {visualState === 'password-focus' && (
            <motion.div
              key="password-focus"
              className="il-screen-card is-security"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.93, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -8 }}
              transition={transition}
            >
              <div className="il-shield-vault-wrap">
                <span className="il-shield-orbit" aria-hidden="true" />
                <div className="il-emblem-circle is-shield">
                  <svg viewBox="0 0 24 24" fill="none" width="28" height="28" aria-hidden="true">
                    <path
                      d="M12 3.2L19 6.2V11.6C19 16.1 16.05 19.8 12 21C7.95 19.8 5 16.1 5 11.6V6.2L12 3.2Z"
                      fill="currentColor"
                      fillOpacity="0.24"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                    <rect x="9.3" y="11" width="5.4" height="4.4" rx="1.2" fill="currentColor" />
                    <path d="M10.3 11V9.6C10.3 8.66 11.06 7.9 12 7.9C12.94 7.9 13.7 8.66 13.7 9.6V11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
              <strong className="il-screen-title">Secure Login</strong>
              <span className="il-screen-desc">
                Thông tin đăng nhập được bảo vệ.
              </span>
              <div className="il-masked-vault-dots" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
            </motion.div>
          )}

          {visualState === 'password-visible' && (
            <motion.div
              key="password-visible"
              className="il-screen-card is-security"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
              transition={transition}
            >
              <div className="il-emblem-circle is-peek">
                <svg viewBox="0 0 24 24" fill="none" width="28" height="28" aria-hidden="true">
                  <path
                    d="M2.6 12C4.5 7.9 7.9 5.5 12 5.5C16.1 5.5 19.5 7.9 21.4 12C19.5 16.1 16.1 18.5 12 18.5C7.9 18.5 4.5 16.1 2.6 12Z"
                    fill="currentColor"
                    fillOpacity="0.2"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <circle cx="12" cy="12" r="3" fill="currentColor" />
                </svg>
              </div>
              <strong className="il-screen-title">Đang hiển thị mật khẩu</strong>
              <span className="il-screen-desc">
                Chế độ kiểm tra ký tự — ẩn lại để bật lớp che bảo mật.
              </span>
            </motion.div>
          )}

          {visualState === 'submitting' && (
            <motion.div
              key="submitting"
              className="il-screen-card"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              transition={transition}
            >
              <div className="il-spinner-wrap" aria-hidden="true">
                <span className="il-spinner-ring" />
                <span className="il-spinner-core" />
              </div>
              <strong className="il-screen-title">
                Đang xác thực tài khoản...
              </strong>
              <span className="il-screen-desc">
                Đang kiểm tra phiên làm việc với máy chủ SmartDesk
              </span>
            </motion.div>
          )}

          {visualState === 'success' && (
            <motion.div
              key="success"
              className="il-screen-card is-success"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={transition}
            >
              <div className="il-emblem-circle is-success">
                <svg viewBox="0 0 24 24" fill="none" width="28" height="28" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
                  <motion.path
                    d="M8.4 12.2L10.9 14.7L15.8 9.6"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={prefersReducedMotion ? false : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.28, ease: 'easeOut' }}
                  />
                </svg>
              </div>
              <strong className="il-screen-title">Đăng nhập thành công</strong>
              <span className="il-screen-desc">
                Đang mở không gian làm việc của bạn...
              </span>
            </motion.div>
          )}

          {visualState === 'error' && (
            <motion.div
              key="error"
              className="il-screen-card is-error"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              transition={transition}
            >
              <div className="il-emblem-circle is-error">
                <svg viewBox="0 0 24 24" fill="none" width="28" height="28" aria-hidden="true">
                  <path
                    d="M12 4.2L20.4 18.8C20.8 19.5 20.3 20.4 19.5 20.4H4.5C3.7 20.4 3.2 19.5 3.6 18.8L12 4.2Z"
                    fill="currentColor"
                    fillOpacity="0.22"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <path d="M12 9.8V13.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="12" cy="16.9" r="1.1" fill="currentColor" />
                </svg>
              </div>
              <strong className="il-screen-title">Không thể đăng nhập</strong>
              <span className="il-screen-desc">
                Vui lòng xem chi tiết thông báo ở biểu mẫu bên cạnh.
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Diagonal glossy screen glass reflection */}
      <div className="il-screen-gloss" aria-hidden="true" />
    </div>
  );
}
