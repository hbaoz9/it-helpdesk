import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { homePath } from '../../app/workspaces';
import { LaptopScreen } from './InteractiveLaptop/LaptopScreen';
import {
  resolveLoginVisualState,
  type LoginVisualInputs,
  type LoginVisualState,
} from './loginVisualState';

const BASE_INPUT: LoginVisualInputs = {
  authStatus: 'idle',
  activeField: null,
  isEmailTyping: false,
  hasEmailValue: false,
  passwordVisible: false,
  returnedFromPeekToSecurity: false,
  hasInitialLoadError: false,
  hasUserInteracted: false,
};

describe('Interactive Laptop Login visual state machine', () => {
  it('transitions cleanly across idle, email focus, typing, and ready states', () => {
    expect(resolveLoginVisualState(BASE_INPUT)).toBe('idle');

    expect(
      resolveLoginVisualState({ ...BASE_INPUT, activeField: 'email' }),
    ).toBe('email-focus');

    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        activeField: 'email',
        isEmailTyping: true,
        hasEmailValue: true,
      }),
    ).toBe('email-typing');

    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        activeField: null,
        isEmailTyping: false,
        hasEmailValue: true,
      }),
    ).toBe('email-ready');
  });

  it('switches between Security Mode and Peek Mode on password focus and eye toggle', () => {
    expect(
      resolveLoginVisualState({ ...BASE_INPUT, activeField: 'password' }),
    ).toBe('password-focus');

    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        activeField: 'password',
        passwordVisible: true,
      }),
    ).toBe('password-visible');

    // Hiding password returns laptop to Security Mode even if toggle button stole focus
    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        activeField: null,
        passwordVisible: false,
        returnedFromPeekToSecurity: true,
      }),
    ).toBe('password-focus');
  });

  it('prioritizes real submitting, success, error, and initial session 502 loadError states', () => {
    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        authStatus: 'submitting',
        activeField: 'password',
      }),
    ).toBe('submitting');

    expect(
      resolveLoginVisualState({ ...BASE_INPUT, authStatus: 'success' }),
    ).toBe('success');

    expect(
      resolveLoginVisualState({ ...BASE_INPUT, authStatus: 'error' }),
    ).toBe('error');

    // Initial session verification error (e.g. 502 Bad Gateway) alerts before user interacts
    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        hasInitialLoadError: true,
        hasUserInteracted: false,
      }),
    ).toBe('error');

    // Once user starts typing/focusing, laptop follows their input
    expect(
      resolveLoginVisualState({
        ...BASE_INPUT,
        activeField: 'email',
        hasInitialLoadError: true,
        hasUserInteracted: true,
      }),
    ).toBe('email-focus');
  });

  it('renders dedicated screen UI for every visual state without exposing credentials', () => {
    const expectations: ReadonlyArray<[LoginVisualState, string]> = [
      ['idle', 'INTELLIGENT IT SUPPORT'],
      ['email-focus', 'Xin chào! Bạn đang sử dụng SmartDesk.'],
      ['email-typing', 'Tài khoản đang được nhập...'],
      ['email-ready', 'Tài khoản đã sẵn sàng'],
      ['password-focus', 'Secure Login'],
      ['password-visible', 'Đang hiển thị mật khẩu'],
      ['submitting', 'Đang xác thực tài khoản...'],
      ['success', 'Đăng nhập thành công'],
      ['error', 'Không thể đăng nhập'],
    ];

    for (const [state, expectedText] of expectations) {
      const html = renderToStaticMarkup(<LaptopScreen visualState={state} />);
      expect(html).toContain(expectedText);
    }

    const securityHtml = renderToStaticMarkup(
      <LaptopScreen visualState="password-focus" />,
    );
    expect(securityHtml).toContain('Thông tin đăng nhập được bảo vệ.');
  });

  it('preserves post-login redirect destinations for all four SmartDesk roles', () => {
    expect(homePath(['REQUESTER'])).toBe('/requester');
    expect(homePath(['TECHNICIAN'])).toBe('/technician');
    expect(homePath(['SUPERVISOR'])).toBe('/supervisor');
    expect(homePath(['ADMIN'])).toBe('/admin');
  });
});
