"use client";

import {
  ArrowUp,
  BrainCircuit,
  Copy,
  Edit3,
  Maximize2,
  Mic,
  Minus,
  PanelLeft,
  Plus,
  Quote,
  RefreshCcw,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { useChat, type UIMessage } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_MODEL_ID,
  LOCAL_MODEL_OPTIONS,
  type LocalModelId,
} from "@/lib/local-models";
import {
  getActiveSkillToken,
  replaceActiveSkillToken,
} from "@/lib/skill-suggestions";
import {
  CHAT_HISTORY_STATE_KEY,
  CURRENT_CHAT_ID_KEY,
  EMPTY_CHAT_HISTORY_STATE,
  EMPTY_MAIN_CHAT_STATE,
  MAIN_CHAT_STATE_KEY,
  createQuotedComposerMessage,
  createId,
  getSelectedMarkdownText,
  getSelectionOffsets,
  migrateChatHistoryState,
  migrateMainChatState,
  readJsonStorage,
  removeChatFromHistory,
  upsertMainChatHistory,
  writeJsonStorage,
  type PersistedChatHistoryState,
  type PersistedChatRecord,
} from "@/lib/thread-chat";
import {
  ThreadChatProvider,
  applyHighlights,
  useThreadChat,
} from "@/components/thread-chat-context";
import { ThreadChatMarkdown } from "@/components/thread-chat-markdown";

declare global {
  interface Window {
    threadChat?: {
      platform: NodeJS.Platform;
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
    };
  }
}

const WELCOME_LINES = ["Hello, I'm thread-chat.", "What are we working on?"];

const ASSISTANT_DISCLAIMER =
  "thread-chat can make mistakes, so double-check important responses.";

const extractText = (message: UIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();

const extractReasoningParts = (message: UIMessage) =>
  message.parts.filter((part) => part.type === "reasoning");

const hasReasoning = (message: UIMessage) =>
  extractReasoningParts(message).length > 0;

const isReasoningStreaming = (message: UIMessage) =>
  extractReasoningParts(message).some((part) => part.state === "streaming");

function IconButton({
  label,
  children,
  className = "",
  disabled = false,
  onClick,
}: Readonly<{
  label: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
}>) {
  return (
    <button
      aria-label={label}
      className={`icon-button ${className}`}
      disabled={disabled}
      title={label}
      type="button"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function WindowControls({ platform }: Readonly<{ platform: string }>) {
  if (platform === "darwin" || platform === "web") return null;

  return (
    <div className="window-controls no-drag" aria-label="Window controls">
      <IconButton label="Minimize" onClick={() => window.threadChat?.minimize()}>
        <Minus size={16} strokeWidth={1.8} />
      </IconButton>
      <IconButton
        label="Maximize"
        onClick={() => window.threadChat?.toggleMaximize()}
      >
        <Maximize2 size={15} strokeWidth={1.8} />
      </IconButton>
      <IconButton
        label="Close"
        className="window-close"
        onClick={() => window.threadChat?.close()}
      >
        <X size={16} strokeWidth={1.8} />
      </IconButton>
    </div>
  );
}

function Titlebar({
  isChat,
  platform,
  onToggleHistory,
  onReset,
}: Readonly<{
  isChat: boolean;
  platform: string;
  onToggleHistory: () => void;
  onReset: () => void;
}>) {
  return (
    <header
      className={`titlebar platform-${platform}`}
      aria-label="Application title bar"
    >
      <IconButton
        label="Show history"
        className="sidebar-toggle no-drag"
        onClick={onToggleHistory}
      >
        <PanelLeft size={18} strokeWidth={1.8} />
      </IconButton>

      {isChat ? (
        <>
          <div className="top-toolbar no-drag" aria-label="Conversation tools">
            <IconButton label="New chat" onClick={onReset}>
              <Edit3 size={17} strokeWidth={1.8} />
            </IconButton>
          </div>
        </>
      ) : null}

      <WindowControls platform={platform} />
    </header>
  );
}

function formatHistoryTime(updatedAt: string) {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function HistoryPanel({
  chats,
  currentChatId,
  isOpen,
  onClose,
  onDeleteChat,
  onNewChat,
  onOpenChat,
}: Readonly<{
  chats: PersistedChatRecord[];
  currentChatId: string;
  isOpen: boolean;
  onClose: () => void;
  onDeleteChat: (chat: PersistedChatRecord) => void;
  onNewChat: () => void;
  onOpenChat: (chat: PersistedChatRecord) => void;
}>) {
  return (
    <>
      <button
        aria-hidden={!isOpen}
        aria-label="Close history"
        className="history-scrim no-drag"
        data-open={isOpen}
        tabIndex={isOpen ? 0 : -1}
        type="button"
        onClick={onClose}
      />
      <aside
        aria-hidden={!isOpen}
        className="history-sidebar no-drag"
        data-open={isOpen}
        aria-label="Chat history"
      >
        <header className="history-header">
          <div>
            <strong>History</strong>
            <span>{chats.length} saved</span>
          </div>
          <IconButton label="Close history" onClick={onClose}>
            <X size={16} strokeWidth={1.8} />
          </IconButton>
        </header>
        <button
          className="history-new-chat"
          tabIndex={isOpen ? 0 : -1}
          type="button"
          onClick={onNewChat}
        >
          <Edit3 size={15} strokeWidth={1.9} />
          <span>New chat</span>
        </button>
        <div className="history-list">
          {chats.length === 0 ? (
            <p className="history-empty">No saved chats yet</p>
          ) : (
            chats.map((chat) => (
              <div
                key={chat.id}
                className="history-item"
                data-active={chat.id === currentChatId}
              >
                <button
                  className="history-item-open"
                  tabIndex={isOpen ? 0 : -1}
                  type="button"
                  onClick={() => onOpenChat(chat)}
                >
                  <span className="history-item-title">{chat.title}</span>
                  <span className="history-item-time">
                    {formatHistoryTime(chat.updatedAt)}
                  </span>
                </button>
                <button
                  aria-label={`Delete ${chat.title}`}
                  className="history-item-delete"
                  tabIndex={isOpen ? 0 : -1}
                  title="Delete chat"
                  type="button"
                  onClick={() => onDeleteChat(chat)}
                >
                  <Trash2 size={14} strokeWidth={1.9} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  );
}

function truncateText(text: string, maxLength = 160) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > maxLength
    ? `${compact.slice(0, maxLength - 1).trim()}...`
    : compact;
}

function ThreadQuoteMarkdown({ text }: Readonly<{ text: string }>) {
  return (
    <blockquote>
      <ThreadChatMarkdown text={text} />
    </blockquote>
  );
}

function getFloatingStyle(rect: DOMRect | null, width: number, height = 220) {
  if (!rect || typeof window === "undefined") {
    return { left: Math.max(16, (window.innerWidth - width) / 2), top: 92, width };
  }

  const hasUsableRect = rect.width > 0 && rect.height > 0;
  if (!hasUsableRect) {
    return { left: Math.max(16, (window.innerWidth - width) / 2), top: 92, width };
  }

  const left = Math.min(
    Math.max(16, rect.left + rect.width / 2 - width / 2),
    Math.max(16, window.innerWidth - width - 16),
  );
  const below = rect.bottom + 10;
  const above = rect.top - height - 10;
  const top =
    below + height <= window.innerHeight - 18
      ? below
      : Math.max(18, above);

  return { left, top, width };
}

function getStableSelectionRect(range: Range) {
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0,
  );

  if (rects.length === 0) return range.getBoundingClientRect();

  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const left = Math.min(...rects.map((rect) => rect.left));
  return new DOMRect(left, top, right - left, bottom - top);
}

function clearWindowSelection() {
  window.getSelection()?.removeAllRanges();
}

function ThreadAwareMessageBody({
  message,
  className,
  children,
}: Readonly<{
  message: UIMessage;
  className: string;
  children: React.ReactNode;
}>) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const {
    state,
    selectionAction,
    activeAnchorId,
    hoveredAnchorId,
    openAnchor,
  } = useThreadChat();
  const messageAnchors = useMemo(
    () => {
      const storedAnchors = Object.values(state.anchors).filter(
        (anchor) => anchor.messageId === message.id,
      );

      if (selectionAction?.selection.messageId !== message.id) {
        return storedAnchors;
      }

      const draftAnchor = {
        id: "__thread-draft-highlight",
        messageId: selectionAction.selection.messageId,
        messageRole: selectionAction.selection.messageRole,
        selectedText: selectionAction.selection.selectedText,
        startOffset: selectionAction.selection.startOffset,
        endOffset: selectionAction.selection.endOffset,
        createdAt: "",
        updatedAt: "",
        latestSubthreadId: "",
        subthreadIds: [],
      };

      return [...storedAnchors, draftAnchor];
    },
    [message.id, selectionAction, state.anchors],
  );

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const renderHighlights = () => {
      applyHighlights(
        body,
        messageAnchors,
        activeAnchorId ?? undefined,
        hoveredAnchorId ?? undefined,
      );
    };

    renderHighlights();

    const observer = new ResizeObserver(renderHighlights);
    observer.observe(body);
    window.addEventListener("resize", renderHighlights);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", renderHighlights);
    };
  }, [activeAnchorId, hoveredAnchorId, messageAnchors]);

  const findHighlightTarget = (target: EventTarget | null) =>
    target instanceof HTMLElement
      ? target.closest<HTMLElement>("[data-thread-anchor-id]")
      : null;

  return (
    <div
      ref={bodyRef}
      className={className}
      data-message-id={message.id}
      data-role={message.role}
      data-thread-chat-body
      onClick={(event) => {
        const mark = findHighlightTarget(event.target);
        const anchorId = mark?.dataset.threadAnchorId;
        if (!mark || !anchorId) return;
        event.preventDefault();
        openAnchor(anchorId, mark.getBoundingClientRect());
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const mark = findHighlightTarget(event.target);
        const anchorId = mark?.dataset.threadAnchorId;
        if (!mark || !anchorId) return;
        event.preventDefault();
        openAnchor(anchorId, mark.getBoundingClientRect());
      }}
    >
      {children}
    </div>
  );
}

function AssistantMessage({
  message,
  isLast,
  onRegenerate,
}: Readonly<{
  message: UIMessage;
  isLast: boolean;
  onRegenerate: () => void;
}>) {
  const text = extractText(message);
  const showReasoning = hasReasoning(message);
  if (!text && !showReasoning) return null;

  return (
    <article className="assistant-message">
      {showReasoning ? (
        <ReasoningStatus
          isStreaming={isReasoningStreaming(message)}
          variant="main"
        />
      ) : null}
      {text ? (
        <>
          <ThreadAwareMessageBody message={message} className="assistant-copy">
            <ThreadChatMarkdown text={text} />
          </ThreadAwareMessageBody>
          <div className="action-row" aria-label="Message actions">
            <IconButton
              label="Copy response"
              onClick={() => void navigator.clipboard.writeText(text)}
            >
              <Copy size={18} strokeWidth={1.75} />
            </IconButton>
            <IconButton label="Good response">
              <ThumbsUp size={18} strokeWidth={1.75} />
            </IconButton>
            <IconButton label="Bad response">
              <ThumbsDown size={18} strokeWidth={1.75} />
            </IconButton>
            {isLast ? (
              <IconButton label="Regenerate" onClick={onRegenerate}>
                <RefreshCcw size={18} strokeWidth={1.75} />
              </IconButton>
            ) : null}
          </div>
        </>
      ) : null}
      {isLast && text ? <p className="disclaimer">{ASSISTANT_DISCLAIMER}</p> : null}
    </article>
  );
}

function ReasoningStatus({
  isStreaming,
  variant,
}: Readonly<{ isStreaming: boolean; variant: "main" | "inline" }>) {
  return (
    <div
      className={`reasoning-status ${
        variant === "inline" ? "reasoning-status-inline" : ""
      }`}
      data-state={isStreaming ? "streaming" : "done"}
    >
      <BrainCircuit size={variant === "inline" ? 14 : 15} strokeWidth={1.85} />
      <span>Thinking</span>
      {isStreaming ? (
        <span className="reasoning-pulse" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      ) : null}
    </div>
  );
}

function LoadingResponse({ variant }: Readonly<{ variant: "main" | "thread" }>) {
  const isThread = variant === "thread";

  return (
    <div
      className={`loading-response loading-response-${variant}`}
      role="status"
      aria-live="polite"
      aria-label="thread-chat is preparing a response"
    >
      <div className="loading-response-header">
        <span className="loading-response-orbit" aria-hidden="true">
          <BrainCircuit size={isThread ? 13 : 15} strokeWidth={1.85} />
        </span>
        <span>{isThread ? "Working" : "Drafting response"}</span>
      </div>
      <div className="loading-response-lines" aria-hidden="true">
        <span />
        <span />
        {!isThread ? <span /> : null}
      </div>
    </div>
  );
}

function MessagePartMarkdown({ message }: Readonly<{ message: UIMessage }>) {
  const text = extractText(message);
  const showReasoning = hasReasoning(message);

  return (
    <>
      {showReasoning ? (
        <ReasoningStatus
          isStreaming={isReasoningStreaming(message)}
          variant="inline"
        />
      ) : null}
      {text ? <ThreadChatMarkdown text={text} /> : null}
    </>
  );
}

function UserMessage({ message }: Readonly<{ message: UIMessage }>) {
  const text = extractText(message);
  if (!text) return null;

  return (
    <article className="user-message">
      <ThreadAwareMessageBody message={message} className="user-bubble">
        <ThreadChatMarkdown text={text} />
      </ThreadAwareMessageBody>
    </article>
  );
}

type ThreadPanelQuoteDraft = {
  contentId: string;
  selectedText: string;
  startOffset: number;
  endOffset: number;
  rect: DOMRect;
};

function ThreadSelectableContent({
  children,
  className,
  contentId,
  dataRole,
  onSelectQuote,
}: Readonly<{
  children: React.ReactNode;
  className: string;
  contentId: string;
  dataRole?: string;
  onSelectQuote: (selection: ThreadPanelQuoteDraft) => void;
}>) {
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const publishSelection = () => {
    const body = bodyRef.current;
    const selection = window.getSelection();
    if (!body || !selection || selection.isCollapsed || selection.rangeCount === 0) {
      return;
    }

    const range = selection.getRangeAt(0);
    if (!body.contains(range.commonAncestorContainer)) return;

    const selectedText = getSelectedMarkdownText(range);
    const offsets = getSelectionOffsets(body, range);
    if (!selectedText || !offsets) return;

    onSelectQuote({
      contentId,
      selectedText,
      startOffset: offsets.startOffset,
      endOffset: offsets.endOffset,
      rect: getStableSelectionRect(range),
    });
  };

  return (
    <div
      ref={bodyRef}
      className={className}
      data-role={dataRole}
      data-thread-panel-selectable
      onKeyUp={publishSelection}
      onPointerUp={publishSelection}
    >
      {children}
    </div>
  );
}

function ThreadInlineQuotePopover({
  selection,
  onAsk,
}: Readonly<{
  selection: ThreadPanelQuoteDraft | null;
  onAsk: (selection: ThreadPanelQuoteDraft) => void;
}>) {
  if (!selection || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="thread-inline-quote-popover thread-chat-floating-card thread-chat-float-in"
      data-thread-inline-quote-popover
      style={getFloatingStyle(selection.rect, 154, 40)}
    >
      <button type="button" onClick={() => onAsk(selection)}>
        <Quote size={13} strokeWidth={2.2} />
        <span>Ask thread-chat</span>
      </button>
    </div>,
    document.body,
  );
}

function ThreadQuestionPopover() {
  const {
    selectionAction,
    closeSelectionAction,
    createSubthreadFromSelection,
  } = useThreadChat();
  const [question, setQuestion] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuestion("");
    if (!selectionAction) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [selectionAction]);

  if (!selectionAction) return null;

  return (
    <form
      className="thread-question-popover thread-chat-floating-card thread-chat-float-in"
      data-thread-question-popover
      style={getFloatingStyle(selectionAction.rect, 390, 56)}
      onSubmit={(event) => {
        event.preventDefault();
        createSubthreadFromSelection(selectionAction.selection, question);
        setQuestion("");
      }}
    >
      <input
        ref={inputRef}
        aria-label="Thread question"
        placeholder="Ask thread-chat about this..."
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeSelectionAction();
          }
        }}
      />
      <button
        aria-label="Create thread"
        disabled={question.trim().length === 0}
        type="submit"
      >
        <Send size={15} strokeWidth={2} />
      </button>
    </form>
  );
}

function ThreadPanel() {
  const {
    activeThreadPanel,
    activePanelRect,
    state,
    getSubthreadChat,
    createSubthreadFromPanel,
    closePanel,
    updateSubthread,
  } = useThreadChat();
  const [draft, setDraft] = useState("");
  const [pendingQuoteSelection, setPendingQuoteSelection] =
    useState<ThreadPanelQuoteDraft | null>(null);
  const [replyQuote, setReplyQuote] = useState<ThreadPanelQuoteDraft | null>(
    null,
  );
  const [draftModelId, setDraftModelId] =
    useState<LocalModelId>(DEFAULT_MODEL_ID);
  const [panelChat, setPanelChat] =
    useState<ReturnType<typeof getSubthreadChat>>(null);
  const replyFormRef = useRef<HTMLFormElement | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const panelSubthreadId =
    activeThreadPanel?.kind === "thread" ? activeThreadPanel.subthreadId : null;

  useEffect(() => {
    setDraft("");
    setDraftModelId(DEFAULT_MODEL_ID);
    setPendingQuoteSelection(null);
    setReplyQuote(null);
  }, [activeThreadPanel]);

  useEffect(() => {
    if (!panelSubthreadId) {
      setPanelChat(null);
      return;
    }

    setPanelChat(getSubthreadChat(panelSubthreadId));
  }, [getSubthreadChat, panelSubthreadId]);

  useEffect(() => {
    if (!pendingQuoteSelection) return;

    const clearPendingQuoteOnOutsideClick = (event: PointerEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest("[data-thread-inline-quote-popover]")) return;
      setPendingQuoteSelection(null);
      clearWindowSelection();
    };

    document.addEventListener("pointerdown", clearPendingQuoteOnOutsideClick);
    return () =>
      document.removeEventListener(
        "pointerdown",
        clearPendingQuoteOnOutsideClick,
      );
  }, [pendingQuoteSelection]);

  if (!activeThreadPanel) return null;

  if (activeThreadPanel.kind === "draft") {
    return (
      <form
        className="thread-panel thread-chat-floating-card thread-chat-float-in"
        data-thread-chat-panel
        style={getFloatingStyle(activePanelRect, 520)}
        onSubmit={(event) => {
          event.preventDefault();
          createSubthreadFromPanel(draft, draftModelId);
        }}
      >
        <header className="thread-panel-header">
          <div>
            <strong>New thread</strong>
          </div>
          <button
            aria-label="Close thread panel"
            className="thread-panel-close"
            type="button"
            onClick={closePanel}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </header>
        <div className="thread-quote">
          <ThreadQuoteMarkdown text={activeThreadPanel.selection.selectedText} />
        </div>
        <textarea
          autoFocus
          placeholder="Ask a thread question..."
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              createSubthreadFromPanel(draft, draftModelId);
            }
          }}
        />
        <div className="thread-panel-footer">
          <select
            aria-label="Thread model"
            className="thread-model-selector"
            value={draftModelId}
            onChange={(event) =>
              setDraftModelId(event.target.value as LocalModelId)
            }
          >
            {LOCAL_MODEL_OPTIONS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
            ))}
          </select>
          <button
            aria-label="Create thread"
            disabled={draft.trim().length === 0}
            type="submit"
          >
            <Send size={15} strokeWidth={2} />
          </button>
        </div>
      </form>
    );
  }

  const anchor = state.anchors[activeThreadPanel.anchorId];
  const subthread = state.subthreads[activeThreadPanel.subthreadId];
  const chat = panelChat;
  if (!anchor || !subthread || !chat) return null;

  const visibleMessages = chat.messages.filter(
    (message) => message.id !== subthread.seedMessageId,
  );
  const isRunning = subthread.status === "running";
  const changeThreadModel = (modelId: LocalModelId) => {
    updateSubthread(subthread.id, (current) => ({
      ...current,
      modelId,
      updatedAt: new Date().toISOString(),
    }));
  };
  const attachThreadQuote = (selection: ThreadPanelQuoteDraft) => {
    setReplyQuote(selection);
    setPendingQuoteSelection(null);
    clearWindowSelection();
    window.requestAnimationFrame(() => {
      replyFormRef.current?.scrollIntoView({
        block: "end",
        behavior: "smooth",
      });
      replyInputRef.current?.focus();
    });
  };

  return (
    <section
      className="thread-panel thread-chat-floating-card thread-chat-float-in"
      data-thread-chat-panel
      style={getFloatingStyle(activePanelRect, 540, 420)}
    >
      <header className="thread-panel-header">
        <div>
          <strong>Thread</strong>
        </div>
        <button
          aria-label="Close thread panel"
          className="thread-panel-close"
          type="button"
          onClick={closePanel}
        >
          <X size={15} strokeWidth={2} />
        </button>
      </header>
      <ThreadSelectableContent
        className="thread-quote"
        contentId="thread-anchor"
        onSelectQuote={setPendingQuoteSelection}
      >
        <ThreadQuoteMarkdown text={anchor.selectedText} />
      </ThreadSelectableContent>
      <ThreadSelectableContent
        className="thread-question"
        contentId="thread-question"
        onSelectQuote={setPendingQuoteSelection}
      >
        <span>Question</span>
        <ThreadChatMarkdown text={subthread.question} />
      </ThreadSelectableContent>
      <div className="thread-replies">
        {visibleMessages.map((message) => (
          <ThreadSelectableContent
            key={message.id}
            className="thread-reply"
            contentId={`thread-message:${message.id}`}
            dataRole={message.role}
            onSelectQuote={setPendingQuoteSelection}
          >
            <MessagePartMarkdown message={message} />
          </ThreadSelectableContent>
        ))}
        {isRunning ? (
          <div className="thread-reply thread-reply-pending">
            <LoadingResponse variant="thread" />
          </div>
        ) : null}
      </div>
      <ThreadInlineQuotePopover
        selection={pendingQuoteSelection}
        onAsk={attachThreadQuote}
      />
      <form
        ref={replyFormRef}
        className="thread-reply-form"
        onSubmit={(event) => {
          event.preventDefault();
          const value = draft.trim();
          if (!value) return;
          const outgoingText = replyQuote
            ? createQuotedComposerMessage(replyQuote, value)
            : value;
          setDraft("");
          setReplyQuote(null);
          void chat.sendMessage({ text: outgoingText });
        }}
      >
        {replyQuote ? (
          <div className="thread-reply-quote">
            <Quote size={15} strokeWidth={2.1} />
            <div className="thread-reply-quote-content">
              <ThreadChatMarkdown text={replyQuote.selectedText} />
            </div>
            <IconButton label="Remove quote" onClick={() => setReplyQuote(null)}>
              <X size={15} strokeWidth={1.9} />
            </IconButton>
          </div>
        ) : null}
        <div className="thread-reply-row">
          <input
            ref={replyInputRef}
            aria-label="Reply in thread"
            placeholder="Add a reply"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <select
            aria-label="Thread model"
            className="thread-model-selector"
            value={subthread.modelId}
            onChange={(event) =>
              changeThreadModel(event.target.value as LocalModelId)
            }
          >
            {LOCAL_MODEL_OPTIONS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
            ))}
          </select>
          <button
            aria-label="Send thread reply"
            disabled={draft.trim().length === 0}
            type="submit"
          >
            <Send size={14} strokeWidth={2} />
          </button>
        </div>
      </form>
    </section>
  );
}

function ThreadInteractionLayer() {
  const {
    selectionAction,
    isPanelOpen,
    closePanel,
    closeSelectionAction,
  } = useThreadChat();

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target =
        event.target instanceof HTMLElement ? event.target : null;
      if (
        !target ||
        target.closest(
          "[data-thread-chat-panel],[data-thread-question-popover],[data-thread-inline-quote-popover],[data-thread-anchor-id]",
        )
      ) {
        return;
      }
      if (isPanelOpen) closePanel();
      if (selectionAction) closeSelectionAction();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [closePanel, closeSelectionAction, isPanelOpen, selectionAction]);

  return (
    <>
      <ThreadQuestionPopover />
      <ThreadPanel />
    </>
  );
}

function Composer({
  isHome,
  draft,
  isBusy,
  skillNames,
  selectedModelId,
  onDraftChange,
  onModelChange,
  onSubmit,
  onStop,
}: Readonly<{
  isHome: boolean;
  draft: string;
  isBusy: boolean;
  skillNames: string[];
  selectedModelId: LocalModelId;
  onDraftChange: (value: string) => void;
  onModelChange: (value: LocalModelId) => void;
  onSubmit: () => void;
  onStop: () => void;
}>) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [cursorPosition, setCursorPosition] = useState(0);
  const [selectedSkillIndex, setSelectedSkillIndex] = useState(0);
  const canSubmit = draft.trim().length > 0 && !isBusy;
  const activeSkillToken = useMemo(
    () => getActiveSkillToken(draft, cursorPosition),
    [cursorPosition, draft],
  );
  const suggestedSkills = useMemo(() => {
    if (!activeSkillToken) return [];
    return skillNames
      .filter((name) => name.startsWith(activeSkillToken.prefix))
      .slice(0, 8);
  }, [activeSkillToken, skillNames]);
  const showSkillSuggestions = suggestedSkills.length > 0;

  useEffect(() => {
    setSelectedSkillIndex(0);
  }, [activeSkillToken?.prefix]);

  const updateCursorPosition = () => {
    const input = inputRef.current;
    setCursorPosition(input?.selectionStart ?? draft.length);
  };

  const applySkillSuggestion = (skillName: string) => {
    if (!activeSkillToken) return;
    const nextDraft = replaceActiveSkillToken(draft, activeSkillToken, skillName);
    const nextCursorPosition = activeSkillToken.start + skillName.length + 1;
    onDraftChange(nextDraft);
    setCursorPosition(nextCursorPosition);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCursorPosition, nextCursorPosition);
    });
  };

  return (
    <form
      className="composer no-drag"
      data-state={isHome ? "home" : "chat"}
      onSubmit={(event) => {
        event.preventDefault();
        if (isBusy) {
          onStop();
          return;
        }
        onSubmit();
      }}
    >
      <IconButton label="Attach" className="composer-plus">
        <Plus size={20} strokeWidth={1.9} />
      </IconButton>
      <input
        ref={inputRef}
        aria-label="Message"
        aria-controls={showSkillSuggestions ? "skill-suggestions" : undefined}
        aria-expanded={showSkillSuggestions}
        aria-haspopup="listbox"
        placeholder="Ask thread-chat anything"
        value={draft}
        onChange={(event) => {
          onDraftChange(event.target.value);
          setCursorPosition(event.currentTarget.selectionStart ?? 0);
        }}
        onClick={updateCursorPosition}
        onKeyDown={(event) => {
          if (!showSkillSuggestions) return;

          if (event.key === "Tab" || event.key === "Enter") {
            event.preventDefault();
            applySkillSuggestion(suggestedSkills[selectedSkillIndex]);
            return;
          }

          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSelectedSkillIndex((index) => (index + 1) % suggestedSkills.length);
            return;
          }

          if (event.key === "ArrowUp") {
            event.preventDefault();
            setSelectedSkillIndex(
              (index) =>
                (index - 1 + suggestedSkills.length) % suggestedSkills.length,
            );
            return;
          }

          if (event.key === "Escape") {
            event.preventDefault();
            setCursorPosition(0);
          }
        }}
        onKeyUp={updateCursorPosition}
      />
      {showSkillSuggestions ? (
        <div
          id="skill-suggestions"
          className="skill-suggestions"
          role="listbox"
          aria-label="Skill suggestions"
        >
          {suggestedSkills.map((skillName, index) => (
            <button
              key={skillName}
              className="skill-suggestion"
              data-active={index === selectedSkillIndex}
              role="option"
              aria-selected={index === selectedSkillIndex}
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                applySkillSuggestion(skillName);
              }}
            >
              <span className="skill-suggestion-prefix">$</span>
              <span>{skillName}</span>
            </button>
          ))}
        </div>
      ) : null}
      <select
        aria-label="Model"
        className="model-selector"
        value={selectedModelId}
        onChange={(event) => onModelChange(event.target.value as LocalModelId)}
      >
        {LOCAL_MODEL_OPTIONS.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label}
          </option>
        ))}
      </select>
      <button
        aria-label={isBusy ? "Stop response" : canSubmit ? "Send" : "Voice"}
        className="composer-action"
        disabled={!isBusy && !canSubmit}
        title={isBusy ? "Stop response" : canSubmit ? "Send" : "Voice"}
        type="submit"
      >
        {isBusy ? (
          <Square size={15} strokeWidth={2} />
        ) : canSubmit ? (
          <ArrowUp size={18} strokeWidth={2} />
        ) : (
          <Mic size={18} strokeWidth={1.85} />
        )}
      </button>
    </form>
  );
}

export default function Home() {
  const [draft, setDraft] = useState("");
  const [platform, setPlatform] = useState("web");
  const [skillNames, setSkillNames] = useState<string[]>([]);
  const [selectedModelId, setSelectedModelId] =
    useState<LocalModelId>(DEFAULT_MODEL_ID);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState<PersistedChatHistoryState>(
    EMPTY_CHAT_HISTORY_STATE,
  );
  const [currentChatId, setCurrentChatId] = useState(() => createId("chat"));
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const chatHistoryRef = useRef<PersistedChatHistoryState>(
    EMPTY_CHAT_HISTORY_STATE,
  );
  const shouldSkipNextMainChatPersistRef = useRef(false);
  const selectedModelIdRef = useRef<LocalModelId>(DEFAULT_MODEL_ID);
  const [isMainChatHydrated, setIsMainChatHydrated] = useState(false);
  selectedModelIdRef.current = selectedModelId;
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        prepareSendMessagesRequest: async (options) => ({
          body: {
            ...options.body,
            messages: options.messages,
            modelId: selectedModelIdRef.current,
          },
        }),
      }),
    [],
  );
  const { messages, sendMessage, status, stop, regenerate, setMessages, error } =
    useChat({ experimental_throttle: 60, transport });

  const isBusy = status === "submitted" || status === "streaming";
  const isHome = messages.length === 0;

  useEffect(() => {
    setPlatform(window.threadChat?.platform ?? "web");
  }, []);

  useEffect(() => {
    if (!isHistoryOpen) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsHistoryOpen(false);
    };

    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isHistoryOpen]);

  useEffect(() => {
    const storedHistory = migrateChatHistoryState(
      readJsonStorage(CHAT_HISTORY_STATE_KEY, EMPTY_CHAT_HISTORY_STATE),
    );
    const legacyState = migrateMainChatState(
      readJsonStorage(MAIN_CHAT_STATE_KEY, EMPTY_MAIN_CHAT_STATE),
    );
    const storedCurrentChatId = window.localStorage.getItem(CURRENT_CHAT_ID_KEY);
    const matchingChat = storedHistory.chats.find(
      (chat) => chat.id === storedCurrentChatId,
    );
    const fallbackChat = storedHistory.chats[0] ?? null;
    const legacyChatId = storedCurrentChatId ?? createId("chat");
    const now = new Date().toISOString();
    const nextHistory =
      storedHistory.chats.length === 0 && legacyState.messages.length > 0
        ? upsertMainChatHistory(
            storedHistory,
            legacyChatId,
            legacyState.messages,
            now,
          )
        : storedHistory;
    const selectedChat =
      matchingChat ??
      (storedHistory.chats.length === 0 && legacyState.messages.length > 0
        ? nextHistory.chats[0]
        : fallbackChat);
    const nextChatId = selectedChat?.id ?? storedCurrentChatId ?? createId("chat");

    chatHistoryRef.current = nextHistory;
    setChatHistory(nextHistory);
    setCurrentChatId(nextChatId);
    window.localStorage.setItem(CURRENT_CHAT_ID_KEY, nextChatId);
    writeJsonStorage(CHAT_HISTORY_STATE_KEY, nextHistory);

    if (selectedChat?.messages.length) {
      shouldSkipNextMainChatPersistRef.current = true;
      setMessages(selectedChat.messages);
    }

    setIsMainChatHydrated(true);
  }, [setMessages]);

  useEffect(() => {
    if (!isMainChatHydrated) return;

    if (shouldSkipNextMainChatPersistRef.current) {
      shouldSkipNextMainChatPersistRef.current = false;
      return;
    }

    if (messages.length > 0) {
      const nextHistory = upsertMainChatHistory(
        chatHistoryRef.current,
        currentChatId,
        messages,
        new Date().toISOString(),
      );
      chatHistoryRef.current = nextHistory;
      setChatHistory(nextHistory);
      writeJsonStorage(CHAT_HISTORY_STATE_KEY, nextHistory);
    }

    window.localStorage.setItem(CURRENT_CHAT_ID_KEY, currentChatId);
    writeJsonStorage(MAIN_CHAT_STATE_KEY, { messages });
  }, [currentChatId, isMainChatHydrated, messages]);

  useEffect(() => {
    let cancelled = false;

    void fetch("/api/skills")
      .then((response) => (response.ok ? response.json() : { skills: [] }))
      .then((data: { skills?: unknown }) => {
        if (cancelled || !Array.isArray(data.skills)) return;
        setSkillNames(
          data.skills.filter((skill): skill is string => typeof skill === "string"),
        );
      })
      .catch(() => {
        if (!cancelled) setSkillNames([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, status]);

  const submitDraft = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    void sendMessage({ text });
  };

  const resetChat = () => {
    stop();
    setDraft("");
    const nextChatId = createId("chat");
    setCurrentChatId(nextChatId);
    window.localStorage.setItem(CURRENT_CHAT_ID_KEY, nextChatId);
    setMessages([]);
    writeJsonStorage(MAIN_CHAT_STATE_KEY, EMPTY_MAIN_CHAT_STATE);
    setIsHistoryOpen(false);
  };

  const openHistoryChat = (chat: PersistedChatRecord) => {
    stop();
    setDraft("");
    shouldSkipNextMainChatPersistRef.current = true;
    setCurrentChatId(chat.id);
    window.localStorage.setItem(CURRENT_CHAT_ID_KEY, chat.id);
    writeJsonStorage(MAIN_CHAT_STATE_KEY, { messages: chat.messages });
    setMessages(chat.messages);
    setIsHistoryOpen(false);
  };

  const deleteHistoryChat = (chat: PersistedChatRecord) => {
    stop();
    setDraft("");

    const nextHistory = removeChatFromHistory(chatHistoryRef.current, chat.id);
    chatHistoryRef.current = nextHistory;
    setChatHistory(nextHistory);
    writeJsonStorage(CHAT_HISTORY_STATE_KEY, nextHistory);

    if (chat.id !== currentChatId) return;

    const nextChat = nextHistory.chats[0] ?? null;
    const nextChatId = nextChat?.id ?? createId("chat");
    shouldSkipNextMainChatPersistRef.current = true;
    setCurrentChatId(nextChatId);
    window.localStorage.setItem(CURRENT_CHAT_ID_KEY, nextChatId);
    writeJsonStorage(
      MAIN_CHAT_STATE_KEY,
      nextChat ? { messages: nextChat.messages } : EMPTY_MAIN_CHAT_STATE,
    );
    setMessages(nextChat?.messages ?? []);
  };

  return (
    <ThreadChatProvider mainMessages={messages} onResetMainMessages={resetChat}>
      <div
        className={`app ${isHome ? "home" : "chat"}`}
        data-history-open={isHistoryOpen}
      >
        <Titlebar
          isChat={!isHome}
          platform={platform}
          onReset={resetChat}
          onToggleHistory={() => setIsHistoryOpen((isOpen) => !isOpen)}
        />
        <HistoryPanel
          chats={chatHistory.chats}
          currentChatId={currentChatId}
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          onDeleteChat={deleteHistoryChat}
          onNewChat={resetChat}
          onOpenChat={openHistoryChat}
        />

        {isHome ? (
          <main className="home-stage" aria-label="Welcome">
            <h1 className="hero">
              {WELCOME_LINES.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </h1>
          </main>
        ) : (
          <main className="conversation-scroll" aria-label="Conversation">
            <div className="conversation">
              {messages.map((message, index) =>
                message.role === "user" ? (
                  <UserMessage key={message.id} message={message} />
                ) : (
                  <AssistantMessage
                    key={message.id}
                    message={message}
                    isLast={index === messages.length - 1}
                    onRegenerate={() => void regenerate()}
                  />
                ),
              )}
              {isBusy && messages[messages.length - 1]?.role === "user" ? (
                <article className="assistant-message assistant-message-pending">
                  <LoadingResponse variant="main" />
                </article>
              ) : null}
              {error ? (
                <p className="chat-error" role="alert">
                  {error.message}
                </p>
              ) : null}
              <div ref={bottomRef} />
            </div>
          </main>
        )}

        <Composer
          draft={draft}
          isBusy={isBusy}
          isHome={isHome}
          skillNames={skillNames}
          selectedModelId={selectedModelId}
          onDraftChange={setDraft}
          onModelChange={setSelectedModelId}
          onStop={stop}
          onSubmit={submitDraft}
        />
        <ThreadInteractionLayer />
      </div>
    </ThreadChatProvider>
  );
}
