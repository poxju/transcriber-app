#!/usr/bin/env python3
"""
Bridge script for Electron app to use the refactored transcription system.
Accepts JSON input via stdin and outputs JSON progress/results.
"""

import json
import sys
import os
from pathlib import Path
from transcriber import Transcriber
from transcription_strategies import WhisperStrategy, FasterWhisperStrategy, GoogleCloudStrategy


def send_progress(message, progress=None):
    """Send progress update as JSON to stdout."""
    update = {'type': 'progress', 'message': message}
    if progress is not None:
        update['progress'] = progress
    print(json.dumps(update), flush=True)


def main():
    """Main entry point - reads JSON from stdin, outputs JSON to stdout."""
    try:
        # Read configuration from stdin
        config_json = sys.stdin.read()
        config = json.loads(config_json)
        
        # Extract configuration
        video_path = config['videoPath']
        mode = config.get('mode', 'whisper')  # 'whisper', 'faster-whisper', 'google-cloud'
        output_mode = config.get('outputMode', 'raw')  # 'raw' or 'fluent'
        output_dir = config.get('outputDir')
        formats = config.get('formats', ['txt', 'docx'])
        
        send_progress(f"Initializing {mode} transcription...", 5)
        
        # Create strategy based on mode
        if mode == 'google-cloud':
            credentials_path = config.get('credentials')
            if not credentials_path or not os.path.exists(credentials_path):
                raise ValueError('Google Cloud credentials not found or invalid')
            
            strategy = GoogleCloudStrategy(
                credentials_path=credentials_path,
                language_code=config.get('language', 'tr-TR'),
                speaker_count=config.get('speakerCount', 2)
            )
        elif mode == 'faster-whisper':
            strategy = FasterWhisperStrategy(
                model_size=config.get('model', 'base'),
                fast_mode=config.get('fast', False),
                language=config.get('language', 'tr'),
                compute_type=config.get('computeType', 'auto'),
                device=config.get('device', 'auto')
            )
        else:  # whisper
            strategy = WhisperStrategy(
                model_size=config.get('model', 'base'),
                fast_mode=config.get('fast', False),
                language=config.get('language', 'tr'),
                device=config.get('device', 'auto')
            )
        
        send_progress("Strategy initialized, starting transcription...", 10)
        
        # Create transcriber
        chunk_duration = config.get('chunkDuration')
        if chunk_duration:
            chunk_duration = chunk_duration * 60.0  # Convert minutes to seconds
        
        transcriber = Transcriber(
            strategy=strategy,
            chunk_duration=chunk_duration
        )
        
        # Process video
        transcriber.process(
            video_path=video_path,
            output_dir=output_dir,
            formats=formats,
            transcription_mode=output_mode
        )
        
        send_progress("Transcription completed successfully!", 100)
        
        # Determine output directory
        if output_dir:
            final_output_dir = output_dir
        else:
            final_output_dir = str(Path(video_path).parent)
        
        # Return success
        result = {
            'success': True,
            'videoPath': video_path,
            'outputDir': final_output_dir
        }
        print(json.dumps(result), flush=True)
        
    except KeyboardInterrupt:
        error_result = {
            'success': False,
            'error': 'Transcription interrupted by user'
        }
        print(json.dumps(error_result), file=sys.stderr, flush=True)
        sys.exit(1)
    except Exception as e:
        error_result = {
            'success': False,
            'error': str(e)
        }
        print(json.dumps(error_result), file=sys.stderr, flush=True)
        sys.exit(1)


if __name__ == '__main__':
    main()

