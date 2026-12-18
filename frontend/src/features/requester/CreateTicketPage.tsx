import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Form, Input, Modal, Row, Select, Space, Typography, message } from 'antd';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { createTicket, getCategories } from '../../shared/api/tickets';
import type {
  Category,
  ImpactLevel,
  UrgencyLevel,
  AssetTicketSearchRecord,
} from '../../shared/api/types';
import { useAuth } from '../../shared/auth/useAuth';
import { searchAssetsForTicket } from '../../shared/api/assets';
import { reportAssetId } from '../assets/quickReport';
import { ApiError } from '../../shared/api/client';
import type { RequesterAiOutletContext } from '../../shared/layout/AppShell';
import { getTicketAiDraftChanges, type TicketAiDraft } from './ticketAiDraft';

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

const assetUnavailableMessage = 'Tài sản có thể đã được thu hồi hoặc không còn trong phạm vi được báo sự cố. Hãy chọn tài sản khác hoặc gửi yêu cầu không kèm tài sản.';

export default function CreateTicketPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const location = useLocation();
  const { openAiChat, registerAiDraftHandler } = useOutletContext<RequesterAiOutletContext>();

  const [draft] = useState(() => {
    const state: unknown = location.state;

    return (
      state &&
      typeof state === 'object' &&
      'aiDraft' in state &&
      state.aiDraft &&
      typeof state.aiDraft === 'object' &&
      'title' in state.aiDraft &&
      typeof state.aiDraft.title === 'string' &&
      'description' in state.aiDraft &&
      typeof state.aiDraft.description === 'string'
    )
      ? {
          title: state.aiDraft.title.slice(0, 150),
          description: state.aiDraft.description.slice(0, 1500),
        }
      : null;
  });

  const [form] = Form.useForm<FormValues>();
  const [pendingAiDraft, setPendingAiDraft] = useState<TicketAiDraft | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const [assets, setAssets] = useState<AssetTicketSearchRecord[]>([]);
  const [assetSearch, setAssetSearch] = useState('');
  const [assetLoading, setAssetLoading] = useState(true);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [prefilledAssetId] = useState(() => reportAssetId(location.search, 'assetId'));
  const [validatingAsset, setValidatingAsset] = useState(Boolean(prefilledAssetId));
  const [selectedAsset, setSelectedAsset] = useState<AssetTicketSearchRecord | null>(null);
  const [rejectedAssetId, setRejectedAssetId] = useState<string>();
  const [assetLinkError, setAssetLinkError] = useState<string | null>(() =>
    !prefilledAssetId && new URLSearchParams(location.search).has('assetId') ? assetUnavailableMessage : null,
  );
  const assetSelectionChanged = useRef(false);
  const assetOptions = assets.filter((asset) => asset.id !== rejectedAssetId);
  if (selectedAsset && !assetOptions.some((asset) => asset.id === selectedAsset.id)) {
    assetOptions.unshift(selectedAsset);
  }

  const [messageApi, contextHolder] = message.useMessage();

  useLayoutEffect(() => registerAiDraftHandler((suggestion) => {
    const current = form.getFieldsValue(['title', 'description']);
    const { patch, replacesExisting } = getTicketAiDraftChanges(current, suggestion);
    if (replacesExisting) {
      setPendingAiDraft(patch);
    } else if (patch.title !== undefined || patch.description !== undefined) {
      form.setFieldsValue(patch);
    }
  }), [form, registerAiDraftHandler]);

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

  useEffect(() => {
    const request = new AbortController();
    searchAssetsForTicket(assetSearch, { signal: request.signal })
      .then((result) => {
        if (!request.signal.aborted) {
          setAssets(result);
          setAssetError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted) {
          setAssetError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được danh sách tài sản.',
          );
        }
      })
      .finally(() => {
        if (!request.signal.aborted) {
          setAssetLoading(false);
        }
      });

    return () => request.abort();
  }, [assetSearch]);

  useEffect(() => {
    if (!prefilledAssetId) return;
    const request = new AbortController();
    searchAssetsForTicket('', { assetId: prefilledAssetId, signal: request.signal })
      .then((items) => {
        if (request.signal.aborted || assetSelectionChanged.current) return;
        const asset = items.find(({ id }) => id === prefilledAssetId);
        if (!asset) {
          setAssetLinkError(assetUnavailableMessage);
          return;
        }
        setSelectedAsset(asset);
        form.setFieldValue('assetId', asset.id);
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted && !assetSelectionChanged.current) {
          setAssetLinkError(cause instanceof ApiError && cause.status === 400
            ? assetUnavailableMessage
            : 'Không thể xác minh tài sản điền trước. Bạn có thể chọn lại hoặc gửi yêu cầu không kèm tài sản.');
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setValidatingAsset(false);
      });
    return () => request.abort();
  }, [form, prefilledAssetId]);

  // Submit ticket
  const submit = async (values: FormValues) => {
    if (validatingAsset) return;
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
      if (values.assetId && cause instanceof ApiError && cause.code === 'TICKET_ASSET_UNAVAILABLE') {
        setRejectedAssetId(values.assetId);
        if (form.getFieldValue('assetId') === values.assetId) {
          form.setFieldValue('assetId', undefined);
          setSelectedAsset(null);
        }
        setAssetLinkError(`Chưa gửi yêu cầu. ${assetUnavailableMessage}`);
        return;
      }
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
    <div className="requester-page">
      {contextHolder}
      <Modal
        title="Thay nội dung bằng gợi ý AI?"
        open={pendingAiDraft !== null}
        zIndex={1100}
        okText="Áp dụng gợi ý"
        cancelText="Giữ nội dung hiện tại"
        onCancel={() => setPendingAiDraft(null)}
        onOk={() => {
          if (pendingAiDraft) form.setFieldsValue(pendingAiDraft);
          setPendingAiDraft(null);
        }}
      >
        <p>Gợi ý sẽ thay thế nội dung đã nhập trong các trường tiêu đề hoặc mô tả có thay đổi. Yêu cầu chưa được gửi.</p>
      </Modal>

      <div className="requester-heading">
        <div>
          <Typography.Title level={2}>
            Tạo yêu cầu hỗ trợ
          </Typography.Title>

          <Typography.Text type="secondary">
            Mô tả sự cố để bộ phận IT có thể hỗ trợ bạn.
          </Typography.Text>
        </div>

        <Button onClick={() => navigate('/requester/tickets')}>
          Yêu cầu của tôi
        </Button>
      </div>

      <Row gutter={[20, 20]}>
        <Col xs={24} lg={16}>
          <Card className="requester-card">
            {categoryError && (
              <Alert
                showIcon
                type="error"
                title="Không tải được danh mục sự cố"
                description={categoryError}
                style={{ marginBottom: 20 }}
              />
            )}

            {!loading && !categoryError && categories.length === 0 && (
              <Alert
                showIcon
                type="warning"
                title="Chưa có danh mục sự cố"
                description="Vui lòng liên hệ quản trị viên trước khi tạo yêu cầu."
                style={{ marginBottom: 20 }}
              />
            )}

            {draft && (
              <Alert
                showIcon
                type="info"
                title="Bản nháp từ gợi ý AI"
                description="Hãy kiểm tra, chỉnh sửa nội dung và tự chọn danh mục, mức ảnh hưởng, mức khẩn cấp trước khi gửi."
                style={{ marginBottom: 20 }}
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
                  size="large"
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
                  size="large"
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
                label="Tài sản liên quan (không bắt buộc)"
              >
                <Select
                  size="large"
                  allowClear
                  showSearch
                  loading={assetLoading || validatingAsset}
                  onChange={(id: string | undefined) => {
                    assetSelectionChanged.current = true;
                    setValidatingAsset(false);
                    setAssetLinkError(null);
                    setSelectedAsset(assetOptions.find((asset) => asset.id === id) ?? null);
                  }}
                  onSearch={(value) => {
                    if (value === assetSearch) return;
                    setAssetLoading(true);
                    setAssetError(null);
                    setAssetSearch(value);
                  }}
                  filterOption={false}
                  placeholder="Tìm tài sản được phép báo sự cố"
                  options={assetOptions.map((item) => ({
                    value: item.id,
                    label: `${item.code} — ${item.name} | ${item.category.name} | ${item.location || 'Chưa có vị trí'} | ${item.status}`,
                  }))}
                />
              </Form.Item>

              {assetLinkError && <Alert
                showIcon
                type="warning"
                title="Không thể liên kết tài sản"
                description={assetLinkError}
                style={{ marginBottom: 16 }}
              />}

              {assetError && (
                <Alert
                  showIcon
                  type="error"
                  title="Không tải được danh sách tài sản"
                  description={assetError}
                  style={{ marginBottom: 16 }}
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
                      size="large"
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
                      size="large"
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

              <Space wrap>
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={submitting}
                  disabled={loading || categories.length === 0 || validatingAsset}
                >
                  Gửi yêu cầu
                </Button>

                <Button onClick={() => {
                  assetSelectionChanged.current = true;
                  setValidatingAsset(false);
                  setSelectedAsset(null);
                  setAssetLinkError(null);
                  form.resetFields();
                }}>
                  Xóa nội dung
                </Button>
              </Space>
            </Form>
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Space
            orientation="vertical"
            size={16}
            style={{ width: '100%' }}
          >
            <Card
              className="requester-card"
              title="Thông tin tiếp nhận"
            >
              <Typography.Paragraph>
                <strong>Người gửi:</strong>{' '}
                {user?.fullName ?? 'Tài khoản của bạn'}
              </Typography.Paragraph>

              <Typography.Paragraph>
                <strong>Trạng thái ban đầu:</strong> Mới tạo, chờ bộ phận IT tiếp nhận.
              </Typography.Paragraph>

              <Alert
                type="info"
                showIcon
                title="Mức ưu tiên được Backend xác định từ mức ảnh hưởng và mức khẩn cấp khi bạn gửi yêu cầu."
              />
            </Card>

            <Card
              className="requester-card"
              title="Cần hỗ trợ trước khi gửi?"
            >
              <Typography.Paragraph type="secondary">
                SmartDesk AI có thể gợi ý các bước tự kiểm tra và nội dung yêu cầu.
              </Typography.Paragraph>

              <Button htmlType="button" onClick={(event) => openAiChat(event.currentTarget)}>
                Mở trợ lý AI
              </Button>
            </Card>
          </Space>
        </Col>
      </Row>
    </div>
  );
}
