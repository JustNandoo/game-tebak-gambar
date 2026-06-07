const questions = [
  {
    answer: "mobil",
    image: "static/img/mobil.svg",
  },
  {
    answer: "apel",
    image: "static/img/apel.svg",
  },
  {
    answer: "rumah",
    image: "static/img/rumah.svg",
  },
  {
    answer: "roket",
    image: "static/img/roket.svg",
  },
  {
    answer: "sepeda",
    image: "static/img/sepeda.svg",
  },
];

const state = {
  current: 0,
  results: Array(questions.length).fill(null),
  locked: false,
  stream: null,
  recorder: null,
};

const el = {
  trueCount: document.querySelector("#trueCount"),
  falseCount: document.querySelector("#falseCount"),
  pointCount: document.querySelector("#pointCount"),
  roundList: document.querySelector("#roundList"),
  questionNumber: document.querySelector("#questionNumber"),
  questionTitle: document.querySelector("#questionTitle"),
  questionImage: document.querySelector("#questionImage"),
  spokenText: document.querySelector("#spokenText"),
  answerStatus: document.querySelector("#answerStatus"),
  micButton: document.querySelector("#micButton"),
  resetButton: document.querySelector("#resetButton"),
  resultPanel: document.querySelector("#resultPanel"),
  finalScore: document.querySelector("#finalScore"),
  finalDetail: document.querySelector("#finalDetail"),
  fallbackBox: document.querySelector("#fallbackBox"),
  textAnswer: document.querySelector("#textAnswer"),
  submitText: document.querySelector("#submitText"),
};

class WavRecorder {
  constructor(stream) {
    this.stream = stream;
    this.audioContext = null;
    this.source = null;
    this.processor = null;
    this.chunks = [];
    this.sampleRate = 44100;
  }

  async start() {
    this.audioContext = new AudioContext();
    this.sampleRate = this.audioContext.sampleRate;
    this.source = this.audioContext.createMediaStreamSource(this.stream);
    this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (event) => {
      this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
    };
    this.source.connect(this.processor);
    this.processor.connect(this.audioContext.destination);
  }

  async stop() {
    if (this.processor) this.processor.disconnect();
    if (this.source) this.source.disconnect();
    if (this.audioContext) await this.audioContext.close();
    return encodeWav(this.chunks, this.sampleRate);
  }
}

function encodeWav(chunks, sampleRate) {
  const samples = flattenSamples(chunks);
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (const sample of samples) {
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([view], { type: "audio/wav" });
}

function flattenSamples(chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const samples = new Float32Array(length);
  let offset = 0;
  chunks.forEach((chunk) => {
    samples.set(chunk, offset);
    offset += chunk.length;
  });
  return samples;
}

function writeString(view, offset, text) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function totals() {
  const trueTotal = state.results.filter((result) => result === true).length;
  const falseTotal = state.results.filter((result) => result === false).length;
  return { trueTotal, falseTotal };
}

function renderRounds() {
  el.roundList.innerHTML = "";
  questions.forEach((question, index) => {
    const item = document.createElement("li");
    const result = state.results[index];
    item.className = [
      index === state.current && result === null ? "active" : "",
      result === true ? "true" : "",
      result === false ? "false" : "",
    ].filter(Boolean).join(" ");
    item.innerHTML = `<span>Soal ${index + 1}</span><strong>${result === null ? "-" : result ? "TRUE" : "FALSE"}</strong>`;
    el.roundList.append(item);
  });
}

function renderScore() {
  const { trueTotal, falseTotal } = totals();
  el.trueCount.textContent = trueTotal;
  el.falseCount.textContent = falseTotal;
  el.pointCount.textContent = `${trueTotal}/${questions.length}`;
}

function renderQuestion() {
  const question = questions[state.current];
  el.questionNumber.textContent = `Soal ${state.current + 1} dari ${questions.length}`;
  el.questionTitle.textContent = "Ucapkan nama gambar";
  el.questionImage.src = question.image;
  el.questionImage.alt = `Gambar ${question.answer}`;
  el.spokenText.textContent = "Belum ada jawaban";
  setStatus("waiting", "MENUNGGU");
  el.textAnswer.value = "";
  el.resultPanel.hidden = true;
  state.locked = false;
  renderRounds();
  renderScore();
}

function setStatus(type, text) {
  el.answerStatus.className = `status-badge ${type}`;
  el.answerStatus.textContent = text;
}

function showFinalResult() {
  const { trueTotal, falseTotal } = totals();
  el.finalScore.textContent = `${trueTotal} dari ${questions.length} benar`;
  el.finalDetail.textContent = `TRUE ${trueTotal}, FALSE ${falseTotal}`;
  el.resultPanel.hidden = false;
  el.questionTitle.textContent = "Permainan selesai";
  state.locked = true;
}

function moveNext() {
  if (state.current < questions.length - 1) {
    state.current += 1;
    renderQuestion();
    return;
  }

  renderRounds();
  renderScore();
  showFinalResult();
}

function applyResult(result) {
  state.results[state.current] = result.correct;
  state.locked = true;
  el.spokenText.textContent = result.transcript || "Tidak terdengar";
  setStatus(result.correct ? "true" : "false", result.status);
  renderRounds();
  renderScore();
  window.setTimeout(moveNext, 950);
}

async function sendAudioAnswer(wavBlob) {
  const formData = new FormData();
  formData.append("questionIndex", String(state.current));
  formData.append("audio", wavBlob, "jawaban.wav");

  const response = await fetch("/api/answer", {
    method: "POST",
    body: formData,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Audio gagal diproses Python");
  applyResult(payload);
}

async function sendTextAnswer(text) {
  if (state.locked) return;
  const response = await fetch("/api/check-text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      questionIndex: state.current,
      text,
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Jawaban gagal diproses Python");
  applyResult(payload);
}

async function startVoiceAnswer() {
  if (state.locked) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    el.fallbackBox.hidden = false;
    setStatus("waiting", "KETIK");
    return;
  }

  try {
    if (!state.stream) {
      state.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    state.recorder = new WavRecorder(state.stream);
    await state.recorder.start();
    el.micButton.classList.add("listening");
    el.micButton.querySelector("span").textContent = "Berhenti & Proses";
    setStatus("waiting", "MEREKAM");
  } catch (error) {
    el.fallbackBox.hidden = false;
    setStatus("waiting", "KETIK");
    el.spokenText.textContent = error.message;
  }
}

async function stopVoiceAnswer() {
  try {
    el.micButton.classList.remove("listening");
    el.micButton.querySelector("span").textContent = "Memproses di Python";
    setStatus("waiting", "PROSES");
    const wavBlob = await state.recorder.stop();
    state.recorder = null;
    await sendAudioAnswer(wavBlob);
  } catch (error) {
    el.fallbackBox.hidden = false;
    setStatus("false", "ERROR");
    el.spokenText.textContent = error.message;
    state.recorder = null;
  } finally {
    el.micButton.classList.remove("listening");
    el.micButton.querySelector("span").textContent = "Jawab dengan Suara";
  }
}

el.micButton.addEventListener("click", async () => {
  if (state.recorder) {
    await stopVoiceAnswer();
    return;
  }

  await startVoiceAnswer();
});

el.resetButton.addEventListener("click", () => {
  state.current = 0;
  state.results = Array(questions.length).fill(null);
  state.locked = false;
  renderQuestion();
});

el.submitText.addEventListener("click", async () => {
  try {
    await sendTextAnswer(el.textAnswer.value);
  } catch (error) {
    setStatus("false", "ERROR");
    el.spokenText.textContent = error.message;
  }
});

el.textAnswer.addEventListener("keydown", async (event) => {
  if (event.key !== "Enter") return;
  try {
    await sendTextAnswer(el.textAnswer.value);
  } catch (error) {
    setStatus("false", "ERROR");
    el.spokenText.textContent = error.message;
  }
});

renderQuestion();
