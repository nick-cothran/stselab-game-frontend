import { advanceSession, getRequest, postRequest, REQUEST_TIMEOUT_MS } from './Api';

afterEach(() => jest.restoreAllMocks());

test('ordinary requests time out and abort even when fetch never resolves', async () => {
    jest.useFakeTimers();
    const original = global.fetch;
    const fetchMock = jest.fn().mockImplementation(() => new Promise(() => {}));
    global.fetch = fetchMock;
    try {
        const request = postRequest('player/roundResult', '{}');
        const outcome = request.catch(error => error);
        jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
        expect(await outcome).toMatchObject({ name: 'RequestTimeoutError' });
        expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    } finally {
        global.fetch = original;
        jest.useRealTimers();
    }
});

test('ordinary GET requests also time out', async () => {
    jest.useFakeTimers();
    const original = global.fetch;
    global.fetch = jest.fn().mockImplementation(() => new Promise(() => {}));
    try {
        const outcome = getRequest('player/allResults').catch(error => error);
        jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
        expect(await outcome).toMatchObject({ name: 'RequestTimeoutError' });
    } finally {
        global.fetch = original;
        jest.useRealTimers();
    }
});

test('timeout also covers a response body that never finishes', async () => {
    jest.useFakeTimers();
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ json: () => new Promise(() => {}) });
    try {
        const request = postRequest('session/advance', '{}');
        const outcome = request.catch(error => error);
        await Promise.resolve();
        jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
        expect(await outcome).toMatchObject({ name: 'RequestTimeoutError' });
    } finally {
        global.fetch = original;
        jest.useRealTimers();
    }
});

test('a slow response that finishes within the budget succeeds', async () => {
    jest.useFakeTimers();
    const original = global.fetch;
    let finish!: (value: object) => void;
    global.fetch = jest.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    try {
        const request = postRequest('player/roundResult', '{}');
        jest.advanceTimersByTime(REQUEST_TIMEOUT_MS - 1);
        finish({ json: async () => ({ success: true }) });
        await expect(request).resolves.toEqual({ success: true });
        expect(jest.getTimerCount()).toBe(0);
    } finally {
        global.fetch = original;
        jest.useRealTimers();
    }
});

test('advance sends the displayed round on both the original request and a retry', async () => {
    const original = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ json: async () => ({ success: true, round: 7 }) });
    global.fetch = fetchMock;
    const setAdvancing = jest.fn();
    try {
        await advanceSession(123, 6, setAdvancing);
        await advanceSession(123, 6, setAdvancing);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        for (const call of fetchMock.mock.calls) {
            expect(JSON.parse(call[1].body)).toEqual({ sessionId: 123, expectedRound: 6 });
        }
        expect(setAdvancing.mock.calls).toEqual([[true], [false], [true], [false]]);
    } finally {
        global.fetch = original;
    }
});

test('failed advancement tells the host and re-enables the button', async () => {
    const original = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('connection lost'));
    const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const setAdvancing = jest.fn();
    try {
        await advanceSession(123, 6, setAdvancing);
        expect(alert).toHaveBeenCalled();
        expect(setAdvancing.mock.calls).toEqual([[true], [false]]);
    } finally {
        global.fetch = original;
    }
});

test('passes cancellation to fetch and rejects a late response after cancellation', async () => {
    let finish!: (data: object) => void;
    const json = new Promise(resolve => { finish = resolve; });
    const fetchMock = jest.fn().mockResolvedValue({ json: () => json });
    const original = global.fetch;
    global.fetch = fetchMock;
    try {
        const controller = new AbortController();
        const request = postRequest('session/status', '{}', controller.signal);
        const outcome = request.catch(error => error);
        await Promise.resolve();
        controller.abort();
        finish({ success: true });
        expect(await outcome).toMatchObject({ name: 'AbortError' });
        expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    } finally {
        global.fetch = original;
    }
});

test('already cancelled polls never start a fetch; ordinary POST callers still work', async () => {
    const original = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ json: async () => ({ success: true }) });
    global.fetch = fetchMock;
    try {
        const controller = new AbortController();
        controller.abort();
        await expect(postRequest('session/status', '{}', controller.signal))
            .rejects.toMatchObject({ name: 'AbortError' });
        expect(fetchMock).not.toHaveBeenCalled();
        await expect(postRequest('player/roundResult', '{}')).resolves.toEqual({ success: true });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
        global.fetch = original;
    }
});
