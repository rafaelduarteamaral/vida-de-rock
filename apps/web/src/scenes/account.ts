import { USERNAME_MAX, PASSWORD_MAX, passwordProblem, usernameProblem } from '@vida-musical/shared';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';
import { login, register } from '../core/net';
import { clearLegacySave, legacySave } from '../core/save';
import type { Scene } from '../core/scene';

/** Tela inicial: entrar numa conta ou criar uma. */
export const accountScene: Scene = (root, game) => {
  let mode: 'entrar' | 'criar' = 'entrar';
  const legacy = legacySave();

  const tabs = (['entrar', 'criar'] as const).map((m) => {
    const b = h('button', { type: 'button', role: 'tab', text: m === 'entrar' ? 'Entrar' : 'Criar conta' });
    b.onclick = () => { mode = m; render(); };
    return b;
  });
  const user = h('input', { name: 'username', maxlength: USERNAME_MAX, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const pass = h('input', { name: 'password', type: 'password', maxlength: PASSWORD_MAX, required: true });
  const confirm = h('input', { name: 'confirm', type: 'password', maxlength: PASSWORD_MAX, autocomplete: 'new-password' });
  const confirmField = h('label', { class: 'field' }, h('span', { text: 'Repita a senha' }), confirm);
  const status = h('p', { class: 'account-status', role: 'alert' });
  const legacyNote = h('p', { class: 'account-note', text: 'O personagem que você já tem neste aparelho vai junto para a conta nova.' });
  const submit = h('button', { type: 'submit', class: 'primary' });

  const form = h('form', { class: 'account-form', novalidate: true },
    h('div', { class: 'account-tabs', role: 'tablist' }, ...tabs),
    h('label', { class: 'field' }, h('span', { text: 'Usuário' }), user),
    h('label', { class: 'field' }, h('span', { text: 'Senha' }), pass),
    confirmField,
    legacyNote,
    status,
    submit,
  );

  function render(): void {
    const creating = mode === 'criar';
    tabs.forEach((b, i) => {
      const on = (i === 0) !== creating;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-selected', String(on));
    });
    confirmField.hidden = !creating;
    legacyNote.hidden = !creating || !legacy;
    pass.autocomplete = creating ? 'new-password' : 'current-password';
    submit.textContent = creating ? '♪ Criar conta' : '♪ Entrar';
    status.textContent = '';
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    const username = user.value.trim();
    const password = pass.value;
    const creating = mode === 'criar';
    const problem = creating
      ? usernameProblem(username) ?? passwordProblem(password) ?? (password !== confirm.value ? 'As senhas não são iguais.' : null)
      : (!username || !password ? 'Preencha usuário e senha.' : null);
    if (problem) { status.textContent = problem; return; }
    submit.disabled = true;
    status.textContent = creating ? 'Criando conta…' : 'Entrando…';
    try {
      if (creating) {
        await register(username, password, legacy ?? undefined);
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

  const header = h('header', { class: 'banner', 'aria-label': 'Vida Musical' });
  header.style.backgroundImage = `url("${assetUrl('ui/banner.png')}")`;
  const screen = h('div', { class: 'creator account' },
    header,
    h('main', {},
      h('h1', { text: '♪ Bem-vindo ao Vida Musical' }),
      h('p', { class: 'account-intro', text: 'Entre na sua conta para jogar de qualquer aparelho. Cada conta pode ter até 5 personagens.' }),
      form,
    ),
  );

  render();
  root.append(screen);
  user.focus();
  return () => screen.remove();
};
