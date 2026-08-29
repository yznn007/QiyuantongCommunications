import type { Actor, MutationCommand } from './core-types';
import { DomainError } from './errors';

export function existingMutationResult<T>(
  command: MutationCommand | null,
  action: string,
  payloadHash: string,
  actor: Actor
): T | null {
  if (!command) return null;
  if (
    command.action !== action ||
    command.payloadHash !== payloadHash ||
    command.actorUserId !== actor.userId
  ) {
    throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同写入使用');
  }
  return command.result as T;
}

export function createMutationCommand(
  requestId: string,
  action: string,
  payloadHash: string,
  actor: Actor,
  result: unknown,
  now: Date
): MutationCommand {
  return {
    id: requestId,
    action,
    payloadHash,
    actorUserId: actor.userId,
    result,
    occurredAt: now,
    version: 1,
    createdAt: now,
    createdByUserId: actor.userId,
    updatedAt: now,
    updatedByUserId: actor.userId
  };
}
