export function userThrottle(limit: number, ttl = 60_000) {
  return {
    default: {
      limit,
      ttl,
      getTracker: (request: { user?: { id: number } }) =>
        `user:${request.user?.id ?? "anonymous"}`,
    },
  };
}
