import { useEffect, useRef, useState } from 'react';
import { Button, Spin, Typography } from 'antd';
import {
  CloseOutlined,
  MessageOutlined,
  MinusOutlined,
  PlusOutlined,
  RobotOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { assistWithAi, type AiAssistResult } from './aiApi';
import type { TicketAiDraft } from '../requester/ticketAiDraft';
import './AIChatWidget.css';

interface ChatMessage {
  id: number;
  role: 'welcome' | 'user' | 'assistant' | 'error';
  text?: string;
  result?: AiAssistResult;
  timestamp: number;
}

const suggestions = [
  'Máy tính không kết nối được Wi-Fi.',
  'Tôi không thể đăng nhập tài khoản.',
  'Máy in không hoạt động.',
  'Máy tính hoạt động chậm.',
];

function createWelcomeMessage(): ChatMessage {
  return {
    id: Date.now(),
    role: 'welcome',
    timestamp: Date.now(),
  };
}

interface AIChatWidgetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyDraft: (draft: TicketAiDraft) => boolean;
}

export default function AIChatWidget({ open, onOpenChange, onApplyDraft }: AIChatWidgetProps) {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestionsVisible, setSuggestionsVisible] = useState(true);
  const conversationRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inFlightRef = useRef(false);
  const nextIdRef = useRef(1);

  useEffect(() => {
    if (open) {
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const conversation = conversationRef.current;
    if (conversation) {
      conversation.scrollTop = conversation.scrollHeight;
    }
  }, [messages, loading, open]);

  const resetConversation = () => {
    setMessages([createWelcomeMessage()]);
    setInput('');
    setSuggestionsVisible(true);
  };

  const closePanel = () => {
    onOpenChange(false);
  };

  const sendMessage = async (descriptionOverride?: string) => {
    const description = (descriptionOverride ?? input).trim();
    if (!description || loading || inFlightRef.current) return;
    if (description.length < 20) {
      setMessages((current) => [
        ...current,
        {
          id: nextIdRef.current++,
          role: 'error',
          text: 'Vui lòng mô tả sự cố chi tiết hơn (tối thiểu 20 ký tự).',
          timestamp: Date.now(),
        },
      ]);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    setSuggestionsVisible(false);
    setInput('');
    setMessages((current) => [
      ...current,
      {
        id: nextIdRef.current++,
        role: 'user',
        text: description,
        timestamp: Date.now(),
      },
    ]);

    try {
      const result = await assistWithAi(description);
      setMessages((current) => [
        ...current,
        {
          id: nextIdRef.current++,
          role: 'assistant',
          result,
          timestamp: Date.now(),
        },
      ]);
    } catch (cause) {
      const text =
        cause instanceof Error && cause.name === 'ApiError'
          ? cause.message
          : 'Không thể nhận gợi ý. Vui lòng thử lại.';
      setMessages((current) => [
        ...current,
        {
          id: nextIdRef.current++,
          role: 'error',
          text,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const formatTime = (timestamp: number) =>
    new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(timestamp);

  const openTicketDraft = (result: AiAssistResult) => {
    const aiDraft = {
      title: result.suggestedTitle,
      description: result.suggestedDescription,
    };
    if (!onApplyDraft(aiDraft)) {
      navigate('/requester/tickets/new', { state: { aiDraft } });
    }
  };

  return (
    <div className="ai-chat-widget">
      {!open && (
        <button
          type="button"
          className="ai-chat-button"
          aria-label="Hỏi SmartDesk AI"
          onClick={() => onOpenChange(true)}
        >
          <MessageOutlined className="ai-chat-button-icon" aria-hidden="true" />
          <span className="ai-chat-button-label">Hỏi SmartDesk AI</span>
        </button>
      )}

      {open && (
        <section
          className="ai-chat-panel"
          role="dialog"
          aria-modal="false"
          aria-label="Trò chuyện với SmartDesk AI"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closePanel();
          }}
        >
          <header className="ai-chat-header">
            <div className="ai-chat-header-title">
              <span className="ai-chat-logo" aria-hidden="true">
                <RobotOutlined />
              </span>
              <div>
                <strong>SmartDesk AI</strong>
                <Typography.Text type="secondary">Trợ lý hỗ trợ IT</Typography.Text>
              </div>
            </div>
            <div className="ai-chat-header-actions">
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                aria-label="Bắt đầu cuộc trò chuyện mới"
                title="Cuộc trò chuyện mới"
                disabled={loading}
                onClick={resetConversation}
              />
              <Button
                type="text"
                size="small"
                icon={<MinusOutlined />}
                aria-label="Thu nhỏ SmartDesk AI"
                title="Thu nhỏ"
                onClick={closePanel}
              />
              <Button
                type="text"
                size="small"
                icon={<CloseOutlined />}
                aria-label="Đóng SmartDesk AI"
                title="Đóng"
                onClick={closePanel}
              />
            </div>
          </header>

          <div className="ai-chat-conversation" ref={conversationRef} aria-live="polite">
            {messages.map((message) => {
              if (message.role === 'welcome') {
                return (
                  <div className="ai-chat-message-row ai-chat-message-row-left" key={message.id}>
                    <div className="ai-chat-bubble ai-chat-bubble-ai ai-chat-welcome">
                      <p>Xin chào! 👋</p>
                      <p>Mình là SmartDesk AI. Mình có thể hỗ trợ bạn kiểm tra và xử lý các sự cố IT thường gặp.</p>
                      <p>Bạn đang gặp vấn đề gì?</p>
                      <time>{formatTime(message.timestamp)}</time>
                    </div>
                  </div>
                );
              }

              if (message.role === 'user') {
                return (
                  <div className="ai-chat-message-row ai-chat-message-row-right" key={message.id}>
                    <div className="ai-chat-bubble ai-chat-bubble-user">
                      {message.text}
                      <time>{formatTime(message.timestamp)}</time>
                    </div>
                  </div>
                );
              }

              if (message.role === 'error') {
                return (
                  <div className="ai-chat-message-row ai-chat-message-row-left" key={message.id}>
                    <div className="ai-chat-bubble ai-chat-bubble-error">
                      {message.text}
                      <time>{formatTime(message.timestamp)}</time>
                    </div>
                  </div>
                );
              }

              const result = message.result;
              if (!result) return null;
              return (
                <div className="ai-chat-message-row ai-chat-message-row-left" key={message.id}>
                  <div className="ai-chat-bubble ai-chat-bubble-ai ai-chat-result">
                    <strong>Tóm tắt</strong>
                    <p>{result.summary}</p>
                    <strong>Các bước bạn có thể kiểm tra</strong>
                    <ol>
                      {result.quickChecks.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                    <strong>Khi nào cần chuyển cho IT</strong>
                    <p>{result.escalationAdvice}</p>
                    <Button
                      type="primary"
                      size="small"
                      onClick={() => openTicketDraft(result)}
                    >
                      Tạo yêu cầu từ gợi ý
                    </Button>
                    <time>{formatTime(message.timestamp)}</time>
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="ai-chat-message-row ai-chat-message-row-left">
                <div className="ai-chat-bubble ai-chat-bubble-loading" aria-label="SmartDesk AI đang xử lý">
                  <Spin size="small" />
                  <span>Đang phân tích...</span>
                </div>
              </div>
            )}
          </div>

          {suggestionsVisible && (
            <div className="ai-chat-suggestions" aria-label="Câu hỏi gợi ý">
              {suggestions.map((suggestion) => (
                <button
                  type="button"
                  key={suggestion}
                  disabled={loading}
                  onClick={() => void sendMessage(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          <form
            className="ai-chat-input"
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage();
            }}
          >
            <textarea
              ref={textareaRef}
              value={input}
              maxLength={2000}
              rows={1}
              disabled={loading}
              aria-label="Nội dung gửi cho SmartDesk AI"
              placeholder="Nhập vấn đề bạn đang gặp..."
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
            />
            <Button
              type="primary"
              htmlType="submit"
              icon={<SendOutlined />}
              loading={loading}
              disabled={!input.trim() || loading}
              aria-label="Gửi tin nhắn"
            />
          </form>
        </section>
      )}
    </div>
  );
}
