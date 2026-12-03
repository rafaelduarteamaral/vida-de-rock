// Envio de e-mail (API HTTP, sem SDK). Configuração no serviço, a primeira que existir vale:
//   RESEND_API_KEY            chave do Resend (re_...), com MAIL_FROM de um domínio verificado lá.
//   SMTP_USER + SMTP_PASS     chave e segredo do Mailjet (SMTP_HOST in-v3.mailjet.com), enviados pela API HTTP
//                             do Mailjet; MAIL_FROM precisa ser um remetente validado na conta.
// Sem nenhuma, nada é enviado e quem chama recebe "indisponível".
import { GameError } from './game';

export interface Mailer {
  readonly enabled: boolean;
  send(to: string, subject: string, html: string, text: string): Promise<void>;
}

const UNAVAILABLE = 'A recuperação de senha por e-mail ainda não está disponível.';
const FAILED = 'Não foi possível enviar o e-mail agora. Tente em alguns minutos.';

/** "Nome <email@x>" → { name, email }. */
function parseFrom(from: string): { name: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1]!.replace(/^"|"$/g, ''), email: m[2]! } : { name: '', email: from.trim() };
}

async function post(url: string, auth: string, body: unknown, who: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { authorization: auth, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GameError(502, FAILED);
  }
  if (!res.ok) {
    console.warn(who, res.status, (await res.text().catch(() => '')).slice(0, 200));
    throw new GameError(502, FAILED);
  }
}

export function resendMailer(key = process.env.RESEND_API_KEY ?? '', from = process.env.MAIL_FROM ?? 'RockVita <nao-responda@rockvita.io>'): Mailer {
  return {
    enabled: key.startsWith('re_'),
    async send(to, subject, html, text) {
      if (!key.startsWith('re_')) throw new GameError(503, UNAVAILABLE);
      await post('https://api.resend.com/emails', `Bearer ${key}`, { from, to: [to], subject, html, text }, 'Resend');
    },
  };
}

export function mailjetMailer(user = process.env.SMTP_USER ?? '', pass = process.env.SMTP_PASS ?? '', from = process.env.MAIL_FROM ?? ''): Mailer {
  const enabled = Boolean(user && pass && from);
  return {
    enabled,
    async send(to, subject, html, text) {
      if (!enabled) throw new GameError(503, UNAVAILABLE);
      const sender = parseFrom(from);
      await post('https://api.mailjet.com/v3.1/send', `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`, {
        Messages: [{ From: { Email: sender.email, Name: sender.name }, To: [{ Email: to }], Subject: subject, TextPart: text, HTMLPart: html }],
      }, 'Mailjet');
    },
  };
}

/** O envio configurado no serviço: Resend, senão Mailjet, senão nenhum. */
export function configuredMailer(): Mailer {
  const resend = resendMailer();
  if (resend.enabled) return resend;
  if ((process.env.SMTP_HOST ?? '').includes('mailjet')) return mailjetMailer();
  return resend;
}
