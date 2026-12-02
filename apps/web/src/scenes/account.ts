import { EMAIL_MAX, USERNAME_MAX, PASSWORD_MAX, emailProblem, normalizeEmail, passwordProblem, usernameProblem } from '@vida-musical/shared';
import { assetUrl } from '../core/assets';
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
  let mode: 'entrar' | 'criar' | 'esqueci' | 'redefinir' = resetToken ? 'redefinir' : 'entrar';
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
        await register({ email: mail, username, password, legacy: legacy ?? undefined });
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

  const header = h('header', { class: 'banner', 'aria-label': 'RockVita' });
  header.style.backgroundImage = `url("${assetUrl('ui/banner.png')}")`;
  const screen = h('div', { class: 'creator account' },
    header,
    h('main', {},
      h('h1', { text: '♪ Bem-vindo ao RockVita' }),
      h('p', { class: 'account-intro', text: 'Entre na sua conta para jogar de qualquer aparelho. Cada conta pode ter até 5 personagens.' }),
      form,
    ),
  );

  render();
  root.append(screen);
  (mode === 'redefinir' ? pass : user).focus();
  return () => screen.remove();
};
