export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function getAdaptiveViewportSize(el?: HTMLElement | null): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1280, height: 720 };
  const rect = el?.getBoundingClientRect();
  const vv = window.visualViewport;
  const width = Math.round(rect?.width || vv?.width || document.documentElement.clientWidth || window.innerWidth);
  const height = Math.round(rect?.height || vv?.height || document.documentElement.clientHeight || window.innerHeight);
  return {
    width: Math.max(240, width),
    height: Math.max(200, height),
  };
}

export async function enterLandscapeFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!isFullscreen()) {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch {
    // Fullscreen can fail outside user gesture or on unsupported browsers
  }

  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (mode: 'landscape' | 'landscape-primary') => Promise<void>;
    };
    if (orientation?.lock) {
      await orientation.lock('landscape');
    }
  } catch {
    // Orientation lock is only active on mobile browsers inside fullscreen
  }

  window.dispatchEvent(new Event('resize'));
  return isFullscreen();
}

export async function exitLandscapeFullscreen(): Promise<void> {
  try {
    const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
    orientation?.unlock?.();
  } catch {
    // ignore
  }
  try {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (doc.fullscreenElement && doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event('resize'));
}

export async function toggleLandscapeFullscreen(): Promise<boolean> {
  if (isFullscreen()) {
    await exitLandscapeFullscreen();
    return false;
  }
  return enterLandscapeFullscreen();
}
