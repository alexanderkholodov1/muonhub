/** Reads what Firebase shows as "SDK setup and configuration", as JavaScript or JSON (spec 0109). */
export function readFirebaseConfig(text: string): { apiKey: string; projectId: string } | null {
  const value = (key: string): string | undefined =>
    new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`).exec(text)?.[1];
  const apiKey = value("apiKey");
  const projectId = value("projectId");
  return apiKey === undefined || projectId === undefined ? null : { apiKey, projectId };
}
