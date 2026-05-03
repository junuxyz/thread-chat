"use client";

import type { UIMessage } from "@ai-sdk/react";
import { resolveModelId, type LocalModelId } from "./local-models.ts";

export const INLINE_STATE_KEY = "thread-chat:inline-state";
export const MAIN_CHAT_STATE_KEY = "thread-chat:main-chat-state";
export const CHAT_HISTORY_STATE_KEY = "thread-chat:chat-history-state";
export const CURRENT_CHAT_ID_KEY = "thread-chat:current-chat-id";

export const INLINE_THREAD_MODEL_ID: LocalModelId = "codex-gpt-5.3-codex-spark";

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
  modelId: LocalModelId;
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

export type PersistedMainChatState = {
  messages: UIMessage[];
};

export const EMPTY_MAIN_CHAT_STATE: PersistedMainChatState = {
  messages: [],
};

export type PersistedChatRecord = {
  id: string;
  title: string;
  messages: UIMessage[];
  createdAt: string;
  updatedAt: string;
};

export type PersistedChatHistoryState = {
  chats: PersistedChatRecord[];
};

export const EMPTY_CHAT_HISTORY_STATE: PersistedChatHistoryState = {
  chats: [],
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

export const createQuotedComposerMessage = (
  quote: Pick<SelectionDraft, "selectedText">,
  question: string,
) => {
  const value = question.trim();
  const selectedText = quote.selectedText.trim();
  if (!value) return "";
  if (!selectedText) return value;

  const quotedLines = selectedText
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");

  return `Answer my question about this selected part of the conversation:\n\n${quotedLines}\n\n${value}`;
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

const isPersistedMessage = (message: unknown): message is UIMessage => {
  if (!message || typeof message !== "object") return false;

  const candidate = message as Partial<UIMessage>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.role === "string" &&
    Array.isArray(candidate.parts)
  );
};

export const migrateMainChatState = (
  state: unknown,
): PersistedMainChatState => {
  if (!state || typeof state !== "object") return EMPTY_MAIN_CHAT_STATE;

  const messages = (state as Partial<PersistedMainChatState>).messages;
  if (!Array.isArray(messages)) return EMPTY_MAIN_CHAT_STATE;

  return {
    messages: messages.filter(isPersistedMessage),
  };
};

export const getMessageText = (message: UIMessage) => {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();
};

const isStringTimestamp = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const createChatTitle = (messages: UIMessage[]) => {
  const firstUserText = messages
    .filter((message) => message.role === "user")
    .map(getMessageText)
    .find((text) => text.length > 0);
  const titleSource = firstUserText ?? messages.map(getMessageText).find(Boolean);
  if (!titleSource) return "New chat";

  const compact = titleSource.replace(/\s+/g, " ").trim();
  return compact.length > 48 ? `${compact.slice(0, 47).trim()}...` : compact;
};

const byUpdatedAtDescending = (
  left: PersistedChatRecord,
  right: PersistedChatRecord,
) => right.updatedAt.localeCompare(left.updatedAt);

const isPersistedChatRecord = (
  record: unknown,
): record is PersistedChatRecord => {
  if (!record || typeof record !== "object") return false;

  const candidate = record as Partial<PersistedChatRecord>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    Array.isArray(candidate.messages) &&
    candidate.messages.every(isPersistedMessage) &&
    isStringTimestamp(candidate.createdAt) &&
    isStringTimestamp(candidate.updatedAt)
  );
};

export const migrateChatHistoryState = (
  state: unknown,
): PersistedChatHistoryState => {
  if (!state || typeof state !== "object") return EMPTY_CHAT_HISTORY_STATE;

  const chats = (state as Partial<PersistedChatHistoryState>).chats;
  if (!Array.isArray(chats)) return EMPTY_CHAT_HISTORY_STATE;

  return {
    chats: chats.filter(isPersistedChatRecord).sort(byUpdatedAtDescending),
  };
};

export const upsertMainChatHistory = (
  history: PersistedChatHistoryState,
  chatId: string,
  messages: UIMessage[],
  now: string,
): PersistedChatHistoryState => {
  const existing = history.chats.find((chat) => chat.id === chatId);
  const remaining = history.chats.filter((chat) => chat.id !== chatId);

  if (messages.length === 0) {
    return { chats: remaining.sort(byUpdatedAtDescending) };
  }

  return {
    chats: [
      {
        id: chatId,
        title: createChatTitle(messages),
        messages,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
      ...remaining,
    ].sort(byUpdatedAtDescending),
  };
};

export const removeChatFromHistory = (
  history: PersistedChatHistoryState,
  chatId: string,
): PersistedChatHistoryState => ({
  chats: history.chats
    .filter((chat) => chat.id !== chatId)
    .sort(byUpdatedAtDescending),
});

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
      text: `Based on the content, answer the question about this referenced content:\n\n${anchor.selectedText}\n\nQuestion: ${question}\n\nExplain in a helpful manner, tutor, explain very easily. Keep it short and straight to the point.`,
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
      const modelId = resolveModelId(legacy.modelId ?? INLINE_THREAD_MODEL_ID);

      if (legacy.baseMessages && legacy.seedMessageId) {
        if (legacy.modelId === modelId) return [id, subthread];

        changed = true;
        return [id, { ...subthread, modelId }];
      }

      const anchor = state.anchors[subthread.anchorId];
      if (!anchor) return [id, subthread];

      changed = true;
      const seedMessageId = createId("inline-seed");
      return [
        id,
        {
          ...subthread,
          modelId,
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

  const startOffset = getVisibleRangeTextLength(startRange);
  const endOffset = getVisibleRangeTextLength(endRange);

  if (endOffset <= startOffset) return null;
  return { startOffset, endOffset };
};

type TextNodeBoundary = {
  node: Text;
  startOffset: number;
  endOffset: number;
};

type HighlightBoundarySnapshot = {
  startOffset: number;
  endOffset: number;
  currentLength: number;
};

type HighlightWrapRange = {
  startIndex: number;
  endIndex: number;
  localStart: number;
  localEnd: number;
};

type HighlightTextWrapPart = {
  index: number;
  localStart: number;
  localEnd: number;
};

export type HighlightFragment = "only" | "first" | "middle" | "last";

type HighlightClientRect = Pick<
  DOMRect,
  "top" | "right" | "bottom" | "left" | "width" | "height"
>;

type HighlightContainerRect = Pick<DOMRect, "top" | "left"> &
  Partial<Pick<DOMRect, "right" | "bottom">>;

export type RelativeHighlightRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type MutableHighlightClientRect = {
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
};

const ignoredHighlightTextSelector =
  ".thread-chat-highlight-layer,.katex-html,script,style";

const removeIgnoredHighlightText = (fragment: DocumentFragment) => {
  fragment
    .querySelectorAll(ignoredHighlightTextSelector)
    .forEach((element) => element.remove());
};

const restoreKatexSourceText = (fragment: DocumentFragment) => {
  fragment.querySelectorAll<HTMLElement>(".katex").forEach((element) => {
    const tex = element
      .querySelector<HTMLElement>(
        ".katex-mathml annotation[encoding='application/x-tex']",
      )
      ?.textContent?.trim();
    if (!tex) return;

    const isDisplay = Boolean(element.closest(".katex-display"));
    element.replaceWith(
      document.createTextNode(isDisplay ? `\\[\n${tex}\n\\]` : `\\(${tex}\\)`),
    );
  });
};

const getVisibleRangeTextLength = (range: Range) => {
  const fragment = range.cloneContents();
  removeIgnoredHighlightText(fragment);
  return fragment.textContent?.length ?? 0;
};

export const getSelectedMarkdownText = (range: Range) => {
  const fragment = range.cloneContents();
  restoreKatexSourceText(fragment);
  removeIgnoredHighlightText(fragment);
  return fragment.textContent?.trim() ?? "";
};

const shouldIgnoreHighlightTextNode = (node: Text) =>
  Boolean(node.parentElement?.closest(ignoredHighlightTextSelector));

export const getHighlightFragment = (
  index: number,
  total: number,
): HighlightFragment => {
  if (total <= 1) return "only";
  if (index === 0) return "first";
  if (index === total - 1) return "last";
  return "middle";
};

export const getLocalHighlightRange = (
  anchorStart: number,
  anchorEnd: number,
  boundaryStart: number,
  boundaryEnd: number,
  currentLength: number,
) => {
  const start = Math.max(anchorStart, boundaryStart);
  const end = Math.min(anchorEnd, boundaryEnd);
  if (end <= start) return null;

  const localStart = start - boundaryStart;
  const localEnd = end - boundaryStart;
  if (localStart < 0 || localEnd > currentLength || localEnd <= localStart) {
    return null;
  }

  return { localStart, localEnd };
};

export const getHighlightWrapRange = (
  anchorStart: number,
  anchorEnd: number,
  boundaries: HighlightBoundarySnapshot[],
): HighlightWrapRange | null => {
  const matching = boundaries
    .map((boundary, index) => ({ boundary, index }))
    .filter(
      ({ boundary }) =>
        anchorStart < boundary.endOffset && anchorEnd > boundary.startOffset,
    );
  const firstMatch = matching[0];
  const lastMatch = matching.at(-1);
  if (!firstMatch || !lastMatch) return null;

  const firstRange = getLocalHighlightRange(
    anchorStart,
    anchorEnd,
    firstMatch.boundary.startOffset,
    firstMatch.boundary.endOffset,
    firstMatch.boundary.currentLength,
  );
  const lastRange = getLocalHighlightRange(
    anchorStart,
    anchorEnd,
    lastMatch.boundary.startOffset,
    lastMatch.boundary.endOffset,
    lastMatch.boundary.currentLength,
  );
  if (!firstRange || !lastRange) return null;

  return {
    startIndex: firstMatch.index,
    endIndex: lastMatch.index,
    localStart: firstRange.localStart,
    localEnd: lastRange.localEnd,
  };
};

export const getHighlightTextWrapParts = (
  wrapRange: HighlightWrapRange,
  boundaries: HighlightBoundarySnapshot[],
): HighlightTextWrapPart[] => {
  const parts: HighlightTextWrapPart[] = [];

  for (
    let index = wrapRange.startIndex;
    index <= wrapRange.endIndex;
    index += 1
  ) {
    const boundary = boundaries[index];
    if (!boundary) continue;

    const localStart = index === wrapRange.startIndex ? wrapRange.localStart : 0;
    const localEnd =
      index === wrapRange.endIndex ? wrapRange.localEnd : boundary.currentLength;

    if (localEnd <= localStart) continue;
    parts.push({ index, localStart, localEnd });
  }

  return parts;
};

const rectsShareLine = (
  first: HighlightClientRect,
  second: HighlightClientRect,
) => {
  const overlap =
    Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
  const smallerHeight = Math.min(first.height, second.height);
  if (overlap > Math.max(1, smallerHeight * 0.45)) return true;

  const firstCenter = first.top + first.height / 2;
  const secondCenter = second.top + second.height / 2;
  return Math.abs(firstCenter - secondCenter) <= 4;
};

const clipHighlightRect = (
  containerRect: HighlightContainerRect,
  rect: HighlightClientRect,
): MutableHighlightClientRect | null => {
  const left = Math.max(rect.left, containerRect.left);
  const right =
    containerRect.right === undefined
      ? rect.right
      : Math.min(rect.right, containerRect.right);
  const top = Math.max(rect.top, containerRect.top);
  const bottom =
    containerRect.bottom === undefined
      ? rect.bottom
      : Math.min(rect.bottom, containerRect.bottom);

  if (right <= left || bottom <= top) return null;

  return {
    top,
    right,
    bottom,
    left,
    width: right - left,
    height: bottom - top,
  };
};

export const getMergedHighlightRects = (
  containerRect: HighlightContainerRect,
  clientRects: HighlightClientRect[],
): RelativeHighlightRect[] => {
  const lines: MutableHighlightClientRect[] = [];

  for (const rect of clientRects) {
    const clippedRect = clipHighlightRect(containerRect, rect);
    if (!clippedRect || clippedRect.width <= 0 || clippedRect.height <= 0) {
      continue;
    }
    const line = lines.find((candidate) =>
      rectsShareLine(candidate, clippedRect),
    );
    if (!line) {
      lines.push(clippedRect);
      continue;
    }

    line.top = Math.min(line.top, clippedRect.top);
    line.right = Math.max(line.right, clippedRect.right);
    line.bottom = Math.max(line.bottom, clippedRect.bottom);
    line.left = Math.min(line.left, clippedRect.left);
    line.width = line.right - line.left;
    line.height = line.bottom - line.top;
  }

  return lines
    .sort((left, right) => left.top - right.top || left.left - right.left)
    .map((rect) => ({
      top: rect.top - containerRect.top,
      left: rect.left - containerRect.left,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    }));
};

const rectsOverlap = (
  first: HighlightClientRect,
  second: HighlightClientRect,
) =>
  first.left < second.right &&
  first.right > second.left &&
  first.top < second.bottom &&
  first.bottom > second.top;

export const getHighlightVisualRects = (
  containerRect: HighlightContainerRect,
  rangeRects: HighlightClientRect[],
  mathRects: HighlightClientRect[],
): RelativeHighlightRect[] => {
  const nonMathRangeRects =
    mathRects.length === 0
      ? rangeRects
      : rangeRects.filter(
          (rect) =>
            rect.width > 2 &&
            rect.height > 2 &&
            !mathRects.some((mathRect) => rectsOverlap(rect, mathRect)),
        );

  return getMergedHighlightRects(containerRect, [
    ...nonMathRangeRects,
    ...mathRects,
  ]);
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
    if (shouldIgnoreHighlightTextNode(node)) continue;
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

const getHighlightLayer = (container: HTMLElement) => {
  const existing = container.querySelector<HTMLElement>(
    ":scope > .thread-chat-highlight-layer",
  );
  if (existing) return existing;

  const layer = document.createElement("div");
  layer.className = "thread-chat-highlight-layer";
  container.append(layer);
  return layer;
};

const clearHighlightLayer = (container: HTMLElement) => {
  container
    .querySelector<HTMLElement>(":scope > .thread-chat-highlight-layer")
    ?.replaceChildren();
};

const getIntersectingMathVisualRects = (
  container: HTMLElement,
  range: Range,
): DOMRect[] =>
  Array.from(container.querySelectorAll<HTMLElement>(".katex"))
    .filter((element) => range.intersectsNode(element))
    .flatMap((element) => {
      const baseRects = Array.from(
        element.querySelectorAll<HTMLElement>(".katex-html > .base"),
      )
        .map((base) => base.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);

      if (baseRects.length > 0) return baseRects;

      const htmlRect = element
        .querySelector<HTMLElement>(".katex-html")
        ?.getBoundingClientRect();
      if (htmlRect && htmlRect.width > 0 && htmlRect.height > 0) {
        return [htmlRect];
      }

      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? [rect] : [];
    });

const getHighlightTextClientRects = (
  boundaries: TextNodeBoundary[],
  wrapRange: HighlightWrapRange,
): DOMRect[] =>
  getHighlightTextWrapParts(
    wrapRange,
    boundaries.map((boundary) => ({
      startOffset: boundary.startOffset,
      endOffset: boundary.endOffset,
      currentLength: boundary.node.textContent?.length ?? 0,
    })),
  ).flatMap((part) => {
    const boundary = boundaries[part.index];
    if (!boundary?.node.isConnected) return [];

    const range = document.createRange();
    range.setStart(boundary.node, part.localStart);
    range.setEnd(boundary.node, part.localEnd);
    return Array.from(range.getClientRects());
  });

const wrapHighlightRange = (
  boundaries: TextNodeBoundary[],
  anchor: StoredAnchor,
  container: HTMLElement,
  activeAnchorId?: string,
  hoveredAnchorId?: string,
) => {
  const wrapRange = getHighlightWrapRange(
    anchor.startOffset,
    anchor.endOffset,
    boundaries.map((boundary) => ({
      startOffset: boundary.startOffset,
      endOffset: boundary.endOffset,
      currentLength: boundary.node.textContent?.length ?? 0,
    })),
  );
  if (!wrapRange) return;

  const startBoundary = boundaries[wrapRange.startIndex];
  const endBoundary = boundaries[wrapRange.endIndex];
  if (!startBoundary || !endBoundary) return;
  if (!startBoundary.node.isConnected || !endBoundary.node.isConnected) return;

  const range = document.createRange();
  range.setStart(startBoundary.node, wrapRange.localStart);
  range.setEnd(endBoundary.node, wrapRange.localEnd);

  const layer = getHighlightLayer(container);
  const containerRect = container.getBoundingClientRect();
  const rects = getHighlightVisualRects(
    containerRect,
    getHighlightTextClientRects(boundaries, wrapRange),
    getIntersectingMathVisualRects(container, range),
  );

  rects.forEach((rect, index) => {
    const segment = document.createElement("button");
    segment.className = "thread-chat-highlight-segment";
    segment.type = "button";
    segment.dataset.threadAnchorId = anchor.id;
    segment.dataset.branchCount = String(anchor.subthreadIds.length);
    segment.dataset.primary = index === 0 ? "true" : "false";
    segment.dataset.multiBranch =
      anchor.subthreadIds.length > 1 ? "true" : "false";
    segment.dataset.active = activeAnchorId === anchor.id ? "true" : "false";
    segment.dataset.hovered = hoveredAnchorId === anchor.id ? "true" : "false";
    segment.dataset.draft = anchor.subthreadIds.length === 0 ? "true" : "false";
    segment.style.left = `${rect.left}px`;
    segment.style.top = `${rect.top}px`;
    segment.style.width = `${rect.width}px`;
    segment.style.height = `${rect.height}px`;
    segment.tabIndex = anchor.subthreadIds.length === 0 ? -1 : 0;
    segment.setAttribute(
      "aria-label",
      anchor.subthreadIds.length > 0
        ? `Open ${anchor.subthreadIds.length} thread${anchor.subthreadIds.length === 1 ? "" : "s"}`
        : "Ask about selected text",
    );
    layer.append(segment);
  });

  return true;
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
  const containerRect = container.getBoundingClientRect();
  const layoutSignature = `${Math.round(containerRect.width)}:${Math.round(
    containerRect.height,
  )}`;
  const renderSignature = `${signature}|${layoutSignature}`;

  if (highlightSignatureCache.get(container) === renderSignature) return;
  highlightSignatureCache.set(container, renderSignature);
  unwrapExistingMarks(container);
  clearHighlightLayer(container);

  if (sortedAnchors.length === 0) return;

  for (const anchor of sortedAnchors) {
    const boundaries = collectTextNodeBoundaries(container);
    wrapHighlightRange(
      boundaries,
      anchor,
      container,
      activeAnchorId,
      hoveredAnchorId,
    );
  }
};
