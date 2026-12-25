import hashlib
import io
import os
import re
import base64
import subprocess
import tempfile
from collections import OrderedDict
from typing import List, Optional

import edge_tts
import httpx
from bs4 import BeautifulSoup
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel
from pypdf import PdfReader

# Optional OCR / PDF backends
try:
    import pytesseract  # type: ignore
except ImportError:
    pytesseract = None

try:
    from rapidocr_onnxruntime import RapidOCR  # type: ignore
    _rapid_ocr = RapidOCR()
except Exception:
    _rapid_ocr = None

try:
    from gtts import gTTS  # type: ignore
except ImportError:
    gTTS = None


app = FastAPI(title="Vaani — Indian English AI Reader")


def _load_dotenv(path: str = ".env") -> None:
    """Load key=value pairs from .env into os.environ if not already set."""
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8") as fh:
        for raw_line in fh:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


_load_dotenv()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Simple in-memory LRU cache for synthesized audio (up to 150 lines)
AUDIO_CACHE: OrderedDict[str, bytes] = OrderedDict()
MAX_CACHE_ITEMS = 150

INDIAN_VOICES = [
    {
        "id": "en-IN-NeerjaNeural",
        "name": "Neerja",
        "gender": "Female",
        "description": "Natural Indian English (Female)",
    },
    {
        "id": "en-IN-PrabhatNeural",
        "name": "Prabhat",
        "gender": "Male",
        "description": "Natural Indian English (Male)",
    },
    {
        "id": "en-IN-NeerjaExpressiveNeural",
        "name": "Neerja Expressive",
        "gender": "Female",
        "description": "Expressive Indian English (Female)",
    },
]

OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openrouter/free")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


def split_into_lines(text: str, page: Optional[int] = None) -> List[dict]:
    """Split raw text into clean, readable sentences/lines suitable for TTS and AI explanation."""
    if not text:
        return []

    # Normalize whitespace while preserving paragraph breaks
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n+", text) if p.strip()]

    lines: List[dict] = []
    for p_idx, para in enumerate(paragraphs):
        # Collapse single newlines inside a paragraph
        clean_para = re.sub(r"\s+", " ", para).strip()
        if not clean_para:
            continue

        # Split on sentence boundaries (. ! ?) followed by space and uppercase/quote/digit
        raw_sentences = re.split(r'(?<=[.!?])\s+(?=[A-Z0-9"“\'(\[])', clean_para)
        for sent in raw_sentences:
            s = sent.strip()
            if not s:
                continue
            # If a single sentence is very long (>280 chars), split further on semicolons or commas near midpoint
            if len(s) > 280:
                sub_parts = re.split(r"(?<=[;:])\s+", s)
                for part in sub_parts:
                    part = part.strip()
                    if part:
                        lines.append({"text": part, "page": page, "paragraph": p_idx})
            else:
                lines.append({"text": s, "page": page, "paragraph": p_idx})

    return lines


def _extract_text_with_local_ocr(image_bytes: bytes) -> Optional[str]:
    """Try local OCR libraries (RapidOCR, pytesseract, or built-in Windows OCR) without any API key."""
    if _rapid_ocr is not None:
        try:
            result, _ = _rapid_ocr(image_bytes)
            if result:
                return "\n".join(item[1] for item in result if len(item) >= 2 and item[1].strip())
        except Exception:
            pass

    if pytesseract is not None:
        try:
            img = Image.open(io.BytesIO(image_bytes))
            text = pytesseract.image_to_string(img, lang="eng")
            if text and text.strip():
                return text.strip()
        except Exception:
            pass

    # Built-in Windows 10/11 OCR (zero external dependencies, zero API key)
    win_ocr_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "win_ocr.ps1")
    if os.name == "nt" and os.path.exists(win_ocr_script):
        tmp_path = None
        try:
            img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            # Upscale small images slightly so OCR reads them more cleanly
            if img.width < 800:
                scale = max(2, 800 // max(1, img.width))
                img = img.resize((img.width * scale, img.height * scale), Image.Resampling.LANCZOS)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
                tmp_path = tmp.name
            img.save(tmp_path, format="PNG")
            proc = subprocess.run(
                [
                    "powershell",
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    win_ocr_script,
                    tmp_path,
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=20,
            )
            if proc.returncode == 0 and proc.stdout and proc.stdout.strip():
                return proc.stdout.strip()
        except Exception:
            pass
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass

    return None


async def _extract_text_with_vision(image_bytes: bytes, mime_type: str, api_key: str) -> str:
    """Use OpenRouter Vision to accurately transcribe text from a photo or scanned page."""
    b64 = base64.b64encode(image_bytes).decode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:8000",
        "X-Title": "VAANI Indian English AI Reader",
    }
    payload = {
        "model": OPENROUTER_MODEL,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            "Extract all readable English text from this image cleanly, preserving "
                            "reading order and paragraphs. Do not add commentary or markdown fences."
                        ),
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                    },
                ],
            }
        ],
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(OPENROUTER_URL, headers=headers, json=payload)
        if resp.status_code != 200:
            detail = resp.text[:300]
            raise HTTPException(status_code=resp.status_code, detail=f"OpenRouter Vision OCR error: {detail}")
        data = resp.json()
        try:
            return data["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError):
            return ""


class TextExtractRequest(BaseModel):
    text: str
    title: Optional[str] = "Pasted Text"


class UrlExtractRequest(BaseModel):
    url: str


class TTSRequest(BaseModel):
    text: str
    voice: str = "en-IN-NeerjaNeural"


class ExplainRequest(BaseModel):
    line: str
    prev_line: Optional[str] = ""
    next_line: Optional[str] = ""
    question: Optional[str] = ""
    api_key: Optional[str] = ""


@app.get("/api/voices")
async def get_voices():
    return {"voices": INDIAN_VOICES}


@app.get("/api/config")
async def get_config():
    return {"has_server_key": bool(os.getenv("OPENROUTER_API_KEY", "").strip())}


@app.post("/api/extract/text")
async def extract_text(req: TextExtractRequest):
    lines = split_into_lines(req.text)
    if not lines:
        raise HTTPException(status_code=400, detail="No readable text found.")
    return {"title": req.title or "Pasted Text", "source_type": "text", "lines": lines}


@app.post("/api/extract/pdf")
async def extract_pdf(file: UploadFile = File(...), api_key: str = Form(default="")):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid .pdf file.")

    raw_bytes = await file.read()
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read PDF: {exc}")

    all_lines: List[dict] = []
    ocr_pages = 0
    resolved_key = (api_key or os.getenv("OPENROUTER_API_KEY", "")).strip()

    for idx, page in enumerate(reader.pages, start=1):
        page_text = page.extract_text() or ""
        if page_text.strip():
            all_lines.extend(split_into_lines(page_text, page=idx))
        else:
            # Scanned PDF page: try extracting embedded images for OCR
            for img_file in getattr(page, "images", []):
                ocr_text = _extract_text_with_local_ocr(img_file.data)
                if not ocr_text and resolved_key:
                    try:
                        ocr_text = await _extract_text_with_vision(img_file.data, "image/png", resolved_key)
                    except Exception:
                        ocr_text = None
                if ocr_text:
                    ocr_pages += 1
                    all_lines.extend(split_into_lines(ocr_text, page=idx))

    if not all_lines:
        raise HTTPException(
            status_code=422,
            detail=(
                "No selectable text was found in this PDF. If it is a scanned PDF, "
                "add your OpenRouter API key in Settings so it can OCR scanned pages."
            ),
        )

    return {
        "title": file.filename,
        "source_type": "pdf",
        "page_count": len(reader.pages),
        "ocr_pages": ocr_pages,
        "lines": all_lines,
    }


@app.post("/api/extract/image")
async def extract_image(file: UploadFile = File(...), api_key: str = Form(default="")):
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty image file.")

    # Validate & normalize image with Pillow
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img_format = (img.format or "PNG").lower()
        mime_type = f"image/{'jpeg' if img_format == 'jpg' else img_format}"
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}")

    # 1. Try local Python OCR first
    extracted = _extract_text_with_local_ocr(raw_bytes)
    ocr_engine = "local"

    # 2. Fall back to OpenRouter Vision if local OCR isn't installed or returned empty
    if not extracted:
        resolved_key = (api_key or os.getenv("OPENROUTER_API_KEY", "")).strip()
        if not resolved_key:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Local OCR engine is not available for this image. "
                    "Please enter your OpenRouter API key in Settings to extract text from photos."
                ),
            )
        extracted = await _extract_text_with_vision(raw_bytes, mime_type, resolved_key)
        ocr_engine = "openrouter-vision"

    lines = split_into_lines(extracted or "")
    if not lines:
        raise HTTPException(status_code=422, detail="Could not detect any readable text in this image.")

    return {
        "title": file.filename or "Uploaded Image",
        "source_type": "image",
        "ocr_engine": ocr_engine,
        "lines": lines,
    }


@app.post("/api/extract/url")
async def extract_url(req: UrlExtractRequest):
    url = req.url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url

    try:
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            resp = await client.get(url, headers={"User-Agent": "Mozilla/5.0"})
            resp.raise_for_status()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to fetch URL: {exc}")

    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript", "nav", "footer", "header", "aside"]):
        tag.decompose()

    title = soup.title.string.strip() if soup.title and soup.title.string else url
    article = soup.find("article") or soup.find("main") or soup.body
    raw_text = article.get_text("\n") if article else soup.get_text("\n")

    lines = split_into_lines(raw_text)
    if not lines:
        raise HTTPException(status_code=422, detail="No readable article text found on that page.")

    return {"title": title, "source_type": "url", "lines": lines}


@app.post("/api/tts")
async def synthesize_tts(req: TTSRequest):
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text cannot be empty.")

    valid_ids = {v["id"] for v in INDIAN_VOICES}
    voice = req.voice if req.voice in valid_ids else "en-IN-NeerjaNeural"

    cache_key = hashlib.sha256(f"{voice}::{text}".encode("utf-8")).hexdigest()
    if cache_key in AUDIO_CACHE:
        AUDIO_CACHE.move_to_end(cache_key)
        return Response(content=AUDIO_CACHE[cache_key], media_type="audio/mpeg")

    audio_bytes = b""
    try:
        communicate = edge_tts.Communicate(text=text, voice=voice)
        buf = io.BytesIO()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                buf.write(chunk["data"])
        audio_bytes = buf.getvalue()
    except Exception as edge_err:
        if gTTS is not None:
            buf = io.BytesIO()
            tts = gTTS(text=text, lang="en", tld="co.in")
            tts.write_to_fp(buf)
            audio_bytes = buf.getvalue()
        else:
            raise HTTPException(status_code=502, detail=f"TTS synthesis failed: {edge_err}")

    if not audio_bytes:
        raise HTTPException(status_code=502, detail="TTS engine returned empty audio.")

    AUDIO_CACHE[cache_key] = audio_bytes
    if len(AUDIO_CACHE) > MAX_CACHE_ITEMS:
        AUDIO_CACHE.popitem(last=False)

    return Response(content=audio_bytes, media_type="audio/mpeg")


def _local_fallback_explanation(line: str, warning: str) -> dict:
    """Provide a graceful non-blocking fallback when the OpenRouter API key is missing or fails."""
    words = re.findall(r"[A-Za-z0-9'-]+", line)
    long_words = sorted({w.strip(".,!?;:\"'()") for w in words if len(w) >= 8}, key=len, reverse=True)[:5]
    terms_text = ", ".join(long_words) if long_words else "None"
    explanation = (
        f"**Paused Line**: {line}\n\n"
        f"**Word Count**: {len(words)} words · **Notable Terms**: {terms_text}\n\n"
        f"**Note**: {warning} Playback and speed controls continue normally."
    )
    return {"explanation": explanation, "line": line, "fallback": True}


@app.post("/api/ai/explain")
async def explain_line(req: ExplainRequest):
    line = (req.line or "").strip()
    if not line:
        raise HTTPException(status_code=400, detail="No line provided to explain.")

    api_key = (req.api_key or os.getenv("OPENROUTER_API_KEY", "")).strip()
    if not api_key:
        return _local_fallback_explanation(
            line,
            "No OpenRouter API key is configured. Add one in 'OpenRouter API Key' for full AI explanations.",
        )

    context_parts = []
    if req.prev_line:
        context_parts.append(f"Previous line: {req.prev_line}")
    context_parts.append(f"Paused line: {line}")
    if req.next_line:
        context_parts.append(f"Next line: {req.next_line}")
    context_block = "\n".join(context_parts)

    if req.question and req.question.strip():
        prompt = (
            f"You are a helpful reading tutor explaining a line from a document.\n\n"
            f"{context_block}\n\n"
            f"User's question about the paused line: {req.question.strip()}\n\n"
            f"Answer clearly and concisely in plain English."
        )
    else:
        prompt = (
            f"You are a helpful reading tutor. The user paused while listening to this line:\n\n"
            f"{context_block}\n\n"
            f"Give a clear, concise breakdown of the paused line using these exact sections:\n"
            f"1. **Meaning**: Explain what this line means in simple, everyday English (1-2 sentences).\n"
            f"2. **Key Terms**: Briefly define any difficult words, idioms, or concepts in the line (or say 'None' if straightforward).\n"
            f"3. **Why It Matters**: How this line connects to the surrounding context (1 sentence)."
        )

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:8000",
        "X-Title": "VAANI Indian English AI Reader",
    }
    payload = {
        "model": OPENROUTER_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 450,
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(OPENROUTER_URL, headers=headers, json=payload)
    except Exception as exc:
        return _local_fallback_explanation(line, f"Could not reach OpenRouter ({exc}).")

    if resp.status_code != 200:
        err_msg = resp.text[:200]
        try:
            err_json = resp.json()
            err_msg = err_json.get("error", {}).get("message", err_msg)
        except Exception:
            pass
        return _local_fallback_explanation(line, f"OpenRouter API key/request issue ({resp.status_code}: {err_msg}).")

    data = resp.json()
    try:
        explanation = data["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError, TypeError):
        return _local_fallback_explanation(line, "Unexpected response from OpenRouter API.")

    return {"explanation": explanation, "line": line, "fallback": False}


# Serve frontend static files at root (works identically for web and Capacitor webDir="static")
os.makedirs("static", exist_ok=True)
app.mount("/", StaticFiles(directory="static", html=True), name="static")
