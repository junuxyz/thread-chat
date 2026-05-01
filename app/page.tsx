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
        skillNames={skillNames}
        selectedModelId={selectedModelId}
        onDraftChange={setDraft}
        onModelChange={setSelectedModelId}
        onStop={stop}
        onSubmit={submitDraft}
      />
    </div>
  );
}
