import { createHmac } from 'node:crypto';
import type { MeetServer } from './types';

/**
 * LiveKit (servidor de chamadas na VPS): tokens JWT HS256 assinados aqui com a chave da API e a API de salas
 * (Twirp/JSON em `https://<host>/twirp/livekit.RoomService/*`). Sem SDK: são três chamadas e um JWT.
 */
const b64url = (value: Buffer | string) => Buffer.from(value).toString('base64url');

export function signLiveKitJwt(apiKey: string, apiSecret: string, claims: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: apiKey, ...claims }));
  const signature = b64url(createHmac('sha256', apiSecret).update(`${header}.${body}`).digest());
  return `${header}.${body}.${signature}`;
}

interface LiveKitConfig {
  url: string | null;
  apiKey: string | null;
  apiSecret: string | null;
}

export function liveKitServer(config: () => LiveKitConfig): MeetServer {
  const settings = () => {
    const { url, apiKey, apiSecret } = config();
    if (!url || !apiKey || !apiSecret) throw new Error('LiveKit não configurado (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET).');
    return { url, apiKey, apiSecret, http: url.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/+$/, '') };
  };

  async function rpc(method: string, body: Record<string, unknown>, room?: string): Promise<Record<string, unknown>> {
    const { apiKey, apiSecret, http } = settings();
    const now = Math.floor(Date.now() / 1000);
    const token = signLiveKitJwt(apiKey, apiSecret, {
      nbf: now - 10,
      exp: now + 60,
      video: { roomCreate: true, roomList: true, roomAdmin: true, ...(room ? { room } : {}) },
    });
    const response = await fetch(`${http}/twirp/livekit.RoomService/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 && (method === 'RemoveParticipant' || method === 'ListParticipants' || method === 'DeleteRoom')) return {};
    if (!response.ok) throw new Error(`LiveKit ${method}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    return (await response.json()) as Record<string, unknown>;
  }

  return {
    url() {
      const { url, apiKey, apiSecret } = config();
      return url && apiKey && apiSecret ? url : null;
    },
    async token({ room, identity, name, metadata, ttlSeconds }) {
      const { apiKey, apiSecret } = settings();
      const now = Math.floor(Date.now() / 1000);
      return signLiveKitJwt(apiKey, apiSecret, {
        sub: identity,
        name,
        metadata,
        nbf: now - 10,
        exp: now + ttlSeconds,
        video: { room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true },
      });
    },
    async ensureRoom(room, maxParticipants) {
      // Sala já existente: o LiveKit devolve a mesma (com a hora em que começou), sem mudar nada.
      const result = await rpc('CreateRoom', { name: room, max_participants: maxParticipants, empty_timeout: 300, departure_timeout: 20 });
      const ms = Number(result.creation_time_ms ?? result.creationTimeMs ?? 0);
      const seconds = Number(result.creation_time ?? result.creationTime ?? 0);
      const startedAt = ms > 0 ? ms : seconds > 0 ? seconds * 1000 : null;
      return { startedAt: startedAt && Number.isFinite(startedAt) ? startedAt : null };
    },
    async countParticipants(rooms) {
      if (!rooms.length) return {};
      const result = await rpc('ListRooms', { names: rooms });
      const out: Record<string, number> = {};
      for (const r of (result.rooms as Record<string, unknown>[] | undefined) ?? []) {
        const n = Number(r.num_participants ?? r.numParticipants ?? 0);
        if (typeof r.name === 'string') out[r.name] = n;
      }
      return out;
    },
    async listParticipants(room) {
      const result = await rpc('ListParticipants', { room }, room);
      return ((result.participants as Record<string, unknown>[] | undefined) ?? []).map((p) => ({ identity: String(p.identity ?? ''), name: String(p.name ?? '') }));
    },
    async removeParticipant(room, identity) {
      await rpc('RemoveParticipant', { room, identity }, room);
    },
    async deleteRoom(room) {
      await rpc('DeleteRoom', { room }, room);
    },
  };
}
