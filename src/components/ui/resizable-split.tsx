"use client";

import React, { useSyncExternalStore } from "react";
import { Group, Panel, Separator, useDefaultLayout, type LayoutStorage } from "react-resizable-panels";

const WIDE_QUERY = "(min-width: 1280px)"; // Tailwind `xl`

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

// localStorage can throw (private mode, blocked site data): fall back to not persisting.
const safeStorage: LayoutStorage = {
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
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({ id, storage: safeStorage });
  return (
    <Group
      id={id}
      orientation="horizontal"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
      className="items-start"
    >
      <Panel id="left" defaultSize={String(defaultLeft)} minSize={String(minLeft)}>
        {children[0]}
      </Panel>
      <Separator className="group mx-1.5 flex w-3 self-stretch items-center justify-center outline-none">
        <div className="h-full w-px rounded-full bg-hairline transition-colors group-hover:w-0.5 group-hover:bg-accent-border group-focus-visible:w-0.5 group-focus-visible:bg-accent-bright group-data-[separator=active]:bg-accent-bright" />
      </Separator>
      <Panel id="right" defaultSize={String(100 - defaultLeft)} minSize={String(minRight)}>
        {children[1]}
      </Panel>
    </Group>
  );
}
