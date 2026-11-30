"use client";

// Loaded only via next/dynamic (ssr: false) from the Code tab, so Monaco never ships in the main bundle.
import React, { useState } from "react";
import { Editor, loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/java/register";
import "monaco-editor/languages/definitions/javascript/register";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useProject } from "@/context/project-context";

// Bundle Monaco locally instead of the default CDN loader: the studio must work offline at events.
self.MonacoEnvironment = {
  getWorker: () =>
    new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), { type: "module" }),
};
loader.config({ monaco });

monaco.editor.defineTheme("first-studio", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "565f89" },
    { token: "keyword", foreground: "60a5fa" },
    { token: "string", foreground: "86efac" },
    { token: "number", foreground: "93c5fd" },
    { token: "annotation", foreground: "fbbf24" },
    { token: "type", foreground: "cbd5e1" },
  ],
  colors: {
    "editor.background": "#090e18",
    "editor.foreground": "#e2e8f0",
    "editorLineNumber.foreground": "#475266",
    "editorLineNumber.activeForeground": "#93c5fd",
    "editor.lineHighlightBackground": "#0f1624",
    "editor.selectionBackground": "#1a3a68",
    "editorGutter.background": "#090e18",
    "minimap.background": "#090e18",
    "scrollbarSlider.background": "#22304a99",
  },
});

function languageFor(filePath: string): string {
  if (filePath.endsWith(".java") || filePath.endsWith(".gradle")) return "java";
  if (filePath.endsWith(".json")) return "javascript"; // shortcut: JS tokenizer highlights JSON fine, avoids the JSON language worker
  return "plaintext";
}

export function MonacoCodeViewer({
  filePath,
  content,
  className = "",
}: {
  filePath: string;
  content: string;
  className?: string;
}) {
  const { t } = useProject();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className={`flex flex-col min-h-0 bg-[#090e18] ${className}`}>
      <div className="flex items-center justify-between border-b border-hairline bg-panel px-3 py-2 shrink-0">
        <span className="truncate font-mono text-xs text-slate-300">{filePath}</span>
        <Button size="sm" variant="ghost" onClick={handleCopy} className="h-7 px-2.5 text-xs">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? t("code.copied") : t("code.copy")}
        </Button>
      </div>
      <div className="flex-1 min-h-0">
        <Editor
          path={filePath}
          value={content}
          language={languageFor(filePath)}
          theme="first-studio"
          options={{
            readOnly: true,
            domReadOnly: true,
            fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
            fontSize: 12,
            lineHeight: 19,
            minimap: { enabled: true, scale: 1 },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            renderLineHighlight: "line",
            padding: { top: 12 },
          }}
        />
      </div>
    </div>
  );
}
