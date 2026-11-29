"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BUILTIN_BRIDGE_TOKEN,
  BUILTIN_BRIDGE_URL,
  DEFAULT_BRIDGE_URL,
  checkBridgeHealth,
  probeRoboRio,
  type NetworkAdapterInfo,
  type RoboRioMode,
} from "@/lib/bridge/client";

export const BRIDGE_TOKEN_KEY = "firstStudio_bridgeToken_v1";
export const BRIDGE_URL_KEY = "firstStudio_bridgeUrl_v1";
export const ROBORIO_HOST_KEY = "firstStudio_roborioHost_v1";
export const BRIDGE_UPDATED_EVENT = "firstStudio:bridgeUpdated";

let builtinSupportCache: boolean | null = null;

export function notifyBridgeUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(BRIDGE_UPDATED_EVENT));
  }
}

export function readBridgeStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key) ?? sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeBridgeStorage(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null || value === "") {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
      sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface BridgeStatusState {
  paired: boolean;
  builtin: boolean;
  robotConnected: boolean;
  address: string | null;
  resolvedIp: string | null;
  port: number | null;
  mode: RoboRioMode;
  adapters: NetworkAdapterInfo[];
}

export function useBridgeStatus(teamNumber: number): BridgeStatusState {
  const [state, setState] = useState<BridgeStatusState>({
    paired: false,
    builtin: false,
    robotConnected: false,
    address: null,
    resolvedIp: null,
    port: null,
    mode: "none",
    adapters: [],
  });

  const refresh = useCallback(async () => {
    if (typeof window === "undefined") return;
    const savedToken = readBridgeStorage(BRIDGE_TOKEN_KEY);
    const savedUrl = readBridgeStorage(BRIDGE_URL_KEY);
    const customHost = readBridgeStorage(ROBORIO_HOST_KEY);

    if (savedToken && savedUrl && savedUrl !== BUILTIN_BRIDGE_URL) {
      try {
        const rio = await probeRoboRio(teamNumber, savedToken, savedUrl, fetch, customHost);
        setState({
          paired: true,
          builtin: false,
          robotConnected: rio.reachable,
          address: rio.address,
          resolvedIp: rio.resolvedIp ?? null,
          port: rio.port ?? null,
          mode: rio.mode,
          adapters: rio.adapters ?? [],
        });
        return;
      } catch (err) {
        const status = (err as { status?: number } | null)?.status;
        if (status === 401) {
          writeBridgeStorage(BRIDGE_TOKEN_KEY, null);
        } else {
          setState((prev) => ({
            ...prev,
            paired: true,
            builtin: false,
            robotConnected: false,
            mode: "none",
          }));
          return;
        }
      }
    }

    if (builtinSupportCache === null) {
      try {
        const health = await checkBridgeHealth(BUILTIN_BRIDGE_URL);
        builtinSupportCache = Boolean(health.ok && health.builtin);
      } catch {
        builtinSupportCache = false;
      }
    }

    if (!builtinSupportCache) {
      setState({
        paired: false,
        builtin: false,
        robotConnected: false,
        address: null,
        resolvedIp: null,
        port: null,
        mode: "none",
        adapters: [],
      });
      return;
    }

    try {
      const rio = await probeRoboRio(
        teamNumber,
        BUILTIN_BRIDGE_TOKEN,
        BUILTIN_BRIDGE_URL,
        fetch,
        customHost,
      );
      setState({
        paired: true,
        builtin: true,
        robotConnected: rio.reachable,
        address: rio.address,
        resolvedIp: rio.resolvedIp ?? null,
        port: rio.port ?? null,
        mode: rio.mode,
        adapters: rio.adapters ?? [],
      });
    } catch {
      setState((prev) => ({
        ...prev,
        paired: true,
        builtin: true,
        robotConnected: false,
        mode: "none",
      }));
    }
  }, [teamNumber]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, 5000);
    const onUpdated = () => {
      void refresh();
    };
    window.addEventListener(BRIDGE_UPDATED_EVENT, onUpdated);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(BRIDGE_UPDATED_EVENT, onUpdated);
    };
  }, [refresh]);

  return state;
}

export { DEFAULT_BRIDGE_URL };
