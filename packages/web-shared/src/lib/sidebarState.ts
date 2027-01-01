export const SIDEBAR_COOKIE_NAME = "sidebar_state";

const DESKTOP_EXPANDED_BREAKPOINT = 1024;

export function readSidebarCookie(cookieHeader: string): boolean | undefined {
  for (const segment of cookieHeader.split(";")) {
    const separatorIndex = segment.indexOf("=");
    if (separatorIndex < 0) continue;
    if (segment.slice(0, separatorIndex).trim() !== SIDEBAR_COOKIE_NAME) {
      continue;
    }
    const value = segment.slice(separatorIndex + 1).trim();
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
  }
  return undefined;
}

/**
 * The sidebar cookie always wins. Without one, desktop starts expanded and
 * smaller viewports start as an icon rail (mobile uses the sheet pattern).
 */
export function resolveSidebarDefaultOpen(
  cookieHeader: string,
  viewportWidth: number,
): boolean {
  const fromCookie = readSidebarCookie(cookieHeader);
  if (fromCookie !== undefined) return fromCookie;
  return viewportWidth >= DESKTOP_EXPANDED_BREAKPOINT;
}

export function isNavItemActive(currentPath: string, to: string): boolean {
  if (to === "/") return currentPath === "/";
  return currentPath === to || currentPath.startsWith(`${to}/`);
}
