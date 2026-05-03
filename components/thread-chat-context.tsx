"use client";

import { DefaultChatTransport } from "ai";
import { Chat, type UIMessage } from "@ai-sdk/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  EMPTY_INLINE_STATE,
  INLINE_STATE_KEY,
  INLINE_THREAD_MODEL_ID,
  INLINE_THREAD_SYSTEM_PROMPT,
  applyHighlights,
  createId,
  createInlineSeedMessage,
  getSelectedMarkdownText,
  getSelectionOffsets,
  migrateInlineState,
  readJsonStorage,
  sliceMessagesUntil,
  toRequestSafeMessages,
  writeJsonStorage,
  type PersistedInlineState,
  type SelectionDraft,
  type StoredAnchor,
  type StoredSubthread,
} from "@/lib/thread-chat";
import type { LocalModelId } from "@/lib/local-models";
import {
  shouldPublishSelectionAction,
  type SelectionPublishTrigger,
} from "@/lib/selection-action";

type SelectionAction = {
  rect: DOMRect;
  selection: SelectionDraft;
};

type ActiveThreadPanel =
  | { kind: "draft"; selection: SelectionDraft }
  | { kind: "thread"; anchorId: string; subthreadId: string };

type ThreadChatContextValue = {
  mainMessages: UIMessage[];
  state: PersistedInlineState;
  selectionAction: SelectionAction | null;
  activeThreadPanel: ActiveThreadPanel | null;
  activePanelRect: DOMRect | null;
  activeAnchorId: string | null;
  hoveredAnchorId: string | null;
  isPanelOpen: boolean;
  openPanelOverview: () => void;
  closePanel: () => void;
  openDraftPanel: (selection: SelectionDraft) => void;
  openDraftPanelFromAnchor: (anchorId: string) => void;
  closeSelectionAction: () => void;
  closeThreadPanel: () => void;
  expandThreadPanel: () => void;
  createSubthreadFromSelection: (
    selection: SelectionDraft,
    question: string,
    modelId?: LocalModelId,
  ) => void;
  createSubthreadFromPanel: (question: string, modelId?: LocalModelId) => void;
  openAnchor: (anchorId: string, rect?: DOMRect) => void;
  openSubthread: (anchorId: string, subthreadId: string) => void;
  getSubthreadChat: (subthreadId: string) => Chat<UIMessage> | null;
  clearPreview: () => void;
  resetDemo: () => void;
  updateSubthread: (
    subthreadId: string,
    updater: (draft: StoredSubthread) => StoredSubthread,
  ) => void;
};

type SubthreadSession = {
  chat: Chat<UIMessage>;
  hasBootstrapped: boolean;
  dispose: () => void;
};

const ThreadChatContext = createContext<ThreadChatContextValue | null>(null);

const createInlineTransport = (
  baseMessages: UIMessage[],
  getModelId: () => LocalModelId,
) =>
  new DefaultChatTransport<UIMessage>({
    api: "/api/chat",
    prepareSendMessagesRequest: async (options) => ({
      body: {
        id: options.id,
        messageId: options.messageId,
        trigger: options.trigger,
        messages: toRequestSafeMessages([...baseMessages, ...options.messages]),
        modelId: getModelId(),
        system: INLINE_THREAD_SYSTEM_PROMPT,
      },
    }),
  });

const findMessageBody = (target: Node | null) => {
  const element =
    target instanceof HTMLElement ? target : (target?.parentElement ?? null);
  return element?.closest<HTMLElement>("[data-thread-chat-body]") ?? null;
};

const getStableSelectionRect = (range: Range) => {
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0,
  );

  if (rects.length === 0) return range.getBoundingClientRect();

  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const left = Math.min(...rects.map((rect) => rect.left));
  return new DOMRect(left, top, right - left, bottom - top);
};

const getRuntimeMessageText = (
  content: ReadonlyArray<{ type: string; text?: string }>,
) => {
  return content
    .flatMap((part) =>
      part.type === "text" && typeof part.text === "string" ? [part.text] : [],
    )
    .join("\n\n")
    .trim();
};

const createSelectionFromAnchor = (anchor: StoredAnchor): SelectionDraft => ({
  anchorId: anchor.id,
  messageId: anchor.messageId,
  messageRole: anchor.messageRole,
  selectedText: anchor.selectedText,
  startOffset: anchor.startOffset,
  endOffset: anchor.endOffset,
  rect: new DOMRect(),
});

export function useThreadChat() {
  const value = useContext(ThreadChatContext);
  if (!value) throw new Error("ThreadChatContext missing");
  return value;
}

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

export function useThreadChatMessageText(
  content: ReadonlyArray<{ type: string; text?: string }>,
) {
  return useMemo(() => getRuntimeMessageText(content), [content]);
}

export function ThreadChatProvider({
  children,
  mainMessages,
  onResetMainMessages,
}: Readonly<{
  children: React.ReactNode;
  mainMessages: UIMessage[];
  onResetMainMessages: () => void;
}>) {
  const subthreadSessionsRef = useRef(new Map<string, SubthreadSession>());
  const subthreadModelIdsRef = useRef<Record<string, LocalModelId>>({});
  const selectionClearTimeoutRef = useRef<number | null>(null);
  const isPointerSelectingRef = useRef(false);
  const pendingSelectionActionRef = useRef<SelectionAction | null>(null);
  const [state, setState] = useState<PersistedInlineState>(EMPTY_INLINE_STATE);
  const [isStateHydrated, setIsStateHydrated] = useState(false);
  const [selectionAction, setSelectionAction] =
    useState<SelectionAction | null>(null);
  const [activeThreadPanel, setActiveThreadPanel] =
    useState<ActiveThreadPanel | null>(null);
  const [activePanelRect, setActivePanelRect] = useState<DOMRect | null>(null);
  const [hoveredAnchorId, setHoveredAnchorId] = useState<string | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  const activeAnchorId =
    activeThreadPanel?.kind === "thread"
      ? activeThreadPanel.anchorId
      : activeThreadPanel?.kind === "draft"
        ? (activeThreadPanel.selection.anchorId ?? null)
        : null;

  subthreadModelIdsRef.current = Object.fromEntries(
    Object.values(state.subthreads).map((subthread) => [
      subthread.id,
      subthread.modelId,
    ]),
  );

  const clearPreview = useCallback(() => {
    setHoveredAnchorId(null);
  }, []);

  const syncSubthreadSession = useCallback(
    (subthreadId: string, chat: Chat<UIMessage>) => {
      setState((current) => {
        const existing = current.subthreads[subthreadId];
        if (!existing) return current;

        const nextStatus =
          chat.status === "error"
            ? "error"
            : chat.status === "ready"
              ? "idle"
              : "running";
        const nextSeedRequestState =
          existing.seedRequestState === "running" && nextStatus === "idle"
            ? "complete"
            : existing.seedRequestState;

        if (
          existing.messages === chat.messages &&
          existing.status === nextStatus &&
          existing.seedRequestState === nextSeedRequestState
        ) {
          return current;
        }

        return {
          ...current,
          subthreads: {
            ...current.subthreads,
            [subthreadId]: {
              ...existing,
              messages: chat.messages,
              status: nextStatus,
              seedRequestState: nextSeedRequestState,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    },
    [],
  );

  const createSubthreadSession = useCallback(
    (subthread: StoredSubthread) => {
      const existingSession = subthreadSessionsRef.current.get(subthread.id);
      if (existingSession) return existingSession;

      const chat = new Chat<UIMessage>({
        id: subthread.id,
        transport: createInlineTransport(
          subthread.baseMessages,
          () => subthreadModelIdsRef.current[subthread.id] ?? INLINE_THREAD_MODEL_ID,
        ),
        messages: subthread.messages,
      });
      const sync = () => syncSubthreadSession(subthread.id, chat);
      const disposeMessages = chat["~registerMessagesCallback"](sync);
      const disposeStatus = chat["~registerStatusCallback"](sync);
      const disposeErrors = chat["~registerErrorCallback"](sync);

      const session: SubthreadSession = {
        chat,
        hasBootstrapped: subthread.seedRequestState !== "pending",
        dispose: () => {
          disposeMessages();
          disposeStatus();
          disposeErrors();
        },
      };

      subthreadSessionsRef.current.set(subthread.id, session);
      sync();

      if (!session.hasBootstrapped && chat.status === "ready") {
        session.hasBootstrapped = true;
        setState((current) => {
          const existing = current.subthreads[subthread.id];
          if (!existing || existing.seedRequestState !== "pending") {
            return current;
          }
          return {
            ...current,
            subthreads: {
              ...current.subthreads,
              [subthread.id]: {
                ...existing,
                seedRequestState: "running",
                status: "running",
                updatedAt: new Date().toISOString(),
              },
            },
          };
        });
        void chat.regenerate();
      }

      return session;
    },
    [syncSubthreadSession],
  );

  useEffect(() => {
    const stored = readJsonStorage(INLINE_STATE_KEY, EMPTY_INLINE_STATE);
    setState(migrateInlineState(stored, mainMessages));
    setIsStateHydrated(true);
  }, [mainMessages]);

  useEffect(() => {
    if (!isStateHydrated) return;
    writeJsonStorage(INLINE_STATE_KEY, state);
  }, [isStateHydrated, state]);

  useEffect(() => {
    for (const subthread of Object.values(state.subthreads)) {
      createSubthreadSession(subthread);
    }
  }, [createSubthreadSession, state.subthreads]);

  useEffect(() => {
    return () => {
      for (const session of subthreadSessionsRef.current.values()) {
        session.dispose();
      }
      subthreadSessionsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const clearSelectionAction = () => {
      pendingSelectionActionRef.current = null;
      setSelectionAction(null);
    };

    const publishSelectionAction = (
      action: SelectionAction,
      trigger: SelectionPublishTrigger,
    ) => {
      if (
        !shouldPublishSelectionAction({
          isPointerSelecting: isPointerSelectingRef.current,
          trigger,
        })
      ) {
        pendingSelectionActionRef.current = action;
        return;
      }

      pendingSelectionActionRef.current = null;
      setSelectionAction(action);
    };

    const handleSelectionChange = (
      trigger: SelectionPublishTrigger = "selectionchange",
    ) => {
      const selection = window.getSelection();
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLElement &&
        activeElement.closest(
          "[data-thread-chat-panel],[data-thread-question-popover]",
        )
      ) {
        return;
      }

      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        if (selectionClearTimeoutRef.current !== null) {
          window.clearTimeout(selectionClearTimeoutRef.current);
        }
        selectionClearTimeoutRef.current = window.setTimeout(() => {
          const focused = document.activeElement;
          if (
            focused instanceof HTMLElement &&
            focused.closest(
              "[data-thread-chat-panel],[data-thread-question-popover]",
            )
          ) {
            return;
          }
          clearSelectionAction();
          selectionClearTimeoutRef.current = null;
        }, 260);
        return;
      }

      if (selectionClearTimeoutRef.current !== null) {
        window.clearTimeout(selectionClearTimeoutRef.current);
        selectionClearTimeoutRef.current = null;
      }

      const range = selection.getRangeAt(0);
      const body = findMessageBody(range.commonAncestorContainer);
      if (!body) {
        clearSelectionAction();
        return;
      }

      if (
        body.closest(
          "[data-thread-chat-panel],[data-slot='sheet-content']",
        )
      ) {
        clearSelectionAction();
        return;
      }

      const selectedText = getSelectedMarkdownText(range);
      const messageId = body.dataset.messageId;
      const role = body.dataset.role;
      const offsets = getSelectionOffsets(body, range);
      const rect = getStableSelectionRect(range);
      if (!selectedText || !messageId || !offsets) {
        clearSelectionAction();
        return;
      }

      const messageRole = role === "user" ? "user" : "assistant";
      publishSelectionAction(
        {
          rect,
          selection: {
            messageId,
            messageRole,
            selectedText,
            startOffset: offsets.startOffset,
            endOffset: offsets.endOffset,
            rect,
          },
        },
        trigger,
      );
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (!findMessageBody(target)) return;
      isPointerSelectingRef.current = true;
      pendingSelectionActionRef.current = null;
    };

    const handlePointerSelectionEnd = () => {
      if (!isPointerSelectingRef.current) return;
      isPointerSelectingRef.current = false;
      handleSelectionChange("selectionend");
    };

    const handleDocumentSelectionChange = () => handleSelectionChange();

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("pointerup", handlePointerSelectionEnd);
    document.addEventListener("pointercancel", handlePointerSelectionEnd);
    document.addEventListener("selectionchange", handleDocumentSelectionChange);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("pointerup", handlePointerSelectionEnd);
      document.removeEventListener("pointercancel", handlePointerSelectionEnd);
      document.removeEventListener(
        "selectionchange",
        handleDocumentSelectionChange,
      );
      if (selectionClearTimeoutRef.current !== null) {
        window.clearTimeout(selectionClearTimeoutRef.current);
        selectionClearTimeoutRef.current = null;
      }
    };
  }, []);

  const openPanelOverview = useCallback(() => {
    clearPreview();
    setActiveThreadPanel(null);
    setIsPanelOpen(true);
  }, [clearPreview]);

  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
    setActivePanelRect(null);
    setActiveThreadPanel(null);
  }, []);

  const closeSelectionAction = useCallback(() => {
    setSelectionAction(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const openDraftPanel = useCallback(
    (selection: SelectionDraft) => {
      closeSelectionAction();
      clearPreview();
      setActivePanelRect(selection.rect);
      setActiveThreadPanel({ kind: "draft", selection });
      setIsPanelOpen(true);
    },
    [clearPreview, closeSelectionAction],
  );

  const openDraftPanelFromAnchor = useCallback(
    (anchorId: string) => {
      const anchor = state.anchors[anchorId];
      if (!anchor) return;
      openDraftPanel(createSelectionFromAnchor(anchor));
    },
    [openDraftPanel, state.anchors],
  );

  const openSubthread = useCallback(
    (anchorId: string, subthreadId: string) => {
      clearPreview();
      setActiveThreadPanel({ kind: "thread", anchorId, subthreadId });
      setIsPanelOpen(true);
      setState((current) => {
        const anchor = current.anchors[anchorId];
        if (!anchor || anchor.latestSubthreadId === subthreadId) {
          return current;
        }
        return {
          ...current,
          anchors: {
            ...current.anchors,
            [anchorId]: {
              ...anchor,
              latestSubthreadId: subthreadId,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    },
    [clearPreview],
  );

  const openAnchor = useCallback(
    (anchorId: string, rect?: DOMRect) => {
      const anchor = state.anchors[anchorId];
      if (!anchor) return;
      setActivePanelRect(rect ?? null);
      openSubthread(anchorId, anchor.latestSubthreadId);
    },
    [openSubthread, state.anchors],
  );

  const closeThreadPanel = useCallback(() => {
    setActiveThreadPanel(null);
    setActivePanelRect(null);
  }, []);

  const expandThreadPanel = useCallback(() => {
    if (activeThreadPanel?.kind !== "thread") return;
    setIsPanelOpen(true);
  }, [activeThreadPanel]);

  const createSubthreadFromSelection = useCallback(
    (selection: SelectionDraft, question: string, modelId = INLINE_THREAD_MODEL_ID) => {
      const value = question.trim();
      if (!value) return;

      const now = new Date().toISOString();
      const anchorId = selection.anchorId ?? createId("anchor");
      const subthreadId = createId("subthread");
      const seedMessageId = createId("inline-seed");

      setState((current) => {
        const existingAnchor = current.anchors[anchorId];
        const anchor: StoredAnchor = existingAnchor
          ? {
              ...existingAnchor,
              latestSubthreadId: subthreadId,
              subthreadIds: [...existingAnchor.subthreadIds, subthreadId],
              updatedAt: now,
            }
          : {
              id: anchorId,
              messageId: selection.messageId,
              messageRole: selection.messageRole,
              selectedText: selection.selectedText,
              startOffset: selection.startOffset,
              endOffset: selection.endOffset,
              createdAt: now,
              updatedAt: now,
              latestSubthreadId: subthreadId,
              subthreadIds: [subthreadId],
            };

        const subthread: StoredSubthread = {
          id: subthreadId,
          anchorId,
          question: value,
          modelId,
          messages: [createInlineSeedMessage(seedMessageId, value, anchor)],
          baseMessages: sliceMessagesUntil(mainMessages, selection.messageId),
          seedMessageId,
          seedRequestState: "pending",
          status: "idle",
          createdAt: now,
          updatedAt: now,
        };

        return {
          anchors: { ...current.anchors, [anchorId]: anchor },
          subthreads: { ...current.subthreads, [subthreadId]: subthread },
        };
      });

      setActivePanelRect(selection.rect);
      setActiveThreadPanel({ kind: "thread", anchorId, subthreadId });
      setIsPanelOpen(true);
      setSelectionAction(null);
      window.getSelection()?.removeAllRanges();
    },
    [mainMessages],
  );

  const createSubthreadFromPanel = useCallback(
    (question: string, modelId?: LocalModelId) => {
      if (activeThreadPanel?.kind !== "draft") return;
      createSubthreadFromSelection(activeThreadPanel.selection, question, modelId);
    },
    [activeThreadPanel, createSubthreadFromSelection],
  );

  const getSubthreadChat = useCallback(
    (subthreadId: string) => {
      const subthread = state.subthreads[subthreadId];
      if (!subthread) return null;
      return createSubthreadSession(subthread).chat;
    },
    [createSubthreadSession, state.subthreads],
  );

  const updateSubthread = useCallback(
    (
      subthreadId: string,
      updater: (draft: StoredSubthread) => StoredSubthread,
    ) => {
      setState((current) => {
        const existing = current.subthreads[subthreadId];
        if (!existing) return current;
        return {
          ...current,
          subthreads: {
            ...current.subthreads,
            [subthreadId]: updater(existing),
          },
        };
      });
    },
    [],
  );

  const resetDemo = useCallback(() => {
    onResetMainMessages();
    for (const session of subthreadSessionsRef.current.values()) {
      session.dispose();
    }
    subthreadSessionsRef.current.clear();
    setState(EMPTY_INLINE_STATE);
    setSelectionAction(null);
    setActiveThreadPanel(null);
    setActivePanelRect(null);
    setHoveredAnchorId(null);
    setIsPanelOpen(false);
    writeJsonStorage(INLINE_STATE_KEY, EMPTY_INLINE_STATE);
  }, [onResetMainMessages]);

  const value = useMemo<ThreadChatContextValue>(
    () => ({
      mainMessages,
      state,
      selectionAction,
      activeThreadPanel,
      activePanelRect,
      activeAnchorId,
      hoveredAnchorId,
      isPanelOpen,
      openPanelOverview,
      closePanel,
      openDraftPanel,
      openDraftPanelFromAnchor,
      closeSelectionAction,
      closeThreadPanel,
      expandThreadPanel,
      createSubthreadFromSelection,
      createSubthreadFromPanel,
      openAnchor,
      openSubthread,
      getSubthreadChat,
      clearPreview,
      resetDemo,
      updateSubthread,
    }),
    [
      mainMessages,
      state,
      selectionAction,
      activeThreadPanel,
      activePanelRect,
      activeAnchorId,
      hoveredAnchorId,
      isPanelOpen,
      openPanelOverview,
      closePanel,
      openDraftPanel,
      openDraftPanelFromAnchor,
      closeSelectionAction,
      closeThreadPanel,
      expandThreadPanel,
      createSubthreadFromSelection,
      createSubthreadFromPanel,
      openAnchor,
      openSubthread,
      getSubthreadChat,
      clearPreview,
      resetDemo,
      updateSubthread,
    ],
  );

  return (
    <ThreadChatContext.Provider value={value}>
      {children}
    </ThreadChatContext.Provider>
  );
}

export { applyHighlights };
