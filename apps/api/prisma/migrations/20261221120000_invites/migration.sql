CREATE TABLE invitations (
  id uuid PRIMARY KEY,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  board_id uuid REFERENCES boards(id) ON DELETE CASCADE ON UPDATE CASCADE,
  email varchar(320) NOT NULL CHECK (email = lower(email)),
  role role_code NOT NULL CHECK (role IN ('editor','viewer')),
  token_hash bytea NOT NULL UNIQUE,
  created_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  created_at timestamp(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
  expires_at timestamp(6) NOT NULL,
  accepted_at timestamp(6),
  revoked_at timestamp(6),
  last_sent_at timestamp(6) NOT NULL,
  CHECK (num_nonnulls(workspace_id, board_id) = 1),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);

CREATE UNIQUE INDEX invitations_workspace_email_pending ON invitations(workspace_id, email)
  WHERE workspace_id IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX invitations_board_email_pending ON invitations(board_id, email)
  WHERE board_id IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX invitations_workspace_id_expires_at_idx ON invitations(workspace_id, expires_at);
CREATE INDEX invitations_board_id_expires_at_idx ON invitations(board_id, expires_at);
CREATE INDEX invitations_created_by_idx ON invitations(created_by);

CREATE TABLE share_links (
  id uuid PRIMARY KEY,
  workspace_id uuid UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  board_id uuid UNIQUE REFERENCES boards(id) ON DELETE CASCADE ON UPDATE CASCADE,
  role role_code NOT NULL CHECK (role IN ('editor','viewer')),
  token bytea NOT NULL,
  created_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  created_at timestamp(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
  updated_at timestamp(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
  CHECK (num_nonnulls(workspace_id, board_id) = 1)
);

-- Потеря права между двумя проверками API не должна оживить старое письмо
-- после повторного вступления автора. Учитываем обе постоянные роли (ADR-0024).
CREATE FUNCTION revoke_lost_invites() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  wid uuid;
  bid uuid;
BEGIN
  -- Обе таблицы влияют на одну роль. В READ COMMITTED следующий запрос
  -- увидит результат параллельного изменения после освобождения блокировки.
  PERFORM pg_advisory_xact_lock(39001, OLD.user_id);
  IF TG_TABLE_NAME = 'workspace_members' THEN
    wid := OLD.workspace_id;
    UPDATE invitations i SET revoked_at = now() AT TIME ZONE 'UTC'
    WHERE i.created_by = OLD.user_id AND i.workspace_id = wid
      AND i.revoked_at IS NULL AND i.accepted_at IS NULL
      AND NOT EXISTS (
        SELECT FROM workspace_members m JOIN role_permissions p ON p.role_code = m.role
        WHERE m.workspace_id = wid AND m.user_id = OLD.user_id
          AND p.permission_code = 'workspace.invite'
      );
  ELSE
    bid := OLD.board_id;
  END IF;
  UPDATE invitations i SET revoked_at = now() AT TIME ZONE 'UTC'
  FROM boards b
  LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = OLD.user_id
  LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = OLD.user_id
  WHERE i.board_id = b.id AND (b.id = bid OR b.workspace_id = wid)
    AND i.created_by = OLD.user_id AND i.revoked_at IS NULL AND i.accepted_at IS NULL
    AND NOT EXISTS (
      SELECT FROM role_permissions p WHERE p.permission_code = 'board.invite'
        AND p.role_code = CASE
          WHEN bm.role IS NULL AND wm.role IS NULL THEN NULL
          WHEN b.created_by = OLD.user_id OR 'owner' IN (bm.role, wm.role) THEN 'owner'::role_code
          WHEN 'editor' IN (bm.role, wm.role) THEN 'editor'::role_code
          ELSE 'viewer'::role_code END
    );
  RETURN NULL;
END $$;

CREATE TRIGGER workspace_invite_access AFTER DELETE OR UPDATE OF role ON workspace_members
  FOR EACH ROW EXECUTE FUNCTION revoke_lost_invites();
CREATE TRIGGER board_invite_access AFTER DELETE OR UPDATE OF role ON board_members
  FOR EACH ROW EXECUTE FUNCTION revoke_lost_invites();
