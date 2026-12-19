import type { ReactNode } from 'react';
import { ConfigProvider, theme } from 'antd';
import { lightDesignTokens } from './designTokens';

export default function AppProviders({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={{
    algorithm: theme.defaultAlgorithm,
    token: lightDesignTokens,
  }}>{children}</ConfigProvider>;
}
