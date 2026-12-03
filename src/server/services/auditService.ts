import { executeSql } from '../database/db.ts';

export async function recordAuditLog(params: {
  actorId: number | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | number;
  details: string;
}): Promise<void> {
  try {
    await executeSql(
      `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, details)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        params.actorId,
        params.actorRole,
        params.action,
        params.targetType,
        String(params.targetId),
        params.details,
      ],
    );
  } catch (err) {
    console.error('Failed to record audit log:', err);
  }
}

export async function createNotification(params: {
  userId: number;
  title: string;
  message: string;
}): Promise<void> {
  try {
    await executeSql(
      `INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)`,
      [params.userId, params.title, params.message],
    );
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}
