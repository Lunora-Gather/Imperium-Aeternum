export function isControlActive(control, nowMs = Date.now()) {
  if (!control?.controllerUserId || control.status !== 'controlled') return false;
  return !control.leaseExpiresAt || Date.parse(control.leaseExpiresAt) > nowMs;
}

export function assertCommandOwnership(command, expected) {
  if (
    command.idempotencyKey !== expected.idempotencyKey
    || command.worldId !== expected.worldId
    || command.nationId !== expected.nationId
    || command.userId !== expected.userId
  ) throw new Error('行动幂等标识已被其他请求占用');
  return command;
}

export { assertCommandCategory } from './generated/engine-bundle.js';

export function assertRenewableControl(control, userId, nowMs = Date.now()) {
  if (
    !control
    || control.controllerUserId !== userId
    || control.status !== 'controlled'
    || (control.leaseExpiresAt && Date.parse(control.leaseExpiresAt) <= nowMs)
  ) {
    throw new Error('只能续期自己仍然有效的国家控制权');
  }
  return control;
}

export function assertReadyCommandIdentity(command, expected) {
  if (
    command.worldId !== expected.worldId
    || command.nationId !== expected.nationId
    || command.turn !== expected.turn
    || command.commandType !== 'set_ready'
    || command.idempotencyKey !== expected.idempotencyKey
  ) {
    throw new Error('准备状态标识已被其他请求占用');
  }
  return command;
}

export function readyCommandKey(worldId, turn, nationId) {
  return `ready:${worldId}:${turn}:${nationId}`;
}

export function decodeSnapshotPayload(payload) {
  if (payload && typeof payload === 'object'
    && !Buffer.isBuffer(payload)
    && !(payload instanceof ArrayBuffer)
    && !ArrayBuffer.isView(payload)) {
    // JSON downloads are parsed by node-appwrite before they are returned.
    // json-bigint uses null-prototype objects, so normalize the snapshot here.
    return JSON.parse(JSON.stringify(payload));
  }

  const text = typeof payload === 'string'
    ? payload
    : Buffer.from(payload).toString('utf8');
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('共享版图快照格式无效');
  }
  return parsed;
}

