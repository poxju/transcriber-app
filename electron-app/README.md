# TranscribePro - Electron UI

A modern Electron-based user interface for the Video Transcription tool.

## Features

- 🎨 Modern, dark-mode enabled UI
- 📁 Drag & drop file upload
- ⚙️ Configurable transcription settings
- 👥 Speaker diarization support
- 📝 Real-time transcription progress
- 💾 Export transcriptions (TXT)
- 📋 Copy to clipboard
- 🎯 Speaker name customization

## Installation

1. Install Electron dependencies:
```bash
cd electron-app
npm install
```

2. Make sure the Python bridge script (`electron_bridge.py`) is in the parent directory and all Python dependencies are installed.

## Running

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm start
```

## Usage

1. **Select Video File**: Click "Browse files" or drag & drop an MP4 file
2. **Configure Settings**:
   - Choose transcription model (base, small, medium, large)
   - Select speaker diarization method (Hugging Face or Local)
   - Set number of speakers
   - Enable fast mode (optional)
   - Set chunk duration for long videos (optional)
3. **Transcribe**: Click the "Transcribe" button
4. **View Results**: Transcription appears in the results panel
5. **Edit & Export**:
   - Customize speaker names
   - Toggle timestamps on/off
   - Copy to clipboard
   - Download as TXT file

## Requirements

- Node.js (v16 or higher)
- Python 3.8+ with all dependencies from `requirements.txt`
- FFmpeg installed and in PATH

## Project Structure

```
electron-app/
├── main.js          # Electron main process
├── preload.js      # Secure IPC bridge
├── renderer.js     # UI logic and event handlers
├── index.html      # UI template
├── package.json    # Node.js dependencies
└── README.md       # This file
```

## Notes

- The Electron app calls the Python bridge script (`electron_bridge.py`) which uses the refactored transcription system
- Output files (TXT, DOCX) are saved in the same directory as the input video
- The UI shows real-time progress from the Python script output

