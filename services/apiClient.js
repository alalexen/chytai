/** Sends a JSON request to the local API and throws the server's error message on failure. */
export async function requestJson(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.json()).error || "";
    } catch {
      // The error body is not JSON; the generic message below is enough.
    }
    throw new Error(detail || `${path} failed (HTTP ${response.status}).`);
  }
  return response.json();
}
