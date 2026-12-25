# VAANI — Indian English AI Reader

A minimalist black-and-white web application that reads PDFs, photos, pasted text, and web pages aloud in an **Indian English accent**, with live speed control, click-to-read on any line, and instant **Gemini AI** line explanations whenever you pause.

## Features

- **Indian-Accent English TTS**: Powered by `edge-tts` (`en-IN-NeerjaNeural`, `en-IN-PrabhatNeural`, `en-IN-NeerjaExpressiveNeural`) with in-memory caching and optional `gTTS` (`tld="co.in"`) fallback.
- **Play / Pause Anywhere & Click-to-Read**: Click any line to jump playback directly there, or pause mid-sentence and resume from the exact position.
- **Live Speed Control**: Adjust playback speed from `0.50x` to `2.50x` using the slider or quick preset buttons (`0.75x`, `1x`, `1.25x`, `1.5x`, `2x`).
- **Pause-to-Explain AI Tutor**: Automatically explains the paused line (Meaning, Key Terms, Why It Matters) using Google's `gemini-2.5-flash` model, with follow-up Q&A and an **Auto on pause** toggle.
- **Multiple Input Sources**:
  - **PDF**: Text extraction via `pypdf` (with OCR fallback for scanned pages).
  - **Photos / Images**: Text extraction via local OCR (`rapidocr_onnxruntime` / `pytesseract` if installed) or Gemini Vision.
  - **Paste Text** & **Web Page URL**: Clean article extraction via `httpx` + `beautifulsoup4`.
- **Monochrome UI**: Distraction-free, strictly black-and-white interface with keyboard shortcuts (`Space` to play/pause, `↑`/`↓` to navigate lines, `E` to explain).

## Tech Stack

- **Backend**: Python, FastAPI, Uvicorn, `edge-tts`, `pypdf`, `Pillow`, `httpx`, `beautifulsoup4`
- **Frontend**: Vanilla HTML5, CSS3, JavaScript
- **AI**: Google Gemini API (`gemini-2.5-flash`)

## Setup & Run Locally

1. **Clone the repository**
   ```bash
   git clone <your-repo-url>
   cd <repo-folder>
   ```

2. **Install dependencies**
   ```bash
   pip install -r requirements.txt
   ```

3. **Configure your Gemini API Key (optional on server)**
   ```bash
   cp .env.example .env
   # Add your free key from https://aistudio.google.com/apikey to .env
   ```
   *(Alternatively, you can enter your API key directly in the web UI via the **Gemini API Key** button.)*

4. **Start the server**
   ```bash
   python -m uvicorn app:app --host 127.0.0.1 --port 8000
   ```

5. Open **http://localhost:8000** in your browser.
