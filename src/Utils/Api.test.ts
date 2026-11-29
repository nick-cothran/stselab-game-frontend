import { advanceSession, postRequest } from './Api';

afterEach(() => jest.restoreAllMocks());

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
