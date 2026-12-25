import { z } from "zod";

import { UserIdSchema } from "./ids.js";

// Как участник подписан в интерфейсе: автор версии, комментария, восстановления.
export const UserSummarySchema = z.object({
  id: UserIdSchema,
  name: z.string(),
});

export type UserSummary = z.infer<typeof UserSummarySchema>;
