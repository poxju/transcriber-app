#!/usr/bin/env python3
"""
Turkish Video Transcription with Speaker Diarization
Transcribes Turkish audio from MP4 videos and separates two speakers.
"""

import argparse
import os
import sys
from pathlib import Path
from typing import List, Tuple, Dict, Optional
import tempfile
import time

# Core dependencies (required)
import whisper  # type: ignore
from moviepy.editor import VideoFileClip  # type: ignore
from docx import Document  # type: ignore
from docx.shared import RGBColor  # type: ignore
import librosa  # type: ignore

# Load environment variables from .env file
try:
    from dotenv import load_dotenv  # type: ignore
    load_dotenv()
except ImportError:
    # python-dotenv not installed, skip .env loading
    pass

# Try to import pyannote, but don't fail if not available
try:
    from pyannote.audio import Pipeline  # type: ignore
    PYANNOTE_AVAILABLE = True
except ImportError:
    PYANNOTE_AVAILABLE = False

# Try to import local diarization libraries
try:
    from resemblyzer import VoiceEncoder, preprocess_wav  # type: ignore
    import numpy as np  # type: ignore
    from sklearn.cluster import KMeans  # type: ignore
    LOCAL_DIARIZATION_AVAILABLE = True
except ImportError:
    LOCAL_DIARIZATION_AVAILABLE = False


def normalize_speaker_labels(speaker_segments: List[Tuple[float, float, str]]) -> List[Tuple[float, float, str]]:
    """
    Normalize speaker labels to "Speaker 1", "Speaker 2", etc. based on first appearance.
    
    Args:
        speaker_segments: List of (start, end, speaker_label) tuples
        
    Returns:
        List of (start, end, normalized_speaker_label) tuples
    """
    if not speaker_segments:
        return []
    
    # Create mapping from original speaker IDs to sequential numbers
    speaker_map = {}
    speaker_counter = 1
    
    # First pass: identify unique speakers and create mapping
    for _, _, speaker_label in speaker_segments:
        if speaker_label not in speaker_map:
            speaker_map[speaker_label] = speaker_counter
            speaker_counter += 1
    
    # Second pass: apply normalization
    normalized_segments = []
    for start, end, speaker_label in speaker_segments:
        speaker_num = speaker_map[speaker_label]
        normalized_label = f"Speaker {speaker_num}"
        normalized_segments.append((start, end, normalized_label))
    
    return normalized_segments


class TurkishTranscriber:
    """Main transcription class for Turkish videos with speaker diarization."""
    
    def __init__(self, hf_token: str = None, use_local_diarization: bool = False, whisper_model_size: str = "base", fast_mode: bool = False, chunk_duration: float = None, language: str = "tr"):
        """
        Initialize the transcriber.
        
        Args:
            hf_token: Hugging Face token for accessing pyannote models
            use_local_diarization: If True, use local diarization instead of Hugging Face models
            whisper_model_size: Whisper model size - "base" (fastest), "small" (balanced), "medium" (better), "large" (best)
            fast_mode: If True, use faster transcription settings (slightly lower quality but much faster)
            chunk_duration: Duration in seconds for each chunk (None = no segmentation)
            language: Language code for transcription (e.g., 'tr', 'en', 'auto' for auto-detect)
        """
        self.use_local_diarization = use_local_diarization
        self.whisper_model_size = whisper_model_size
        self.fast_mode = fast_mode
        self.chunk_duration = chunk_duration  # Duration in seconds for each chunk (None = no segmentation)
        self.language = language if language != "auto" else None  # None means auto-detect
        print(f"Status: Loading Whisper model ({whisper_model_size})...")
        print(f"Loading Whisper model ({whisper_model_size})...")
        print(f"  Note: Larger models are more accurate but slower. Options: base, small, medium, large")
        try:
            self.whisper_model = whisper.load_model(whisper_model_size)
        except Exception as e:
            if "SSL" in str(e) or "CERTIFICATE" in str(e).upper():
                print("\n✗ SSL Certificate Error!")
                print("Python can't verify SSL certificates. This is common on macOS.")
                print("\nTo fix this, run one of the following commands:")
                print("  1. Install certificates using certifi:")
                print("     pip3 install --upgrade certifi")
                print("     /Applications/Python\\ 3.12/Install\\ Certificates.command")
                print("  2. Or install certificates manually:")
                print("     python3 -m pip install --upgrade certifi")
                print("     python3 -c \"import ssl; import certifi; print(certifi.where())\"")
                print("\nSee README.md for more troubleshooting steps.")
                raise
            else:
                raise
        
        # Check for Hugging Face token (from argument, .env file, environment, or existing token file)
        # Priority: command line arg > .env file > environment variable > saved token file
        # .env file is loaded at module import time via load_dotenv()
        token = hf_token or os.getenv("HUGGING_FACE_TOKEN") or os.getenv("HF_TOKEN")
        
        # If no token from args/env, try reading from default location
        if not token:
            token_path = Path.home() / ".huggingface" / "token"
            if token_path.exists():
                token = token_path.read_text().strip()
        
        # Check if .env file exists but token wasn't loaded (helpful debug message)
        env_file = Path(".env")
        if not token and env_file.exists():
            print("   💡 .env file found but HUGGING_FACE_TOKEN not set in it.")
            print("      Make sure your .env file contains: HUGGING_FACE_TOKEN=your_token_here")
        
        # Save token to default location for future use (if provided)
        if token and (hf_token or os.getenv("HUGGING_FACE_TOKEN") or os.getenv("HF_TOKEN")):
            token_path = Path.home() / ".huggingface" / "token"
            token_path.parent.mkdir(parents=True, exist_ok=True)
            token_path.write_text(token)
        
        print("\n" + "="*60)
        print("SPEAKER DIARIZATION SETUP")
        print("="*60)
        print(f"Requested method: {'LOCAL (resemblyzer)' if use_local_diarization else 'HUGGING FACE (pyannote.audio)'}")
        print("="*60)
        
        # Use local diarization if requested
        if use_local_diarization:
            if not LOCAL_DIARIZATION_AVAILABLE:
                print("⚠️  Warning: Local diarization dependencies not available.")
                print("   Install with: pip3 install resemblyzer scikit-learn librosa")
                print("   Falling back to Hugging Face diarization...")
                self.diarization_pipeline = None
                self.use_local_diarization = False
            else:
                print("📌 METHOD: Local Speaker Diarization (resemblyzer)")
                print("   ✓ No Hugging Face token required")
                print("   ✓ Works completely offline")
                print("   ✓ Models are already local")
                try:
                    self.voice_encoder = VoiceEncoder()
                    self.diarization_pipeline = "local"  # Marker for local diarization
                    print("   ✓ Local speaker diarization ready")
                except Exception as e:
                    print(f"⚠️  Error loading local diarization: {e}")
                    print("   Falling back to Hugging Face diarization...")
                    self.diarization_pipeline = None
                    self.use_local_diarization = False
        
        # Use Hugging Face diarization if local not requested or failed
        if not self.use_local_diarization:
            if not PYANNOTE_AVAILABLE:
                print("📌 METHOD: None (pyannote.audio not installed)")
                print("⚠️  Warning: pyannote.audio not installed. Speaker diarization disabled.")
                print("   Install with: pip3 install pyannote.audio")
                self.diarization_pipeline = None
            else:
                print("📌 METHOD: Hugging Face Speaker Diarization (pyannote.audio)")
                try:
                    # Try to load pipeline with token (if available)
                    if token:
                        print(f"   ✓ Token found (from {'command line' if hf_token else '.env file or environment'})")
                        print("   📥 Downloading/caching models from Hugging Face...")
                        print("   (Models will be cached locally for offline use after first download)")
                        pipeline_kwargs = {"token": token}
                        self.diarization_pipeline = Pipeline.from_pretrained(
                            "pyannote/speaker-diarization-3.1",
                            **pipeline_kwargs
                        )
                        print("   ✓ Models downloaded and cached locally")
                        print("   ✓ Speaker diarization pipeline ready")
                        print("   ℹ️  Future runs will use cached models (works offline)")
                    else:
                        # Try without token first (may work if models are already cached)
                        print("   ⚠️  No Hugging Face token found.")
                        print("   Checking for token in:")
                        print("     - .env file (HUGGING_FACE_TOKEN=...)")
                        print("     - Environment variables")
                        print("     - Saved token file")
                        print("   Attempting to load from local cache (offline mode)...")
                        print("   (A token is required for first-time download. Get one from: https://huggingface.co/settings/tokens)")
                        try:
                            # Try loading without token - will work if models are already cached locally
                            # Models are automatically cached in ~/.cache/huggingface/ after first download
                            self.diarization_pipeline = Pipeline.from_pretrained(
                                "pyannote/speaker-diarization-3.1"
                            )
                            print("   ✓ Using locally cached models (offline mode)")
                            print("   ✓ Speaker diarization pipeline ready")
                            print("   ℹ️  Running offline with cached models")
                        except Exception as inner_e:
                            # More helpful error message
                            error_str = str(inner_e)
                            if "403" in error_str or "gated" in error_str.lower() or "token" in error_str.lower():
                                print("   ✗ Models not found in local cache and require authentication")
                                print("\n   To download models locally (one-time setup):")
                                print("   1. Create a free Hugging Face account at https://huggingface.co/")
                                print("   2. Accept model terms at:")
                                print("      - https://huggingface.co/pyannote/speaker-diarization-3.1")
                                print("      - https://huggingface.co/pyannote/segmentation-3.0")
                                print("   3. Get a token from https://huggingface.co/settings/tokens")
                                print("   4. Add token to .env file:")
                                print("      cp .env.example .env")
                                print("      # Edit .env: HUGGING_FACE_TOKEN=your_token_here")
                                print("   5. Run again - models will be downloaded and cached locally")
                                print("   6. After first download, you can use models offline")
                                print("\n   OR use --local flag for local diarization (no token needed)")
                                raise ValueError(
                                    "No Hugging Face token provided and models not cached locally.\n"
                                    "Please add your token to .env file for first-time download.\n"
                                    "After download, models will be cached and work offline."
                                )
                            raise
                except Exception as e:
                    error_msg = str(e)
                    if "token" in error_msg.lower() or "authentication" in error_msg.lower() or "403" in error_msg or "gated" in error_msg.lower():
                        print(f"   ✗ Could not load pyannote pipeline: {error_msg}")
                        print("\n   To download models locally (one-time setup):")
                        print("   1. Create a free Hugging Face account at https://huggingface.co/")
                        print("   2. Accept model terms at:")
                        print("      - https://huggingface.co/pyannote/speaker-diarization-3.1")
                        print("      - https://huggingface.co/pyannote/segmentation-3.0")
                        print("   3. Get a token from https://huggingface.co/settings/tokens")
                        print("   4. Add token to .env file (recommended):")
                        print("      cp .env.example .env")
                        print("      # Edit .env: HUGGING_FACE_TOKEN=your_token_here")
                        print("   5. Run again - models will be downloaded and cached")
                        print("   6. After first download, models work offline")
                        print("\n   OR use --local flag for local diarization (no token needed)")
                    else:
                        print(f"   ✗ Could not load pyannote pipeline: {error_msg}")
                    print("\n   ⚠️  Speaker diarization disabled. Transcription will still work without it.")
                    self.diarization_pipeline = None
        
        print("="*60)
        print()
    
    def extract_audio(self, video_path: str, output_path: str = None, video_duration: float = None) -> str:
        """
        Extract audio from MP4 video file with improved quality.
        
        Args:
            video_path: Path to input MP4 file
            output_path: Optional path for output audio file
            
        Returns:
            Path to extracted audio file
        """
        if output_path is None:
            output_path = os.path.join(
                tempfile.gettempdir(),
                f"{Path(video_path).stem}_audio.wav"
            )
        
        print(f"Status: Extracting audio from video file...")
        print(f"Extracting audio from {video_path}...")
        start_time = time.time()
        video = VideoFileClip(video_path)
        if video_duration is None:
            video_duration = video.duration
        
        # Extract with better quality settings
        # Use 16kHz mono as Whisper expects, but with better processing
        video.audio.write_audiofile(
            output_path,
            codec='pcm_s16le',
            ffmpeg_params=[
                '-ar', '16000',  # 16kHz sample rate (Whisper requirement)
                '-ac', '1',      # Mono channel
                '-af', 'highpass=f=80,lowpass=f=8000',  # Filter to reduce noise and improve quality
                '-loglevel', 'error'  # Reduce ffmpeg output
            ],
            logger=None  # Suppress moviepy progress output
        )
        video.close()
        
        elapsed = time.time() - start_time
        print(f"✓ Audio extracted in {elapsed:.1f}s (video duration: {int(video_duration//60)}m {int(video_duration%60)}s)")
        
        return output_path
    
    def split_audio_into_chunks(self, audio_path: str, chunk_duration: float, audio_duration: float = None) -> List[Tuple[str, float, float]]:
        """
        Split audio file into smaller chunks for easier processing.
        
        Args:
            audio_path: Path to audio file
            chunk_duration: Duration of each chunk in seconds
            audio_duration: Optional audio duration (will be calculated if not provided)
            
        Returns:
            List of tuples: (chunk_path, chunk_start_time, chunk_end_time)
        """
        if audio_duration is None:
            try:
                audio_duration = librosa.get_duration(path=audio_path)
            except Exception:
                try:
                    from pydub import AudioSegment  # type: ignore
                    audio = AudioSegment.from_file(audio_path)
                    audio_duration = len(audio) / 1000.0
                except Exception:
                    raise ValueError("Could not determine audio duration")
        
        # If audio is shorter than chunk duration, return single chunk
        if audio_duration <= chunk_duration:
            return [(audio_path, 0.0, audio_duration)]
        
        chunks = []
        num_chunks = int(audio_duration / chunk_duration) + (1 if audio_duration % chunk_duration > 0 else 0)
        
        print(f"  Splitting audio into {num_chunks} chunks ({chunk_duration/60:.1f} minutes each)...")
        
        base_name = Path(audio_path).stem
        temp_dir = tempfile.gettempdir()
        
        try:
            from pydub import AudioSegment  # type: ignore
            audio = AudioSegment.from_file(audio_path)
            
            for i in range(num_chunks):
                start_time = i * chunk_duration
                end_time = min((i + 1) * chunk_duration, audio_duration)
                
                # Extract chunk
                start_ms = int(start_time * 1000)
                end_ms = int(end_time * 1000)
                chunk_audio = audio[start_ms:end_ms]
                
                # Save chunk
                chunk_path = os.path.join(temp_dir, f"{base_name}_chunk_{i:03d}.wav")
                chunk_audio.export(chunk_path, format="wav")
                
                chunks.append((chunk_path, start_time, end_time))
                
                # Show progress
                percentage = int(((i + 1) / num_chunks) * 100)
                if percentage % 25 == 0 or i + 1 == num_chunks:  # Update every 25% or at completion
                    print(f"\r  Status: Splitting audio into chunks... {percentage}%", end='', flush=True)
                print(f"\r  Progress: {percentage}%", end='', flush=True)
            
            print()  # New line after progress
            print(f"✓ Created {len(chunks)} audio chunks")
            
        except ImportError:
            # Fallback: use ffmpeg directly
            print("  Using FFmpeg to split audio...")
            for i in range(num_chunks):
                start_time = i * chunk_duration
                end_time = min((i + 1) * chunk_duration, audio_duration)
                duration = end_time - start_time
                
                chunk_path = os.path.join(temp_dir, f"{base_name}_chunk_{i:03d}.wav")
                
                # Use ffmpeg to extract chunk
                import subprocess
                subprocess.run([
                    'ffmpeg', '-i', audio_path,
                    '-ss', str(start_time),
                    '-t', str(duration),
                    '-ar', '16000',
                    '-ac', '1',
                    '-y',  # Overwrite output file
                    chunk_path
                ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
                
                chunks.append((chunk_path, start_time, end_time))
                
                # Show progress
                percentage = int(((i + 1) / num_chunks) * 100)
                if percentage % 25 == 0 or i + 1 == num_chunks:  # Update every 25% or at completion
                    print(f"\r  Status: Splitting audio into chunks... {percentage}%", end='', flush=True)
                print(f"\r  Progress: {percentage}%", end='', flush=True)
            
            print()  # New line after progress
            print(f"✓ Created {len(chunks)} audio chunks")
        
        return chunks
    
    def transcribe(self, audio_path: str, audio_duration: float = None, time_offset: float = 0.0) -> Dict:
        """
        Transcribe audio using Whisper with improved parameters for better accuracy.
        
        Args:
            audio_path: Path to audio file
            audio_duration: Optional audio duration in seconds
            time_offset: Time offset to add to all timestamps (for chunked processing)
            
        Returns:
            Transcription result dictionary from Whisper
        """
        # Get audio duration for progress tracking
        if audio_duration is None:
            try:
                audio_duration = librosa.get_duration(path=audio_path)
            except Exception:
                try:
                    # Fallback: try to get from audio file metadata
                    from pydub import AudioSegment  # type: ignore
                    audio = AudioSegment.from_file(audio_path)
                    audio_duration = len(audio) / 1000.0  # Convert from milliseconds
                except Exception:
                    audio_duration = None
        
        # Determine mode description
        is_small_model = self.whisper_model_size in ["base", "small"]
        if self.fast_mode:
            mode_desc = "ultra-fast mode" if is_small_model else "fast mode"
            print(f"Transcribing audio ({mode_desc}: optimized for speed)...")
        else:
            mode_desc = "balanced mode (optimized for speed)" if is_small_model else "balanced mode"
            print(f"Transcribing audio ({mode_desc})...")
        
        if audio_duration:
            duration_min = int(audio_duration // 60)
            duration_sec = int(audio_duration % 60)
            print(f"  Audio duration: {duration_min}m {duration_sec}s")
        
        if self.fast_mode:
            if is_small_model:
                print("  ⚡ Ultra-fast mode enabled (maximum speed, optimized for base/small models)")
            else:
                print("  ⚡ Fast mode enabled (faster processing, slightly lower quality)")
        elif is_small_model:
            print("  ⚡ Speed-optimized settings for base/small models")
        
        # Set initial prompt based on language
        language_prompts = {
            "tr": "Bu bir Türkçe konuşma transkripsiyonudur.",
            "en": "This is an English speech transcription.",
            "de": "Dies ist eine deutsche Sprachtranskription.",
            "fr": "Ceci est une transcription de discours en français.",
            "es": "Esta es una transcripción de discurso en español.",
            "it": "Questa è una trascrizione di discorso in italiano.",
            "pt": "Esta é uma transcrição de fala em português.",
            "ru": "Это транскрипция русской речи.",
            "ja": "これは日本語の音声転写です。",
            "ko": "이것은 한국어 음성 전사입니다.",
            "zh": "这是中文语音转录。",
            "ar": "هذا نسخ خطاب عربي."
        }
        initial_prompt = language_prompts.get(self.language or "tr", "")
        
        # Configure transcription parameters based on mode and model size
        # Base and small models can use faster settings since they're already lightweight
        is_small_model = self.whisper_model_size in ["base", "small"]
        
        if self.fast_mode:
            # Fast mode: Optimize for maximum speed
            if is_small_model:
                # Ultra-fast settings for base/small models
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 1,  # Greedy decoding - fastest
                    "best_of": 1,   # No multiple candidates
                    "patience": 0.3,  # Lower patience for faster decoding
                    "condition_on_previous_text": False,  # Skip context - faster
                    "word_timestamps": False,
                    "fp16": True,
                }
            else:
                # Fast mode for larger models
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 2,  # Reduced from 3
                    "best_of": 2,    # Reduced from 3
                    "patience": 0.4,  # Lower patience
                    "condition_on_previous_text": True,
                    "word_timestamps": False,
                    "fp16": True,
                }
            if initial_prompt:
                transcription_params["initial_prompt"] = initial_prompt
        else:
            # Balanced mode: Optimized for speed while maintaining quality
            if is_small_model:
                # Faster balanced settings for base/small models
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 2,  # Reduced from 3 for speed
                    "best_of": 2,    # Reduced from 3 for speed
                    "patience": 0.4,  # Lower patience for faster processing
                    "condition_on_previous_text": True,
                    "word_timestamps": False,
                    "fp16": True,
                }
            else:
                # Balanced mode for larger models
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 3,
                    "best_of": 3,
                    "patience": 0.6,
                    "condition_on_previous_text": True,
                    "word_timestamps": False,
                    "fp16": True,
                }
            if initial_prompt:
                transcription_params["initial_prompt"] = initial_prompt
        
        print("  Status: Starting transcription with Whisper...")
        print("  Starting transcription...")
        
        # Show progress during transcription
        import time
        transcription_start = time.time()
        
        result = self.whisper_model.transcribe(
            audio_path,
            language=self.language,
            task="transcribe",
            verbose=False,
            **transcription_params
        )
        
        transcription_elapsed = time.time() - transcription_start
        elapsed_min = int(transcription_elapsed // 60)
        elapsed_sec = int(transcription_elapsed % 60)
        
        print("  Progress: 100%")
        if elapsed_min > 0 or elapsed_sec > 5:
            print(f"  Status: Transcription completed! ({elapsed_min}m {elapsed_sec}s)")
        else:
            print(f"  Status: Transcription completed!")
        print(f"✓ Transcription completed!")
        print(f"  Found {len(result['segments'])} segments.")
        
        # Adjust timestamps if processing a chunk
        if time_offset > 0:
            for segment in result['segments']:
                segment['start'] += time_offset
                segment['end'] += time_offset
        
        return result
    
    def diarize_speakers_local(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """
        Perform local speaker diarization using resemblyzer and clustering.
        
        Args:
            audio_path: Path to audio file
            transcription: Whisper transcription result (for segment boundaries)
            
        Returns:
            List of tuples: (start_time, end_time, speaker_label)
        """
        print("Status: Starting speaker diarization...")
        print("Performing local speaker diarization...")
        total_segments = len(transcription['segments'])
        print(f"  Processing {total_segments} segments...")
        
        try:
            # Load audio
            wav = preprocess_wav(audio_path)
            
            # Extract speaker embeddings for each transcription segment
            embeddings = []
            segment_times = []
            processed = 0
            
            for segment in transcription['segments']:
                start_time = segment['start']
                end_time = segment['end']
                duration = end_time - start_time
                
                # Skip very short segments (< 0.5 seconds)
                if duration < 0.5:
                    continue
                
                # Convert time to samples (assuming 16kHz sample rate)
                sample_rate = 16000
                start_sample = int(start_time * sample_rate)
                end_sample = int(end_time * sample_rate)
                
                # Extract segment audio
                if start_sample < len(wav) and end_sample <= len(wav):
                    segment_wav = wav[start_sample:end_sample]
                    # Get embedding for this segment
                    embedding = self.voice_encoder.embed_utterance(segment_wav)
                    embeddings.append(embedding)
                    segment_times.append((start_time, end_time))
                    processed += 1
                    
                    # Show progress
                    percentage = int((processed / total_segments) * 100) if total_segments > 0 else 0
                    if percentage % 10 == 0 or processed == total_segments:  # Update every 10% or at completion
                        print(f"\r  Status: Processing speaker diarization... {percentage}%", end='', flush=True)
                    print(f"\r  Progress: {percentage}%", end='', flush=True)
            
            print()  # New line after progress
            
            if len(embeddings) < 2:
                print("⚠️  Not enough segments for speaker diarization. Need at least 2 segments.")
                return []
            
            # Cluster embeddings into 2 speakers
            print("  Clustering speakers...")
            embeddings_array = np.array(embeddings)
            kmeans = KMeans(n_clusters=2, random_state=42, n_init=10)
            labels = kmeans.fit_predict(embeddings_array)
            
            # Create speaker segments
            segments = []
            for i, (start_time, end_time) in enumerate(segment_times):
                speaker_label = f"SPEAKER_{labels[i]:02d}"
                segments.append((start_time, end_time, speaker_label))
            
            # Normalize speaker labels to "Speaker 1", "Speaker 2", etc.
            segments = normalize_speaker_labels(segments)
            
            # Get unique speakers for reporting
            unique_speakers = sorted(set(speaker for _, _, speaker in segments))
            print(f"✓ Found {len(unique_speakers)} speaker(s): {', '.join(unique_speakers)}")
            
            return segments
            
        except Exception as e:
            print(f"\n⚠️  Error during local speaker diarization: {e}")
            print("   Continuing without speaker labels...")
            import traceback
            traceback.print_exc()
            return []
    
    def diarize_speakers(self, audio_path: str, transcription: Dict = None) -> List[Tuple[float, float, str]]:
        """
        Perform speaker diarization to identify speaker segments.
        
        Args:
            audio_path: Path to audio file
            transcription: Whisper transcription result (required for local diarization)
            
        Returns:
            List of tuples: (start_time, end_time, speaker_label)
        """
        if self.diarization_pipeline is None:
            print("⚠️  Speaker diarization not available. Skipping...")
            return []
        
        # Use local diarization if enabled
        if self.use_local_diarization and self.diarization_pipeline == "local":
            if transcription is None:
                print("⚠️  Transcription required for local diarization. Skipping...")
                return []
            print("Status: Using local speaker diarization...")
            print("🔵 Using LOCAL speaker diarization (resemblyzer)...")
            return self.diarize_speakers_local(audio_path, transcription)
        
        # Use Hugging Face diarization
        print("Status: Using Hugging Face speaker diarization...")
        print("🟢 Using HUGGING FACE speaker diarization (pyannote.audio)...")
        print("   (Models are cached locally - running offline)")
        try:
            # pyannote.audio 4.x requires torchcodec for file-based decoding
            # If torchcodec is not available, load audio manually and pass as dict
            try:
                # Try loading audio with librosa and pass as dict (works without torchcodec)
                import torch  # type: ignore
                audio_array, sample_rate = librosa.load(audio_path, sr=16000, mono=True)
                # Convert to torch tensor and add channel dimension: (1, time) -> (channel, time)
                audio_tensor = torch.from_numpy(audio_array).unsqueeze(0)
                # Pass as dict format expected by pyannote.audio 4.x
                audio_dict = {"waveform": audio_tensor, "sample_rate": sample_rate}
                diarization = self.diarization_pipeline(audio_dict)
            except Exception as load_error:
                # Fallback: try passing file path directly (may work if torchcodec is available)
                if "AudioDecoder" in str(load_error) or "NameError" in str(type(load_error).__name__):
                    # torchcodec not available, try file path anyway
                    diarization = self.diarization_pipeline(audio_path)
                else:
                    raise load_error
            
            # pyannote.audio 4.x returns DiarizeOutput with speaker_diarization attribute
            # speaker_diarization is an Annotation object that has itertracks method
            segments = []
            annotation = diarization.speaker_diarization
            for turn, _, speaker in annotation.itertracks(yield_label=True):
                segments.append((turn.start, turn.end, speaker))
            
            # Normalize speaker labels to "Speaker 1", "Speaker 2", etc.
            segments = normalize_speaker_labels(segments)
            
            # Get unique speakers for reporting
            unique_speakers = sorted(set(speaker for _, _, speaker in segments))
            print(f"✓ Found {len(unique_speakers)} speaker(s): {', '.join(unique_speakers)}")
            
            return segments
        except Exception as e:
            error_msg = str(e)
            error_type = type(e).__name__
            
            # Provide helpful error messages based on error type
            if "AudioDecoder" in error_msg or "not defined" in error_msg.lower() or "NameError" in error_type:
                print(f"⚠️  Error: AudioDecoder/torchcodec not available ({error_type})")
                print("   pyannote.audio 4.x requires torchcodec for audio decoding.")
                print("   Try installing: pip3 install torchcodec")
                print("   Or use --local flag for local diarization (no extra dependencies needed)")
            elif "FileNotFoundError" in error_type or "No such file" in error_msg:
                print(f"⚠️  Error: Audio file not found: {audio_path}")
            elif "PermissionError" in error_type:
                print(f"⚠️  Error: Permission denied accessing audio file")
            else:
                print(f"⚠️  Error during speaker diarization ({error_type}): {error_msg}")
                # Show full traceback for debugging if it's not a known issue
                if "AudioDecoder" not in error_msg and "NameError" not in error_type:
                    import traceback
                    print("\n   Full error details:")
                    traceback.print_exc()
            
            print("   Continuing without speaker labels...")
            return []
    
    def merge_transcription_with_speakers(
        self,
        transcription: Dict,
        speaker_segments: List[Tuple[float, float, str]]
    ) -> List[Dict]:
        """
        Merge transcription segments with speaker labels.
        Combines consecutive segments from the same speaker into single entries.
        
        Args:
            transcription: Whisper transcription result
            speaker_segments: List of (start, end, speaker) tuples
            
        Returns:
            List of merged segments with text and speaker info
        """
        merged_segments = []
        
        if not speaker_segments:
            # No speaker diarization, just return transcription segments
            for segment in transcription['segments']:
                merged_segments.append({
                    'start': segment['start'],
                    'end': segment['end'],
                    'speaker': 'Speaker 1',
                    'text': segment['text'].strip()
                })
            # Still combine consecutive segments from same speaker
            return self._combine_consecutive_speakers(merged_segments)
        
        # Create speaker mapping for each time point
        for segment in transcription['segments']:
            seg_start = segment['start']
            seg_end = segment['end']
            
            # Find which speaker(s) overlap with this segment
            speakers_in_segment = []
            for spk_start, spk_end, speaker in speaker_segments:
                # Check if there's overlap
                if not (spk_end < seg_start or spk_start > seg_end):
                    overlap_start = max(seg_start, spk_start)
                    overlap_end = min(seg_end, spk_end)
                    overlap_duration = overlap_end - overlap_start
                    speakers_in_segment.append((speaker, overlap_duration))
            
            # Determine primary speaker (longest overlap)
            if speakers_in_segment:
                primary_speaker = max(speakers_in_segment, key=lambda x: x[1])[0]
            else:
                primary_speaker = 'Speaker 1'
            
            merged_segments.append({
                'start': seg_start,
                'end': seg_end,
                'speaker': primary_speaker,
                'text': segment['text'].strip()
            })
        
        # Combine consecutive segments from the same speaker
        return self._combine_consecutive_speakers(merged_segments)
    
    def _combine_consecutive_speakers(self, segments: List[Dict]) -> List[Dict]:
        """
        Combine consecutive segments from the same speaker into single entries.
        
        Args:
            segments: List of segment dictionaries with speaker, start, end, and text
            
        Returns:
            List of combined segments
        """
        if not segments:
            return []
        
        combined = []
        current_segment = segments[0].copy()
        
        for next_segment in segments[1:]:
            # Check if the next segment is from the same speaker
            # and is consecutive (no gap or small gap < 2 seconds)
            gap = next_segment['start'] - current_segment['end']
            
            if (next_segment['speaker'] == current_segment['speaker'] and 
                gap < 2.0):  # Combine if gap is less than 2 seconds
                # Merge the segments
                current_segment['end'] = next_segment['end']
                # Combine text with a space
                current_segment['text'] += ' ' + next_segment['text']
            else:
                # Different speaker or large gap, save current and start new
                combined.append(current_segment)
                current_segment = next_segment.copy()
        
        # Add the last segment
        combined.append(current_segment)
        
        return combined
    
    def save_txt(self, merged_segments: List[Dict], output_path: str):
        """
        Save transcription to TXT file.
        
        Args:
            merged_segments: List of merged segments
            output_path: Path for output TXT file
        """
        print(f"Saving transcription to {output_path}...")
        with open(output_path, 'w', encoding='utf-8') as f:
            for segment in merged_segments:
                speaker = segment['speaker']
                text = segment['text']
                start_time = self._format_time(segment['start'])
                
                f.write(f"[{start_time}] {speaker}: {text}\n\n")
    
    def save_docx(self, merged_segments: List[Dict], output_path: str):
        """
        Save transcription to DOCX file with formatting.
        
        Args:
            merged_segments: List of merged segments
            output_path: Path for output DOCX file
        """
        print(f"Saving transcription to {output_path}...")
        doc = Document()
        doc.add_heading('Video Transcription', 0)
        
        for segment in merged_segments:
            speaker = segment['speaker']
            text = segment['text']
            start_time = self._format_time(segment['start'])
            
            # Add timestamp and speaker
            para = doc.add_paragraph()
            para.add_run(f"[{start_time}] ").bold = True
            speaker_run = para.add_run(f"{speaker}: ")
            speaker_run.bold = True
            
            # Color-code different speakers
            if 'Speaker 1' in speaker:
                speaker_run.font.color.rgb = RGBColor(0, 102, 204)  # Blue
            elif 'Speaker 2' in speaker:
                speaker_run.font.color.rgb = RGBColor(204, 0, 102)  # Red
            elif 'Speaker 3' in speaker:
                speaker_run.font.color.rgb = RGBColor(0, 153, 0)  # Green
            elif 'Speaker 4' in speaker:
                speaker_run.font.color.rgb = RGBColor(255, 153, 0)  # Orange
            
            para.add_run(text)
            doc.add_paragraph()  # Empty line between segments
        
        doc.save(output_path)
    
    def _format_time(self, seconds: float) -> str:
        """Format seconds to HH:MM:SS format."""
        hours = int(seconds // 3600)
        minutes = int((seconds % 3600) // 60)
        secs = int(seconds % 60)
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    
    def process(self, video_path: str, output_dir: str = None, formats: List[str] = None):
        """
        Main processing function.
        
        Args:
            video_path: Path to input MP4 file
            output_dir: Directory for output files (default: same as input)
            formats: List of output formats (default: ['txt', 'docx'])
        """
        if formats is None:
            formats = ['txt', 'docx']
        
        video_path = Path(video_path)
        if not video_path.exists():
            raise FileNotFoundError(f"Video file not found: {video_path}")
        
        if output_dir is None:
            output_dir = video_path.parent
        else:
            output_dir = Path(output_dir)
            output_dir.mkdir(parents=True, exist_ok=True)
        
        base_name = video_path.stem
        
        # Get video duration first for time estimation
        video = VideoFileClip(str(video_path))
        video_duration = video.duration
        video.close()
        
        # Extract audio
        audio_path = self.extract_audio(str(video_path), video_duration=video_duration)
        
        # List to track temporary files for cleanup
        temp_files = [audio_path]
        
        try:
            # Check if we should segment the audio
            if self.chunk_duration and video_duration > self.chunk_duration:
                print(f"\n📦 Audio segmentation enabled ({self.chunk_duration/60:.1f} min chunks)")
                chunks = self.split_audio_into_chunks(audio_path, self.chunk_duration, video_duration)
                temp_files.extend([chunk_path for chunk_path, _, _ in chunks])
                
                # Process each chunk
                all_segments = []
                all_speaker_segments = []
                
                for i, (chunk_path, chunk_start, chunk_end) in enumerate(chunks):
                    chunk_num = i + 1
                    total_chunks = len(chunks)
                    print(f"Status: Processing chunk {chunk_num}/{total_chunks}...")
                    print(f"\n{'='*60}")
                    print(f"Processing chunk {chunk_num}/{total_chunks} ({chunk_start/60:.1f}m - {chunk_end/60:.1f}m)")
                    print(f"{'='*60}")
                    
                    chunk_duration = chunk_end - chunk_start
                    
                    # Transcribe chunk
                    chunk_transcription = self.transcribe(chunk_path, audio_duration=chunk_duration, time_offset=chunk_start)
                    
                    # Diarize speakers for chunk
                    chunk_speaker_segments = self.diarize_speakers(chunk_path, transcription=chunk_transcription)
                    
                    # Adjust speaker segment timestamps
                    adjusted_speaker_segments = [(start + chunk_start, end + chunk_start, speaker) 
                                                for start, end, speaker in chunk_speaker_segments]
                    
                    all_segments.extend(chunk_transcription['segments'])
                    all_speaker_segments.extend(adjusted_speaker_segments)
                
                # Combine all chunks into single transcription result
                transcription = {
                    'text': ' '.join(seg.get('text', '') for seg in all_segments),
                    'segments': all_segments,
                    'language': self.language or 'tr'
                }
                
                speaker_segments = all_speaker_segments
                
                print(f"Status: Combining {len(chunks)} chunks...")
                print(f"\n{'='*60}")
                print(f"Combining {len(chunks)} chunks...")
                print(f"{'='*60}")
                
            else:
                # Process entire audio file without segmentation
                transcription = self.transcribe(audio_path, audio_duration=video_duration)
                speaker_segments = self.diarize_speakers(audio_path, transcription=transcription)
            
            # Merge transcription with speaker labels
            print("Status: Merging transcription segments with speaker labels...")
            merged_segments = self.merge_transcription_with_speakers(
                transcription,
                speaker_segments
            )
            
            # Save outputs
            print("Status: Saving transcription files...")
            if 'txt' in formats:
                txt_path = output_dir / f"{base_name}_transcription.txt"
                self.save_txt(merged_segments, str(txt_path))
            
            if 'docx' in formats:
                docx_path = output_dir / f"{base_name}_transcription.docx"
                self.save_docx(merged_segments, str(docx_path))
            
            print("Status: Transcription completed successfully!")
            print("\n✓ Transcription completed successfully!")
            print(f"Output files saved in: {output_dir}")
            
        finally:
            # Clean up all temporary files
            for temp_file in temp_files:
                if os.path.exists(temp_file):
                    try:
                        os.remove(temp_file)
                    except Exception:
                        pass  # Ignore errors during cleanup


def main():
    """Main entry point."""
    parser = argparse.ArgumentParser(
        description="Transcribe Turkish videos with speaker diarization"
    )
    parser.add_argument(
        "video",
        type=str,
        help="Path to input MP4 video file"
    )
    parser.add_argument(
        "-o", "--output",
        type=str,
        default=None,
        help="Output directory (default: same as input file)"
    )
    parser.add_argument(
        "-f", "--formats",
        nargs="+",
        choices=['txt', 'docx'],
        default=['txt', 'docx'],
        help="Output formats (default: txt docx)"
    )
    parser.add_argument(
        "--hf-token",
        type=str,
        default=None,
        help="Hugging Face token for speaker diarization (not needed if using --local)"
    )
    parser.add_argument(
        "--local",
        action="store_true",
        help="Use local speaker diarization (no Hugging Face token required)"
    )
    parser.add_argument(
        "--model",
        type=str,
        choices=['base', 'small', 'medium', 'large'],
        default='base',
        help="Whisper model size (default: base). Larger models are more accurate but slower: base (fastest, good accuracy), small (better), medium (best balance), large (best accuracy, slowest)"
    )
    parser.add_argument(
        "--fast",
        action="store_true",
        help="Use fast transcription mode (2-3x faster, slightly lower quality). Recommended for long videos."
    )
    parser.add_argument(
        "--chunk-duration",
        type=float,
        default=None,
        help="Split audio into chunks of specified duration (in minutes). Useful for very long videos. Example: --chunk-duration 10 (for 10-minute chunks)"
    )
    
    parser.add_argument(
        "--language",
        type=str,
        default="tr",
        help="Language code for transcription (e.g., 'tr' for Turkish, 'en' for English, 'auto' for auto-detect). Default: 'tr'"
    )
    
    args = parser.parse_args()
    
    # Convert chunk duration from minutes to seconds if provided
    chunk_duration_seconds = None
    if args.chunk_duration:
        chunk_duration_seconds = args.chunk_duration * 60.0
    
    try:
        transcriber = TurkishTranscriber(
            hf_token=args.hf_token,
            use_local_diarization=args.local,
            whisper_model_size=args.model,
            fast_mode=args.fast,
            chunk_duration=chunk_duration_seconds,
            language=args.language
        )
        transcriber.process(
            video_path=args.video,
            output_dir=args.output,
            formats=args.formats
        )
    except KeyboardInterrupt:
        print("\nInterrupted by user.")
        sys.exit(1)
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()

