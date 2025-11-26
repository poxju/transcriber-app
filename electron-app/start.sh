#!/bin/bash
# Start script for TranscribePro Electron app

cd "$(dirname "$0")"

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

# Check if Python script exists
if [ ! -f "../transcribe.py" ]; then
    echo "Error: transcribe.py not found in parent directory"
    exit 1
fi

# Start Electron
echo "Starting TranscribePro..."
npm start

