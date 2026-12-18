import { useState } from 'react';
import {
  ArrowRightOutlined,
  LockOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Alert, Button, Checkbox, Form, Input } from 'antd';
import './LoginForm.css';

export interface LoginValues {
  email: string;
  password: string;
  remember: boolean;
}

export interface LoginFormProps {
  submitting: boolean;
  error: string | null;
  loadError: string | null;
  passwordVisible: boolean;
  onSubmit: (values: LoginValues) => void | Promise<void>;
  onEmailFocus: () => void;
  onEmailBlur: () => void;
  onEmailChange: (hasValue: boolean) => void;
  onPasswordFocus: () => void;
  onPasswordBlur: () => void;
  onPasswordChange: () => void;
  onPasswordVisibilityChange: (visible: boolean) => void;
}

export function LoginForm({
  submitting,
  error,
  loadError,
  passwordVisible,
  onSubmit,
  onEmailFocus,
  onEmailBlur,
  onEmailChange,
  onPasswordFocus,
  onPasswordBlur,
  onPasswordChange,
  onPasswordVisibilityChange,
}: LoginFormProps) {
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div className="lf-wrap">
      <div className="lf-header">
        <span className="lf-eyebrow">ĐĂNG NHẬP</span>
        <h2 className="lf-title">Chào mừng quay lại</h2>
        <p className="lf-description">
          Sử dụng tài khoản do doanh nghiệp cấp để truy cập hệ thống.
        </p>
      </div>

      {loadError && (
        <Alert
          type="warning"
          showIcon
          message="Không thể kiểm tra phiên đăng nhập"
          description={loadError}
          className="lf-alert"
        />
      )}

      {error && (
        <Alert type="error" showIcon message={error} className="lf-alert" />
      )}

      <Form<LoginValues>
        layout="vertical"
        onFinish={onSubmit}
        initialValues={{ remember: false }}
        requiredMark={false}
        className="lf-form"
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
            onFocus={onEmailFocus}
            onBlur={onEmailBlur}
            onChange={(event) =>
              onEmailChange(event.target.value.trim().length > 0)
            }
          />
        </Form.Item>

        <Form.Item
          label="Mật khẩu"
          name="password"
          rules={[{ required: true, message: 'Vui lòng nhập mật khẩu.' }]}
        >
          <Input.Password
            size="large"
            prefix={<LockOutlined />}
            autoComplete="current-password"
            placeholder="Nhập mật khẩu"
            visibilityToggle={{
              visible: passwordVisible,
              onVisibleChange: onPasswordVisibilityChange,
            }}
            onFocus={onPasswordFocus}
            onBlur={onPasswordBlur}
            onChange={onPasswordChange}
          />
        </Form.Item>

        <div className="lf-options">
          <Form.Item name="remember" valuePropName="checked" noStyle>
            <Checkbox>Ghi nhớ đăng nhập</Checkbox>
          </Form.Item>
          <Button
            type="link"
            className="lf-forgot-btn"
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
            className="lf-alert"
          />
        )}

        <Button
          type="primary"
          htmlType="submit"
          size="large"
          block
          loading={submitting}
          className="lf-submit-btn"
        >
          <span>Đăng nhập</span>
          <ArrowRightOutlined />
        </Button>
      </Form>

      <div className="lf-footer-note">
        <SafetyCertificateOutlined aria-hidden="true" className="lf-note-icon" />
        <p className="lf-account-note">
          Chưa có tài khoản? Liên hệ <strong>Administrator</strong> để được cấp
          quyền.
        </p>
      </div>
    </div>
  );
}

export default LoginForm;
