"use client";

import type { UIMessage } from "@ai-sdk/react";

export const INLINE_STATE_KEY = "thread-chat:inline-state";

export const INLINE_THREAD_MODEL_ID = "codex-gpt-5.5";

export const INLINE_THREAD_SYSTEM_PROMPT =
  "You are ChatGPT answering an inline thread inside a larger chat. Use only the supplied conversation context up to the highlighted message. Explain like a helpful tutor, keep it short, direct, and easy to understand.";

export type StoredAnchor = {
  id: string;
  messageId: string;
  messageRole: "user" | "assistant";
  selectedText: string;
  startOffset: number;
  endOffset: number;
  createdAt: string;
  updatedAt: string;
  latestSubthreadId: string;
  subthreadIds: string[];
};

export type StoredSubthread = {
  id: string;
  anchorId: string;
  question: string;
  messages: UIMessage[];
  baseMessages: UIMessage[];
  seedMessageId: string;
  seedRequestState: "pending" | "running" | "complete";
  status: "idle" | "running" | "error";
  createdAt: string;
  updatedAt: string;
};

export type PersistedInlineState = {
  anchors: Record<string, StoredAnchor>;
  subthreads: Record<string, StoredSubthread>;
};

export const EMPTY_INLINE_STATE: PersistedInlineState = {
  anchors: {},
  subthreads: {},
};

export type SelectionDraft = {
  anchorId?: string;
  messageId: string;
  messageRole: "user" | "assistant";
  selectedText: string;
  startOffset: number;
  endOffset: number;
  rect: DOMRect;
};

export const createId = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

export const readJsonStorage = <T>(key: string, fallback: T): T => {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const writeJsonStorage = (key: string, value: unknown) => {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(value));
};

export const getMessageText = (message: UIMessage) => {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();
};

export const toRequestSafeMessages = (messages: UIMessage[]): UIMessage[] => {
  return messages
    .map((message, index) => {
      const text = getMessageText(message);
      if (!text) return null;

      return {
        id: `${message.role}-${index}-${createId("req")}`,
        role: message.role,
        parts: [{ type: "text", text }],
        ...(message.metadata ? { metadata: message.metadata } : {}),
      } satisfies UIMessage;
    })
    .filter((message) => message !== null);
};

export const sliceMessagesUntil = (
  messages: UIMessage[],
  messageId: string,
): UIMessage[] => {
  let index = messages.findIndex((message) => message.id === messageId);
  if (index === -1) return messages;

  while (messages[index + 1]?.role === "assistant") {
    index++;
  }

  return messages.slice(0, index + 1);
};

export const createInlineSeedMessage = (
  seedMessageId: string,
  question: string,
  anchor: Pick<StoredAnchor, "messageId" | "selectedText">,
): UIMessage => ({
  id: seedMessageId,
  role: "user",
  parts: [
    {
      type: "text",
      text: `Based on the content, I have a question about "${anchor.selectedText}". Question: "${question}". Explain in a helpful manner, tutor, explain very easily. Keep it short and straight to the point.`,
    },
  ],
  metadata: {
    custom: {
      quote: {
        text: anchor.selectedText,
        messageId: anchor.messageId,
      },
    },
  },
});

export const migrateInlineState = (
  state: PersistedInlineState,
  mainMessages: UIMessage[],
): PersistedInlineState => {
  let changed = false;
  const subthreads = Object.fromEntries(
    Object.entries(state.subthreads).map(([id, subthread]) => {
      const legacy = subthread as Partial<StoredSubthread> & StoredSubthread;
      if (legacy.baseMessages && legacy.seedMessageId) return [id, subthread];

      const anchor = state.anchors[subthread.anchorId];
      if (!anchor) return [id, subthread];

      changed = true;
      const seedMessageId = createId("inline-seed");
      return [
        id,
        {
          ...subthread,
          baseMessages: sliceMessagesUntil(mainMessages, anchor.messageId),
          seedMessageId,
          seedRequestState:
            subthread.messages.length > 0 ? "complete" : "pending",
        } satisfies StoredSubthread,
      ];
    }),
  ) as Record<string, StoredSubthread>;

  return changed ? { ...state, subthreads } : state;
};

export const getSelectionOffsets = (
  container: HTMLElement,
  range: Range,
): { startOffset: number; endOffset: number } | null => {
  const startRange = document.createRange();
  startRange.selectNodeContents(container);
  startRange.setEnd(range.startContainer, range.startOffset);

  const endRange = document.createRange();
  endRange.selectNodeContents(container);
  endRange.setEnd(range.endContainer, range.endOffset);

  const startOffset = startRange.toString().length;
  const endOffset = endRange.toString().length;

  if (endOffset <= startOffset) return null;
  return { startOffset, endOffset };
};

type TextNodeBoundary = {
  node: Text;
  startOffset: number;
  endOffset: number;
};

const highlightSignatureCache = new WeakMap<HTMLElement, string>();

const collectTextNodeBoundaries = (container: HTMLElement) => {
  const walker = document.createTreeWalker(
    container,
    NodeFilter.SHOW_TEXT,
    null,
  );
  const boundaries: TextNodeBoundary[] = [];
  let offset = 0;

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const length = node.textContent?.length ?? 0;
    if (length === 0) continue;
    boundaries.push({ node, startOffset: offset, endOffset: offset + length });
    offset += length;
  }

  return boundaries;
};

const getHighlightSignature = (
  anchors: StoredAnchor[],
  activeAnchorId?: string,
  hoveredAnchorId?: string,
) => {
  return anchors
    .map((anchor) =>
      [
        anchor.id,
        anchor.startOffset,
        anchor.endOffset,
        anchor.subthreadIds.length,
        activeAnchorId === anchor.id ? "active" : "",
        hoveredAnchorId === anchor.id ? "hovered" : "",
      ].join(":"),
    )
    .join("|");
};

const unwrapExistingMarks = (container: HTMLElement) => {
  const marks = Array.from(
    container.querySelectorAll<HTMLElement>("mark.thread-chat-mark"),
  );

  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
};

const createMark = (
  anchor: StoredAnchor,
  activeAnchorId?: string,
  hoveredAnchorId?: string,
) => {
  const mark = document.createElement("mark");
  mark.className = "thread-chat-mark";
  mark.dataset.anchorId = anchor.id;
  mark.dataset.branchCount = String(anchor.subthreadIds.length);
  mark.dataset.multiBranch =
    anchor.subthreadIds.length > 1 ? "true" : "false";
  mark.dataset.active = activeAnchorId === anchor.id ? "true" : "false";
  mark.dataset.hovered = hoveredAnchorId === anchor.id ? "true" : "false";
  mark.tabIndex = 0;
  return mark;
};

const wrapTextRange = (
  boundary: TextNodeBoundary,
  anchor: StoredAnchor,
  activeAnchorId?: string,
  hoveredAnchorId?: string,
) => {
  const start = Math.max(anchor.startOffset, boundary.startOffset);
  const end = Math.min(anchor.endOffset, boundary.endOffset);
  if (end <= start) return;

  const localStart = start - boundary.startOffset;
  const localEnd = end - boundary.startOffset;
  const range = document.createRange();
  range.setStart(boundary.node, localStart);
  range.setEnd(boundary.node, localEnd);

  const mark = createMark(anchor, activeAnchorId, hoveredAnchorId);
  try {
    range.surroundContents(mark);
  } catch {
    const contents = range.extractContents();
    mark.append(contents);
    range.insertNode(mark);
  }
};

export const applyHighlights = (
  container: HTMLElement,
  anchors: StoredAnchor[],
  activeAnchorId?: string,
  hoveredAnchorId?: string,
) => {
  const sortedAnchors = [...anchors].sort(
    (left, right) => left.startOffset - right.startOffset,
  );
  const signature = getHighlightSignature(
    sortedAnchors,
    activeAnchorId,
    hoveredAnchorId,
  );

  if (highlightSignatureCache.get(container) === signature) return;
  highlightSignatureCache.set(container, signature);
  unwrapExistingMarks(container);

  if (sortedAnchors.length === 0) return;
  const boundaries = collectTextNodeBoundaries(container);

  for (const anchor of sortedAnchors) {
    const matching = boundaries.filter(
      (boundary) =>
        anchor.startOffset < boundary.endOffset &&
        anchor.endOffset > boundary.startOffset,
    );
    for (const boundary of matching) {
      if (!boundary.node.isConnected) continue;
      wrapTextRange(boundary, anchor, activeAnchorId, hoveredAnchorId);
    }
  }
};
