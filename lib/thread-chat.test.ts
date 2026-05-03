import assert from "node:assert/strict";
import test from "node:test";

import {
  EMPTY_CHAT_HISTORY_STATE,
  EMPTY_MAIN_CHAT_STATE,
  INLINE_THREAD_MODEL_ID,
  createQuotedComposerMessage,
  getHighlightFragment,
  getHighlightTextWrapParts,
  getHighlightVisualRects,
  getLocalHighlightRange,
  getMergedHighlightRects,
  getHighlightWrapRange,
  migrateChatHistoryState,
  migrateInlineState,
  migrateMainChatState,
  removeChatFromHistory,
  upsertMainChatHistory,
  type PersistedMainChatState,
} from "./thread-chat.ts";

test("uses Codex 5.3 Spark for inline thread requests", () => {
  assert.equal(INLINE_THREAD_MODEL_ID, "codex-gpt-5.3-codex-spark");
});

test("formats selected text as quoted context for the main composer", () => {
  assert.equal(
    createQuotedComposerMessage(
      { selectedText: "First line\nSecond line" },
      "What does this mean?",
    ),
    [
      "Answer my question about this selected part of the conversation:",
      "",
      "> First line",
      "> Second line",
      "",
      "What does this mean?",
    ].join("\n"),
  );
});

test("falls back to the plain question when quoted context is empty", () => {
  assert.equal(
    createQuotedComposerMessage({ selectedText: "   " }, "  Explain it  "),
    "Explain it",
  );
});

const userMessage = {
  id: "user-1",
  role: "user",
  parts: [{ type: "text", text: "Hello" }],
} as const;

const assistantMessage = {
  id: "assistant-1",
  role: "assistant",
  parts: [{ type: "text", text: "Hi there" }],
} as const;

test("migrates inline subthreads with a default model id", () => {
  const legacyState = {
    anchors: {
      anchor_1: {
        id: "anchor_1",
        messageId: "user-1",
        messageRole: "user",
        selectedText: "Hello",
        startOffset: 0,
        endOffset: 5,
        createdAt: "2026-05-02T12:00:00.000Z",
        updatedAt: "2026-05-02T12:00:00.000Z",
        latestSubthreadId: "subthread_1",
        subthreadIds: ["subthread_1"],
      },
    },
    subthreads: {
      subthread_1: {
        id: "subthread_1",
        anchorId: "anchor_1",
        question: "Explain",
        messages: [],
        baseMessages: [],
        seedMessageId: "inline-seed-1",
        seedRequestState: "complete",
        status: "idle",
        createdAt: "2026-05-02T12:00:00.000Z",
        updatedAt: "2026-05-02T12:00:00.000Z",
      },
    },
  } as unknown as Parameters<typeof migrateInlineState>[0];

  const migrated = migrateInlineState(
    legacyState,
    [userMessage] as unknown as Parameters<typeof migrateInlineState>[1],
  );

  assert.equal(
    migrated.subthreads.subthread_1?.modelId,
    INLINE_THREAD_MODEL_ID,
  );
});

test("migrates persisted main chat messages", () => {
  const persisted: PersistedMainChatState = {
    messages: [userMessage, assistantMessage],
  };

  assert.deepEqual(migrateMainChatState(persisted), persisted);
});

test("uses an empty main chat state for malformed storage", () => {
  assert.deepEqual(migrateMainChatState(null), EMPTY_MAIN_CHAT_STATE);
  assert.deepEqual(migrateMainChatState({ messages: "nope" }), EMPTY_MAIN_CHAT_STATE);
});

test("upserts the current chat into local chat history", () => {
  const history = upsertMainChatHistory(
    EMPTY_CHAT_HISTORY_STATE,
    "chat-1",
    [userMessage, assistantMessage],
    "2026-05-02T12:00:00.000Z",
  );

  assert.equal(history.chats.length, 1);
  assert.equal(history.chats[0]?.id, "chat-1");
  assert.equal(history.chats[0]?.title, "Hello");
  assert.equal(history.chats[0]?.createdAt, "2026-05-02T12:00:00.000Z");
  assert.equal(history.chats[0]?.updatedAt, "2026-05-02T12:00:00.000Z");

  const updated = upsertMainChatHistory(
    history,
    "chat-1",
    [userMessage],
    "2026-05-02T12:10:00.000Z",
  );

  assert.equal(updated.chats.length, 1);
  assert.equal(updated.chats[0]?.createdAt, "2026-05-02T12:00:00.000Z");
  assert.equal(updated.chats[0]?.updatedAt, "2026-05-02T12:10:00.000Z");
  assert.deepEqual(updated.chats[0]?.messages, [userMessage]);
});

test("migrates only valid chat history records newest first", () => {
  const history = migrateChatHistoryState({
    chats: [
      {
        id: "older",
        title: "Older",
        messages: [userMessage],
        createdAt: "2026-05-02T11:00:00.000Z",
        updatedAt: "2026-05-02T11:00:00.000Z",
      },
      {
        id: "newer",
        title: "Newer",
        messages: [assistantMessage],
        createdAt: "2026-05-02T12:00:00.000Z",
        updatedAt: "2026-05-02T12:00:00.000Z",
      },
      { id: "bad", title: "Bad", messages: "nope" },
    ],
  });

  assert.deepEqual(
    history.chats.map((chat) => chat.id),
    ["newer", "older"],
  );
});

test("removes a saved chat from local chat history", () => {
  const history = migrateChatHistoryState({
    chats: [
      {
        id: "older",
        title: "Older",
        messages: [userMessage],
        createdAt: "2026-05-02T11:00:00.000Z",
        updatedAt: "2026-05-02T11:00:00.000Z",
      },
      {
        id: "newer",
        title: "Newer",
        messages: [assistantMessage],
        createdAt: "2026-05-02T12:00:00.000Z",
        updatedAt: "2026-05-02T12:00:00.000Z",
      },
    ],
  });

  assert.deepEqual(
    removeChatFromHistory(history, "newer").chats.map((chat) => chat.id),
    ["older"],
  );
});

test("labels split highlight marks by visual fragment position", () => {
  assert.equal(getHighlightFragment(0, 1), "only");
  assert.equal(getHighlightFragment(0, 3), "first");
  assert.equal(getHighlightFragment(1, 3), "middle");
  assert.equal(getHighlightFragment(2, 3), "last");
});

test("rejects stale highlight ranges after DOM text nodes are split", () => {
  assert.deepEqual(getLocalHighlightRange(4, 7, 3, 8, 5), {
    localStart: 1,
    localEnd: 4,
  });

  assert.equal(getLocalHighlightRange(4, 7, 3, 8, 0), null);
});

test("wraps a highlight spanning split text nodes as one range", () => {
  assert.deepEqual(
    getHighlightWrapRange(1, 8, [
      { startOffset: 0, endOffset: 3, currentLength: 3 },
      { startOffset: 3, endOffset: 6, currentLength: 3 },
      { startOffset: 6, endOffset: 9, currentLength: 3 },
    ]),
    {
      startIndex: 0,
      endIndex: 2,
      localStart: 1,
      localEnd: 2,
    },
  );
});

test("splits highlight visual ranges by text node", () => {
  assert.deepEqual(
    getHighlightTextWrapParts(
      {
        startIndex: 0,
        endIndex: 2,
        localStart: 1,
        localEnd: 2,
      },
      [
        { startOffset: 0, endOffset: 3, currentLength: 3 },
        { startOffset: 3, endOffset: 6, currentLength: 3 },
        { startOffset: 6, endOffset: 9, currentLength: 3 },
      ],
    ),
    [
      { index: 0, localStart: 1, localEnd: 3 },
      { index: 1, localStart: 0, localEnd: 3 },
      { index: 2, localStart: 0, localEnd: 2 },
    ],
  );
});

test("merges same-line highlight client rects into one visual band", () => {
  assert.deepEqual(
    getMergedHighlightRects(
      { top: 100, left: 40 },
      [
        { top: 110, right: 90, bottom: 126, left: 50, width: 40, height: 16 },
        { top: 108, right: 140, bottom: 130, left: 94, width: 46, height: 22 },
        { top: 150, right: 112, bottom: 166, left: 52, width: 60, height: 16 },
      ],
    ),
    [
      { top: 8, left: 10, width: 90, height: 22 },
      { top: 50, left: 12, width: 60, height: 16 },
    ],
  );
});

test("copies DOMRect-like non-enumerable client rect values", () => {
  const rect = {};
  Object.defineProperties(rect, {
    top: { value: 108 },
    right: { value: 140 },
    bottom: { value: 130 },
    left: { value: 94 },
    width: { value: 46 },
    height: { value: 22 },
  });

  assert.deepEqual(
    getMergedHighlightRects(
      { top: 100, left: 40 },
      [rect as DOMRect],
    ),
    [{ top: 8, left: 54, width: 46, height: 22 }],
  );
});

test("replaces math range rects with the visible KaTeX rects", () => {
  assert.deepEqual(
    getHighlightVisualRects(
      { top: 100, right: 240, bottom: 200, left: 40 },
      [
        { top: 108, right: 90, bottom: 126, left: 50, width: 40, height: 18 },
        { top: 104, right: 180, bottom: 134, left: 92, width: 88, height: 30 },
        { top: 108, right: 230, bottom: 126, left: 182, width: 48, height: 18 },
      ],
      [
        { top: 102, right: 178, bottom: 136, left: 92, width: 86, height: 34 },
      ],
    ),
    [{ top: 2, left: 10, width: 180, height: 34 }],
  );
});

test("clips oversized highlight rects to the message body bounds", () => {
  assert.deepEqual(
    getMergedHighlightRects(
      { top: 100, right: 240, bottom: 140, left: 40 },
      [
        { top: 108, right: 520, bottom: 132, left: 50, width: 470, height: 24 },
      ],
    ),
    [{ top: 8, left: 10, width: 190, height: 24 }],
  );
});
