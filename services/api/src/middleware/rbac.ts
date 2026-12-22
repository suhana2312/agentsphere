import { NextFunction, Request, Response } from 'express';
import { sendError } from '../utils/response';

export type RoleCode =
  | 'org_owner'
  | 'ai_builder'
  | 'workflow_operator'
  | 'auditor'
  | 'platform_admin';

export type Permission =
  | 'tenant:manage'
  | 'users:manage'
  | 'providers:manage'
  | 'providers:read'
  | 'quotas:manage'
  | 'billing:read'
  | 'billing:manage'
  | 'agents:write'
  | 'agents:read'
  | 'prompts:write'
  | 'prompts:publish'
  | 'prompts:read'
  | 'workflows:write'
  | 'workflows:read'
  | 'tools:write'
  | 'tools:read'
  | 'tools:execute'
  | 'knowledge:write'
  | 'knowledge:read'
  | 'executions:run'
  | 'executions:read'
  | 'executions:cancel'
  | 'approvals:decide'
  | 'approvals:read'
  | 'audit:read'
  | 'platform:admin';

const ROLE_PERMISSIONS: Record<RoleCode, Set<Permission>> = {
  org_owner: new Set([
    'tenant:manage',
    'users:manage',
    'providers:manage',
    'providers:read',
    'quotas:manage',
    'billing:read',
    'billing:manage',
    'agents:write',
    'agents:read',
    'prompts:write',
    'prompts:publish',
    'prompts:read',
    'workflows:write',
    'workflows:read',
    'tools:write',
    'tools:read',
    'tools:execute',
    'knowledge:write',
    'knowledge:read',
    'executions:run',
    'executions:read',
    'executions:cancel',
    'approvals:decide',
    'approvals:read',
    'audit:read',
  ]),
  ai_builder: new Set([
    'providers:read',
    'agents:write',
    'agents:read',
    'prompts:write',
    'prompts:publish',
    'prompts:read',
    'workflows:write',
    'workflows:read',
    'tools:write',
    'tools:read',
    'tools:execute',
    'knowledge:write',
    'knowledge:read',
    'executions:run',
    'executions:read',
  ]),
  workflow_operator: new Set([
    'agents:read',
    'prompts:read',
    'workflows:read',
    'tools:read',
    'executions:run',
    'executions:read',
    'executions:cancel',
    'approvals:decide',
    'approvals:read',
  ]),
  auditor: new Set([
    'agents:read',
    'prompts:read',
    'workflows:read',
    'tools:read',
    'executions:read',
    'approvals:read',
    'billing:read',
    'audit:read',
  ]),
  platform_admin: new Set([
    'platform:admin',
    'providers:read',
    'audit:read',
    'executions:read',
    'billing:read',
  ]),
};

export function hasPermission(role: string, permission: Permission): boolean {
  const set = ROLE_PERMISSIONS[role as RoleCode];
  return set ? set.has(permission) : false;
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }
    if (req.auth.scopes && !req.auth.scopes.includes(permission) && !req.auth.scopes.includes('*')) {
      sendError(
        req,
        res,
        403,
        'INSUFFICIENT_API_KEY_SCOPE',
        `API key lacks required scope: ${permission}`
      );
      return;
    }
    if (!hasPermission(req.auth.role, permission)) {
      sendError(
        req,
        res,
        403,
        'FORBIDDEN',
        `Role '${req.auth.role}' does not have permission '${permission}'.`
      );
      return;
    }
    next();
  };
}
