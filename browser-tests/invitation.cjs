// Local-only browser smoke test with simulated API responses. Start the frontend
// separately and set NODE_PATH if Playwright is installed outside this repo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const frontend = new URL(process.env.STSE_TEST_FRONTEND_URL || 'http://127.0.0.1:31998');
if (!['localhost', '127.0.0.1'].includes(frontend.hostname) || frontend.protocol !== 'http:') {
    throw new Error('The browser test only runs against a local HTTP frontend');
}

const profile = {
    name: 'Test Student', color: '#112233', participationReason: 'Class',
    gender: 'Prefer not to say', age: 25, residence: 'United States',
    ethnicity: 'Prefer not to say', isCollegeStudent: 0,
    riskAnalysisExperience: '3', supplierExperience: '3',
    proposalOrStatementOfWorkExperience: '3', bidsForRequestsExperience: '3',
    systemArchitectureExperience: '3', golfExperience: '3',
    systemsEngineeringExpertise: '3', statementOfWorkExpertise: '3',
};

test('a host shares an invitation that a participant can open and join', { timeout: 60000 }, async () => {
    const executablePath = process.env.STSE_TEST_CHROME || undefined;
    const browser = await chromium.launch({ headless: true, executablePath });
    const calls = [];
    const players = [];
    let round = 0;
    const contexts = [];
    try {
        async function makeContext(name) {
            const context = await browser.newContext();
            contexts.push(context);
            await context.addInitScript(data => {
                localStorage.setItem('playerInformation', JSON.stringify(data));
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: { writeText: async text => { window.__copiedInvitation = text; } },
                });
            }, { ...profile, name });
            await context.route('**/*', async route => {
                const request = route.request();
                const url = new URL(request.url());
                if (url.hostname !== '127.0.0.1' || url.port !== '5000') {
                    return url.origin === frontend.origin ? route.continue() : route.abort('blockedbyclient');
                }
                const headers = {
                    'Access-Control-Allow-Origin': frontend.origin,
                    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                    'Access-Control-Allow-Headers': 'Content-Type, Accept',
                };
                if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
                const body = request.postDataJSON();
                calls.push({ path: url.pathname, body });
                let response;
                if (url.pathname === '/player/host') {
                    players.push({ id: 'a', name: body.name, color: body.color, completedOnboarding: false });
                    response = { success: true, joinCode: 123456, playerId: 'a' };
                } else if (url.pathname === '/player/join') {
                    players.push({ id: 'b', name: body.name, color: body.color, completedOnboarding: false });
                    response = { success: true, playerId: 'b' };
                } else if (url.pathname === '/session/status') {
                    response = { success: true, session: { round, startDate: null, endDate: null } };
                } else if (url.pathname === '/session/players') {
                    response = { success: true, players, completedOnboarding: [] };
                } else if (url.pathname === '/session/advance') {
                    round += 1;
                    response = { success: true, round };
                } else {
                    throw new Error(`Unexpected API request: ${url.pathname}`);
                }
                return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(response) });
            });
            return context;
        }

        const host = await (await makeContext('Test Host')).newPage();
        await host.goto(`${frontend.origin}/register/host`);
        await host.getByPlaceholder('Jane Doe').waitFor();
        await host.getByPlaceholder('Jane Doe').waitFor({ state: 'visible' });
        await host.waitForFunction(() => document.querySelector('input[placeholder="Jane Doe"]')?.value === 'Test Host');
        await host.getByRole('button', { name: 'Submit', exact: true }).click();
        await host.waitForURL('**/game');
        const invitation = `${frontend.origin}/register/join/123456`;
        await host.getByText(invitation, { exact: true }).waitFor({ timeout: 15000 });
        await host.locator('.CopyJoinLinkButton').click();
        await host.waitForFunction(expected => window.__copiedInvitation === expected, invitation);

        const participant = await (await makeContext('Test Participant')).newPage();
        await participant.goto(invitation);
        await participant.getByPlaceholder('Jane Doe').waitFor();
        await participant.waitForFunction(() => document.querySelector('input[placeholder="Jane Doe"]')?.value === 'Test Participant');
        assert.equal(await participant.getByPlaceholder('123456').inputValue(), '123456');
        await participant.getByRole('button', { name: 'Submit', exact: true }).click();
        await participant.waitForURL('**/game');
        await participant.getByText('Join Code: 123456').waitFor({ timeout: 15000 });
        assert.equal(calls.find(call => call.path === '/player/join').body.joinCode, '123456');
        await host.getByText('Test Participant', { exact: true }).waitFor({ timeout: 15000 });
        await participant.reload();
        await participant.getByText('Join Code: 123456').waitFor({ timeout: 15000 });
        await participant.getByText('Test Host', { exact: true }).waitFor({ timeout: 15000 });
    } finally {
        await Promise.all(contexts.map(context => context.close()));
        await browser.close();
    }
});
