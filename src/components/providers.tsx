"use client";

import React from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { domMax, LazyMotion, MotionConfig } from "motion/react";
import { ProjectProvider } from "@/context/project-context";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ProjectProvider>
      {/* domMax: needed for layout / layoutId animations; reducedMotion respects the OS setting */}
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion="user">
          <Tooltip.Provider delayDuration={600}>{children}</Tooltip.Provider>
        </MotionConfig>
      </LazyMotion>
    </ProjectProvider>
  );
}
