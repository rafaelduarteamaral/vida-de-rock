// Chat ao vivo: um canal da cidade e um por show. Só as últimas mensagens ficam (em memória), com
// limite contra flood, tamanho máximo, links bloqueados e palavrões mascarados.
import { randomUUID } from 'node:crypto';
import { GameError } from './game';

export interface ChatMessage { id: string; channel: string; from: string; name: string; text: string; at: number }

export const CHAT = {
  maxLength: 200,
  /** Mensagens guardadas por canal. */
  keep: 60,
  /** Intervalo mínimo entre mensagens da mesma pessoa, em ms. */
  minGapMs: 1500,
  /** Máximo de mensagens por pessoa em 30 s. */
  burst: 8,
} as const;

const CHANNEL = /^(geral|cidade|show:[A-Za-z0-9_-]{1,80})$/;

// Palavrões e ofensas mais comuns (com e sem acento); viram asteriscos.
const BAD = ['porra', 'caralho', 'puta', 'puto', 'merda', 'fdp', 'viado', 'buceta', 'cuzao', 'cuzão', 'arrombado', 'vagabunda', 'vagabundo',
  'piranha', 'macaco', 'retardado', 'otario', 'otário', 'desgraçado', 'desgracado', 'filho da puta', 'vai se foder', 'foder', 'fodase', 'foda-se'];
const BAD_RE = new RegExp(`(^|[^\\p{L}])(${BAD.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^\\p{L}])`, 'giu');
const LINK_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|io|br|gg|xyz|me|ly)(?:\/\S*)?/gi;

/** Limpa o texto: tira caracteres de controle, junta espaços, corta no tamanho, bloqueia links e mascara palavrões. */
export function cleanChat(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT.maxLength);
  text = text.replace(LINK_RE, '[link]');
  text = text.replace(BAD_RE, (_m, pre: string, word: string) => pre + '*'.repeat(word.length));
  return text;
}

export class Chat {
  private channels = new Map<string, ChatMessage[]>();
  private sent = new Map<string, number[]>();
  constructor(private now: () => number = Date.now) {}

  /** Mensagens recentes do canal (as mais antigas primeiro). */
  list(rawChannel: unknown): ChatMessage[] {
    const channel = this.channel(rawChannel);
    return [...(this.channels.get(channel) ?? [])];
  }

  send(player: { id: string; name: string }, rawChannel: unknown, rawText: unknown): ChatMessage {
    const channel = this.channel(rawChannel);
    const text = cleanChat(rawText);
    if (!text) throw new GameError(400, 'Escreva uma mensagem.');
    const now = this.now();
    const times = (this.sent.get(player.id) ?? []).filter((t) => now - t < 30_000);
    if (times.length && now - times[times.length - 1]! < CHAT.minGapMs) throw new GameError(429, 'Calma! Espere um pouquinho para mandar outra.');
    if (times.length >= CHAT.burst) throw new GameError(429, 'Muitas mensagens seguidas. Espere alguns segundos.');
    this.sent.set(player.id, [...times, now]);
    const msg: ChatMessage = { id: randomUUID(), channel, from: player.id, name: player.name, text, at: now };
    const list = this.channels.get(channel) ?? [];
    list.push(msg);
    if (list.length > CHAT.keep) list.splice(0, list.length - CHAT.keep);
    this.channels.set(channel, list);
    // Canais de shows antigos saem da memória.
    if (this.channels.size > 300) for (const [k, v] of this.channels) if (k !== 'cidade' && k !== 'geral' && now - (v[v.length - 1]?.at ?? 0) > 86_400_000) this.channels.delete(k);
    return msg;
  }

  /** Mensagem pelo id (para silenciar ou denunciar o autor). */
  find(id: unknown): ChatMessage | undefined {
    if (typeof id !== 'string') return undefined;
    for (const list of this.channels.values()) { const m = list.find((x) => x.id === id); if (m) return m; }
    return undefined;
  }

  /** Apaga as mensagens de alguém (conta excluída, silenciado pela moderação). */
  forget(playerIds: string[]): void {
    const ids = new Set(playerIds);
    for (const [k, v] of this.channels) this.channels.set(k, v.filter((m) => !ids.has(m.from)));
  }

  private channel(raw: unknown): string {
    if (typeof raw !== 'string' || !CHANNEL.test(raw)) throw new GameError(400, 'Canal de chat inválido.');
    return raw;
  }
}
