// Envio de e-mail pelo Resend (API HTTP, sem SDK). Configuração no serviço:
//   RESEND_API_KEY  chave do Resend (re_...). Sem ela, nada é enviado e quem chama recebe "indisponível".
//   MAIL_FROM       remetente, de um domínio verificado no Resend (ex.: "RockVita <nao-responda@rockvita.io>").
import { GameError } from './game';

export interface Mailer {
  readonly enabled: boolean;
  send(to: string, subject: string, html: string, text: string): Promise<void>;
}

export function resendMailer(key = process.env.RESEND_API_KEY ?? '', from = process.env.MAIL_FROM ?? 'RockVita <nao-responda@rockvita.io>'): Mailer {
  return {
    enabled: key.startsWith('re_'),
    async send(to, subject, html, text) {
      if (!key.startsWith('re_')) throw new GameError(503, 'A recuperação de senha por e-mail ainda não está disponível.');
      let res: Response;
      try {
        res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, html, text }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new GameError(502, 'Não foi possível enviar o e-mail agora. Tente em alguns minutos.');
      }
      if (!res.ok) {
        console.warn('Resend', res.status, (await res.text().catch(() => '')).slice(0, 200));
        throw new GameError(502, 'Não foi possível enviar o e-mail agora. Tente em alguns minutos.');
      }
    },
  };
}
