import { EMAIL_MAX, USERNAME_MAX, PASSWORD_MAX, emailProblem, normalizeEmail, passwordProblem, usernameProblem } from '@vida-musical/shared';
import { assetUrl } from '../core/assets';
import { LANGS, lang, setLang } from '../core/i18n';
import { h } from '../core/dom';
import { forgotPassword, login, register, resetPassword } from '../core/net';
import { clearLegacySave, legacySave } from '../core/save';
import type { Scene } from '../core/scene';

/** Tela inicial: entrar numa conta ou criar uma. */
export const accountScene: Scene = (root, game) => {
  // O link do e-mail de recuperação abre o jogo com ?redefinir=CÓDIGO.
  const params = new URLSearchParams(location.search);
  const resetToken = params.get('redefinir') ?? '';
  if (resetToken) {
    params.delete('redefinir');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash);
  }
  // Link de convite (?convite=CÓDIGO): guarda o código e abre direto em "Criar conta".
  const INVITE_KEY = 'rockvita:convite';
  const inviteParam = new URLSearchParams(location.search).get('convite');
  if (inviteParam) {
    try { localStorage.setItem(INVITE_KEY, inviteParam.trim().toUpperCase().slice(0, 16)); } catch { /* sem armazenamento */ }
    const p = new URLSearchParams(location.search);
    p.delete('convite');
    const q = p.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash);
  }
  const invite = ((): string => { try { return localStorage.getItem(INVITE_KEY) ?? ''; } catch { return ''; } })();
  let mode: 'entrar' | 'criar' | 'esqueci' | 'redefinir' = resetToken ? 'redefinir' : invite ? 'criar' : 'entrar';
  const legacy = legacySave();

  const tabs = (['entrar', 'criar'] as const).map((m) => {
    const b = h('button', { type: 'button', role: 'tab', text: m === 'entrar' ? 'Entrar' : 'Criar conta' });
    b.onclick = () => { mode = m; render(); };
    return b;
  });
  const email = h('input', { name: 'email', type: 'email', maxlength: EMAIL_MAX, autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false' });
  const emailField = h('label', { class: 'field' }, h('span', { text: 'E-mail' }), email);
  const user = h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const userLabel = h('span');
  const pass = h('input', { name: 'password', type: 'password', maxlength: PASSWORD_MAX, required: true });
  const confirm = h('input', { name: 'confirm', type: 'password', maxlength: PASSWORD_MAX, autocomplete: 'new-password' });
  const confirmField = h('label', { class: 'field' }, h('span', { text: 'Repita a senha' }), confirm);
  const status = h('p', { class: 'account-status', role: 'alert' });
  const legacyNote = h('p', { class: 'account-note', text: 'O personagem que você já tem neste aparelho vai junto para a conta nova.' });
  const inviteNote = h('p', { class: 'account-note', text: 'Você foi convidado por um amigo! Ao criar a conta, vocês viram amigos e os dois ganham $ 500 e 100 XP.' });
  const legalNote = h('p', { class: 'account-legal' }, 'Ao criar a conta, você aceita os ',
    h('a', { href: '/termos.html', target: '_blank', rel: 'noopener', text: 'Termos de uso' }), ' e a ',
    h('a', { href: '/privacidade.html', target: '_blank', rel: 'noopener', text: 'Política de privacidade' }), '.');
  const submit = h('button', { type: 'submit', class: 'primary' });
  const userField = h('label', { class: 'field' }, userLabel, user);
  const passLabel = h('span', { text: 'Senha' });
  const passField = h('label', { class: 'field' }, passLabel, pass);
  const title = h('h2', { class: 'account-subtitle' });
  const forgot = h('button', { type: 'button', class: 'account-link', text: 'Esqueci minha senha' });
  forgot.onclick = () => { mode = 'esqueci'; render(); email.focus(); };
  const back = h('button', { type: 'button', class: 'account-link', text: '← Voltar para entrar' });
  back.onclick = () => { mode = 'entrar'; render(); user.focus(); };
  const tabBar = h('div', { class: 'account-tabs', role: 'tablist' }, ...tabs);

  const form = h('form', { class: 'account-form', novalidate: true },
    tabBar,
    title,
    emailField,
    userField,
    passField,
    confirmField,
    legacyNote,
    inviteNote,
    legalNote,
    status,
    submit,
    forgot,
    back,
  );

  function render(): void {
    const creating = mode === 'criar';
    const recovering = mode === 'esqueci' || mode === 'redefinir';
    tabBar.hidden = recovering;
    title.hidden = !recovering;
    title.textContent = mode === 'esqueci' ? 'Recuperar senha' : 'Criar senha nova';
    forgot.hidden = mode !== 'entrar';
    back.hidden = !recovering;
    submit.disabled = false;
    if (recovering) {
      emailField.hidden = mode !== 'esqueci';
      userField.hidden = true;
      passField.hidden = confirmField.hidden = mode !== 'redefinir';
      passLabel.textContent = 'Senha nova';
      pass.autocomplete = 'new-password';
      legacyNote.hidden = true;
      legalNote.hidden = true;
      inviteNote.hidden = true;
      submit.textContent = mode === 'esqueci' ? '✉ Enviar link por e-mail' : '♪ Salvar senha nova';
      status.textContent = mode === 'esqueci' ? 'Informe o e-mail da sua conta. Enviaremos um link para criar uma senha nova.' : '';
      return;
    }
    userField.hidden = false;
    passField.hidden = false;
    passLabel.textContent = 'Senha';
    tabs.forEach((b, i) => {
      const on = (i === 0) !== creating;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-selected', String(on));
    });
    confirmField.hidden = !creating;
    emailField.hidden = !creating;
    // Para entrar vale o usuário ou o e-mail; no cadastro o campo é só o usuário.
    userLabel.textContent = creating ? 'Usuário' : 'Usuário ou e-mail';
    user.maxLength = creating ? USERNAME_MAX : EMAIL_MAX;
    legacyNote.hidden = !creating || !legacy;
    legalNote.hidden = !creating;
    inviteNote.hidden = !creating || !invite;
    pass.autocomplete = creating ? 'new-password' : 'current-password';
    submit.textContent = creating ? '♪ Criar conta' : '♪ Entrar';
    status.textContent = '';
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (mode === 'esqueci') return void askReset();
    if (mode === 'redefinir') return void saveNewPassword();
    const username = user.value.trim();
    const password = pass.value;
    const mail = normalizeEmail(email.value);
    const creating = mode === 'criar';
    const problem = creating
      ? emailProblem(mail) ?? usernameProblem(username) ?? passwordProblem(password) ?? (password !== confirm.value ? 'As senhas não são iguais.' : null)
      : (!username || !password ? 'Preencha usuário (ou e-mail) e senha.' : null);
    if (problem) { status.textContent = problem; return; }
    submit.disabled = true;
    status.textContent = creating ? 'Criando conta…' : 'Entrando…';
    try {
      if (creating) {
        await register({ email: mail, username, password, legacy: legacy ?? undefined, invite: invite || undefined });
        try { localStorage.removeItem(INVITE_KEY); } catch { /* sem armazenamento */ }
        if (legacy) clearLegacySave();
      } else {
        await login(username, password);
      }
      game.go('characters');
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Não foi possível entrar.';
      submit.disabled = false;
    }
  };

  async function askReset(): Promise<void> {
    const mail = normalizeEmail(email.value);
    const problem = emailProblem(mail);
    if (problem) { status.textContent = problem; return; }
    submit.disabled = true;
    status.textContent = 'Enviando…';
    try {
      await forgotPassword(mail);
      status.textContent = `Se houver uma conta com ${mail}, enviamos um link para criar uma senha nova. Veja sua caixa de entrada (e o spam). O link vale por 1 hora.`;
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Não foi possível enviar agora.';
    }
    submit.disabled = false;
  }

  async function saveNewPassword(): Promise<void> {
    const password = pass.value;
    const problem = passwordProblem(password) ?? (password !== confirm.value ? 'As senhas não são iguais.' : null);
    if (problem) { status.textContent = problem; return; }
    submit.disabled = true;
    status.textContent = 'Salvando…';
    try {
      await resetPassword(resetToken, password);
      mode = 'entrar';
      render();
      pass.value = confirm.value = '';
      status.textContent = 'Senha trocada! Entre com a senha nova.';
      user.focus();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Não foi possível trocar a senha.';
      submit.disabled = false;
    }
  }

  // Palco com refletores (o mesmo da tela de carregamento), logo grande e o cartão de entrar por cima.
  const stage = h('div', { class: 'start-stage', 'aria-hidden': 'true' });
  stage.style.backgroundImage = `url("${assetUrl('places/show.png')}")`;
  const lights = h('div', { class: 'loading-lights start-lights', 'aria-hidden': 'true' }, ...Array.from({ length: 4 }, (_, i) => {
    const beam = h('span');
    beam.style.setProperty('--i', String(i));
    return beam;
  }));
  const feature = (icon: string, title: string, text: string): HTMLElement =>
    h('li', {}, h('span', { class: 'start-feature-icon', 'aria-hidden': 'true', text: icon }), h('strong', { text: title }), h('small', { text }));
  // Idiomas no topo da tela inicial.
  const langBar = h('div', { class: 'start-langs', role: 'group', 'aria-label': 'Idioma', translate: 'no' }, ...LANGS.map((l) => {
    const b = h('button', { type: 'button', class: l.id === lang ? 'selected' : '', text: l.id.toUpperCase(), title: l.label });
    b.onclick = () => { if (l.id !== lang) setLang(l.id); };
    return b;
  }));
  const screen = h('div', { class: 'start-screen account' },
    stage,
    lights,
    langBar,
    h('main', { class: 'start-main' },
      h('section', { class: 'start-hero' },
        h('h1', { class: 'loading-title start-title', 'aria-label': 'RockVita' }, h('span', { class: 'loading-rock', text: 'Rock' }), h('span', { class: 'loading-vita', text: 'Vita' })),
        h('p', { class: 'loading-sub', text: 'Sua vida no palco' }),
        h('p', { class: 'start-pitch', text: 'Crie seu músico, ensaie no quarto, rode a cidade e faça shows para jogadores de verdade.' }),
        h('ul', { class: 'start-features' },
          feature('🎸', 'Seu músico', 'Até 5 personagens por conta'),
          feature('🏙️', 'Cidade ao vivo', 'Só jogadores de verdade'),
          feature('🎤', 'Shows reais', 'Ingressos, fãs e fama')),
      ),
      h('section', { class: 'start-card', 'aria-label': 'Entrar ou criar conta' },
        h('p', { class: 'account-intro', text: 'Entre para jogar de qualquer aparelho.' }),
        form),
    ),
  );

  render();
  root.append(screen);
  (mode === 'redefinir' ? pass : user).focus();
  return () => screen.remove();
};
