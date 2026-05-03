"use client";

import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { useMemo } from "react";

import { normalizeKatexDelimiters } from "@/lib/markdown-math";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

export function ThreadChatMarkdown({
  text,
  className = "",
}: Readonly<{
  text: string;
  className?: string;
}>) {
  const markdown = useMemo(() => normalizeKatexDelimiters(text), [text]);

  return (
    <div className={`thread-chat-markdown ${className}`}>
      <ReactMarkdown rehypePlugins={rehypePlugins} remarkPlugins={remarkPlugins}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
