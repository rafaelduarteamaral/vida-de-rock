// Atividade que segue com o jogo fechado (ver away.ts). Fica num arquivo sem outras dependências
// para o estado do jogador (player.ts) poder validá-la sem importar as regras de prática e sono.
import { isInstrument, type InstrumentId } from './instruments';

export type AwayKind = 'dormir' | 'praticar';

export interface AwayActivity {
  tipo: AwayKind;
  /** Até quando a atividade já foi contada (ms, relógio do servidor). */
  desde: number;
  /** Instrumento da prática. */
  instrumento?: InstrumentId;
}

export function parseAwayActivity(raw: unknown, now = Date.now()): AwayActivity | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.tipo !== 'dormir' && r.tipo !== 'praticar') return null;
  if (typeof r.desde !== 'number' || !Number.isFinite(r.desde) || r.desde <= 0) return null;
  const desde = Math.min(now, r.desde);
  if (r.tipo === 'dormir') return { tipo: 'dormir', desde };
  return isInstrument(r.instrumento) ? { tipo: 'praticar', desde, instrumento: r.instrumento } : null;
}
