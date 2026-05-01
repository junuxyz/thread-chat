"use client";

import {
  ArrowUp,
  Copy,
  Edit3,
  Maximize2,
  Mic,
  Minus,
  MoreHorizontal,
  PanelLeft,
  Plus,
  RefreshCcw,
  Send,
  Share2,
  Square,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useChat, type UIMessage } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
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
  ThreadChatProvider,
  applyHighlights,
  useThreadChat,
} from "@/components/thread-chat-context";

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

const WELCOME_LINES = ["Hello, I'm thread-chat.", "How can I help you today?"];

const ASSISTANT_DISCLAIMER =
  "thread-chat can make mistakes, so double-check important responses.";

const extractText = (message: UIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();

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
  onReset,
}: Readonly<{ isChat: boolean; platform: string; onReset: () => void }>) {
  return (
    <header
      className={`titlebar platform-${platform}`}
      aria-label="Application title bar"
    >
      <IconButton
        label="Toggle sidebar"
        className="sidebar-toggle no-drag"
        onClick={onReset}
      >
        <PanelLeft size={18} strokeWidth={1.8} />
      </IconButton>

      {isChat ? (
        <>
          <div className="top-toolbar no-drag" aria-label="Conversation tools">
            <IconButton label="New chat" onClick={onReset}>
              <Edit3 size={17} strokeWidth={1.8} />
            </IconButton>
            <IconButton label="Share">
              <Share2 size={17} strokeWidth={1.8} />
            </IconButton>
            <IconButton label="More">
              <MoreHorizontal size={19} strokeWidth={1.8} />
            </IconButton>
          </div>
          <IconButton label="More options" className="top-round no-drag">
            <MoreHorizontal size={19} strokeWidth={1.8} />
          </IconButton>
        </>
      ) : null}

      <WindowControls platform={platform} />
    </header>
  );
}

function MessageText({ text }: Readonly<{ text: string }>) {
  const paragraphs = useMemo(
    () => text.split(/\n{2,}/).filter((line) => line.trim().length > 0),
    [text],
  );

  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={`${index}-${paragraph.slice(0, 18)}`}>{paragraph}</p>
      ))}
    </>
  );
}

function truncateText(text: string, maxLength = 160) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > maxLength
    ? `${compact.slice(0, maxLength - 1).trim()}...`
    : compact;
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
    applyHighlights(
      body,
      messageAnchors,
      activeAnchorId ?? undefined,
      hoveredAnchorId ?? undefined,
    );
  }, [activeAnchorId, hoveredAnchorId, messageAnchors]);

  const findMark = (target: EventTarget | null) =>
    target instanceof HTMLElement
      ? target.closest<HTMLElement>("mark.thread-chat-mark")
      : null;

  return (
    <div
      ref={bodyRef}
      className={className}
      data-message-id={message.id}
      data-role={message.role}
      data-thread-chat-body
      onClick={(event) => {
        const mark = findMark(event.target);
        const anchorId = mark?.dataset.anchorId;
        if (!mark || !anchorId) return;
        event.preventDefault();
        openAnchor(anchorId, mark.getBoundingClientRect());
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const mark = findMark(event.target);
        const anchorId = mark?.dataset.anchorId;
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
  if (!text) return null;

  return (
    <article className="assistant-message">
      <ThreadAwareMessageBody message={message} className="assistant-copy">
        <MessageText text={text} />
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
      {isLast ? <p className="disclaimer">{ASSISTANT_DISCLAIMER}</p> : null}
    </article>
  );
}

function UserMessage({ message }: Readonly<{ message: UIMessage }>) {
  const text = extractText(message);
  if (!text) return null;

  return (
    <article className="user-message">
      <ThreadAwareMessageBody message={message} className="user-bubble">
        <MessageText text={text} />
      </ThreadAwareMessageBody>
    </article>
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
      <span className="thread-question-icon" aria-hidden="true">
        ✎
      </span>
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
  } = useThreadChat();
  const [draft, setDraft] = useState("");
  const [panelChat, setPanelChat] =
    useState<ReturnType<typeof getSubthreadChat>>(null);
  const panelSubthreadId =
    activeThreadPanel?.kind === "thread" ? activeThreadPanel.subthreadId : null;

  useEffect(() => {
    setDraft("");
  }, [activeThreadPanel]);

  useEffect(() => {
    if (!panelSubthreadId) {
      setPanelChat(null);
      return;
    }

    setPanelChat(getSubthreadChat(panelSubthreadId));
  }, [getSubthreadChat, panelSubthreadId]);

  if (!activeThreadPanel) return null;

  if (activeThreadPanel.kind === "draft") {
    return (
      <form
        className="thread-panel thread-chat-floating-card thread-chat-float-in"
        data-thread-chat-panel
      style={getFloatingStyle(activePanelRect, 520)}
        onSubmit={(event) => {
          event.preventDefault();
          createSubthreadFromPanel(draft);
        }}
    >
        <div className="thread-question-kicker">New thread</div>
        <textarea
          autoFocus
          placeholder="Ask a thread question..."
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              createSubthreadFromPanel(draft);
            }
          }}
        />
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

  return (
    <section
      className="thread-panel thread-chat-floating-card thread-chat-float-in"
      data-thread-chat-panel
      style={getFloatingStyle(activePanelRect, 540, 420)}
    >
      <header className="thread-panel-header">
        <span className="thread-avatar">P</span>
        <div>
          <strong>Thread</strong>
          <span>Inline answer</span>
        </div>
      </header>
      <blockquote>{truncateText(anchor.selectedText, 220)}</blockquote>
      <div className="thread-question">{subthread.question}</div>
      <div className="thread-replies">
        {visibleMessages.map((message) => (
          <div
            key={message.id}
            className="thread-reply"
            data-role={message.role}
          >
            {extractText(message)}
          </div>
        ))}
        {isRunning ? (
          <div className="thread-reply thread-reply-pending">Thinking...</div>
        ) : null}
      </div>
      <form
        className="thread-reply-form"
        onSubmit={(event) => {
          event.preventDefault();
          const value = draft.trim();
          if (!value) return;
          setDraft("");
          void chat.sendMessage({ text: value });
        }}
      >
        <input
          aria-label="Reply in thread"
          placeholder="Add a reply"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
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
          "[data-thread-chat-panel],[data-thread-question-popover],mark.thread-chat-mark",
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
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const selectedModelIdRef = useRef<LocalModelId>(DEFAULT_MODEL_ID);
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
    setMessages([]);
  };

  return (
    <ThreadChatProvider mainMessages={messages} onResetMainMessages={resetChat}>
      <div className={`app ${isHome ? "home" : "chat"}`}>
        <Titlebar isChat={!isHome} platform={platform} onReset={resetChat} />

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
                  <div
                    className="typing-indicator"
                    aria-label="thread-chat is typing"
                  >
                    <span />
                    <span />
                    <span />
                  </div>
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
