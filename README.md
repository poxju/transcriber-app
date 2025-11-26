# Video Transcription

Drop in a video file, get a text transcript. Uses OpenAI's Whisper model to convert speech to text. Works with multiple languages and can tell apart different speakers in a conversation.

Outputs both `.txt` and `.docx` files with timestamps and speaker labels.

> ⚠️ **This project is still under development.**

## Quick Start

```bash
pip3 install -r requirements.txt
python3 transcribe.py video.mp4
```

## Features

- Transcribe video/audio files to text
- Multiple language support
- Speaker separation (local, Hugging Face, or Google Cloud)
- Export to TXT and DOCX formats
