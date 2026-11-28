/**
 * Resolves the REST API base URL for both localhost development and LAN/mobile/production hosts.
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  const currentHost = window.location.hostname;
  const isLocalHost = (host: string) => host === "localhost" || host === "127.0.0.1";

  if (configured) {
    try {
      const parsed = new URL(configured, window.location.origin);
      if (isLocalHost(parsed.hostname) && !isLocalHost(currentHost)) {
        parsed.hostname = currentHost;
      }
      return parsed.toString().replace(/\/+$/, "");
    } catch {
      return configured.replace(/\/+$/, "");
    }
  }

  const protocol = window.location.protocol === "https:" ? "https:" : "http:";
  return `${protocol}//${currentHost}:8080/api/v1`;
}

/**
 * Builds the direct file streaming URL for previewing or printing uploaded print-job files.
 */
export function getJobFileUrl(fileId: string): string {
  return `${getApiBaseUrl()}/print-jobs/files/${encodeURIComponent(fileId)}`;
}

/**
 * Resolves the WebSocket URL matching the API origin across localhost and remote/mobile devices.
 */
export function getWebSocketBaseUrl(): string {
  const apiBase = getApiBaseUrl();

  try {
    const parsed = new URL(apiBase, window.location.origin);
    const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    const basePath = parsed.pathname.replace(/\/+$/, "");
    return `${wsProtocol}//${parsed.host}${basePath}/ws`;
  } catch {
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${window.location.hostname}:8080/api/v1/ws`;
  }
}
