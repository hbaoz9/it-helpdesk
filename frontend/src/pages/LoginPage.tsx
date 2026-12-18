import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Result } from 'antd';
import { useReducedMotion } from 'motion/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import { InteractiveLaptop } from '../components/auth/InteractiveLaptop/InteractiveLaptop';
import {
  LoginForm,
  type LoginValues,
} from '../components/auth/LoginForm/LoginForm';
import { loginDestination } from '../components/auth/loginDestination';
import {
  resolveLoginVisualState,
  type ActiveLoginField,
  type LoginAuthStatus,
} from '../components/auth/loginVisualState';
import { ApiError } from '../shared/api/client';
import { useAuth } from '../shared/auth/useAuth';
import BrandMark from '../shared/layout/BrandMark';
import './LoginPage.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const { user, loading, login, loadError } = useAuth();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<LoginAuthStatus>('idle');
  const [activeField, setActiveField] = useState<ActiveLoginField>(null);
  const [isEmailTyping, setIsEmailTyping] = useState(false);
  const [hasEmailValue, setHasEmailValue] = useState(false);
  const [typingPulse, setTypingPulse] = useState(0);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [returnedFromPeekToSecurity, setReturnedFromPeekToSecurity] =
    useState(false);
  const [hasUserInteracted, setHasUserInteracted] = useState(false);

  const isSubmittingLoginRef = useRef(false);
  const destination = user ? loginDestination(user.roles, search) : null;

  useEffect(() => {
    if (loading || !destination) return;
    if (isSubmittingLoginRef.current && authStatus !== 'success') return;

    const goToDestination = () => navigate(destination, { replace: true });
    if (authStatus !== 'success' || prefersReducedMotion) {
      goToDestination();
      return;
    }

    const timer = window.setTimeout(goToDestination, 420);
    return () => window.clearTimeout(timer);
  }, [authStatus, destination, loading, navigate, prefersReducedMotion]);

  const clearTransientErrorState = useCallback(() => {
    setHasUserInteracted(true);
    setAuthStatus((prev) => (prev === 'error' ? 'idle' : prev));
  }, []);

  const handleEmailFocus = useCallback(() => {
    clearTransientErrorState();
    setActiveField('email');
    setIsEmailTyping(false);
    setReturnedFromPeekToSecurity(false);
  }, [clearTransientErrorState]);

  const handleEmailBlur = useCallback(() => {
    setActiveField((prev) => (prev === 'email' ? null : prev));
    setIsEmailTyping(false);
  }, []);

  const handleEmailChange = useCallback(
    (hasValue: boolean) => {
      clearTransientErrorState();
      setActiveField('email');
      setHasEmailValue(hasValue);
      setIsEmailTyping(hasValue);
      setTypingPulse((prev) => (prev + 1) % 1000);
    },
    [clearTransientErrorState],
  );

  const handlePasswordFocus = useCallback(() => {
    clearTransientErrorState();
    setActiveField('password');
    setIsEmailTyping(false);
  }, [clearTransientErrorState]);

  const handlePasswordBlur = useCallback(() => {
    setActiveField((prev) => (prev === 'password' ? null : prev));
    setReturnedFromPeekToSecurity(false);
  }, []);

  const handlePasswordChange = useCallback(() => {
    clearTransientErrorState();
    setActiveField('password');
  }, [clearTransientErrorState]);

  const handlePasswordVisibilityChange = useCallback(
    (visible: boolean) => {
      clearTransientErrorState();
      setPasswordVisible(visible);
      setReturnedFromPeekToSecurity(!visible);
    },
    [clearTransientErrorState],
  );

  const submit = async ({ email, password, remember }: LoginValues) => {
    if (isSubmittingLoginRef.current) return;
    isSubmittingLoginRef.current = true;
    setSubmitting(true);
    setError(null);
    setAuthStatus('submitting');

    try {
      await login(email, password, remember);
      setAuthStatus('success');
    } catch (cause) {
      isSubmittingLoginRef.current = false;
      setAuthStatus('error');
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Không thể kết nối máy chủ. Vui lòng thử lại.',
      );
      setSubmitting(false);
    }
  };

  const visualState = resolveLoginVisualState({
    authStatus,
    activeField,
    isEmailTyping,
    hasEmailValue,
    passwordVisible,
    returnedFromPeekToSecurity,
    hasInitialLoadError: Boolean(loadError),
    hasUserInteracted,
  });

  if (user && destination === null) {
    return <Result status="403" title="Không có quyền báo sự cố"
      subTitle="Tài khoản này không có vai trò Người yêu cầu."
      extra={<Button onClick={() => navigate(homePath(user.roles), { replace: true })}>Về workspace của tôi</Button>} />;
  }

  return (
    <div className="login-page">
      <div className="login-top">
        <Link to="/" className="login-back-link">
          <ArrowLeftOutlined />
          <span>Về trang chủ</span>
        </Link>
      </div>

      <main className="login-panel">
        {/* LEFT PANEL (52%) — Branding, Interactive 3D Laptop & Concise Value Copy */}
        <section className="login-story" aria-label="Giới thiệu SmartDesk">
          <div className="login-brand">
            <span className="login-brand-logo-wrap" aria-hidden="true">
              <BrandMark size={38} className="login-brand-logo-img" />
            </span>
            <span className="login-brand-text">
              <strong>SmartDesk</strong>
              <small>INTELLIGENT IT SUPPORT</small>
            </span>
          </div>

          <div className="login-laptop-stage">
            <InteractiveLaptop
              visualState={visualState}
              typingPulse={typingPulse}
            />
          </div>

          <div className="login-story-copy">
            <h1>Luôn có người hỗ trợ khi bạn cần.</h1>
            <p>
              Hỗ trợ IT thông minh, kết nối nhân viên và đội ngũ kỹ thuật trên
              một nền tảng thống nhất.
            </p>
          </div>
        </section>

        {/* RIGHT PANEL (48%) — Enterprise Authentication Form */}
        <section className="login-form-panel" aria-label="Biểu mẫu đăng nhập">
          <LoginForm
            submitting={submitting}
            error={error}
            loadError={loadError}
            passwordVisible={passwordVisible}
            onSubmit={submit}
            onEmailFocus={handleEmailFocus}
            onEmailBlur={handleEmailBlur}
            onEmailChange={handleEmailChange}
            onPasswordFocus={handlePasswordFocus}
            onPasswordBlur={handlePasswordBlur}
            onPasswordChange={handlePasswordChange}
            onPasswordVisibilityChange={handlePasswordVisibilityChange}
          />
        </section>
      </main>
    </div>
  );
}
