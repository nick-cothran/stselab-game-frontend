import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { getObjectFromStorage, saveObjectToStorage } from '../../Utils/Utils';
import DiceSelectGame from './DiceSelectGame';
import { hasFinishedOffboarding, offboardingKey, readOffboardingDraft, type OffboardingStage } from './offboardingStorage';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../Utils/Utils', () => ({ ...jest.requireActual('../../Utils/Utils'), inDevMode: () => false }));
jest.mock('antd', () => ({
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}));
jest.mock('antd/es/input/TextArea', () => (props: any) => {
    const { autoSize, ...rest } = props;
    return <textarea {...rest} />;
});

const user = {
    isHost: false, sessionId: 123456, playerId: 'player', playerColor: 'blue',
    setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
};
const request = postRequest as jest.Mock;
const draftKey = offboardingKey('golf', user.sessionId, user.playerId);
const golfFinished = () => hasFinishedOffboarding('golf', user.sessionId, user.playerId);

beforeEach(() => {
    request.mockReset();
    sessionStorage.clear();
    localStorage.clear();
    window.scrollTo = jest.fn();
});

function renderGame(finished: jest.Mock, { isOnboarding = false, stage = 'golf' as OffboardingStage, context = user } = {}) {
    return render(<UserContext.Provider value={context}>
        <DiceSelectGame isOnboarding={isOnboarding} stage={stage} finished={finished} />
    </UserContext.Provider>);
}

function selectDie(name: string) {
    fireEvent.click(screen.getByRole('button', { name: `Select ${name}` }));
}

function submitRoll() {
    selectDie('D20');
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    fireEvent.change(screen.getByPlaceholderText('Enter your reasoning here'), { target: { value: 'My first answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

async function startSurvey(finished: jest.Mock, stage: OffboardingStage = 'golf') {
    request.mockResolvedValueOnce({ success: true, diceResultId: 27 });
    const view = renderGame(finished, { stage });
    submitRoll();
    await screen.findByText(/Compared to the first dice roll/);
    return view;
}

function answerQuestion(number: number, value: string) {
    fireEvent.change(screen.getAllByRole('textbox')[number - 1], { target: { value } });
}

test('rolling requires a reachable total, stays within budget, and requires a dice explanation', () => {
    renderGame(jest.fn());
    const roll = screen.getByRole('button', { name: 'Roll' });
    expect(roll).toBeDisabled();
    selectDie('D6');
    expect(roll).toBeDisabled();
    selectDie('D20');
    expect(screen.getByRole('heading', { name: 'Remaining Credits: 0' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Select D/ }).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(roll).toBeEnabled();
    fireEvent.click(roll);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
});

test('onboarding submits the selected dice and marks completion only after its save succeeds', async () => {
    let resolveRoll!: (value: object) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { resolveRoll = resolve; }));
    const finished = jest.fn();
    renderGame(finished, { isOnboarding: true });
    submitRoll();
    expect(JSON.parse(request.mock.calls[0][1])).toMatchObject({
        playerId: user.playerId, onboarding: true, d6: 0, d20: 1, score: 45, reasoning: 'My first answer',
    });
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(getObjectFromStorage('diceGameFinished')).toBeNull();
    expect(finished).not.toHaveBeenCalled();
    await act(async () => { resolveRoll({ success: true, diceResultId: 1 }); });
    expect(finished).toHaveBeenCalledTimes(1);
    expect(getObjectFromStorage('diceGameFinished')).toMatchObject({ onboarding: true });
    expect(readOffboardingDraft(draftKey)).toBeNull();
});

describe.each(['golf', 'arm'] as const)('%s offboarding eligibility', stage => {
    test.each([true, false, undefined])('allows a player with onboarding assignment %s to finish offboarding', async shouldPlayDiceGame => {
        saveObjectToStorage('essentialPlayerInformation', { shouldPlayDiceGame });
        request.mockResolvedValueOnce({ success: true, diceResultId: 27 }).mockResolvedValueOnce({ success: true });
        const finished = jest.fn();
        renderGame(finished, { stage });

        expect(finished).not.toHaveBeenCalled();
        expect(getObjectFromStorage('diceGameFinished')).toBeNull();
        submitRoll();
        await screen.findByText(/Compared to the first dice roll/);
        expect(finished).not.toHaveBeenCalled();
        answerQuestion(5, 'My final answer');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
        expect(request).toHaveBeenCalledTimes(2);
        expect(JSON.parse(request.mock.calls[0][1])).toMatchObject({ onboarding: false, playerId: user.playerId });
        expect(JSON.parse(request.mock.calls[1][1])).toMatchObject({ diceResultId: 27, reasoning5: 'My final answer' });
        expect(hasFinishedOffboarding(stage, user.sessionId, user.playerId)).toBe(true);
    });
});

test.each(['golf', 'arm'] as const)('refresh during %s offboarding restores answers and saves to the original roll', async stage => {
    const finished = jest.fn();
    const stageDraftKey = offboardingKey(stage, user.sessionId, user.playerId);
    const stageFinished = () => hasFinishedOffboarding(stage, user.sessionId, user.playerId);
    const firstView = await startSurvey(finished, stage);
    expect(JSON.parse(request.mock.calls[0][1])).toMatchObject({ onboarding: false, finalReasoning: '', reasoning5: '' });
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    for (let number = 1; number <= 5; number++) answerQuestion(number, `Answer number ${number}`);
    firstView.unmount();

    renderGame(finished, { stage });
    expect(screen.queryByRole('button', { name: 'Roll' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox').map(field => (field as HTMLTextAreaElement).value)).toEqual([
        'Answer number 1', 'Answer number 2', 'Answer number 3', 'Answer number 4', 'Answer number 5',
    ]);
    expect(readOffboardingDraft(stageDraftKey)?.diceResultId).toBe(27);
    expect(request).toHaveBeenCalledTimes(1);
    let confirm!: (value: object) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(finished).not.toHaveBeenCalled();
    expect(stageFinished()).toBe(false);
    expect(JSON.parse(request.mock.calls[1][1])).toEqual({
        playerId: user.playerId, diceResultId: 27, finalReasoning: 'Answer number 1', reasoning2: 'Answer number 2',
        reasoning3: 'Answer number 3', reasoning4: 'Answer number 4', reasoning5: 'Answer number 5',
    });
    await act(async () => { confirm({ success: true }); });
    expect(finished).toHaveBeenCalledTimes(1);
    expect(stageFinished()).toBe(true);
    expect(hasFinishedOffboarding(stage === 'golf' ? 'arm' : 'golf', user.sessionId, user.playerId)).toBe(false);
    expect(readOffboardingDraft(stageDraftKey)).toBeNull();
});

test('a rejected roll save leaves the explanation available and creates no survey draft', async () => {
    request.mockResolvedValueOnce({ error: 'Save failed' });
    const finished = jest.fn();
    renderGame(finished);
    submitRoll();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    expect(screen.getByDisplayValue('My first answer')).toBeInTheDocument();
    expect(readOffboardingDraft(draftKey)).toBeNull();
    expect(golfFinished()).toBe(false);
    expect(finished).not.toHaveBeenCalled();
});

test.each(['different player', 'different session', 'different stage', 'onboarding'])('a draft does not reopen for %s', async (scenario) => {
    const finished = jest.fn();
    const view = await startSurvey(finished);
    answerQuestion(1, 'Private draft answer');
    view.unmount();
    renderGame(finished, {
        isOnboarding: scenario === 'onboarding',
        stage: scenario === 'different stage' ? 'arm' : 'golf',
        context: {
            ...user,
            sessionId: scenario === 'different session' ? 234567 : user.sessionId,
            playerId: scenario === 'different player' ? 'another-player' : user.playerId,
        },
    });
    expect(screen.getByRole('button', { name: 'Roll' })).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Private draft answer')).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
});

test('a rejected save preserves the answers, blocks results and supports retry after refresh', async () => {
    const finished = jest.fn();
    const firstView = await startSurvey(finished);
    answerQuestion(1, 'My first response');
    answerQuestion(5, 'My last response');
    request.mockResolvedValueOnce({ error: 'Save failed' });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t confirm the save. Retry to continue.');
    expect(screen.queryByRole('button', { name: 'Continue anyway' })).not.toBeInTheDocument();
    expect(finished).not.toHaveBeenCalled();
    expect(golfFinished()).toBe(false);
    firstView.unmount();

    renderGame(finished);
    expect(screen.getByDisplayValue('My first response')).toBeDisabled();
    expect(screen.getByDisplayValue('My last response')).toBeInTheDocument();
    request.mockResolvedValueOnce({ success: true });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect(request.mock.calls[2]).toEqual(request.mock.calls[1]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(golfFinished()).toBe(true);
    expect(readOffboardingDraft(draftKey)).toBeNull();
});

test('a timeout offers only retry and a late response does not advance the player', async () => {
    const finished = jest.fn();
    await startSurvey(finished);
    answerQuestion(5, 'My final answer');
    let resolveLate!: (value: object) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve; }));
    jest.useFakeTimers();
    try {
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await act(async () => { jest.advanceTimersByTime(15000); });
        expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Continue anyway' })).not.toBeInTheDocument();
        await act(async () => { resolveLate({ success: true }); });
        expect(finished).not.toHaveBeenCalled();
        expect(golfFinished()).toBe(false);
        expect(readOffboardingDraft(draftKey)?.answers.reasoning5).toBe('My final answer');
        request.mockResolvedValueOnce({ success: true });
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        expect(request.mock.calls[2]).toEqual(request.mock.calls[1]);
        await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    } finally {
        jest.useRealTimers();
    }
});

test('an unreadable draft does not block the game', () => {
    sessionStorage.setItem(draftKey!, '{broken');
    renderGame(jest.fn());
    expect(screen.getByRole('button', { name: 'Roll' })).toBeInTheDocument();
});
