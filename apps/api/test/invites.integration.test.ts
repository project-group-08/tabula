import "reflect-metadata";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import {
  InviteListSchema,
  InviteResultsSchema,
  ShareLinkSchema,
} from "@tabula/contracts/http/invites";
import { describe, it, expect, vi, onTestFinished } from "vitest";
import * as Y from "yjs";

import { AppModule } from "../src/app.module.js";
import { AuthEmailQueue } from "../src/modules/auth/auth-email.queue.js";
import { SessionLinks } from "../src/modules/auth/session-links.js";
import { SessionService } from "../src/modules/auth/session.service.js";
import { BoardsService } from "../src/modules/boards/boards.service.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { appOrigin } from "./board-app.js";
import {
  closeSockets,
  connectSocket,
  joinBoard,
  next,
} from "./board-sockets.js";

// Только отдельный Compose с тестовыми портами и собранным worker.
describe.runIf(new ConfigService().get("BOA39_LOCAL") === "1")(
  "Приглашения с PostgreSQL, Redis и Mailpit",
  () => {
    it("разделяет членство и доступ с двух устройств на двух инстансах", async () => {
      const env = {
        FILE_STORAGE_DIR: await mkdtemp(join(tmpdir(), "invites-")),
        DATABASE_URL: "postgresql://postgres@127.0.0.1:17339/boa39",
        REDIS_URL: "redis://127.0.0.1:17340",
        MAIL_QUEUE_KEY: randomBytes(32).toString("base64"),
        SHARE_LINK_KEY: randomBytes(32).toString("base64"),
        APP_URL: appOrigin,
        SMTP_URL: "smtp://127.0.0.1:17341",
        SMTP_STARTTLS: "never",
        MAIL_FROM: "test@example.test",
      };
      const apps: INestApplication[] = [];
      let worker: ReturnType<typeof spawn> | undefined;
      async function start() {
        const module = await Test.createTestingModule({
          imports: [AppModule],
        }).compile();
        const app = module.createNestApplication({ logger: false });
        apps.push(app);
        app.setGlobalPrefix("api");
        await app.listen(0, "127.0.0.1");
        return app;
      }
      onTestFinished(async () => {
        try {
          closeSockets();
          await Promise.all(apps.map(async (app) => app.close()));
        } finally {
          worker?.kill();
          vi.unstubAllEnvs();
          await rm(env.FILE_STORAGE_DIR, { recursive: true, force: true });
        }
      });
      await run();
      async function run() {
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
        worker = spawn(process.execPath, ["../worker/dist/main.js"], {
          env: { ...process.env, ...env },
          stdio: "ignore",
        });
        const api = await start();
        const second = await start();
        const db = api.get(PrismaService);
        const sessions = api.get(SessionService);
        const user = () =>
          db.user.create({
            data: {
              email: `${randomUUID()}@example.test`,
              email_verified_at: new Date(),
            },
          });
        const [owner, editor, viewer, guest, stranger] = await Promise.all([
          user(),
          user(),
          user(),
          user(),
          user(),
        ]);
        const workspace = await db.workspace.create({
          data: {
            name: "Тест",
            created_by: owner.id,
            members: {
              create: [
                { role: "owner", user_id: owner.id },
                { role: "editor", user_id: editor.id },
                { role: "viewer", user_id: viewer.id },
              ],
            },
          },
        });
        const personal = await db.workspace.create({
          data: {
            name: "Личное",
            created_by: owner.id,
            personal_user_id: owner.id,
            members: { create: { user_id: owner.id, role: "owner" } },
          },
        });
        const board = await db.board.create({
          data: {
            title: "Тест",
            workspace_id: workspace.id,
            created_by: owner.id,
          },
        });
        const ws = `/workspaces/${workspace.id}`;
        const b = `/boards/${board.id}`;
        const url = await api.getUrl();
        const remote = await second.getUrl();
        async function login(id: number) {
          return sessions.create(db, id, new Date());
        }
        const [a, e, v, g, h, s] = await Promise.all([
          login(owner.id),
          login(editor.id),
          login(viewer.id),
          login(guest.id),
          login(guest.id),
          login(stranger.id),
        ]);
        const cookie = (u: typeof a) => `tabula_access=${u.accessToken}`;
        const req = (
          u: typeof a,
          path: string,
          method = "GET",
          body?: unknown,
        ) =>
          fetch(`${url}/api${path}`, {
            method,
            headers: {
              cookie: cookie(u),
              origin: appOrigin,
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
          });
        const put = (u: typeof a, path: string, role = "viewer") =>
          req(u, path + "/share-link", "PUT", { role });
        const invite = (
          u: typeof a,
          path: string,
          emails: string[],
          role = "editor",
        ) => req(u, path + "/invites", "POST", { emails, role });
        const open = (u: typeof a, token: string) =>
          req(u, "/share-links/open", "POST", { token });
        const accept = (u: typeof a, token: string) =>
          req(u, "/invites/accept", "POST", { token });
        const preview = (u: typeof a, token: string) =>
          req(u, "/invites/preview", "POST", { token });
        const link = async (r: Response) => {
          expect(r.status).toBe(200);
          expect(r.headers.get("cache-control")).toBe("no-store");
          const data = ShareLinkSchema.parse(await r.json());
          expect(new URL(data.url).origin).toBe(appOrigin);
          return new URL(data.url).pathname.slice("/share/".length);
        };
        expect((await put(a, `/workspaces/${personal.id}`)).status).toBe(404);
        expect(
          (await invite(a, `/workspaces/${personal.id}`, [guest.email])).status,
        ).toBe(404);
        const ownBoard = await db.board.create({
          data: {
            title: "Личная",
            workspace_id: personal.id,
            created_by: owner.id,
          },
        });
        const own = `/boards/${ownBoard.id}`;
        const personalToken = await link(await put(a, own));
        expect((await open(h, personalToken)).status).toBe(200);
        expect((await req(h, `/workspaces/${personal.id}/boards`)).status).toBe(
          404,
        );
        expect((await req(a, own + "/share-link", "DELETE")).status).toBe(204);
        expect((await link(await put(a, own))) === personalToken).toBe(false);
        expect((await req(h, own)).status).toBe(404);
        for (const path of [ws, b]) {
          expect((await put(e, path)).status).toBe(403);
          expect((await invite(v, path, [guest.email])).status).toBe(403);
          expect((await req(s, path + "/invites")).status).toBe(404);
          expect((await put(a, path, "owner")).status).toBe(400);
          expect((await req(e, path + "/share-link")).status).toBe(404);
        }
        const token = await link(await put(a, b));
        expect((await open(h, board.id)).status).toBe(400);
        expect(
          (
            await open(
              h,
              token.slice(0, -43) + randomBytes(32).toString("base64url"),
            )
          ).status,
        ).toBe(404);
        expect((await link(await req(e, b + "/share-link"))) === token).toBe(
          true,
        );
        expect((await accept(g, token)).status).toBe(404);
        expect((await open(g, token)).status).toBe(200);
        expect((await req(h, b)).status).toBe(404);
        expect((await req(g, ws + "/boards")).status).toBe(404);
        for (const suffix of ["", "/comments"])
          expect((await req(g, b + suffix)).status).toBe(200);
        expect((await req(g, b + "/versions")).status).toBe(403);
        expect((await req(g, b + "/files", "POST")).status).toBe(403);
        // Ссылка не даёт членства в пространстве исходной доски.
        const copyId = randomUUID();
        expect((await req(g, b + "/copy", "POST", { id: copyId })).status).toBe(
          404,
        );
        expect(await db.board.findUnique({ where: { id: copyId } })).toBeNull();
        expect(
          (
            await req(g, b + "/comments", "POST", {
              id: randomUUID(),
              messageId: randomUUID(),
              anchor: { elementId: null, x: 1, y: 1, dx: 0, dy: 0 },
              text: "Комментарий",
            })
          ).status,
        ).toBe(201);
        const events = await connectSocket(remote, cookie(g), "/events");
        expect(
          await events
            .timeout(3000)
            .emitWithAck("board:subscribe", { boardId: board.id }),
        ).toMatchObject({ role: "viewer" });
        const { socket } = await joinBoard(remote, cookie(g), board.id);
        const change = next(events, "access:changed");
        expect((await link(await put(a, b, "editor"))) === token).toBe(true);
        expect(await change).toMatchObject({ role: "editor" });
        const form = new FormData();
        form.append(
          "file",
          new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
            type: "image/png",
          }),
          "a.png",
        );
        const boards = api.get(BoardsService);
        const getAccess = boards.getAccess.bind(boards);
        const locks: unknown[][] = [];
        const access = vi
          .spyOn(boards, "getAccess")
          .mockImplementation(async (...args) => {
            const result = await getAccess(...args);
            // Второе соединение имитирует отзыв сразу после проверки прав.
            locks.push(
              await second.get(PrismaService).$queryRaw<unknown[]>`
            SELECT id FROM workspaces WHERE id=${workspace.id}::uuid FOR UPDATE SKIP LOCKED`,
              await second.get(PrismaService).$queryRaw<unknown[]>`
            SELECT id FROM boards WHERE id=${board.id}::uuid FOR UPDATE SKIP LOCKED`,
              await second.get(PrismaService).$queryRaw<unknown[]>`
            SELECT id FROM sessions WHERE id=${BigInt(result.sessionId!)} FOR UPDATE SKIP LOCKED`,
            );
            return result;
          });
        const uploaded = await fetch(`${url}/api${b}/files`, {
          method: "POST",
          headers: { origin: appOrigin, cookie: cookie(g) },
          body: form,
        });
        access.mockRestore();
        expect(uploaded.status).toBe(201);
        expect(locks.map((rows) => rows.length)).toEqual([1, 1, 1, 0, 0, 0]);
        const file = (await uploaded.json()) as { id: string };
        expect((await req(g, `${b}/files/${file.id}`)).status).toBe(200);
        expect((await open(v, token)).status).toBe(200);
        const versions = `${b}/versions`;
        const old = new Y.Doc();
        old.getMap("apeiro:elements").set("sticky", "Архив");
        const saved = await db.boardVersion.create({
          data: {
            board_id: board.id,
            snapshot: new Uint8Array(Y.encodeStateAsUpdate(old)),
          },
        });
        old.destroy();
        const version = `${versions}/${saved.id}`;
        expect((await req(g, versions)).status).toBe(403);
        expect((await req(g, `${version}/snapshot`)).status).toBe(403);
        expect((await req(g, `${version}/restore`, "POST")).status).toBe(403);
        expect((await req(v, versions)).status).toBe(200);
        expect((await req(v, `${version}/snapshot`)).status).toBe(200);
        expect((await req(v, `${version}/restore`, "POST")).status).toBe(403);
        const permanent = await connectSocket(remote, cookie(v), "/events");
        await permanent
          .timeout(2000)
          .emitWithAck("board:subscribe", { boardId: board.id });
        const restored = next(permanent, "board:version-restored");
        const leak = vi.fn<() => void>();
        events.on("board:version-restored", leak);
        expect((await req(e, `${version}/restore`, "POST")).status).toBe(204);
        await expect(restored).resolves.toMatchObject({ versionId: saved.id });
        await expect(
          events
            .timeout(2000)
            .emitWithAck("board:subscribe", { boardId: board.id }),
        ).resolves.toMatchObject({ ok: true });
        expect(leak).not.toHaveBeenCalled();
        expect((await invite(v, b, [viewer.email])).status).toBe(403);
        const refreshed = await sessions.refresh(g.refreshToken);
        expect((await req(refreshed, b)).status).toBe(200);
        const lost = next(events, "access:changed");
        const disconnected = next(socket, "disconnect");
        await link(await req(a, b + "/share-link/regenerate", "POST"));
        expect(await lost).toMatchObject({ role: null });
        await disconnected;
        expect((await open(h, token)).status).toBe(404);
        expect((await req(refreshed, b)).status).toBe(404);
        expect((await req(refreshed, `${b}/files/${file.id}`)).status).toBe(
          404,
        );
        expect(await (await req(v, b)).json()).toMatchObject({
          role: "viewer",
        });
        const results = async (r: Response) => {
          expect(r.status).toBe(200);
          return InviteResultsSchema.parse(await r.json()).results;
        };
        const batch = await results(
          await invite(e, b, [
            editor.email,
            owner.email,
            guest.email,
            guest.email.toUpperCase(),
          ]),
        );
        expect(batch.map((i) => i.status)).toEqual([
          "self",
          "already_member",
          "invited",
        ]);
        const id =
          batch[2]?.status === "invited" ? batch[2].inviteId : undefined;
        const list = async (u: typeof a, path: string) =>
          InviteListSchema.parse(await (await req(u, path + "/invites")).json())
            .items;
        expect(await list(e, b)).toMatchObject([
          { id, invitedBy: { id: editor.id, name: "Участник" } },
        ]);
        expect(await list(a, b)).toHaveLength(1);
        expect((await req(a, `/invites/${id}/resend`, "POST")).status).toBe(
          429,
        );
        expect(
          (await results(await invite(a, b, [guest.email])))[0]?.status,
        ).toBe("duplicate");
        const letter = (email: string, previous?: string) =>
          vi.waitFor(
            async () => {
              const base = "http://127.0.0.1:17342/api/v1";
              const { messages } = (await (
                await fetch(`${base}/search?query=to:${email}`)
              ).json()) as { messages: { ID: string }[] };
              if (!messages[0]) throw new Error("Письмо не пришло");
              const { Text } = (await (
                await fetch(`${base}/message/${messages[0].ID}`)
              ).json()) as { Text: string };
              const value = /\/invite\/([\w-]+)/.exec(Text)?.[1];
              if (!value || value === previous)
                throw new Error("Нет новой ссылки");
              return value;
            },
            { timeout: 15000 },
          );
        const mail = await letter(guest.email);
        expect((await preview(s, mail)).status).toBe(403);
        await db.user.update({
          where: { id: guest.id },
          data: { email_verified_at: null },
        });
        expect((await accept(h, mail)).status).toBe(403);
        await db.user.update({
          where: { id: guest.id },
          data: { email_verified_at: new Date() },
        });
        expect((await preview(h, mail)).status).toBe(200);
        const queue = api.get(AuthEmailQueue);
        await db.invitation.update({
          where: { id },
          data: { last_sent_at: new Date(0) },
        });
        vi.spyOn(queue, "invite").mockRejectedValueOnce(new Error());
        expect((await req(a, `/invites/${id}/resend`, "POST")).status).toBe(
          503,
        );
        const race = await Promise.all([accept(h, mail), accept(h, mail)]);
        expect(race.map((r) => r.status).sort((x, y) => x - y)).toEqual([
          200, 409,
        ]);
        expect((await req(a, `/invites/${id}`, "DELETE")).status).toBe(409);
        expect((await req(h, ws + "/boards")).status).toBe(404);
        expect(
          (await results(await invite(a, b, [guest.email], "viewer")))[0]
            ?.status,
        ).toBe("already_member");
        expect(
          (await results(await invite(e, b, [viewer.email], "viewer")))[0]
            ?.status,
        ).toBe("already_member");
        const elevation = await results(await invite(e, b, [viewer.email]));
        expect(elevation[0]?.status).toBe("invited");
        const elevated = await letter(viewer.email);
        await db.boardMember.create({
          data: { board_id: board.id, user_id: editor.id, role: "editor" },
        });
        await db.$transaction(async (tx) => {
          await tx.workspaceMember.update({
            where: {
              workspace_id_user_id: {
                workspace_id: workspace.id,
                user_id: editor.id,
              },
            },
            data: { role: "viewer" },
          });
          const result = await db
            .$transaction(async (other) => {
              await other.$executeRaw`SET LOCAL lock_timeout = '300ms'`;
              await other.boardMember.update({
                where: {
                  board_id_user_id: { board_id: board.id, user_id: editor.id },
                },
                data: { role: "viewer" },
              });
            })
            .then(
              () => "committed",
              (error: unknown) => String(error),
            );
          expect(result).toContain("lock timeout");
        });
        await db.boardMember.update({
          where: {
            board_id_user_id: { board_id: board.id, user_id: editor.id },
          },
          data: { role: "viewer" },
        });
        expect((await preview(v, elevated)).status).toBe(410);
        await db.boardMember.delete({
          where: {
            board_id_user_id: { board_id: board.id, user_id: editor.id },
          },
        });
        await db.workspaceMember.update({
          where: {
            workspace_id_user_id: {
              workspace_id: workspace.id,
              user_id: editor.id,
            },
          },
          data: { role: "editor" },
        });
        expect((await preview(v, elevated)).status).toBe(410);
        expect(
          (
            await req(
              a,
              `/invites/${elevation[0]?.status === "invited" ? elevation[0].inviteId : ""}/resend`,
              "POST",
            )
          ).status,
        ).toBe(410);
        const duplicate = await Promise.all(
          [invite(a, b, [viewer.email]), invite(e, b, [viewer.email])].map(
            async (response) => (await results(await response))[0],
          ),
        );
        expect(new Set(duplicate.map((i) => i?.status))).toEqual(
          new Set(["invited", "duplicate"]),
        );
        const invitation = duplicate.find(
          (i) => i?.status === "invited",
        )?.inviteId;
        const before = await letter(viewer.email, elevated);
        await db.invitation.update({
          where: { id: invitation },
          data: { last_sent_at: new Date(0) },
        });
        const resends = await Promise.all(
          [1, 2].map(() => req(a, `/invites/${invitation}/resend`, "POST")),
        );
        expect(new Set(resends.map((r) => r.status))).toEqual(
          new Set([204, 429]),
        );
        const after = await letter(viewer.email, before);
        expect((await preview(v, before)).status).toBe(404);
        expect((await accept(v, after)).status).toBe(200);
        expect(
          (await results(await invite(a, b, [viewer.email])))[0]?.status,
        ).toBe("already_member");
        const other = await user();
        const who = await login(other.id);
        vi.spyOn(queue, "invite").mockRejectedValueOnce(new Error());
        expect(
          (await results(await invite(a, ws, [other.email, owner.email]))).map(
            (r) => r.status,
          ),
        ).toEqual(["queue_failed", "self"]);
        expect(
          await db.invitation.count({ where: { email: other.email } }),
        ).toBe(0);
        const inviteOther = async () => {
          const [result] = await results(await invite(a, ws, [other.email]));
          if (result?.status !== "invited")
            throw new Error("Письмо не поставлено в очередь");
          return result.inviteId;
        };
        const created = await inviteOther();
        expect(await list(a, ws)).toMatchObject([
          { id: created, email: other.email },
        ]);
        expect(await (await req(e, ws + "/invites")).json()).toEqual({
          items: [],
        });
        expect((await req(e, `/invites/${created}`, "DELETE")).status).toBe(
          404,
        );
        const expired = await letter(other.email);
        await db.invitation.update({
          where: { id: created },
          data: { expires_at: new Date(0) },
        });
        expect((await accept(who, expired)).status).toBe(410);
        const again = await inviteOther();
        const valid = await letter(other.email, expired);
        const [accepted, revoked] = await Promise.all([
          accept(who, valid),
          req(a, `/invites/${again}`, "DELETE"),
        ]);
        expect([
          [200, 409],
          [410, 204],
        ]).toContainEqual([accepted.status, revoked.status]);
        expect(
          await db.workspaceMember.count({
            where: { workspace_id: workspace.id, user_id: other.id },
          }),
        ).toBe(accepted.ok ? 1 : 0);
        const common = await link(await put(a, ws));
        expect(await (await preview(h, common)).json()).toMatchObject({
          target: "workspace",
          expiresAt: null,
        });
        expect((await open(h, common)).status).toBe(404);
        expect((await accept(h, common)).status).toBe(200);
        const currentLink = await link(await put(a, b, "viewer"));
        expect((await open(s, currentLink)).status).toBe(200);
        const inheritance = await connectSocket(remote, cookie(s), "/events");
        await inheritance
          .timeout(3000)
          .emitWithAck("board:subscribe", { boardId: board.id });
        const inherited = next(inheritance, "access:changed");
        expect((await accept(s, common)).status).toBe(200);
        expect(await inherited).toMatchObject({
          boardId: board.id,
          role: "viewer",
        });
        inheritance.disconnect();
        expect((await accept(s, common)).status).toBe(409);
        expect((await req(a, ws + "/share-link", "DELETE")).status).toBe(204);
        expect((await req(s, ws + "/boards")).status).toBe(200);
        // Первая сессия уже открывала ссылку перед вступлением в пространство.
        // Отключаем её, чтобы оба устройства начинали с одной постоянной ролью.
        expect((await req(a, b + "/share-link", "DELETE")).status).toBe(204);
        const viewerDevice = await login(stranger.id);
        const fresh = await link(await put(a, b, "editor"));
        const primaryEvents = await connectSocket(remote, cookie(s), "/events");
        const secondaryEvents = await connectSocket(
          url,
          cookie(viewerDevice),
          "/events",
        );
        for (const client of [primaryEvents, secondaryEvents])
          expect(
            await client
              .timeout(3000)
              .emitWithAck("board:subscribe", { boardId: board.id }),
          ).toMatchObject({ role: "viewer" });
        const primaryRole = next(primaryEvents, "access:changed");
        const secondaryRole = next(secondaryEvents, "access:changed");
        expect((await open(s, fresh)).status).toBe(200);
        expect(await primaryRole).toMatchObject({ role: "editor" });
        expect(await secondaryRole).toMatchObject({ role: "viewer" });
        const fallback = next(primaryEvents, "access:changed");
        expect((await req(a, b + "/share-link", "DELETE")).status).toBe(204);
        expect(await fallback).toMatchObject({ role: "viewer" });
        expect(primaryEvents.connected).toBe(true);
        const replacement = await link(await put(a, b, "editor"));
        expect((await open(s, replacement)).status).toBe(200);
        const session = await sessions.requireSession(s.accessToken);
        const bindings = api.get(SessionLinks);
        expect(await bindings.get(String(session.id), board.id)).toBeTruthy();
        await sessions.revoke(s.accessToken, s.refreshToken);
        expect(await bindings.get(String(session.id), board.id)).toBeNull();
        expect((await req(s, b)).status).toBe(401);
        const counters = await Promise.allSettled(
          Array.from({ length: 4 }, () =>
            bindings.limit(stranger.id, "mail", 60, 20, 3600000),
          ),
        );
        expect(counters.filter((r) => r.status === "fulfilled")).toHaveLength(
          3,
        );
        const checks = await Promise.all(
          Array.from({ length: 31 }, () => preview(viewerDevice, common)),
        );
        expect(checks.some((r) => r.status === 429)).toBe(true);
        const rotations = await Promise.all(
          Array.from({ length: 5 }, () =>
            req(a, b + "/share-link/regenerate", "POST"),
          ),
        );
        expect(rotations.filter((r) => r.status === 429)).toHaveLength(1);
        const last = await link(await req(a, b + "/share-link"));
        expect((await open(viewerDevice, last)).status).toBe(200);
        const unaffiliated = await login((await user()).id);
        expect((await open(unaffiliated, last)).status).toBe(200);
        const former = await db.board.create({
          data: {
            workspace_id: workspace.id,
            title: "Бывший автор",
            created_by: (
              await sessions.requireSession(unaffiliated.accessToken)
            ).user.id,
          },
        });
        const formerPath = `/boards/${former.id}`;
        const formerToken = await link(await put(a, formerPath, "editor"));
        expect(
          await (await open(unaffiliated, formerToken)).json(),
        ).toMatchObject({ role: "editor" });
        expect((await put(unaffiliated, formerPath)).status).toBe(404);
        await db.board.update({
          where: { id: former.id },
          data: { deleted_at: new Date() },
        });
        expect((await invite(a, formerPath, [other.email])).status).toBe(404);
        await db.board.delete({ where: { id: former.id } });
        expect(
          await db.shareLink.count({ where: { board_id: former.id } }),
        ).toBe(0);
        bindings.onModuleDestroy();
        expect((await req(unaffiliated, b)).status).toBe(404);
        expect(await (await req(viewerDevice, b)).json()).toMatchObject({
          role: "viewer",
        });
        expect((await open(unaffiliated, last)).status).toBe(503);
        await db.board.update({
          where: { id: board.id },
          data: { deleted_at: new Date() },
        });
        expect((await put(a, b)).status).toBe(404);
        expect((await open(h, last)).status).toBe(404);
      }
    }, 60000);
  },
);
