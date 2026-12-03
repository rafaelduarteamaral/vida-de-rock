// RockVita VIP: assinatura mensal em reais (Stripe). Vale para a conta toda. O que dá:
// o personagem "continua jogando" com o navegador fechado: faz bicos e descansa sozinho e, na volta,
// o que ele ganhou chega pela caixa de entrada com um resumo. Limitado a VIP.maxAwayHours por ausência.
export const VIP = {
  name: 'RockVita VIP',
  /** Preço da assinatura por mês, em centavos de real. */
  priceCents: 1490,
  /** Ausência mínima para contar (minutos): fechar e abrir o jogo logo em seguida não rende nada. */
  awayMinMinutes: 30,
  /** No máximo isso de ausência é pago de uma vez (horas). */
  maxAwayHours: 8,
  /** Bicos por hora fora (um bico a cada ~75 min, com descanso entre eles). */
  gigsPerHour: 0.8,
} as const;

export const VIP_PERKS: readonly string[] = [
  'Seu personagem faz bicos e descansa sozinho com o jogo fechado (até 8 h por vez)',
  'Na volta, o que ele ganhou chega na caixa de entrada com um resumo',
  'Vale para todos os personagens da conta (o ganho vai para quem você abrir)',
  'Ajuda a manter o RockVita no ar',
];

/** Pagamento médio de um bico automático no nível dado ($). */
export const vipGigPay = (nivel: number): number => 60 + 8 * Math.max(1, Math.min(50, Math.floor(nivel)));

export interface VipAwayReport { hours: number; gigs: number; dinheiro: number; xp: number }

/**
 * O que o personagem VIP fez fora: `ms` de ausência (já descontado o que foi pago antes), no nível dado.
 * Determinístico: a mesma ausência sempre dá o mesmo resultado.
 */
export function awayEarnings(ms: number, nivel: number): VipAwayReport | null {
  if (!(ms >= VIP.awayMinMinutes * 60_000)) return null;
  const hours = Math.min(VIP.maxAwayHours, ms / 3_600_000);
  const gigs = Math.max(1, Math.floor(hours * VIP.gigsPerHour));
  const dinheiro = Math.round(gigs * vipGigPay(nivel));
  // Metade do XP de um bico feito na mão: o minijogo continua valendo mais.
  const xp = gigs * 5;
  return { hours: Math.round(hours * 10) / 10, gigs, dinheiro, xp };
}

/** Texto do resumo que vai para a caixa de entrada. */
export function awayMessage(r: VipAwayReport): string {
  const h = r.hours >= VIP.maxAwayHours ? `${VIP.maxAwayHours} h ou mais` : `${String(r.hours).replace('.', ',')} h`;
  return `⭐ VIP: enquanto você esteve fora (${h}), seu personagem fez ${r.gigs} ${r.gigs === 1 ? 'bico' : 'bicos'} e descansou: +$ ${r.dinheiro} e +${r.xp} XP.`;
}

/** Situação do VIP da conta, como o servidor manda para o aparelho. */
export interface VipStatus {
  /** A loja de assinatura está ligada (há chave do Stripe). */
  enabled: boolean;
  active: boolean;
  /** Até quando vale (ms), se já assinou alguma vez. */
  until: number;
  /** A assinatura vai renovar sozinha no fim do período. */
  renews: boolean;
  priceCents: number;
}
