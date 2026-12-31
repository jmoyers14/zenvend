/** An HTTP outcome for the route to return. */
export interface IngestResult {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}
