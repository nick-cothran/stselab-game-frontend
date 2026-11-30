import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import DiceSelectGame from './DiceSelectGame';

jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../Utils/Utils', () => ({
    getObjectFromStorage: () => ({ shouldPlayDiceGame: true }),
    inDevMode: () => true,
    saveObjectToStorage: jest.fn(),
}));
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

beforeEach(() => {
    jest.clearAllMocks();
    window.scrollTo = jest.fn();
});

async function reachFirstSave(isOnboarding: boolean, finished: jest.Mock) {
    render(<UserContext.Provider value={user}><DiceSelectGame isOnboarding={isOnboarding} finished={finished} /></UserContext.Provider>);
    const card = screen.getByRole('heading', { name: 'D20' }).parentElement!;
    fireEvent.click(within(card).getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    fireEvent.change(screen.getByPlaceholderText('Enter your reasoning here'), { target: { value: 'My first answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

test('onboarding continues after its save succeeds', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const finished = jest.fn();
    await reachFirstSave(true, finished);
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
});

test('offboarding waits for final answers to save before continuing', async () => {
    let finishFinalSave!: (value: object) => void;
    (postRequest as jest.Mock)
        .mockResolvedValueOnce({ success: true, diceResultId: 1 })
        .mockImplementationOnce(() => new Promise(resolve => { finishFinalSave = resolve; }));
    const finished = jest.fn();
    await reachFirstSave(false, finished);
    await screen.findByText(/Compared to the first dice roll/);
    const answers = await screen.findAllByRole('textbox');
    answers.forEach((answer, index) => fireEvent.change(answer, { target: { value: `Final response ${index}` } }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(finished).not.toHaveBeenCalled();
    finishFinalSave({ success: true });
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
});

test('failed final save keeps answers available for retry', async () => {
    (postRequest as jest.Mock)
        .mockResolvedValueOnce({ success: true, diceResultId: 1 })
        .mockResolvedValueOnce({ error: 'Save failed' });
    const finished = jest.fn();
    await reachFirstSave(false, finished);
    await screen.findByText(/Compared to the first dice roll/);
    const answers = await screen.findAllByRole('textbox');
    answers.forEach((answer, index) => fireEvent.change(answer, { target: { value: `Final response ${index}` } }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(postRequest).toHaveBeenCalledTimes(2));
    expect(finished).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Final response 0')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled();
    (postRequest as jest.Mock).mockResolvedValueOnce({ success: true });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect((postRequest as jest.Mock).mock.calls[1][1]).toEqual((postRequest as jest.Mock).mock.calls[2][1]);
});

test('a timeout offers continue without waiting indefinitely', async () => {
    (postRequest as jest.Mock).mockResolvedValueOnce({ success: true, diceResultId: 1 })
        .mockImplementationOnce(() => new Promise(() => {}));
    const finished = jest.fn();
    await reachFirstSave(false, finished);
    await screen.findByText(/Compared to the first dice roll/);
    jest.useFakeTimers();
    try {
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await act(async () => { jest.advanceTimersByTime(15000); await Promise.resolve(); });
        expect(finished).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));
        expect(finished).toHaveBeenCalledTimes(1);
    } finally {
        jest.useRealTimers();
    }
});
