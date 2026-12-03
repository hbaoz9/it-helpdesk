import { useEffect, useState } from 'react';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  LockOutlined,
  MailOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Form,
  Input,
  Typography,
} from 'antd';
import { Link, useNavigate } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import { ApiError } from '../shared/api/client';
import { useAuth } from '../shared/auth/useAuth';
import SmartDeskLogo from '../shared/components/SmartDeskLogo';
import './LoginPage.css';

const LOGIN_THEME = {
  token: {
    colorPrimary: '#09090b',
    colorBorder: '#d4d4d8',
    borderRadius: 6,
    controlHeightLG: 40,
    fontSize: 14,
  },
  components: {
    Input: {
      activeBorderColor: '#09090b',
      hoverBorderColor: '#a1a1aa',
      activeShadow: '0 0 0 2px rgba(9, 9, 11, 0.08)',
    },
  },
} as const;

interface LoginValues {
  email: string;
  password: string;
  remember: boolean;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const { user, loading, login, loadError } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (!loading && user) navigate(homePath(user.roles), { replace: true });
  }, [loading, user, navigate]);

  const submit = async ({ email, password, remember }: LoginValues) => {
    setSubmitting(true);
    setError(null);
    try {
      const signedIn = await login(email, password, remember);
      navigate(homePath(signedIn.roles), { replace: true });
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Không thể kết nối máy chủ. Vui lòng thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ConfigProvider theme={LOGIN_THEME}>
      <div className="login-page">
        <div className="login-top">
          <Link to="/">
            <ArrowLeftOutlined /> Về trang chủ
          </Link>
        </div>
        <div className="login-bezel">
          <div className="login-panel">
            <section className="login-story" aria-label="Giới thiệu SmartDesk">
              <div className="login-brand">
                <SmartDeskLogo size={40} variant="sidebar" />
                <span>
                  <strong>SmartDesk</strong>
                  <small>IT SERVICE OPS</small>
                </span>
              </div>
              <div className="login-story-copy">
                <h1>Luôn có người hỗ trợ khi bạn cần.</h1>
                <p>
                  Chẩn đoán AI, điều phối SLA, quản lý tài sản và hỗ trợ từ xa —
                  một mặt phẳng vận hành tập trung cho đội ngũ CNTT.
                </p>
              </div>
              <span className="login-story-caption">
                AN TOÀN · TẬP TRUNG · MINH BẠCH
              </span>
            </section>
            <section className="login-form-panel">
              <div className="login-form-wrap">
                <span className="login-eyebrow">AUTHENTICATION</span>
                <Typography.Title level={2}>Chào mừng quay lại</Typography.Title>
                <p className="login-description">
                  Sử dụng tài khoản do doanh nghiệp cấp để truy cập hệ thống.
                </p>
                {loadError && (
                  <Alert
                    type="warning"
                    showIcon
                    message="Không thể kiểm tra phiên đăng nhập"
                    description={loadError}
                    className="login-alert"
                  />
                )}
                {error && (
                  <Alert
                    type="error"
                    showIcon
                    message={error}
                    className="login-alert"
                  />
                )}
                <Form<LoginValues>
                  layout="vertical"
                  onFinish={submit}
                  initialValues={{ remember: false }}
                  requiredMark={false}
                >
                  <Form.Item
                    label="Email công việc"
                    name="email"
                    rules={[
                      { required: true, message: 'Vui lòng nhập email.' },
                      { type: 'email', message: 'Email không hợp lệ.' },
                    ]}
                  >
                    <Input
                      size="large"
                      prefix={<MailOutlined />}
                      autoComplete="username"
                      placeholder="ten@doanhnghiep.vn"
                    />
                  </Form.Item>
                  <Form.Item
                    label="Mật khẩu"
                    name="password"
                    rules={[
                      { required: true, message: 'Vui lòng nhập mật khẩu.' },
                    ]}
                  >
                    <Input.Password
                      size="large"
                      prefix={<LockOutlined />}
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu"
                    />
                  </Form.Item>
                  <div className="login-options">
                    <Form.Item name="remember" valuePropName="checked" noStyle>
                      <Checkbox>Ghi nhớ đăng nhập</Checkbox>
                    </Form.Item>
                    <Button
                      type="link"
                      onClick={() => setShowHelp((value) => !value)}
                    >
                      Quên mật khẩu?
                    </Button>
                  </div>
                  {showHelp && (
                    <Alert
                      type="info"
                      showIcon
                      message="Liên hệ Administrator của doanh nghiệp để được hỗ trợ khôi phục mật khẩu."
                      className="login-alert"
                    />
                  )}
                  <Button
                    type="primary"
                    htmlType="submit"
                    size="large"
                    block
                    loading={submitting}
                    className="login-submit-btn"
                  >
                    Đăng nhập <ArrowRightOutlined />
                  </Button>
                </Form>
                <p className="login-account-note">
                  Chưa có tài khoản? Liên hệ Administrator để được cấp quyền.
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
}
