"use client";

import React, { useSyncExternalStore } from "react";
// v3 on purpose: v4 imports React `Activity`, which the React bundled with Next 15.5 lacks (prod build fails).
import { Panel, PanelGroup, PanelResizeHandle, type PanelGroupStorage } from "react-resizable-panels";

const WIDE_QUERY = "(min-width: 1280px)"; // Tailwind `xl`

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

// localStorage can throw (private mode, blocked site data): fall back to not persisting.
const safeStorage: PanelGroupStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

/** Two side-by-side panes with a draggable divider on xl screens; stacked grid below that. */
export function ResizableSplit({
  id,
  children,
  defaultLeft = 58,
  minLeft = 35,
  minRight = 25,
}: {
  id: string;
  children: [React.ReactNode, React.ReactNode];
  defaultLeft?: number;
  minLeft?: number;
  minRight?: number;
}) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE_QUERY).matches, () => false);
  if (!wide) return <div className="grid grid-cols-1 gap-6 items-start">{children}</div>;
  return (
    <WideSplit id={id} defaultLeft={defaultLeft} minLeft={minLeft} minRight={minRight}>
      {children}
    </WideSplit>
  );
}

function WideSplit({
  id,
  children,
  defaultLeft,
  minLeft,
  minRight,
}: {
  id: string;
  children: [React.ReactNode, React.ReactNode];
  defaultLeft: number;
  minLeft: number;
  minRight: number;
}) {
  return (
    <PanelGroup direction="horizontal" autoSaveId={id} storage={safeStorage} className="!items-start !overflow-visible">
      <Panel id="left" order={1} defaultSize={defaultLeft} minSize={minLeft} className="min-w-0 !overflow-visible">
        {children[0]}
      </Panel>
      <PanelResizeHandle className="group mx-1.5 flex w-3 self-stretch items-center justify-center outline-none">
        <div className="h-full w-px rounded-full bg-hairline transition-colors group-data-[resize-handle-state=hover]:w-0.5 group-data-[resize-handle-state=hover]:bg-accent-border group-focus-visible:w-0.5 group-focus-visible:bg-accent-bright group-data-[resize-handle-state=drag]:bg-accent-bright" />
      </PanelResizeHandle>
      <Panel id="right" order={2} defaultSize={100 - defaultLeft} minSize={minRight} className="min-w-0 !overflow-visible">
        {children[1]}
      </Panel>
    </PanelGroup>
  );
}
