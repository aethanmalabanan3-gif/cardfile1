import type { Request, Response, NextFunction } from 'express';
import { queryOne } from '../database/db.ts';
import { getMinTokenIat, verifySessionToken } from '../services/authService.ts';
import type { StaffPermission, UserAccount, UserRole } from '../../types/portal.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserAccount;
}

interface DbUserRow {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  permissions_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function mapDbUser(row: DbUserRow): UserAccount {
  let permissions: StaffPermission[] = [];
  try {
    const parsed = JSON.parse(row.permissions_json || '[]');
    if (Array.isArray(parsed)) {
      permissions = parsed;
    }
  } catch {
    permissions = [];
  }
  return {
    id: Number(row.id),
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    permissions,
    isActive: Boolean(Number(row.is_active)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  try {
    const minTokenIat = await getMinTokenIat();
    if (minTokenIat > 0 && (!payload.iat || payload.iat <= minTokenIat)) {
      res.status(401).json({ error: 'Session invalidated. Please sign in again.' });
      return;
    }
    const row = await queryOne<DbUserRow>(
      `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
       FROM users WHERE id = ?`,
      [payload.uid],
    );
    if (!row) {
      res.status(401).json({ error: 'User account not found.' });
      return;
    }
    if (!row.is_active || Number(row.is_active) === 0) {
      res.status(403).json({ error: 'Account is deactivated. Contact the Administrator.' });
      return;
    }
    req.user = mapDbUser(row);
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    res.status(500).json({ error: 'Unable to verify authentication session.' });
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to access this module.' });
      return;
    }
    next();
  };
}

export function requireStaffPermission(permission: StaffPermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'admin') {
      next();
      return;
    }
    if (req.user.role === 'staff' && req.user.permissions.includes(permission)) {
      next();
      return;
    }
    res.status(403).json({ error: `Missing required staff permission: ${permission}` });
  };
}
