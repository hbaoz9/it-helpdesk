import { useEffect, useState } from 'react';
import { CodeOutlined, UnorderedListOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Col,
  ConfigProvider,
  Form,
  Input,
  Row,
  Select,
  message,
} from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { createTicket, getCategories } from '../../shared/api/tickets';
import type {
  Category,
  ImpactLevel,
  UrgencyLevel,
  AssetTicketSearchRecord,
} from '../../shared/api/types';
import { useAuth } from '../../shared/auth/useAuth';
import { searchAssetsForTicket } from '../../shared/api/assets';
import SmartDeskLogo from '../../shared/components/SmartDeskLogo';
import './CreateTicketPage.css';

const CREATE_TICKET_THEME = {
  token: {
    colorPrimary: '#18181b',
    colorBorder: '#d4d4d8',
    colorText: '#18181b',
    colorTextPlaceholder: '#a1a1aa',
    colorBgContainer: '#ffffff',
    colorBgContainerDisabled: '#f4f4f5',
    borderRadius: 6,
    borderRadiusLG: 6,
    controlHeight: 40,
    controlHeightLG: 40,
    fontSize: 14,
    controlOutline: 'rgba(24, 24, 27, 0.08)',
    controlOutlineWidth: 2,
  },
  components: {
    Input: {
      activeBorderColor: '#18181b',
      hoverBorderColor: '#a1a1aa',
      activeShadow: '0 0 0 2px rgba(24, 24, 27, 0.08)',
      paddingInline: 12,
      paddingInlineLG: 12,
    },
    Select: {
      activeBorderColor: '#18181b',
      hoverBorderColor: '#a1a1aa',
      activeOutlineColor: 'rgba(24, 24, 27, 0.08)',
      optionSelectedBg: '#f4f4f5',
      optionActiveBg: '#fafafa',
      optionSelectedFontWeight: 500,
    },
  },
} as const;

const PRIORITY_MATRIX: Record<ImpactLevel, Record<UrgencyLevel, 'P1' | 'P2' | 'P3' | 'P4'>> = {
  HIGH: { LOW: 'P3', MEDIUM: 'P2', HIGH: 'P1' },
  MEDIUM: { LOW: 'P4', MEDIUM: 'P3', HIGH: 'P2' },
  LOW: { LOW: 'P4', MEDIUM: 'P4', HIGH: 'P3' },
};

const SLA_TARGETS: Record<'P1' | 'P2' | 'P3' | 'P4', { label: string; target: string }> = {
  P1: { label: 'P1 · Critical', target: 'Phản hồi 15p · Xử lý 4h' },
  P2: { label: 'P2 · High', target: 'Phản hồi 1h · Xử lý 8h' },
  P3: { label: 'P3 · Normal', target: 'Phản hồi 4h · Xử lý 24h' },
  P4: { label: 'P4 · Low', target: 'Phản hồi 8h · Xử lý 72h' },
};

interface FormValues {
  title: string;
  categoryId: string;
  impact: ImpactLevel;
  urgency: UrgencyLevel;
  description: string;
  assetId?: string;
}

const impactOptions = [
  { value: 'LOW', label: 'Một người bị ảnh hưởng' },
  { value: 'MEDIUM', label: 'Một nhóm hoặc phòng ban' },
  { value: 'HIGH', label: 'Nhiều phòng ban hoặc toàn công ty' },
];

const urgencyOptions = [
  { value: 'LOW', label: 'Có thể chờ' },
  { value: 'MEDIUM', label: 'Cần hỗ trợ sớm' },
  { value: 'HIGH', label: 'Cần hỗ trợ ngay' },
];

export default function CreateTicketPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const location = useLocation();

  const [draft] = useState(() => {
    const state: unknown = location.state;

    return state &&
      typeof state === 'object' &&
      'aiDraft' in state &&
      state.aiDraft &&
      typeof state.aiDraft === 'object' &&
      'title' in state.aiDraft &&
      typeof state.aiDraft.title === 'string' &&
      'description' in state.aiDraft &&
      typeof state.aiDraft.description === 'string'
      ? {
          title: state.aiDraft.title.slice(0, 150),
          description: state.aiDraft.description.slice(0, 1500),
        }
      : null;
  });

  const [form] = Form.useForm<FormValues>();
  const watchedImpact = Form.useWatch('impact', form);
  const watchedUrgency = Form.useWatch('urgency', form);
  const previewPriority =
    watchedImpact && watchedUrgency
      ? PRIORITY_MATRIX[watchedImpact][watchedUrgency]
      : null;

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const [assets, setAssets] = useState<AssetTicketSearchRecord[]>([]);
  const [assetLoading, setAssetLoading] = useState(true);
  const [assetError, setAssetError] = useState<string | null>(null);

  const [messageApi, contextHolder] = message.useMessage();

  // Load ticket categories
  useEffect(() => {
    let active = true;

    getCategories()
      .then((result) => {
        if (active) {
          setCategories(result);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setCategoryError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được danh mục.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Load assets for ticket creation
  useEffect(() => {
    let active = true;

    searchAssetsForTicket()
      .then((result) => {
        if (active) {
          setAssets(result);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setAssetError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được danh sách tài sản.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setAssetLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Submit ticket
  const submit = async (values: FormValues) => {
    setSubmitting(true);

    try {
      const ticket = await createTicket({
        ...values,
        title: values.title.trim(),
        description: values.description.trim(),
      });

      messageApi.success(`Đã tạo yêu cầu ${ticket.code}`);

      navigate(`/requester/tickets/${encodeURIComponent(ticket.id)}`);
    } catch (cause) {
      messageApi.error(
        cause instanceof Error
          ? cause.message
          : 'Không thể gửi yêu cầu. Vui lòng thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ConfigProvider theme={CREATE_TICKET_THEME}>
      <div className="ct-page">
        {contextHolder}

        <div className="ct-header">
          <div className="ct-header-copy">
            <span className="ct-eyebrow">INCIDENT DISPATCH / NEW TICKET</span>
            <h1 className="ct-title">Tạo yêu cầu hỗ trợ</h1>
            <p className="ct-subtitle">
              Mô tả sự cố để bộ phận IT có thể hỗ trợ bạn.
            </p>
          </div>

          <Button
            className="ct-btn-secondary"
            icon={<UnorderedListOutlined />}
            onClick={() => navigate('/requester/tickets')}
          >
            Yêu cầu của tôi
          </Button>
        </div>

        <Row gutter={[24, 24]} align="top">
          <Col xs={24} lg={16}>
            <div className="ct-bezel">
              <div className="ct-form-card">
                <div className="ct-form-card-header">
                  <span className="ct-form-card-title">
                    Thông tin khai báo sự cố kỹ thuật
                  </span>
                  <span className="ct-form-card-badge">ITSM-REQ</span>
                </div>

                {categoryError && (
                  <Alert
                    className="ct-alert"
                    showIcon
                    type="error"
                    title="Không tải được danh mục sự cố"
                    description={categoryError}
                  />
                )}

                {!loading && !categoryError && categories.length === 0 && (
                  <Alert
                    className="ct-alert"
                    showIcon
                    type="warning"
                    title="Chưa có danh mục sự cố"
                    description="Vui lòng liên hệ quản trị viên trước khi tạo yêu cầu."
                  />
                )}

                {draft && (
                  <Alert
                    className="ct-alert"
                    showIcon
                    type="info"
                    title="Bản nháp từ gợi ý AI"
                    description="Hãy kiểm tra, chỉnh sửa nội dung và tự chọn danh mục, mức ảnh hưởng, mức khẩn cấp trước khi gửi."
                  />
                )}

                <Form<FormValues>
                  form={form}
                  layout="vertical"
                  requiredMark={false}
                  initialValues={draft ?? {}}
                  onFinish={submit}
                >
                  <Form.Item
                    name="title"
                    label="Tiêu đề sự cố"
                    rules={[
                      {
                        required: true,
                        whitespace: true,
                        message: 'Vui lòng nhập tiêu đề.',
                      },
                      {
                        max: 150,
                        message: 'Tiêu đề tối đa 150 ký tự.',
                      },
                    ]}
                  >
                    <Input
                      maxLength={150}
                      placeholder="Ví dụ: Máy in phòng kế toán không kết nối mạng"
                    />
                  </Form.Item>

                  <Form.Item
                    name="categoryId"
                    label="Danh mục"
                    rules={[
                      {
                        required: true,
                        message: 'Vui lòng chọn danh mục.',
                      },
                    ]}
                  >
                    <Select
                      loading={loading}
                      disabled={loading || categories.length === 0}
                      placeholder="Chọn danh mục"
                      options={categories.map((item) => ({
                        value: item.id,
                        label: item.name,
                      }))}
                    />
                  </Form.Item>

                  <Form.Item
                    name="assetId"
                    label={
                      <span>
                        Tài sản liên quan
                        <span className="ct-label-optional">
                          (không bắt buộc)
                        </span>
                      </span>
                    }
                  >
                    <Select
                      allowClear
                      showSearch
                      loading={assetLoading}
                      onSearch={(value) => {
                        setAssetLoading(true);
                        setAssetError(null);

                        searchAssetsForTicket(value)
                          .then(setAssets)
                          .catch((cause: unknown) => {
                            setAssetError(
                              cause instanceof Error
                                ? cause.message
                                : 'Không tải được danh sách tài sản.',
                            );
                          })
                          .finally(() => {
                            setAssetLoading(false);
                          });
                      }}
                      filterOption={false}
                      placeholder="Tìm tài sản toàn công ty"
                      options={assets.map((item) => ({
                        value: item.id,
                        label: `${item.code} — ${item.name} | ${item.category.name} | ${item.location || 'Chưa có vị trí'} | ${item.status}`,
                      }))}
                    />
                  </Form.Item>

                  {assetError && (
                    <Alert
                      className="ct-alert"
                      showIcon
                      type="error"
                      title="Không tải được danh sách tài sản"
                      description={assetError}
                    />
                  )}

                  <Row gutter={16}>
                    <Col xs={24} md={12}>
                      <Form.Item
                        name="impact"
                        label="Mức độ ảnh hưởng"
                        rules={[
                          {
                            required: true,
                            message: 'Vui lòng chọn mức ảnh hưởng.',
                          },
                        ]}
                      >
                        <Select
                          placeholder="Chọn mức ảnh hưởng"
                          options={impactOptions}
                        />
                      </Form.Item>
                    </Col>

                    <Col xs={24} md={12}>
                      <Form.Item
                        name="urgency"
                        label="Mức độ khẩn cấp"
                        rules={[
                          {
                            required: true,
                            message: 'Vui lòng chọn mức khẩn cấp.',
                          },
                        ]}
                      >
                        <Select
                          placeholder="Chọn mức khẩn cấp"
                          options={urgencyOptions}
                        />
                      </Form.Item>
                    </Col>
                  </Row>

                  <Form.Item
                    name="description"
                    label="Mô tả chi tiết"
                    rules={[
                      {
                        required: true,
                        whitespace: true,
                        message: 'Vui lòng mô tả sự cố.',
                      },
                      {
                        max: 1500,
                        message: 'Mô tả tối đa 1500 ký tự.',
                      },
                    ]}
                  >
                    <Input.TextArea
                      rows={5}
                      maxLength={1500}
                      placeholder="Triệu chứng, thời điểm bắt đầu và thiết bị hoặc vị trí bị ảnh hưởng..."
                    />
                  </Form.Item>

                  <div className="ct-form-footer">
                    <div className="ct-form-footer-actions">
                      <Button
                        type="primary"
                        htmlType="submit"
                        className="ct-btn-primary"
                        loading={submitting}
                        disabled={loading || categories.length === 0}
                      >
                        Gửi yêu cầu
                      </Button>

                      <Button
                        className="ct-btn-reset"
                        onClick={() => form.resetFields()}
                      >
                        Xóa nội dung
                      </Button>
                    </div>
                    <span className="ct-form-footer-hint">
                      Tự động khởi tạo theo dõi SLA ngay khi gửi
                    </span>
                  </div>
                </Form>
              </div>
            </div>
          </Col>

          <Col xs={24} lg={8}>
            <div className="ct-side-stack">
              <div className="ct-bezel">
                <div className="ct-side-card">
                  <h2 className="ct-side-title">
                    <span>Thông tin tiếp nhận</span>
                  </h2>

                  <div className="ct-meta-list">
                    <div className="ct-meta-row">
                      <span className="ct-meta-key">Người gửi</span>
                      <span className="ct-meta-val">
                        {user?.fullName ?? 'Tài khoản của bạn'}
                      </span>
                    </div>

                    <div className="ct-meta-row">
                      <span className="ct-meta-key">Trạng thái ban đầu</span>
                      <span className="ct-meta-val">
                        <span className="ct-status-dot" aria-hidden="true" />
                        Mới tạo · Chờ tiếp nhận
                      </span>
                    </div>
                  </div>

                  {/* Live 3x3 Impact x Urgency SLA Matrix */}
                  <div className="ct-matrix-box">
                    <div className="ct-matrix-top">
                      <span className="ct-matrix-label">
                        Ma trận SLA (Impact × Urgency)
                      </span>
                      <span
                        className={`ct-matrix-result${!previewPriority ? ' ct-matrix-result--idle' : ''}`}
                      >
                        {previewPriority
                          ? SLA_TARGETS[previewPriority].label
                          : 'Chưa chọn đủ'}
                      </span>
                    </div>

                    <div className="ct-matrix-grid" aria-hidden="true">
                      <span className="ct-matrix-axis" />
                      <span className="ct-matrix-axis">LOW</span>
                      <span className="ct-matrix-axis">MED</span>
                      <span className="ct-matrix-axis">HIGH</span>

                      {(['HIGH', 'MEDIUM', 'LOW'] as ImpactLevel[]).map(
                        (imp) => (
                          <div key={imp} style={{ display: 'contents' }}>
                            <span className="ct-matrix-axis ct-matrix-axis--row">
                              {imp === 'MEDIUM' ? 'MED' : imp}
                            </span>
                            {(['LOW', 'MEDIUM', 'HIGH'] as UrgencyLevel[]).map(
                              (urg) => {
                                const p = PRIORITY_MATRIX[imp][urg];
                                const isActive =
                                  watchedImpact === imp &&
                                  watchedUrgency === urg;
                                return (
                                  <div
                                    key={`${imp}-${urg}`}
                                    className={`ct-matrix-cell ct-matrix-cell--${p.toLowerCase()}${
                                      isActive ? ' ct-matrix-cell--active' : ''
                                    }`}
                                  >
                                    {p}
                                  </div>
                                );
                              },
                            )}
                          </div>
                        ),
                      )}
                    </div>

                    <div className="ct-matrix-sla-hint">
                      <span>Mục tiêu SLA dự kiến:</span>
                      <strong>
                        {previewPriority
                          ? SLA_TARGETS[previewPriority].target
                          : 'Chọn mức ảnh hưởng & khẩn cấp'}
                      </strong>
                    </div>
                  </div>

                  <div className="ct-callout">
                    Mức ưu tiên được Backend xác định từ mức ảnh hưởng và mức
                    khẩn cấp khi bạn gửi yêu cầu.
                  </div>
                </div>
              </div>

              <div className="ct-ai-card">
                <div className="ct-ai-card-top">
                  <SmartDeskLogo size={28} variant="sidebar" />
                  <h2 className="ct-ai-card-title">Cần hỗ trợ trước khi gửi?</h2>
                </div>

                <p className="ct-ai-desc">
                  SmartDesk AI có thể gợi ý các bước tự kiểm tra và tạo sẵn bản
                  nháp yêu cầu kỹ thuật.
                </p>

                <Button
                  className="ct-btn-ai"
                  icon={<CodeOutlined />}
                  onClick={() => navigate('/requester/ai')}
                >
                  Mở trợ lý AI
                </Button>
              </div>
            </div>
          </Col>
        </Row>
      </div>
    </ConfigProvider>
  );
}
