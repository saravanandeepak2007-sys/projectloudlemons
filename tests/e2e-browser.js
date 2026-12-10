const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start } = require('../tools/local-demo-server');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pageErrors = [];
let passed = 0;

async function waitForText(locator, pattern, description, timeout = 10000) {
  await locator.waitFor({ state: 'visible', timeout });
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const text = (await locator.textContent()) || '';
    if (pattern.test(text)) return text;
    await delay(50);
  }
  assert.fail(`Timed out waiting for ${description}; last text: ${await locator.textContent()}`);
}

async function downloadBytes(download) {
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function googleContext(browser) {
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
  });
  await context.addInitScript(() => {
    let callback, email = 'owner@example.com';
    window.google = {
      accounts: {
        id: {
          initialize(options) { callback = options.callback; },
          renderButton(target) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Sign in with Google';
            button.dataset.testid = 'fake-google-signin';
            button.addEventListener('click', async () => {
              email = new URLSearchParams(location.search).get('testEmail') || 'owner@example.com';
              const response = await fetch('/__demo/idtoken?email=' + encodeURIComponent(email));
              const data = await response.json();
              callback({ credential: data.token });
            });
            target.replaceChildren(button);
          },
        },
        oauth2: {
          initCodeClient(options) {
            return { requestCode: async () => {
              const response = await fetch('/__demo/drivecode?email=' + encodeURIComponent(email));
              const result = await response.json();
              options.callback({ ...result, state: options.state, scope: options.scope });
            } };
          },
        },
      },
    };
  });
  return context;
}

function watchPage(page) {
  page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
  return page;
}

async function signIn(context, base, email, heading = /Your weddings/) {
  const page = watchPage(await context.newPage());
  const url = `${base}/?testEmail=${encodeURIComponent(email)}#/signin`;
  await page.goto(url);
  await page.getByTestId('fake-google-signin').waitFor({ state: 'visible' });
  await page.getByTestId('fake-google-signin').click();
  await page.getByRole('heading', { name: heading }).waitFor({ state: 'visible' });
  const connect = page.getByTestId('connect-drive');
  if (await connect.count()) {
    await connect.click();
    await connect.waitFor({ state: 'detached' });
  }
  return page;
}

async function createWedding(page, base, title, coupleNames, coupleEmail = '', photoLimit = '3') {
  await page.goto(`${base}/#/admin/new`);
  await page.getByLabel('Wedding title').fill(title);
  await page.getByLabel('Couple names').fill(coupleNames);
  await page.getByLabel('Wedding date').fill('2028-02-29');
  await page.getByLabel('Photo limit').fill(photoLimit);
  if (coupleEmail) {
    await page.getByLabel("Couple's Google email (optional)").fill(coupleEmail);
    await page.locator('#f-confirm').check();
  }
  await page.getByRole('button', { name: 'Create wedding' }).click();
  const dialog = page.getByRole('dialog', { name: 'Wedding created' });
  await dialog.waitFor({ state: 'visible' });
  const guestLink = await dialog.locator('#k-guest').inputValue();
  const coupleLink = await dialog.locator('#k-couple').inputValue();
  const id = new URL(guestLink).hash.match(/\/g\/([a-f0-9]{20})/i)?.[1];
  assert.ok(id, 'guest link contains a valid wedding id');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('event-title').waitFor({ state: 'visible' });
  return { id, guestLink, coupleLink };
}

async function check(name, run) {
  await run();
  passed++;
  console.log(`PASS ${passed}. ${name}`);
}

async function main() {
  const demo = await start(0, { fakeGoogle: true });
  const base = `http://127.0.0.1:${demo.port}`;
  let browser;
  const contexts = [];
  try {
    browser = await chromium.launch({ headless: true });
    const context = await googleContext(browser);
    contexts.push(context);
    const page = watchPage(await context.newPage());

    await check('landing page renders and links to sign-in', async () => {
      await page.goto(base);
      assert.equal(
        await page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor),
        'rgb(249, 249, 255)',
        'site background uses the pale blue-gray reference surface',
      );
      await page.getByRole('heading', { name: /Every guest.s photos/ }).waitFor({ state: 'visible' });
      const signInLink = page.getByRole('link', { name: 'Sign in to start' });
      await signInLink.waitFor({ state: 'visible' });
      await signInLink.hover();
      assert.equal(await signInLink.evaluate((el) => getComputedStyle(el, '::before').animationName), 'button-glow');
      const navButton = page.getByRole('button', { name: 'How it works', exact: true });
      await navButton.hover();
      assert.equal(await navButton.evaluate((el) => getComputedStyle(el, '::before').animationName), 'button-glow');
    });

    await check('Google sign-in button loads and authenticates the owner', async () => {
      await page.goto(`${base}/#/signin`);
      await page.getByTestId('fake-google-signin').waitFor({ state: 'visible' });
      await page.getByTestId('fake-google-signin').click();
      await page.getByRole('heading', { name: /Your weddings/ }).waitFor({ state: 'visible' });
      const dashboardBackground = page.locator('.admin-dashboard-backdrop');
      assert.match(await dashboardBackground.evaluate((el) => getComputedStyle(el).backgroundImage), /radial-gradient/);
      assert.match(await dashboardBackground.evaluate((el) => getComputedStyle(el).backgroundSize), /24px 24px/);
      await page.getByTestId('stat-weddings').waitFor({ state: 'visible' });
      await page.getByTestId('connect-drive').click();
      await page.getByTestId('connect-drive').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Disconnect Google Drive' }).click();
      const disconnectDialog = page.getByRole('dialog', { name: 'Disconnect Google Drive' });
      await disconnectDialog.getByRole('button', { name: 'Disconnect Drive' }).click();
      await page.getByTestId('connect-drive').waitFor({ state: 'visible' });
      await page.getByTestId('connect-drive').click();
      await page.getByTestId('connect-drive').waitFor({ state: 'detached' });
      await page.goto(`${base}/#/admin/new`);
      await page.getByLabel('Wedding title').waitFor({ state: 'visible' });
    });

    await check('owner passphrase fallback authenticates', async () => {
      const passContext = await googleContext(browser);
      contexts.push(passContext);
      const passPage = watchPage(await passContext.newPage());
      await passPage.goto(`${base}/#/signin`);
      await passPage.getByRole('button', { name: /Owner passphrase instead/ }).click();
      await passPage.locator('#pp').fill(demo.passphrase);
      await passPage.getByRole('button', { name: 'Sign in as owner' }).click();
      await passPage.getByRole('heading', { name: /Your weddings/ }).waitFor({ state: 'visible' });
    });

    await check('wedding form rejects an impossible date', async () => {
      await page.goto(`${base}/#/admin/new`);
      await page.getByLabel('Wedding title').fill('Date validation');
      await page.getByLabel('Couple names').fill('Asha & Ravi');
      await page.getByLabel('Wedding date').fill('2026-02-30');
      await page.getByLabel('Photo limit').fill('5001');
      await page.getByRole('button', { name: 'Create wedding' }).click();
      await waitForText(page.locator('#f-date-err'), /real date/i, 'invalid date validation');
      await waitForText(page.locator('#f-limit-err'), /1 to 5000/i, 'photo limit validation');
      assert.equal(await page.getByRole('dialog').count(), 0, 'invalid wedding was not created');
    });

    let wedding;
    await check('owner creates a wedding with leap-day date and couple access', async () => {
      wedding = await createWedding(page, base, 'Browser test wedding', 'Asha & Ravi', 'couple@example.com', '5000');
      assert.match(await page.locator('body').innerText(), /Photos 0 of 5000 used/);
      assert.match(wedding.coupleLink, /\/album\/[a-f0-9]{20}\?k=[a-f0-9]{32}/i);
      await page.locator('[data-testid="qr"]').waitFor({ state: 'visible' });
      assert.match(await page.locator('#guest-link').inputValue(), /\/g\/[a-f0-9]{20}/i);
    });

    const guest = watchPage(await context.newPage());
    await check('guest link opens the correct event and requires a name', async () => {
      await guest.goto(wedding.guestLink);
      await guest.getByTestId('couple').getByText('Asha & Ravi').waitFor({ state: 'visible' });
      await guest.getByTestId('pick').click();
      await waitForText(guest.getByRole('alert'), /type your name first/i, 'guest name validation');
    });

    await check('guest uploads multiple photos and sends a wish', async () => {
      await guest.locator('#gname').fill('Meena');
      const png = await guest.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const context = canvas.getContext('2d');
        context.fillStyle = '#e5146e';
        context.fillRect(0, 0, 32, 32);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      const image = Buffer.from(png, 'base64');
      await guest.locator('[data-testid="file-input"]').setInputFiles([
        { name: 'ceremony.png', mimeType: 'image/png', buffer: image },
        { name: 'dance.png', mimeType: 'image/png', buffer: image },
      ]);
      await waitForText(guest.locator('[data-testid="summary"]'), /2 of 2 saved/, 'both guest photos to upload');
      await guest.locator('#gmsg').fill('Wishing you a lifetime of joy!');
      await guest.getByTestId('wish-btn').click();
      await waitForText(guest.getByTestId('wish-status'), /Thank you! Your wish was sent/i, 'guest wish confirmation');
    });

    await check('admin gallery shows photos and supports individual and ZIP downloads', async () => {
      await page.goto(`${base}/#/admin/e/${wedding.id}?tab=photos`);
      await page.locator('[data-testid="photo-grid"]').waitFor({ state: 'visible' });
      assert.equal(await page.getByRole('button', { name: /Check & repair/i }).count(), 0);

      const [single] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download photo from Meena' }).first().click(),
      ]);
      const jpeg = await downloadBytes(single);
      assert.deepEqual([...jpeg.subarray(0, 3)], [0xff, 0xd8, 0xff], 'single download is a JPEG');

      const [all] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download all' }).click(),
      ]);
      const zip = await downloadBytes(all);
      assert.equal(zip.readUInt32LE(0), 0x04034b50, 'download-all file is a ZIP');
      assert.ok(zip.includes('ceremony.jpg') && zip.includes('dance.jpg'), 'ZIP contains both uploaded photos');
    });

    await check('admin can read wishes and download CSV', async () => {
      await page.goto(`${base}/#/admin/e/${wedding.id}?tab=wishes`);
      await waitForText(page.locator('[data-testid="wish-list"]'), /Wishing you a lifetime of joy!/i, 'admin wishes list');
      const [csv] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download CSV' }).click(),
      ]);
      assert.match(csv.suggestedFilename(), /\.csv$/i);
      assert.match((await downloadBytes(csv)).toString('utf8'), /Wishing you a lifetime of joy!/i);
    });

    await check('registered couple account sees its own album and can download it', async () => {
      const coupleContext = await googleContext(browser);
      contexts.push(coupleContext);
      const couplePage = await signIn(coupleContext, base, 'couple@example.com', /Your albums/);
      await couplePage.getByRole('link', { name: /Asha & Ravi/ }).click();
      await couplePage.getByTestId('album-title').getByText('Asha & Ravi').waitFor({ state: 'visible' });
      await couplePage.getByTestId('grid').waitFor({ state: 'visible' });
      const [archive] = await Promise.all([
        couplePage.waitForEvent('download'),
        couplePage.getByRole('button', { name: 'Download all' }).click(),
      ]);
      const zip = await downloadBytes(archive);
      assert.equal(zip.readUInt32LE(0), 0x04034b50, 'couple download-all is a ZIP');
      assert.ok(zip.includes('ceremony.jpg') && zip.includes('dance.jpg'), 'couple ZIP contains both uploaded photos');
      await couplePage.getByRole('tab', { name: /Wishes/ }).click();
      await waitForText(couplePage.getByTestId('wishes'), /Wishing you a lifetime of joy!/i, 'couple wishes');
    });

    await check('secret album link works without sign-in and a wrong key is refused', async () => {
      const privatePage = watchPage(await context.newPage());
      await privatePage.goto(wedding.coupleLink);
      await privatePage.getByTestId('album-title').getByText('Asha & Ravi').waitFor({ state: 'visible' });
      const actualKey = wedding.coupleLink.match(/[?&]k=([a-f0-9]{32})/i)?.[1];
      assert.ok(actualKey, 'private link contains a gallery key');
      const wrongKey = actualKey === 'f'.repeat(32) ? 'e'.repeat(32) : 'f'.repeat(32);
      const wrongPage = watchPage(await context.newPage());
      await wrongPage.goto(`${base}/#/album/${wedding.id}?k=${wrongKey}`);
      await wrongPage.getByRole('heading', { name: 'This link does not work' }).waitFor({ state: 'visible' });
      await waitForText(wrongPage.getByText(/This link is not valid any more/i), /This link is not valid any more/i, 'wrong gallery key rejection');
    });

    await check('new Google account gets a private workspace and event isolation', async () => {
      const tenantAContext = await googleContext(browser);
      const tenantBContext = await googleContext(browser);
      contexts.push(tenantAContext, tenantBContext);
      const tenantA = await signIn(tenantAContext, base, 'tenant-a@example.com');
      assert.equal(await tenantA.getByText(/Private workspace photo limit/).count(), 0, 'private workspace photo limit card is hidden');
      await tenantA.getByText(/Google Drive is connected/).waitFor({ state: 'visible' });
      const tenantEvent = await createWedding(tenantA, base, 'Tenant A wedding', 'Tenant A');

      const tenantB = await signIn(tenantBContext, base, 'tenant-b@example.com');
      await tenantB.getByRole('heading', { name: 'No weddings yet' }).waitFor({ state: 'visible' });
      assert.equal(await tenantB.getByText('Tenant A wedding').count(), 0, 'other account wedding is not visible');
      await tenantA.goto(`${base}/#/admin`);
      await tenantA.getByText('Tenant A wedding').waitFor({ state: 'visible' });
      assert.ok(tenantEvent.id);
    });

    await check('event can be closed and reopened from the share page', async () => {
      await page.goto(`${base}/#/admin/e/${wedding.id}`);
      await page.getByRole('button', { name: 'Close uploads' }).click();
      await page.getByText('Wedding closed. Guests cannot upload.').waitFor({ state: 'visible' });
      await guest.reload();
      await waitForText(guest.getByTestId('closed'), /not accepting photos/i, 'closed wedding message');
      await page.goto(`${base}/#/admin/e/${wedding.id}`);
      await page.getByRole('button', { name: 'Open for uploads' }).click();
      await page.getByText('Wedding is open for uploads').waitFor({ state: 'visible' });
    });

    await check('global emergency stop can be resumed', async () => {
      await page.goto(`${base}/#/admin`);
      await page.getByRole('button', { name: 'Emergency stop' }).click();
      const stopDialog = page.getByRole('dialog', { name: 'Stop all uploads?' });
      await stopDialog.getByRole('button', { name: 'Stop everything' }).click();
      await page.getByText(/EMERGENCY STOP is on/).waitFor({ state: 'visible' });
      await guest.reload();
      await waitForText(guest.getByTestId('closed'), /Uploads are paused/i, 'emergency stop message');
      await page.goto(`${base}/#/admin`);
      await page.getByRole('button', { name: 'Resume uploads' }).click();
      await page.getByRole('dialog', { name: 'Turn uploads back on?' }).getByRole('button', { name: 'Resume uploads' }).click();
      await page.getByText('Guests can upload right now').waitFor({ state: 'visible' });
    });

    await check('mobile guest page has no horizontal overflow at 320 pixels', async () => {
      await page.setViewportSize({ width: 320, height: 780 });
      await page.goto(wedding.guestLink);
      await page.getByTestId('couple').waitFor({ state: 'visible' });
      const dimensions = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      assert.ok(dimensions.document <= dimensions.viewport, `horizontal overflow: ${JSON.stringify(dimensions)}`);
    });

    await check('no uncaught browser errors during the user journeys', async () => {
      assert.deepEqual(pageErrors, []);
    });

    console.log(`\nBROWSER E2E: ${passed} checks passed, 0 failed`);
  } finally {
    for (const context of contexts) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await demo.close().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`\nBROWSER E2E FAILED after ${passed} checks:\n${error.stack || error}`);
  process.exitCode = 1;
});
