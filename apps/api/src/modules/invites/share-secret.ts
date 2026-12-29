import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  InviteRoleSchema,
  type ShareLink as LinkResponse,
} from "@tabula/contracts/http/invites";
import { MailQueueKeySchema } from "@tabula/contracts/jobs/auth-email";

import type { ShareLink } from "../../generated/prisma/client.js";
import { missing, targetOf, type Target } from "./invite-access.js";

function prefix(r: Target, id: string) {
  return `${r.target === "board" ? "b" : "w"}.${id}`;
}

@Injectable()
export class ShareSecret {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}
  private key() {
    const parsed = MailQueueKeySchema.safeParse(
      this.config.get("SHARE_LINK_KEY"),
    );
    const mailKey = this.config.get<string>("MAIL_QUEUE_KEY");
    const key = parsed.success ? Buffer.from(parsed.data, "base64") : null;
    if (
      !key ||
      key.length !== 32 ||
      (mailKey && key.equals(Buffer.from(mailKey, "base64")))
    )
      throw new ServiceUnavailableException("Не задан отдельный ключ ссылок");
    return key;
  }
  issue(r: Target) {
    const id = randomUUID();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    cipher.setAAD(Buffer.from(`${prefix(r, id)}:${r.targetId}`));
    const bytes = cipher.update(randomBytes(32));
    return {
      id,
      token: new Uint8Array(
        Buffer.concat([iv, bytes, cipher.final(), cipher.getAuthTag()]),
      ),
    };
  }
  private token(row: ShareLink) {
    const r = targetOf(row);
    const head = prefix(r, row.id);
    const bytes = Buffer.from(row.token);
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.key(),
        bytes.subarray(0, 12),
        { authTagLength: 16 },
      );
      decipher.setAAD(Buffer.from(`${head}:${r.targetId}`));
      decipher.setAuthTag(bytes.subarray(-16));
      const secret = Buffer.concat([
        decipher.update(bytes.subarray(12, -16)),
        decipher.final(),
      ]);
      return `${head}.${secret.toString("base64url")}`;
    } catch {
      throw new ServiceUnavailableException("Ссылка временно недоступна");
    }
  }
  verify(row: ShareLink, token: string) {
    const expected = Buffer.from(this.token(row));
    if (
      expected.length !== Buffer.byteLength(token) ||
      !timingSafeEqual(expected, Buffer.from(token))
    )
      throw missing();
  }
  response(row: ShareLink): LinkResponse {
    const app = URL.parse(this.config.get<string>("APP_URL") ?? "");
    if (!app || !["http:", "https:"].includes(app.protocol))
      throw new ServiceUnavailableException("Не задан адрес приложения");
    return {
      url: new URL(`/share/${this.token(row)}`, app.origin).href,
      role: InviteRoleSchema.parse(row.role),
    };
  }
}
