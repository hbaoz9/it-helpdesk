import type { ReactNode } from 'react';
import { ConfigProvider, theme } from 'antd';

export default function AppProviders({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={{
    algorithm: theme.defaultAlgorithm,
    token: {
      colorPrimary: '#0866f5', colorInfo: '#0866f5', colorSuccess: '#16a34a',
      colorWarning: '#d97706', colorError: '#dc2626', colorText: '#172b4d',
      colorBgLayout: '#f8fafc', colorBorderSecondary: '#e2e8f0',
      borderRadius: 10, fontFamily: 'Inter, Segoe UI, Arial, sans-serif',
    },
  }}>{children}</ConfigProvider>;
}
