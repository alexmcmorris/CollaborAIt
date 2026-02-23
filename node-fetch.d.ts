declare module 'node-fetch' {
  // Minimal declaration used when node-fetch isn't installed at build-time.
  // Use DOM request/response types available via tsconfig `lib` (DOM).
  const fetch: (input: RequestInfo, init?: RequestInit) => Promise<Response>;
  export default fetch;
}
