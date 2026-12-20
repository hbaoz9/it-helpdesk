import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, Spin, Typography } from 'antd';
import {
  CloseOutlined,
  MessageOutlined,
  MinusOutlined,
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
  { label: 'Không kết nối Wi-Fi', message: 'Máy tính không kết nối được Wi-Fi.' },
  { label: 'Không đăng nhập được', message: 'Tôi không thể đăng nhập tài khoản.' },
  { label: 'Lỗi máy in', message: 'Máy in không hoạt động.' },
  { label: 'Máy chạy chậm', message: 'Máy tính hoạt động chậm.' },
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
  onOpen: (trigger: HTMLElement) => void;
  onClose: (fallbackTrigger: HTMLElement | null, restoreFocus?: boolean) => void;
  onApplyDraft: (draft: TicketAiDraft) => boolean;
}

export default function AIChatWidget({ open, onOpen, onClose, onApplyDraft }: AIChatWidgetProps) {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestionsVisible, setSuggestionsVisible] = useState(true);
  const panelId = useId();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const nextIdRef = useRef(1);
  const editorPosition = useRef<{
    start: number;
    end: number;
    direction: HTMLTextAreaElement['selectionDirection'];
    scrollTop: number;
    scrollLeft: number;
  } | null>(null);
  const conversationPosition = useRef({ top: 0, atBottom: true });
  const privacyNoticeId = useId();

  useEffect(() => () => {
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  const rememberConversationPosition = useCallback((conversation: HTMLDivElement) => {
    const { scrollTop, scrollHeight, clientHeight } = conversation;
    conversationPosition.current = {
      top: scrollTop,
      atBottom: scrollHeight - clientHeight - scrollTop <= 1,
    };
  }, []);

  const closePanel = useCallback((restoreFocus = true) => {
    const textarea = textareaRef.current;
    if (textarea) {
      editorPosition.current = {
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
        direction: textarea.selectionDirection,
        scrollTop: textarea.scrollTop,
        scrollLeft: textarea.scrollLeft,
      };
    }
    const conversation = conversationRef.current;
    if (conversation) rememberConversationPosition(conversation);
    onClose(restoreFocus ? launcherRef.current : null, restoreFocus);
  }, [onClose, rememberConversationPosition]);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: MouseEvent) => {
      const inside = event.composedPath().some((node) =>
        node === panelRef.current ||
        node === launcherRef.current ||
        (node instanceof Element && node.matches('[data-ai-chat-trigger], .ai-chat-draft-confirm')),
      );
      if (!inside) closePanel(false);
    };
    // Form controls can stop bubbling; observe without consuming their click.
    document.addEventListener('click', dismissOutside, true);
    return () => document.removeEventListener('click', dismissOutside, true);
  }, [open, closePanel]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const viewport = window.visualViewport;
    const positionSheet = () => {
      if (!viewport) return;
      const bottomInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      panel.style.setProperty('--ai-viewport-bottom', `${bottomInset}px`);
      panel.style.setProperty('--ai-viewport-height', `${viewport.height}px`);
      panel.classList.toggle('ai-chat-panel--short', viewport.height < 460);
    };
    positionSheet();
    viewport?.addEventListener('resize', positionSheet);
    viewport?.addEventListener('scroll', positionSheet);
    window.addEventListener('resize', positionSheet);
    const frame = window.requestAnimationFrame(() => {
      // Keep any focus or selection the user already made in the opened panel.
      if (panel.contains(document.activeElement)) return;
      const textarea = textareaRef.current;
      // Let mobile users choose when to open the software keyboard.
      const desktop = window.matchMedia('(min-width: 768px)').matches;
      const focusTarget = desktop && textarea && !textarea.disabled ? textarea : panel;
      focusTarget.focus({ preventScroll: true });
      const saved = editorPosition.current;
      if (textarea && saved) {
        textarea.setSelectionRange(saved.start, saved.end, saved.direction);
        textarea.scrollTop = saved.scrollTop;
        textarea.scrollLeft = saved.scrollLeft;
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', positionSheet);
      viewport?.removeEventListener('scroll', positionSheet);
      window.removeEventListener('resize', positionSheet);
    };
  }, [open]);

  useLayoutEffect(() => {
    const conversation = conversationRef.current;
    if (conversation) {
      const { atBottom, top } = conversationPosition.current;
      conversation.scrollTop = atBottom ? conversation.scrollHeight : top;
    }
  }, [messages, loading, open]);

  const sendMessage = async (descriptionOverride?: string) => {
    const description = (descriptionOverride ?? input).trim();
    if (!description || requestRef.current) return;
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

    const request = new AbortController();
    requestRef.current = request;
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
      const result = await assistWithAi(description, request.signal);
      if (requestRef.current !== request) return;
      request.signal.throwIfAborted();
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
      if (requestRef.current !== request) return;
      let text = 'Không thể nhận gợi ý. Vui lòng thử lại.';
      if (request.signal.aborted) text = 'Đã hủy phân tích AI.';
      else if (cause instanceof Error && cause.name === 'ApiError') text = cause.message;
      setMessages((current) => [
        ...current,
        {
          id: nextIdRef.current++,
          role: 'error',
          text: `${text} Bạn vẫn có thể tạo yêu cầu thủ công.`,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null;
        setLoading(false);
      }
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
    <>
      <button
        type="button"
        ref={launcherRef}
        className="ai-chat-button"
        hidden={open}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        aria-label="Hỏi SmartDesk AI"
        title="Hỏi SmartDesk AI"
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <MessageOutlined aria-hidden="true" />
      </button>

      {open && (
        <section
          id={panelId}
          ref={panelRef}
          tabIndex={-1}
          className="ai-chat-panel"
          role="dialog"
          aria-modal="false"
          aria-label="Trò chuyện với SmartDesk AI"
          aria-describedby={privacyNoticeId}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              closePanel();
            }
          }}
        >
          <header className="ai-chat-header">
            <div className="ai-chat-header-title">
              <span className="ai-chat-logo" aria-hidden="true">
                <MessageOutlined />
              </span>
              <Typography.Text strong>SmartDesk AI</Typography.Text>
            </div>
            <div className="ai-chat-header-actions">
              <Button
                type="text"
                icon={<MinusOutlined />}
                aria-label="Thu nhỏ SmartDesk AI"
                title="Thu nhỏ"
                onClick={() => closePanel()}
              />
              <Button
                type="text"
                icon={<CloseOutlined />}
                aria-label="Đóng SmartDesk AI"
                title="Đóng"
                onClick={() => {
                  requestRef.current?.abort();
                  closePanel();
                }}
              />
            </div>
          </header>

          <Typography.Text id={privacyNoticeId} type="secondary" className="ai-chat-privacy">
            Nội dung gửi đến Gemini. Không nhập mật khẩu, mã xác thực hoặc dữ liệu nhạy cảm.
          </Typography.Text>

          <div
            className="ai-chat-conversation"
            ref={conversationRef}
            aria-live="polite"
            onScroll={(event) => rememberConversationPosition(event.currentTarget)}
          >
            {messages.map((message) => {
              if (message.role === 'welcome') {
                return (
                  <div className="ai-chat-message-row ai-chat-message-row-left" key={message.id}>
                    <div className="ai-chat-bubble ai-chat-bubble-ai ai-chat-welcome">
                      <p>Mô tả sự cố IT bạn gặp để nhận gợi ý kiểm tra ban đầu.</p>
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
                  <Button size="small" type="text" onClick={() => requestRef.current?.abort()}>
                    Hủy phân tích
                  </Button>
                </div>
              </div>
            )}
          </div>

          {suggestionsVisible && (
            <div className="ai-chat-suggestions" aria-label="Câu hỏi gợi ý">
              {suggestions.map(({ label, message }) => (
                <button
                  type="button"
                  key={label}
                  disabled={loading}
                  onClick={() => void sendMessage(message)}
                >
                  {label}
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
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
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
    </>
  );
}
