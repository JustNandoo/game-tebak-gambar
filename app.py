import json
import sys
import tempfile
import unicodedata
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PORT = 8000
VENDOR = ROOT / "vendor"

if VENDOR.exists():
    sys.path.insert(0, str(VENDOR))

QUESTIONS = [
    {
        "answer": "mobil",
        "aliases": ["mobil", "mobill", "mobi", "car"],
    },
    {
        "answer": "apel",
        "aliases": ["apel", "apple", "aple"],
    },
    {
        "answer": "rumah",
        "aliases": ["rumah", "ruma", "house"],
    },
    {
        "answer": "roket",
        "aliases": ["roket", "rocket"],
    },
    {
        "answer": "sepeda",
        "aliases": ["speda", "sepeda", "bike"],
    },
]


def normalize_text(text):
    lowered = unicodedata.normalize("NFD", text.lower())
    without_marks = "".join(char for char in lowered if unicodedata.category(char) != "Mn")
    letters_only = "".join(char if char.isalpha() or char.isspace() else " " for char in without_marks)
    return " ".join(letters_only.split())


def evaluate_answer(question_index, transcript):
    if question_index < 0 or question_index >= len(QUESTIONS):
        raise ValueError("Nomor soal tidak valid")

    question = QUESTIONS[question_index]
    cleaned = normalize_text(transcript)
    correct = any(
        cleaned == normalize_text(alias) or normalize_text(alias) in cleaned
        for alias in question["aliases"]
    )
    return {
        "answer": question["answer"],
        "transcript": transcript,
        "normalized": cleaned,
        "correct": correct,
        "status": "TRUE" if correct else "FALSE",
        "point": 1 if correct else 0,
    }


def speech_to_text(wav_bytes):
    try:
        import speech_recognition as sr
    except ModuleNotFoundError as exc:
        raise RuntimeError(
            "Library SpeechRecognition belum terpasang. Jalankan: "
            "python3 -m pip install -r requirements.txt"
        ) from exc

    recognizer = sr.Recognizer()
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as audio_file:
        audio_file.write(wav_bytes)
        audio_file.flush()

        with sr.AudioFile(audio_file.name) as source:
            audio = recognizer.record(source)

    try:
        return recognizer.recognize_google(audio, language="id-ID")
    except sr.UnknownValueError:
        return ""
    except sr.RequestError as exc:
        raise RuntimeError(f"Layanan speech-to-text tidak bisa diakses: {exc}") from exc


def parse_multipart_form(headers, body):
    content_type = headers.get("Content-Type", "")
    boundary_marker = "boundary="
    if boundary_marker not in content_type:
        raise ValueError("Request audio harus multipart/form-data")

    boundary = content_type.split(boundary_marker, 1)[1].strip().strip('"')
    delimiter = f"--{boundary}".encode("utf-8")
    fields = {}

    for raw_part in body.split(delimiter):
        part = raw_part.strip(b"\r\n")
        if not part or part == b"--":
            continue

        header_blob, separator, value = part.partition(b"\r\n\r\n")
        if not separator:
            continue

        header_text = header_blob.decode("utf-8", errors="replace")
        name = None
        for header_line in header_text.split("\r\n"):
            if not header_line.lower().startswith("content-disposition:"):
                continue

            for item in header_line.split(";"):
                item = item.strip()
                if item.startswith("name="):
                    name = item.split("=", 1)[1].strip('"')

        if name:
            fields[name] = value.rstrip(b"\r\n")

    return fields


class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path == "/api/answer":
            self.handle_audio_answer()
            return

        if self.path == "/api/check-text":
            self.handle_text_answer()
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Endpoint tidak ditemukan")

    def handle_audio_answer(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            form = parse_multipart_form(self.headers, self.rfile.read(length))
            question_index = int(form.get("questionIndex", b"0").decode("utf-8"))
            wav_bytes = form["audio"]
            transcript = speech_to_text(wav_bytes)
            result = evaluate_answer(question_index, transcript)
            self.send_json(result)
        except Exception as exc:
            self.send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)

    def handle_text_answer(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"{}")
            question_index = int(payload.get("questionIndex", 0))
            transcript = str(payload.get("text", ""))
            self.send_json(evaluate_answer(question_index, transcript))
        except Exception as exc:
            self.send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)


def run():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), GameHandler)
    print(f"Aplikasi berjalan di http://127.0.0.1:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    run()
