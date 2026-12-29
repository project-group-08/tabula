import { createCipheriv, randomBytes } from "node:crypto";

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  AUTH_EMAIL_QUEUE,
  MailQueueKeySchema,
  type AuthEmailJob,
  type AuthEmailPayload,
} from "@tabula/contracts/jobs/auth-email";
import {
  INVITATION_EMAIL_QUEUE,
  InvitationEmailPayloadSchema,
  type InvitationEmailPayload,
} from "@tabula/contracts/jobs/invitation-email";
import { Queue } from "bullmq";

@Injectable()
export class AuthEmailQueue implements OnModuleDestroy {
  private readonly queues = new Map<string, Queue<AuthEmailJob>>();
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  enqueue(payload: AuthEmailPayload) {
    return this.send(AUTH_EMAIL_QUEUE, payload);
  }

  invite(payload: InvitationEmailPayload) {
    return this.send(
      INVITATION_EMAIL_QUEUE,
      InvitationEmailPayloadSchema.parse(payload),
    );
  }

  private async send(
    name: string,
    payload: AuthEmailPayload | InvitationEmailPayload,
  ) {
    const key = Buffer.from(
      MailQueueKeySchema.parse(
        this.config.getOrThrow<string>("MAIL_QUEUE_KEY"),
      ),
      "base64",
    );
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload), "utf8"),
      cipher.final(),
    ]);
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue<AuthEmailJob>(name, {
        connection: {
          url: this.config.getOrThrow<string>("REDIS_URL"),
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 3000,
          commandTimeout: 3000,
        },
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: "exponential", delay: 10000 },
          removeOnComplete: true,
          removeOnFail: { count: 1000 },
        },
      });
      this.queues.set(name, queue);
      queue.on("error", () =>
        Logger.warn("Соединение с очередью почты недоступно", "AuthEmailQueue"),
      );
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        queue.waitUntilReady(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Очередь недоступна")),
            4000,
          );
        }),
      ]);
      await queue.add(name, {
        iv: iv.toString("base64url"),
        tag: cipher.getAuthTag().toString("base64url"),
        ciphertext: ciphertext.toString("base64url"),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
  }
}
