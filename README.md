# VAANI

VAANI is a free, browser-based study workspace for reading notes, extracting text
from study photos, and finding relevant lines in response to questions.

## Run

Open `index.html` in a modern browser. No install or account is required.

## Use

- Choose a `.txt`, `.md`, `.csv`, or `.json` file to load its text.
- Choose a photo to preview it and extract its text with browser-based OCR.
- Paste or type notes directly into the reading space if you prefer.
- Select a line and choose **Explain this line**, or ask a question about your notes.

Photo OCR loads the free, open-source Tesseract.js library from jsDelivr and
therefore requires an internet connection. Text extraction and question matching
run in the browser; uploaded notes are not sent to a server. The question helper
matches relevant lines and is not a generative AI tutor. PDF and office documents
are not supported yet.