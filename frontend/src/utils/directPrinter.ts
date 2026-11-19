/**
 * Triggers native system printing (Ctrl + P) on any document.
 * 
 * Fetches the document file as a Blob via XMLHttpRequest/Fetch, creates a same-origin
 * object URL (blob:http://localhost:5173/...), and prints it inside a hidden iframe.
 * 
 * Because the Blob URL shares the frontend origin (http://localhost:5173),
 * the browser allows full window.print() access with ZERO cross-origin block.
 */
export async function printDocumentDirectly(fileUrl: string): Promise<void> {
  // 1. Fetch file as blob to guarantee same-origin context
  const response = await fetch(fileUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch document: HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const blobUrl = URL.createObjectURL(blob);

  return new Promise((resolve, reject) => {
    // 2. Clean up any previous frame
    const existing = document.getElementById("printq-native-print-frame");
    if (existing) {
      existing.remove();
    }

    // 3. Create invisible iframe attached to body
    const iframe = document.createElement("iframe");
    iframe.id = "printq-native-print-frame";
    iframe.style.position = "fixed";
    iframe.style.top = "-9999px";
    iframe.style.left = "-9999px";
    iframe.style.width = "1px";
    iframe.style.height = "1px";
    iframe.style.border = "none";
    iframe.style.opacity = "0.01";
    iframe.style.pointerEvents = "none";

    const timeout = setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
      resolve();
    }, 15000);

    iframe.onload = () => {
      setTimeout(() => {
        try {
          const win = iframe.contentWindow;
          if (win) {
            win.focus();
            win.print();
          }
          clearTimeout(timeout);
          // Revoke URL after print dialog is summoned
          setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
          resolve();
        } catch (err) {
          clearTimeout(timeout);
          URL.revokeObjectURL(blobUrl);
          reject(err);
        }
      }, 500);
    };

    iframe.onerror = (err) => {
      clearTimeout(timeout);
      URL.revokeObjectURL(blobUrl);
      reject(err);
    };

    // Load the same-origin Blob URL into iframe
    iframe.src = blobUrl;
    document.body.appendChild(iframe);
  });
}
