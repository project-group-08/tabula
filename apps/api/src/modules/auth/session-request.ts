export type SessionUser = {
  id: number;
  username: string | null;
  email: string;
};

export type SessionRequest = {
  sessionId: bigint;
  headers: {
    cookie?: string;
  };
  user: SessionUser;
};
