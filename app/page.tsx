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
  Share2,
  Square,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useChat, type UIMessage } from "@ai-sdk/react";
import { useEffect, useMemo, useRef, useState } from "react";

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
      <div className="assistant-copy">
        <MessageText text={text} />
      </div>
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
      <div className="user-bubble">{text}</div>
    </article>
  );
}

function Composer({
  isHome,
  draft,
  isBusy,
  onDraftChange,
  onSubmit,
  onStop,
}: Readonly<{
  isHome: boolean;
  draft: string;
  isBusy: boolean;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
}>) {
  const canSubmit = draft.trim().length > 0 && !isBusy;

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
        aria-label="Message"
        placeholder="Ask thread-chat anything"
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
      />
      <span className="model-label">Fast</span>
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
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const { messages, sendMessage, status, stop, regenerate, setMessages, error } =
    useChat({ experimental_throttle: 60 });

  const isBusy = status === "submitted" || status === "streaming";
  const isHome = messages.length === 0;

  useEffect(() => {
    setPlatform(window.threadChat?.platform ?? "web");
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
                <div className="typing-indicator" aria-label="thread-chat is typing">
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
        onDraftChange={setDraft}
        onStop={stop}
        onSubmit={submitDraft}
      />
    </div>
  );
}
