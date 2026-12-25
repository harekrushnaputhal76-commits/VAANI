# VAANI — Indian English AI Reader

A minimalist web application that reads PDFs, photos, pasted text, and web pages aloud in an **Indian English accent**, with live speed control, click-to-read on any line, and instant **OpenRouter AI** line explanations whenever you pause.

## Features

- **Indian-Accent English TTS**: Powered by `edge-tts` (`en-IN-NeerjaNeural`, `en-IN-PrabhatNeural`, `en-IN-NeerjaExpressiveNeural`) with in-memory caching and optional `gTTS` (`tld="co.in"`) fallback.
- **Play / Pause Anywhere & Click-to-Read**: Click any line to jump playback directly there, or pause mid-sentence and resume from the exact position.
- **Live Speed Control**: Adjust playback speed from `0.50x` to `2.50x` using the slider or quick preset buttons (`0.75x`, `1x`, `1.25x`, `1.5x`, `2x`).
- **Pause-to-Explain AI Tutor**: Automatically explains the paused line (Meaning, Key Terms, Why It Matters) using OpenRouter (`openrouter/free` by default), with follow-up Q&A and an **Auto on pause** toggle.
- **Multiple Input Sources**:
  - **PDF**: Text extraction via `pypdf` (with OCR fallback for scanned pages).
  - **Photos / Images**: Text extraction via local OCR (`rapidocr_onnxruntime` / `pytesseract` if installed) or Gemini Vision.
  - **Paste Text** & **Web Page URL**: Clean article extraction via `httpx` + `beautifulsoup4`.
- **Monochrome UI**: Distraction-free, strictly black-and-white interface with keyboard shortcuts (`Space` to play/pause, `↑`/`↓` to navigate lines, `E` to explain).

## Tech Stack

- **Backend**: Python, FastAPI, Uvicorn, `edge-tts`, `pypdf`, `Pillow`, `httpx`, `beautifulsoup4`
- **Frontend**: Vanilla HTML5, CSS3, JavaScript
- **AI**: OpenRouter API (`https://openrouter.ai/api/v1/chat/completions`)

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

3. **Configure your OpenRouter API Key (optional on server)**
   ```bash
   cp .env.example .env
   # Add your key from https://openrouter.ai/keys to .env as OPENROUTER_API_KEY
   ```
   *(Alternatively, you can enter your API key directly in the web UI via the **OpenRouter API Key** button.)*

4. **Start the server**
   ```bash
   python -m uvicorn app:app --host 127.0.0.1 --port 8000
   ```

5. Open **http://localhost:8000** in your browser.

## Build Android APK (Capacitor)

The `static/` folder is configured as Capacitor's `webDir` (`capacitor.config.json`).

1. Install **Node.js (LTS)** and **Android Studio** (JDK 21 is already compatible).
2. Install Capacitor dependencies and add the Android project:
   ```bash
   npm install
   npx cap add android
   npx cap sync android
   ```
3. Open in Android Studio to build the signed/debug APK:
   ```bash
   npx cap open android
   ```
   Or build directly via Gradle inside `android/`:
   ```bash
   cd android && ./gradlew assembleDebug
   ```
4. Inside the Android app, open **OpenRouter API Key** in the top bar and set **Backend Server URL** to your running FastAPI server (e.g. `http://<YOUR_PC_LAN_IP>:8000` or your deployed HTTPS URL; start uvicorn with `--host 0.0.0.0 --port 8000` for LAN access).
