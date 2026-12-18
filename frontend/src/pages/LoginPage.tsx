import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useReducedMotion } from 'motion/react';
import { Link, useNavigate } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import smartDeskLogoImg from '../assets/smartdesk-logo.png';
import { InteractiveLaptop } from '../components/auth/InteractiveLaptop/InteractiveLaptop';
import {
  LoginForm,
  type LoginValues,
} from '../components/auth/LoginForm/LoginForm';
import {
  resolveLoginVisualState,
  type ActiveLoginField,
  type LoginAuthStatus,
} from '../components/auth/loginVisualState';
import { ApiError } from '../shared/api/client';
import { useAuth } from '../shared/auth/useAuth';
import './LoginPage.css';

export default function LoginPage() {
  const navigate = useNavigate();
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
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!loading && user && !isSubmittingLoginRef.current) {
      navigate(homePath(user.roles), { replace: true });
    }
  }, [loading, user, navigate]);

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
    if (submitting) return;
    isSubmittingLoginRef.current = true;
    setSubmitting(true);
    setError(null);
    setAuthStatus('submitting');

    try {
      const signedIn = await login(email, password, remember);
      const destination = homePath(signedIn.roles);

      if (prefersReducedMotion) {
        navigate(destination, { replace: true });
        return;
      }

      setAuthStatus('success');
      redirectTimerRef.current = window.setTimeout(() => {
        navigate(destination, { replace: true });
      }, 420);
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
              <img
                src={smartDeskLogoImg}
                alt=""
                width={38}
                height={38}
                decoding="async"
                className="login-brand-logo-img"
              />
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
