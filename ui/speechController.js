import {
  getGoogleTtsVoices,
  getHebrewVoices,
  getPreferredHebrewVoice,
  onVoicesChanged,
  speakHebrew,
  stopSpeech,
} from "../services/speechService.js";

/** Coordinates voice selection and speech controls. */
export function createSpeechController({ elements, state, reader }) {
  let runId = 0; // invalidates a running read-along when stopped or restarted

  /** Inserts an available voice into an HTML select. */
  function appendSelectOption(select, value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }

  /** Loads available voices and restores the user's selection. */
  async function initializeVoiceSelector() {
    const browserVoices = getHebrewVoices();
    const googleVoices = await getGoogleTtsVoices();
    const preferredVoice = getPreferredHebrewVoice();
    const defaultSystemVoice =
      browserVoices.find((voice) => voice.default) || preferredVoice || null;
    const previousSelection =
      state.settings.voiceURI || defaultSystemVoice?.voiceURI || "";

    elements.voiceSelect.replaceChildren();

    if (defaultSystemVoice) {
      appendSelectOption(
        elements.voiceSelect,
        defaultSystemVoice.voiceURI,
        `${defaultSystemVoice.name} · system (default)`,
      );
    }

    browserVoices
      .filter((voice) => voice.voiceURI !== defaultSystemVoice?.voiceURI)
      .forEach((voice) => {
        appendSelectOption(
          elements.voiceSelect,
          voice.voiceURI,
          `${voice.name} · system`,
        );
      });

    googleVoices.forEach((voice) => {
      appendSelectOption(
        elements.voiceSelect,
        voice.voiceURI,
        `${voice.name} · ${voice.gender}`,
      );
    });

    if (!browserVoices.length && !googleVoices.length) {
      appendSelectOption(
        elements.voiceSelect,
        "",
        "System Hebrew voice (default)",
      );
    }

    const availableValues = [...elements.voiceSelect.options].map(
      (option) => option.value,
    );

    elements.voiceSelect.value = availableValues.includes(previousSelection)
      ? previousSelection
      : defaultSystemVoice?.voiceURI || availableValues[0] || "";
  }

  /** Speaks Hebrew using the selected voice and playback speed. */
  async function speak(text) {
    return speakHebrew(
      text,
      Number(elements.speechRate.value),
      elements.voiceSelect.value,
    );
  }

  /** Stops reading but keeps the highlighted position, so Resume can continue from it. */
  function stop() {
    runId += 1;
    stopSpeech();
    showReading(false);
  }

  /** Lights up the Read button while the read-along is running. */
  function showReading(active) {
    elements.speakButton.setAttribute("aria-pressed", String(active));
    elements.speakButton.classList.toggle("is-reading", active);
  }

  /**
   * Reads the text sentence by sentence from a position, highlighting the current
   * sentence. Stopping leaves the highlight on the interrupted sentence.
   */
  async function readFrom(index, offset = 0) {
    if (!elements.editableText.value.trim()) return;
    reader.setReaderMode("reader"); // sentences exist only in the clickable view
    const sentences = reader.getSentences();
    const run = ++runId;
    showReading(true);
    // Mark the starting point first so a stale or out-of-range mark cannot survive.
    if (index >= sentences.length) { index = 0; offset = 0; }

    try {
      for (let i = index; i < sentences.length; i += 1) {
        const text = (i === index ? sentences[i].slice(offset) : sentences[i]).trim();
        if (!/[\p{L}\p{N}]/u.test(text)) continue; // skip line breaks and bare punctuation
        reader.markReadingPosition(i, i === index ? offset : 0, { scroll: true });
        const result = await speak(text);
        // Stopped, restarted, or the text was replaced while this sentence was playing.
        if (run !== runId || result.provider === "stopped" || reader.getSentences() !== sentences) return;
      }
      if (run === runId) reader.markReadingPosition(null); // finished: clear the highlight
    } finally {
      // A newer read-along (or stop()) owns the button; only the current run may release it.
      if (run === runId) showReading(false);
    }
  }

  /** Continues from the marked or interrupted sentence, or from the start. */
  function resume() {
    reader.setReaderMode("reader"); // re-renders the text first, which drops a mark left over from another text
    return readFrom(state.speechMark?.index ?? 0, state.speechMark?.offset ?? 0);
  }

  /** Refreshes the voice list when the browser registry changes. */
  function watchVoiceChanges() {
    onVoicesChanged(initializeVoiceSelector);
  }

  return {
    initializeVoiceSelector,
    speak,
    readFrom,
    resume,
    stop,
    watchVoiceChanges,
  };
}
