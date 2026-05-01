"use client";

import { MarkdownTextPrimitive } from "@assistant-ui/react-markdown";

export function ThreadChatMarkdown() {
  return (
    <MarkdownTextPrimitive className="prose prose-invert max-w-none break-words text-[15px] leading-7 prose-a:text-current prose-a:underline prose-a:decoration-current/20 prose-a:underline-offset-4 prose-blockquote:border-border prose-blockquote:text-muted-foreground prose-code:rounded-md prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:text-[0.88em] prose-code:text-current prose-headings:mb-3 prose-headings:font-semibold prose-headings:text-current prose-li:my-1 prose-ol:my-3 prose-p:my-2 prose-p:text-current prose-pre:overflow-x-auto prose-pre:rounded-[1rem] prose-pre:border prose-pre:border-border prose-pre:bg-muted prose-pre:px-4 prose-pre:py-3 prose-strong:text-current prose-ul:my-3" />
  );
}
