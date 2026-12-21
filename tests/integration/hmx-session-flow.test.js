'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('@playwright/test');
const { HmxSessionFlow } = require('../../src/fixtures/hmx-session-flow');

let browser;

test.before(async () => {
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  await browser?.close();
});

async function renderLoginPage(outcome) {
  const page = await browser.newPage();
  await page.setContent('<input placeholder="Username"><input type="password" placeholder="Password"><button>Login</button>');
  await page.getByRole('button', { name: 'Login' }).evaluate((button, result) => {
    button.addEventListener('click', () => {
      const doc = button.ownerDocument;
      doc.body.dataset.submitted = 'true';
      if (result === 'shell') {
        const shellButton = doc.createElement('button');
        shellButton.textContent = 'Switch App';
        doc.body.replaceChildren(shellButton);
      } else if (result === 'error') {
        const alert = doc.createElement('div');
        alert.setAttribute('role', 'alert');
        alert.textContent = 'Synthetic login rejection';
        doc.body.append(alert);
      } else {
        const prompt = doc.createElement('p');
        prompt.textContent = 'Verification code required';
        const code = doc.createElement('input');
        code.placeholder = '6-digit verification code';
        const verifyButton = doc.createElement('button');
        verifyButton.textContent = 'Verify code';
        verifyButton.addEventListener('click', () => {
          const shellButton = doc.createElement('button');
          shellButton.textContent = 'Switch App';
          doc.body.replaceChildren(shellButton);
        });
        doc.body.replaceChildren(prompt, code, verifyButton);
      }
    });
  }, outcome);
  return page;
}

async function renderMfaChallengePage({ redirectsToDatabaseManager = false } = {}) {
  const page = await browser.newPage();
  await page.setContent('<p>Verification code required</p><input placeholder="6-digit verification code"><button>Verify code</button>');
  await page.getByRole('button', { name: 'Verify code' }).evaluate((button, shouldRedirectToDatabaseManager) => {
    button.addEventListener('click', () => {
      const doc = button.ownerDocument;
      const showShell = () => {
        const shellButton = doc.createElement('button');
        shellButton.textContent = 'Switch App';
        doc.body.replaceChildren(shellButton);
      };

      if (!shouldRedirectToDatabaseManager) {
        showShell();
        return;
      }

      const databaseManagerHeading = doc.createElement('h1');
      databaseManagerHeading.textContent = 'Your Databases';
      const databaseNames = ['hmxfreshdb', 'test_package'];
      const databaseCards = databaseNames.map((databaseName) => {
        const card = doc.createElement('section');
        const label = doc.createElement('span');
        label.textContent = databaseName;
        const goToLogin = doc.createElement('button');
        goToLogin.textContent = 'Go to Login';
        goToLogin.addEventListener('click', () => {
          doc.body.dataset.selectedDatabase = databaseName;
          if (databaseName !== 'hmxfreshdb') return;

          const username = doc.createElement('input');
          username.placeholder = 'Email';
          const password = doc.createElement('input');
          password.type = 'password';
          password.placeholder = 'Password';
          const signIn = doc.createElement('button');
          signIn.textContent = 'Sign In';
          signIn.addEventListener('click', showShell);
          doc.body.replaceChildren(username, password, signIn);
        });
        card.append(label, goToLogin);
        return card;
      });
      doc.body.replaceChildren(databaseManagerHeading, ...databaseCards);
    });
  }, redirectsToDatabaseManager);
  return page;
}

test('selects the configured database, signs in, and reaches the authenticated app shell', async () => {
  const page = await browser.newPage();
  await page.setContent('<h1>Your Databases</h1><section><span>hmxfreshdb</span><button>Go to Login</button></section>');
  await page.getByRole('button', { name: 'Go to Login' }).evaluate((button) => {
    button.addEventListener('click', () => {
      const doc = button.ownerDocument;
      doc.body.dataset.selectedDatabase = 'hmxfreshdb';
      const username = doc.createElement('input');
      username.placeholder = 'Username';
      const password = doc.createElement('input');
      password.type = 'password';
      password.placeholder = 'Password';
      const loginButton = doc.createElement('button');
      loginButton.textContent = 'Login';
      doc.body.replaceChildren(username, password, loginButton);
      loginButton.addEventListener('click', () => {
        const shellButton = doc.createElement('button');
        shellButton.textContent = 'Switch App';
        doc.body.replaceChildren(shellButton);
      });
    });
  });

  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    const result = await flow.authenticate({
      databaseName: 'hmxfreshdb',
      username: 'synthetic-user',
      password: 'synthetic-password',
    });

    assert.equal(result.state, 'application-shell');
    assert.equal(await page.locator('body').getAttribute('data-selected-database'), 'hmxfreshdb');
    assert.equal(await page.getByRole('button', { name: 'Switch App' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('signs in directly when the database manager is not shown', async () => {
  const page = await renderLoginPage('shell');
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    const result = await flow.authenticate({ username: 'synthetic-user', password: 'synthetic-password' });
    assert.equal(result.state, 'application-shell');
    assert.equal(await page.getByRole('button', { name: 'Switch App' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('opens Database Management from the active-session login entry before selecting the configured database', async () => {
  const page = await browser.newPage();
  await page.setContent(
    '<input placeholder="Username"><input type="password" placeholder="Password"><button>Login</button><a href="#database-manager">Database Management</a>',
  );
  await page.getByRole('link', { name: 'Database Management' }).evaluate((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const doc = link.ownerDocument;
      const heading = doc.createElement('h1');
      heading.textContent = 'Your Databases';
      const card = doc.createElement('section');
      const name = doc.createElement('span');
      name.textContent = 'hmxfreshdb';
      const action = doc.createElement('button');
      action.textContent = 'Go to Login';
      action.addEventListener('click', () => {
        doc.body.dataset.selectedDatabase = name.textContent;
        const username = doc.createElement('input');
        username.placeholder = 'Username';
        const password = doc.createElement('input');
        password.type = 'password';
        password.placeholder = 'Password';
        const loginButton = doc.createElement('button');
        loginButton.textContent = 'Login';
        loginButton.addEventListener('click', () => {
          doc.body.dataset.credentialsSubmitted = 'true';
          const shellButton = doc.createElement('button');
          shellButton.textContent = 'Switch App';
          doc.body.replaceChildren(shellButton);
        });
        doc.body.replaceChildren(username, password, loginButton);
      });
      card.append(name, action);
      doc.body.replaceChildren(heading, card);
    });
  });

  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    const result = await flow.authenticate({
      databaseName: 'hmxfreshdb',
      username: 'synthetic-user',
      password: 'synthetic-password',
    });

    assert.equal(result.state, 'application-shell');
    assert.equal(result.loginStartState, 'database-management');
    assert.equal(await page.locator('body').evaluate((body) => body.dataset.selectedDatabase), 'hmxfreshdb');
    assert.equal(await page.locator('body').evaluate((body) => body.dataset.credentialsSubmitted), 'true');
  } finally {
    await page.close();
  }
});

test('accepts the STG email field and Sign In action variants', async () => {
  const page = await browser.newPage();
  await page.setContent('<input type="email" placeholder="Email"><input type="password" placeholder="Password"><button>Sign In</button>');
  await page.getByRole('button', { name: 'Sign In' }).evaluate((button) => {
    button.addEventListener('click', () => {
      const shellButton = button.ownerDocument.createElement('button');
      shellButton.textContent = 'Switch App';
      button.ownerDocument.body.replaceChildren(shellButton);
    });
  });
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    const result = await flow.authenticate({ username: 'synthetic-user', password: 'synthetic-password' });
    assert.equal(result.state, 'application-shell');
    assert.equal(await page.getByRole('button', { name: 'Switch App' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('fails closed when the database manager appears without a configured database name', async () => {
  const page = await browser.newPage();
  await page.setContent('<h1>Your Databases</h1><section><span>hmxfreshdb</span><button>Go to Login</button></section>');
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    await assert.rejects(
      flow.authenticate({ username: 'synthetic-user', password: 'synthetic-password' }),
      /DATABASE must be configured/i,
    );
    assert.equal(await page.getByRole('button', { name: 'Go to Login' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('clears synthetic credentials and returns a safe error when login is rejected', async () => {
  const page = await renderLoginPage('error');
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    await assert.rejects(
      flow.authenticate({ username: 'synthetic-user', password: 'synthetic-password' }),
      (error) => {
        assert.equal(error.message, 'HMX rejected the login; credential values were omitted from diagnostics');
        assert.doesNotMatch(error.message, /synthetic-user|synthetic-password/);
        return true;
      },
    );
    assert.equal(await page.getByPlaceholder(/username/i).inputValue(), '');
    assert.equal(await page.getByPlaceholder(/password/i).inputValue(), '');
  } finally {
    await page.close();
  }
});

test('clears synthetic credentials and resumes after manual MFA following password login', async () => {
  const page = await renderLoginPage('mfa');
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500, manualMfaEnabled: true });
    const authentication = flow.authenticate({ username: 'synthetic-user', password: 'synthetic-password' });
    const codeInput = page.getByPlaceholder(/6-digit verification code/i);
    await codeInput.waitFor({ state: 'visible' });
    await codeInput.fill('123456');
    await page.getByRole('button', { name: 'Verify code' }).click();
    const result = await authentication;

    assert.equal(result.state, 'application-shell');
    assert.equal(result.loginStartState, 'application-login');
    assert.equal(await page.getByPlaceholder(/username/i).count(), 0);
    assert.equal(await page.getByPlaceholder(/password/i).count(), 0);
  } finally {
    await page.close();
  }
});

test('treats an MFA challenge as a valid initial state and resumes after manual verification', async () => {
  const page = await renderMfaChallengePage();
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500, manualMfaEnabled: true });
    const authentication = flow.authenticate();
    const codeInput = page.getByPlaceholder(/6-digit verification code/i);
    await codeInput.fill('123456');
    await page.getByRole('button', { name: 'Verify code' }).click();
    const result = await authentication;

    assert.equal(result.state, 'application-shell');
    assert.equal(result.loginStartState, 'mfa-required');
    assert.equal(await page.getByRole('button', { name: 'Switch App' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('continues from manual MFA through the database manager using the configured database', async () => {
  const page = await renderMfaChallengePage({ redirectsToDatabaseManager: true });
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500, manualMfaEnabled: true });
    const authentication = flow.authenticate({
      databaseName: 'hmxfreshdb',
      username: 'synthetic-user',
      password: 'synthetic-password',
    });
    await page.getByPlaceholder(/6-digit verification code/i).fill('123456');
    await page.getByRole('button', { name: 'Verify code' }).click();
    const result = await authentication;

    assert.equal(result.state, 'application-shell');
    assert.equal(result.loginStartState, 'mfa-required');
    assert.equal(await page.locator('body').getAttribute('data-selected-database'), 'hmxfreshdb');
  } finally {
    await page.close();
  }
});

test('reports a manual MFA requirement instead of waiting in a headless run', async () => {
  const page = await renderMfaChallengePage();
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    await assert.rejects(
      flow.authenticate(),
      /MFA requires a headed local run/i,
    );
    assert.equal(await page.getByPlaceholder(/6-digit verification code/i).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('rejects missing credentials before submitting the login form', async () => {
  const page = await renderLoginPage('shell');
  try {
    const flow = new HmxSessionFlow(page, { timeout: 500 });
    await assert.rejects(
      flow.authenticate({ username: '', password: 'synthetic-password' }),
      /HMX_USERNAME and HMX_PASSWORD must be configured/i,
    );
    assert.equal(await page.locator('body').getAttribute('data-submitted'), null);
  } finally {
    await page.close();
  }
});

test('enters the configured database from a restored session without submitting credentials', async () => {
  const page = await browser.newPage({ baseURL: 'https://hmx.example.test' });
  try {
    await page.route('https://hmx.example.test/old-app', route => route.fulfill({ status: 404 }));
    await page.route('https://hmx.example.test/', route => route.fulfill({ contentType: 'text/html', body: `
      <h1>Your Databases</h1>
      <section><span>other-db</span><button>Go to Login</button></section>
      <section><span>hmxfreshdb</span><button onclick="this.ownerDocument.body.replaceChildren(Object.assign(this.ownerDocument.createElement('button'), {textContent:'Switch App'}))">Go to Login</button></section>
    ` }));
    const flow = new HmxSessionFlow(page, { timeout: 1_000 });
    assert.equal(await flow.resumeSession('hmxfreshdb', '/old-app'), 'database-manager');
    assert.equal(await page.getByRole('button', { name: 'Switch App' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('reopens the observed app path without revisiting the database manager', async () => {
  const context = await browser.newContext({ baseURL: 'https://hmx.example.test' });
  try {
    const paths = [];
    await context.route('https://hmx.example.test/**', route => {
      const { pathname } = new URL(route.request().url());
      paths.push(pathname);
      return route.fulfill({ contentType: 'text/html', body: pathname === '/observed-app'
        ? '<button>Switch App</button>' : '<h1>Your Databases</h1>' });
    });
    const setupPage = await context.newPage();
    await setupPage.goto('/observed-app?transient=discard#fragment');
    const setupFlow = new HmxSessionFlow(setupPage, { timeout: 1_000 });
    const { entryPath } = await setupFlow.authenticate({ baseURL: 'https://hmx.example.test' });
    assert.equal(entryPath, '/observed-app');
    const scenarioPage = await context.newPage();
    const scenarioFlow = new HmxSessionFlow(scenarioPage, { timeout: 1_000 });
    await scenarioFlow.resumeSession('hmxfreshdb', entryPath);

    assert.equal(scenarioPage.url(), 'https://hmx.example.test/observed-app');
    assert.deepEqual(paths, ['/observed-app', '/observed-app']);
  } finally {
    await context.close();
  }
});
