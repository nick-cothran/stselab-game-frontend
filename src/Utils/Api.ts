// Handle communications to outside applications here such as the backend and potentially R script.
export const getBackendUrl = () => {
  // this will handle automatically switching to the deployed backend in a production environment.
  if (process.env.NODE_ENV === "production") {
    return process.env.REACT_APP_BACKEND_URL || "";
  } else {
    // when running locally can switch between these two lines to test locally or against deployed backend
    return "http://127.0.0.1:5000/";
    // return 'https://stselab-games-backend.azurewebsites.net/';
  }
};

export const REQUEST_TIMEOUT_MS = 45000;

export class RequestTimeoutError extends Error {
  constructor() {
    super('The request timed out. It may still have completed on the server.');
    this.name = 'RequestTimeoutError';
  }
}

const requestJson = async (endpoint: string, options: RequestInit, signal?: AbortSignal) => {
  if (signal?.aborted)
    throw new DOMException("Request cancelled", "AbortError");
  // Polling and other callers with their own cancellation retain their own budget.
  const controller = signal ? undefined : new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = controller && new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new RequestTimeoutError()); }, REQUEST_TIMEOUT_MS);
  });
  const execute = async () => {
    const response = await fetch(getBackendUrl() + endpoint, {
      ...options,
      signal: signal || controller?.signal,
    });
    const data = await response.json();
    if (signal?.aborted)
      throw new DOMException("Request cancelled", "AbortError");
    return data;
  };
  try {
    return await (timeout ? Promise.race([execute(), timeout]) : execute());
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export const getRequest = (endpoint: string) => requestJson(endpoint, {});

export const postRequest = (endpoint: string, payload: string, signal?: AbortSignal) =>
  requestJson(endpoint, {
    method: "POST",
    headers: { Accept: "*/*", "Content-Type": "application/json" },
    body: payload,
  }, signal);

// Whenever Host advances session this function can be called. setAdvancingTournmanet is a function call back
// allowing the advance button to be disabled and avoid multiple clicks.
export const advanceSession = async (
  sessionId: number | null,
  expectedRound: number,
  setAdvancingTournament: (val: Boolean) => void,
) => {
  try {
    setAdvancingTournament(true);
    const response = await postRequest(
      "session/advance",
      JSON.stringify({ sessionId, expectedRound }),
    );
    if (!response.success) {
      alert("Could not advance the round. Please wait for the screen to update or try again.");
      console.error(response);
    }
  } catch (error) {
    alert("Could not confirm the round advanced. Please wait for the screen to update or try again.");
    console.error(error);
  } finally {
    setAdvancingTournament(false);
  }
};
