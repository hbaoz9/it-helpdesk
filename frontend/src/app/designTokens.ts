import type { CSSProperties } from 'react';
import type { ThemeConfig } from 'antd';

const colors = {
  canvas: '#F4F6F9',
  surface: '#FFFFFF',
  text: '#172B4D',
  secondary: '#475569',
  primary: '#1555BF',
  primaryTint: '#EAF1FC',
  border: '#CBD5E1',
  success: '#166534',
  warning: '#92400E',
  error: '#B91C1C',
};

const font = 'Inter, Segoe UI, Arial, sans-serif';
const controlRadius = 6;
const surfaceRadius = 8;

export const lightDesignTokens: ThemeConfig['token'] = {
  colorPrimary: colors.primary,
  colorInfo: colors.primary,
  colorSuccess: colors.success,
  colorWarning: colors.warning,
  colorError: colors.error,
  colorText: colors.text,
  colorTextSecondary: colors.secondary,
  colorBgLayout: colors.canvas,
  colorBgContainer: colors.surface,
  colorBorder: colors.border,
  borderRadius: controlRadius,
  borderRadiusLG: surfaceRadius,
  fontFamily: font,
  fontSize: 14,
};

export const shellTokenStyle = {
  '--sd-canvas': colors.canvas,
  '--sd-surface': colors.surface,
  '--sd-text': colors.text,
  '--sd-secondary': colors.secondary,
  '--sd-brand': colors.primary,
  '--sd-brand-tint': colors.primaryTint,
  '--sd-border': colors.border,
  '--sd-font': font,
  '--sd-control-radius': `${controlRadius}px`,
  '--sd-surface-radius': `${surfaceRadius}px`,
  '--sd-space-1': '4px',
  '--sd-space-2': '8px',
  '--sd-space-3': '12px',
  '--sd-space-4': '16px',
  '--sd-space-6': '24px',
  '--sd-space-8': '32px',
  '--sd-header-height': '56px',
} as CSSProperties;
