import { createHash } from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 65536;

const frame = (opcode, data) => {
  const length = data.length;
  const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : Buffer.from([0x80 | opcode, 126, length >> 8, length & 255]);
  return Buffer.concat([head, data]);
};

const listeners = new Set();

const encode = (format, joinRef, topic, event, payload) => JSON.stringify(format === 'array' ? [joinRef, null, topic, event, payload] : { join_ref: joinRef, ref: null, topic, event, payload });

export function push({ topic, table, type = 'INSERT', record = {}, old = {} }) {
  let sent = 0;
  for (const listener of listeners) {
    for (const join of listener.joins.values()) {
      if (join.topic !== 'realtime:' + topic && !join.topic.startsWith('realtime:' + topic + '#')) continue;
      const ids = join.changes.filter((change) => (!change.table || change.table === table) && (!change.event || change.event === '*' || change.event === type)).map((change) => change.id);
      if (!ids.length) continue;
      const data = { type, schema: 'client_app', table, record, old_record: old, columns: [], commit_timestamp: new Date().toISOString(), errors: null };
      listener.send(encode(join.format, join.joinRef, join.topic, 'postgres_changes', { ids, data }));
      sent += 1;
    }
  }
  return sent;
}

export function reply(text, channels, joins) {
  const message = JSON.parse(text);
  const [joinRef, ref, topic, event, payload] = Array.isArray(message) ? message : [message.join_ref, message.ref, message.topic, message.event, message.payload];
  if (!['phx_join', 'heartbeat', 'phx_leave', 'access_token'].includes(event)) return null;
  const changes = (payload?.config?.postgres_changes ?? []).map((filter, index) => ({ ...filter, id: index + 1 }));
  const unknown = event === 'phx_join' && !channels.some((channel) => topic.startsWith('realtime:' + channel('')));
  const answer = unknown ? { status: 'error', response: { reason: 'unknown channel' } } : { status: 'ok', response: event === 'phx_join' ? { postgres_changes: changes } : {} };
  if (event === 'phx_join' && !unknown) joins?.set(topic, { topic, joinRef, changes, format: Array.isArray(message) ? 'array' : 'object' });
  if (event === 'phx_leave') joins?.delete(topic);
  return JSON.stringify(Array.isArray(message) ? [joinRef, ref, topic, 'phx_reply', answer] : { join_ref: joinRef, ref, topic, event: 'phx_reply', payload: answer });
}

export const upgradeFor = (channels) => (request, socket) => {
  if (!request.url.startsWith('/realtime/v1/websocket')) return socket.destroy();
  const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + WS_GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let buffered = Buffer.alloc(0);
  const listener = { joins: new Map(), send: (text) => socket.write(frame(1, Buffer.from(text))) };
  listeners.add(listener);
  socket.on('close', () => listeners.delete(listener));
  socket.on('error', () => socket.destroy());
  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 2) {
      const opcode = buffered[0] & 15;
      let length = buffered[1] & 127;
      let offset = 2;
      if (length === 126) { if (buffered.length < 4) return; length = buffered.readUInt16BE(2); offset = 4; }
      else if (length === 127) return socket.destroy();
      if (length > MAX_FRAME) return socket.destroy();
      if (buffered.length < offset + 4 + length) return;
      const mask = buffered.subarray(offset, offset + 4);
      const data = Buffer.from(buffered.subarray(offset + 4, offset + 4 + length).map((byte, i) => byte ^ mask[i % 4]));
      buffered = buffered.subarray(offset + 4 + length);
      if (opcode === 8) return socket.end(frame(8, data));
      if (opcode === 9) socket.write(frame(10, data));
      if (opcode === 1) {
        let answer = null;
        try { answer = reply(data.toString(), channels, listener.joins); } catch (error) { console.error('clinic fake realtime: unreadable message', error.message); }
        if (answer) socket.write(frame(1, Buffer.from(answer)));
      }
    }
  });
};
