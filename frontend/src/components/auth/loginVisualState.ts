export type LoginVisualState =
  | 'idle'
  | 'email-focus'
  | 'email-typing'
  | 'email-ready'
  | 'password-focus'
  | 'password-visible'
  | 'submitting'
  | 'success'
  | 'error';

export type ActiveLoginField = 'email' | 'password' | null;

export type LoginAuthStatus = 'idle' | 'submitting' | 'success' | 'error';

export interface LoginVisualInputs {
  authStatus: LoginAuthStatus;
  activeField: ActiveLoginField;
  isEmailTyping: boolean;
  hasEmailValue: boolean;
  passwordVisible: boolean;
  returnedFromPeekToSecurity: boolean;
  hasInitialLoadError?: boolean;
  hasUserInteracted?: boolean;
}

/**
 * Pure UI state resolver for the Interactive 3D Laptop.
 * Never receives plaintext email or password values.
 */
export function resolveLoginVisualState({
  authStatus,
  activeField,
  isEmailTyping,
  hasEmailValue,
  passwordVisible,
  returnedFromPeekToSecurity,
  hasInitialLoadError = false,
  hasUserInteracted = false,
}: LoginVisualInputs): LoginVisualState {
  if (authStatus === 'submitting') return 'submitting';
  if (authStatus === 'success') return 'success';
  if (authStatus === 'error') return 'error';

  if (hasInitialLoadError && !hasUserInteracted && activeField === null) {
    return 'error';
  }

  if (passwordVisible) return 'password-visible';

  if (activeField === 'password' || returnedFromPeekToSecurity) {
    return 'password-focus';
  }

  if (activeField === 'email') {
    return isEmailTyping ? 'email-typing' : 'email-focus';
  }

  if (hasEmailValue) return 'email-ready';

  return 'idle';
}
