import { test, expect, type Page, type Route } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

/** Answers every POST /v1/auth/check the test did not plan for with a network failure and records its body. */
async function failUnplannedCheck(route: Route, unplanned: unknown[]) {
  unplanned.push(route.request().postDataJSON());
  await route.abort('failed');
}

test.describe('Captura Inteligente de Alunos (LeadCaptureModal)', () => {
  test.beforeEach(async ({ page }) => {
    // Every redirect lands on a local stand-in, never on the real student app.
    await page.route('**/autenticacao/otp**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>otp stub</p>' })
    );

    await page.route('**/v1/auth/check', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          exists: false,
          otp_sent: false,
          whatsapp: true,
          masked_phone: '(11) 9****-4321',
        }),
      });
    });

    await page.route('**/v1/leads', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user_id: 'usr_lead_v1_123',
          role_id: 'role_lead_v1_123',
          status: 'lead',
          substatus: 'pricing_locked',
        }),
      });
    });
  });

  test('abre o modal de captação ao clicar no CTA do Hero com campo de WhatsApp', async ({ page }) => {
    await page.goto('/');
    const heroCta = page.locator('a[data-cta="hero"]');
    await expect(heroCta).toBeVisible();
    await heroCta.click();

    const modal = page.locator('#lead-capture-modal');
    await expect(modal).toBeVisible();
    const phoneInput = page.locator('#lead-input-phone');
    await expect(phoneInput).toBeVisible();
    await expect(page.locator('#lead-modal-title')).toContainText('plano acelerado');
  });

  test('auto-avanço no 11º dígito de telefone e navegação via breadcrumb', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    const phoneInput = page.locator('#lead-input-phone');
    await expect(phoneInput).toBeVisible();

    // Digita celular com DDD válido (11 dígitos)
    await phoneInput.fill('11987654321');
    await expect(phoneInput).toHaveValue('(11) 98765-4321');

    // Aguarda o auto-avanço para o CPF
    const cpfInput = page.locator('#lead-input-cpf');
    await expect(cpfInput).toBeVisible({ timeout: 2000 });

    // Breadcrumb deve estar visível com o telefone formatado
    const phoneBreadcrumb = page.locator('#chip-phone');
    await expect(phoneBreadcrumb).toBeVisible();
    await expect(page.locator('#chip-phone-text')).toContainText('(11) 98765-4321');

    // Clica no breadcrumb para retornar ao telefone
    await phoneBreadcrumb.click();
    await expect(page.locator('#lead-input-phone')).toBeVisible();
  });

  test('validação de CPF Módulo 11 atualiza a Credencial 3D e avança para e-mail', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    // Avança telefone
    await page.locator('#lead-input-phone').fill('11987654321');
    const cpfInput = page.locator('#lead-input-cpf');
    await expect(cpfInput).toBeVisible({ timeout: 2000 });

    // CPF válido (Módulo 11)
    await cpfInput.fill('52998224725');
    await expect(cpfInput).toHaveValue('529.982.247-25');

    // Valida credencial autorizada
    await expect(page.locator('#credential-status-text')).toContainText('PRÉ-MATRÍCULA AUTORIZADA');

    // Auto-avanço para o campo de e-mail (Zero-Button)
    const emailInput = page.locator('#lead-input-email');
    await expect(emailInput).toBeVisible({ timeout: 2000 });
  });

  test('fluxo completo zero-button: telefone -> cpf -> chip de email -> redirecionamento com cookie', async ({ page }) => {
    const checkUrls: string[] = [];
    const leadUrls: string[] = [];
    const checkPayloads: Array<Record<string, unknown>> = [];
    const leadPayloads: Array<Record<string, unknown>> = [];
    await page.route('**/v1/auth/check', async (route) => {
      checkUrls.push(route.request().url());
      checkPayloads.push(route.request().postDataJSON() ?? {});
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          checkPayloads.at(-1)?.cpf
            ? { exists: false, otp_sent: false, whatsapp: false, masked_phone: null }
            : { exists: false, otp_sent: false, whatsapp: true, masked_phone: '(11) 9****-4321' },
        ),
      });
    });
    await page.route('**/v1/leads', async (route) => {
      leadUrls.push(route.request().url());
      leadPayloads.push(route.request().postDataJSON() ?? {});
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user_id: 'usr_new_v1_001',
          role_id: 'role_new_v1_001',
          status: 'lead',
          substatus: 'pricing_locked',
        }),
      });
    });

    await page.goto('/?ref=PROMO123&utm_source=meta');
    await page.locator('a[data-cta="hero"]').click();

    // 1. Telefone
    await page.locator('#lead-input-phone').fill('11987654321');

    // 2. CPF (auto-avançado)
    const cpfInput = page.locator('#lead-input-cpf');
    await expect(cpfInput).toBeVisible({ timeout: 2000 });
    await cpfInput.fill('52998224725');

    // 3. E-mail (auto-avançado)
    const emailInput = page.locator('#lead-input-email');
    await expect(emailInput).toBeVisible({ timeout: 2000 });

    // Breadcrumbs vivos visíveis (Telefone e CPF)
    await expect(page.locator('#chip-phone')).toBeVisible();
    await expect(page.locator('#chip-cpf')).toBeVisible();

    // Clica no chip @gmail.com para autocompletar e disparar
    await emailInput.fill('aluno.supletivo');
    const gmailChip = page.locator('.domain-chip[data-domain="gmail.com"]');
    await expect(gmailChip).toBeVisible();
    await gmailChip.click();
    await expect(emailInput).toHaveValue('aluno.supletivo@gmail.com');

    // Verifica que cookie foi gravado e que o redirecionamento ocorre
    await page.waitForURL(/autenticacao\/otp/, { timeout: 4000 });
    const currentUrl = page.url();
    expect(currentUrl).toContain('id=usr_new_v1_001');
    expect(currentUrl).toContain('tel=11987654321');
    expect(currentUrl).toContain('cpf=52998224725');
    expect(currentUrl).toContain('ref=PROMO123');

    // Valida URLs canônicas da API v1 e payloads sem campo legado promotor
    expect(checkPayloads.length).toBeGreaterThanOrEqual(2);
    for (const u of checkUrls) {
      expect(u).toBe('https://api.supletivo.net.br/v1/auth/check');
    }
    for (const p of checkPayloads) {
      expect(p).not.toHaveProperty('promotor');
    }
    expect(leadUrls).toEqual(['https://api.supletivo.net.br/v1/leads']);
    expect(leadPayloads).toHaveLength(1);
    expect(leadPayloads[0]).toMatchObject({
      phone: '11987654321',
      cpf: '52998224725',
      email: 'aluno.supletivo@gmail.com',
      ref: 'PROMO123',
    });
    expect(leadPayloads[0]).not.toHaveProperty('promotor');

    // Verifica persistência do cookie supletivo.session
    const cookies = await page.context().cookies();
    const sessionCookie = cookies.find((c) => c.name === 'supletivo.session');
    expect(sessionCookie).toBeDefined();
  });

  test.describe('POST /v1/leads com falha mantém o visitante no modal', () => {
    const GENERIC_ERROR = 'Não conseguimos enviar seus dados agora. Confira sua conexão e tente novamente.';

    async function submitUpToEmail(page: Page) {
      await page.goto('/');
      await page.locator('a[data-cta="hero"]').click();
      await page.locator('#lead-input-phone').fill('11987654321');
      const cpfInput = page.locator('#lead-input-cpf');
      await expect(cpfInput).toBeVisible({ timeout: 2000 });
      await cpfInput.fill('52998224725');
      const emailInput = page.locator('#lead-input-email');
      await expect(emailInput).toBeVisible({ timeout: 2000 });
      await emailInput.fill('aluno.teste@gmail.com');
      await emailInput.blur();
    }

    /** The modal redirects 300 ms after a saved lead; waiting longer proves no redirect is coming. */
    async function expectNoRedirect(page: Page) {
      await page.waitForTimeout(1000);
      expect(page.url()).not.toContain('/autenticacao/otp');
    }

    async function routeLeads(page: Page, answer: (route: Route) => Promise<void>) {
      const calls: string[] = [];
      await page.route('**/v1/leads', async (route) => {
        calls.push(route.request().url());
        await answer(route);
      });
      return calls;
    }

    test('HTTP 500: mostra a mensagem de nova tentativa no alerta e não redireciona', async ({ page }) => {
      const calls = await routeLeads(page, (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Internal Server Error' }) })
      );
      await submitUpToEmail(page);

      const alert = page.locator('#lead-form-alert');
      await expect(alert).toBeVisible();
      await expect(alert).toHaveText(GENERIC_ERROR);
      await expect(alert).toHaveAttribute('role', 'alert');
      await expect(page.locator('#lead-modal-title')).toContainText('qual e-mail');
      await expectNoRedirect(page);
      expect(calls).toHaveLength(1);

      // Typing again hides the alert.
      await page.locator('#lead-input-email').fill('aluno.teste2@gmail.com');
      await expect(alert).toBeHidden();
    });

    test('HTTP 500 atrasado com clique no telefone: alerta visível na etapa do telefone', async ({ page }) => {
      let releaseAnswer = () => {};
      const answerReleased = new Promise<void>((resolve) => { releaseAnswer = resolve; });
      let requestSeen = () => {};
      const requestArrived = new Promise<void>((resolve) => { requestSeen = resolve; });
      await routeLeads(page, async (route) => {
        requestSeen();
        await answerReleased;
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Internal Server Error' }) });
      });
      await submitUpToEmail(page);

      await requestArrived;
      await page.locator('#chip-phone').click();
      await expect(page.locator('#lead-input-phone')).toBeVisible();
      const phoneTitle = await page.locator('#lead-modal-title').textContent();
      releaseAnswer();

      const alert = page.locator('#lead-form-alert');
      await expect(alert).toBeVisible();
      await expect(alert).toHaveText(GENERIC_ERROR);
      await expect(page.locator('#lead-input-phone')).toBeVisible();
      await expect(page.locator('#lead-input-email')).toBeHidden();
      await expect(page.locator('#lead-modal-title')).toHaveText(phoneTitle ?? '');
      await expect(page.locator('#lead-modal-title')).not.toContainText('e-mail');
      await expectNoRedirect(page);
    });

    test('HTTP 400 com mensagem interna: mostra só o aviso genérico', async ({ page }) => {
      const internal = 'D1_ERROR: no such table: users: SQLITE_ERROR';
      await routeLeads(page, (route) =>
        route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: internal }) })
      );
      await submitUpToEmail(page);

      await expect(page.locator('#lead-form-alert')).toHaveText(GENERIC_ERROR);
      await expect(page.locator('#lead-capture-modal')).not.toContainText('D1_ERROR');
      await expectNoRedirect(page);
    });

    test('HTTP 409 de e-mail em uso: mostra a mensagem da API no e-mail', async ({ page }) => {
      await routeLeads(page, (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Este e-mail já está cadastrado em outra conta.', code: 'EMAIL_CONFLICT' }),
        })
      );
      await submitUpToEmail(page);

      await expect(page.locator('#email-hint')).toHaveText('Este e-mail já está cadastrado em outra conta.');
      await expect(page.locator('#email-wrapper')).toHaveClass(/invalid/);
      await expect(page.locator('#lead-form-alert')).toBeHidden();
      await expectNoRedirect(page);
    });

    test('falha de rede: mostra a mensagem de nova tentativa e não redireciona', async ({ page }) => {
      await routeLeads(page, (route) => route.abort('failed'));
      await submitUpToEmail(page);

      await expect(page.locator('#lead-form-alert')).toHaveText(GENERIC_ERROR);
      await expectNoRedirect(page);
    });

    test('HTTP 429: mostra a mensagem da API e deixa tentar de novo', async ({ page }) => {
      let answerStatus = 429;
      const calls = await routeLeads(page, (route) =>
        answerStatus === 429
          ? route.fulfill({
              status: 429,
              contentType: 'application/json',
              headers: { 'Retry-After': '42' },
              body: JSON.stringify({
                error: 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.',
                code: 'RATE_LIMIT_EXCEEDED',
                retry_after: 42,
              }),
            })
          : route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify({ success: true, user_id: 'usr_retry_ok', status: 'lead' }),
            })
      );
      await submitUpToEmail(page);

      await expect(page.locator('#lead-form-alert')).toHaveText(
        'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.'
      );
      await expectNoRedirect(page);

      // The modal has no submit button: leaving the e-mail field sends again, as it did the first time.
      answerStatus = 201;
      await page.locator('#lead-input-email').focus();
      await page.locator('#lead-input-email').blur();
      await page.waitForURL(/autenticacao\/otp/, { timeout: 4000 });
      expect(page.url()).toContain('id=usr_retry_ok');
      expect(calls).toHaveLength(2);
    });

    test('HTTP 400 sobre o CPF: volta ao CPF com a mensagem da API e não redireciona', async ({ page }) => {
      await routeLeads(page, (route) =>
        route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'CPF já cadastrado com outro telefone de contato.' }),
        })
      );
      await submitUpToEmail(page);

      await expect(page.locator('#lead-input-cpf')).toBeVisible();
      await expect(page.locator('#cpf-hint')).toHaveText('CPF já cadastrado com outro telefone de contato.');
      await expect(page.locator('#cpf-wrapper')).toHaveClass(/invalid/);
      await expectNoRedirect(page);

      // Typing in the field clears the error and restores the hint.
      await page.locator('#lead-input-cpf').fill('');
      await expect(page.locator('#cpf-hint')).toContainText('Validação cadastral oficial');
      await expect(page.locator('#cpf-wrapper')).not.toHaveClass(/invalid/);
    });

    test('HTTP 400 sobre o telefone: volta ao WhatsApp com a mensagem da API', async ({ page }) => {
      await routeLeads(page, (route) =>
        route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Telefone inválido.' }) })
      );
      await submitUpToEmail(page);

      await expect(page.locator('#lead-input-phone')).toBeVisible();
      await expect(page.locator('#phone-hint')).toHaveText('Telefone inválido.');
      await expectNoRedirect(page);
    });
  });

  test('detecção de CPF inválido mantém estado pendente sem avançar', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    // Avança telefone
    await page.locator('#lead-input-phone').fill('11987654321');
    const cpfInput = page.locator('#lead-input-cpf');
    await expect(cpfInput).toBeVisible({ timeout: 2000 });

    // CPF inválido (todos dígitos iguais)
    await cpfInput.fill('00000000000');
    await expect(page.locator('#credential-status-text')).toContainText('AGUARDANDO VALIDAÇÃO');
    await expect(page.locator('#step-email')).toBeHidden();
  });

  test('telefone existente no banco redireciona diretamente para OTP sem pedir CPF ou email', async ({ page }) => {
    // Intercepta rota de check para simular número já cadastrado
    const unplannedChecks: unknown[] = [];
    await page.route('**/v1/auth/check', async (route) => {
      const request = route.request();
      const postData = request.postDataJSON();
      if (postData?.phone === '11999990001' && !postData?.cpf) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            exists: true,
            otp_sent: true,
            otp_wait: null,
            masked_phone: '(11) 9****-0001',
            masked_email: null,
            channels: { whatsapp: true, email: false },
          }),
        });
      } else {
        await failUnplannedCheck(route, unplannedChecks);
      }
    });

    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    const phoneInput = page.locator('#lead-input-phone');
    await expect(phoneInput).toBeVisible();

    // Insere telefone existente
    await phoneInput.fill('11999990001');

    const title = await page.waitForFunction(
      () => {
        const text = document.querySelector('#lead-modal-title')?.textContent ?? '';
        return text.includes('Redirecionando') ? text : null;
      },
      null,
      { polling: 'raf', timeout: 4000 },
    );
    expect(await title.jsonValue()).toContain('enviamos seu código no WhatsApp');

    // Deve redirecionar direto para /autenticacao/otp sem exibir CPF nem e-mail
    await page.waitForURL(/autenticacao\/otp/, { timeout: 4000 });
    const currentUrl = new URL(page.url());
    expect(currentUrl.searchParams.get('tel')).toBe('11999990001');
    expect(currentUrl.searchParams.has('id')).toBe(false);

    // Certifica que campos de CPF e e-mail permaneceram ocultos
    await expect(page.locator('#step-cpf')).toBeHidden();
    await expect(page.locator('#step-email')).toBeHidden();
    expect(unplannedChecks).toEqual([]);
  });

  test('telefone existente sem código novo (otp_wait) redireciona para OTP sem dizer que enviou', async ({ page }) => {
    await page.route('**/v1/auth/check', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          exists: true,
          otp_sent: false,
          otp_wait: 42,
          masked_phone: '(11) 9****-0002',
          masked_email: null,
          channels: { whatsapp: false, email: false },
        }),
      });
    });

    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();
    await page.locator('#lead-input-phone').fill('11999990002');

    const title = await page.waitForFunction(
      () => {
        const text = document.querySelector('#lead-modal-title')?.textContent ?? '';
        return text.includes('Redirecionando') ? text : null;
      },
      null,
      { polling: 'raf', timeout: 4000 },
    );
    const titleText = await title.jsonValue();
    expect(titleText).toContain('Localizamos seu cadastro');
    expect(titleText).not.toContain('enviamos');

    await page.waitForURL(/autenticacao\/otp/, { timeout: 4000 });
    const currentUrl = new URL(page.url());
    expect(currentUrl.searchParams.get('tel')).toBe('11999990002');
    expect(currentUrl.searchParams.has('id')).toBe(false);
    await expect(page.locator('#step-cpf')).toBeHidden();
  });

  test('telefone existente: nenhuma entrada do dataLayer leva os dígitos digitados', async ({ page }) => {
    const typed = '11999990003';
    await page.route('**/v1/auth/check', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          exists: true,
          otp_sent: true,
          otp_wait: null,
          masked_phone: '(11) 9****-0003',
          masked_email: null,
          channels: { whatsapp: true, email: false },
        }),
      })
    );

    // The redirect discards the page, so each entry is copied out when it is pushed.
    const entries: string[] = [];
    await page.exposeFunction('recordDataLayerEntry', (entry: string) => {
      entries.push(entry);
    });
    await page.addInitScript(() => {
      const win = window as unknown as { dataLayer?: unknown[]; recordDataLayerEntry: (entry: string) => void };
      const layer = (win.dataLayer = win.dataLayer || []);
      const push = layer.push.bind(layer);
      layer.push = (...items: unknown[]) => {
        for (const item of items) win.recordDataLayerEntry(JSON.stringify(item));
        return push(...items);
      };
    });

    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();
    await page.locator('#lead-input-phone').fill(typed);
    await page.waitForURL(/autenticacao\/otp/, { timeout: 4000 });

    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).not.toContain(typed);
      // Also catches the number written with a mask, such as (11) 99999-0003.
      expect(entry.replace(/\D/g, '')).not.toContain(typed);
    }
    const existing = entries.map((entry) => JSON.parse(entry)).filter((entry) => entry.event === 'lead_phone_existing');
    expect(existing).toEqual([{ event: 'lead_phone_existing', existing: true }]);
  });

  test('CPF existente com telefone diferente exibe aviso com auto-redirect sem botões', async ({ page }) => {
    // Intercepta rota de check: telefone novo, mas CPF já existe em outro número
    const unplannedChecks: unknown[] = [];
    await page.route('**/v1/auth/check', async (route) => {
      const request = route.request();
      const postData = request.postDataJSON();
      if (postData?.phone === '11987654321' && !postData?.cpf) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ exists: false, otp_sent: false, whatsapp: true, masked_phone: '(11) 9****-4321' }),
        });
      } else if (postData?.cpf === '52998224725') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            exists: true,
            otp_sent: true,
            otp_wait: null,
            masked_phone: '(11) 9****-9999',
            masked_email: null,
            channels: { whatsapp: true, email: false },
          }),
        });
      } else {
        await failUnplannedCheck(route, unplannedChecks);
      }
    });

    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    // Telefone novo avança para CPF
    await page.locator('#lead-input-phone').fill('11987654321');
    const cpfInput = page.locator('#lead-input-cpf');
    await expect(cpfInput).toBeVisible({ timeout: 2000 });

    // CPF existente em outro telefone
    await cpfInput.fill('52998224725');

    // Deve exibir o card de acolhimento existente sem botão de submit manual
    const stepExisting = page.locator('#step-existing');
    await expect(stepExisting).toBeVisible({ timeout: 3000 });
    await expect(page.locator('#existing-phone-masked')).toContainText('9****-9999');
    // O código vai para o telefone cadastrado, então o cartão não promete código enviado.
    await expect(stepExisting).not.toContainText('Enviamos');

    // Auto-redirecionamento para o diálogo de recuperação do app (CPF + novo telefone), sem tel
    await page.waitForURL(/autenticacao\/otp/, { timeout: 5000 });
    const currentUrl = new URL(page.url());
    expect(currentUrl.searchParams.get('cpf')).toBe('52998224725');
    expect(currentUrl.searchParams.get('novo_telefone')).toBe('11987654321');
    expect(currentUrl.searchParams.has('tel')).toBe(false);
    expect(currentUrl.searchParams.has('id')).toBe(false);
    expect(unplannedChecks).toEqual([]);
  });

  test('acessibilidade do modal de captação (Axe-core WCAG 2A/AA)', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[data-cta="hero"]').click();

    const results = await new AxeBuilder({ page })
      .include('#lead-capture-modal')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    expect(results.violations).toEqual([]);
  });
});
