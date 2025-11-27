#!/usr/bin/env python3
"""
Concrete Strategy implementations for different transcription models.
Each strategy implements the TranscriptionStrategy interface.
"""

import os
import time
from pathlib import Path
from typing import List, Tuple, Dict, Optional
import librosa  # type: ignore

from transcription_base import TranscriptionStrategy, normalize_speaker_labels


def get_model_path(model_type: str, model_size: str) -> Path:
    """
    Get the custom model path in .cache/transcriber_app/models/{model_type}-{model_size}/.
    
    Args:
        model_type: Model type ('whisper' or 'faster-whisper')
        model_size: Model size (e.g., 'base', 'large-v3')
        
    Returns:
        Path to the model directory
    """
    # Use standard cache directory: ~/.cache/transcriber_app/models/
    import os
    cache_dir = Path.home() / ".cache" / "transcriber_app" / "models"
    model_name = f"{model_type}-{model_size}"
    model_path = cache_dir / model_name
    model_path.mkdir(parents=True, exist_ok=True)
    return model_path


class WhisperStrategy(TranscriptionStrategy):
    """
    Strategy for OpenAI Whisper model.
    """
    
    def __init__(self, model_size: str = "base", fast_mode: bool = False, 
                 language: str = "tr", device: str = "auto"):
        """
        Initialize Whisper strategy.
        
        Args:
            model_size: Whisper model size - "base", "small", "medium", "large"
            fast_mode: If True, use faster transcription settings
            language: Language code for transcription (e.g., 'tr', 'en', None for auto-detect)
            device: Device to use for inference ("auto", "cpu", "cuda", "mps")
        """
        import whisper  # type: ignore
        
        self.model_size = model_size
        self.fast_mode = fast_mode
        self.language = language if language != "auto" else None
        
        # Determine device
        if device == "auto":
            try:
                import torch
                if torch.cuda.is_available():
                    self.device = "cuda"
                elif hasattr(torch.backends, 'mps') and torch.backends.mps.is_available():
                    self.device = "mps"  # Apple Silicon
                else:
                    self.device = "cpu"
            except ImportError:
                self.device = "cpu"
        else:
            self.device = device
        
        # Check if model needs to be downloaded
        import json
        import sys
        from pathlib import Path
        
        model_needs_download = self._check_model_exists(model_size, "whisper")
        
        if model_needs_download:
            # Send download progress update
            download_update = {
                'type': 'progress',
                'step': 'downloading_model',
                'status': f'Downloading Whisper model ({model_size})...',
                'progress': 0,
                'model_size': model_size,
                'model_type': 'whisper',  # Explicitly mark as Whisper model
                'downloading': True
            }
            print(json.dumps(download_update), flush=True)
        else:
            # Model exists, send loading update
            loading_update = {
                'type': 'progress',
                'step': 'loading_model',
                'status': f'Loading Whisper model ({model_size})...',
                'progress': 2,
                'model_size': model_size,
                'model_type': 'whisper',
                'downloading': False
            }
            print(json.dumps(loading_update), flush=True)
        
        print(f"Status: Loading Whisper model ({model_size})...")
        print(f"Loading Whisper model ({model_size})...")
        print(f"  Device: {self.device}")
        
        try:
            # Use custom models directory
            model_path = get_model_path("whisper", model_size)
            print(f"  Model path: {model_path}")
            
            # Whisper's load_model accepts download_root parameter
            self.whisper_model = whisper.load_model(
                model_size, 
                device=self.device,
                download_root=str(model_path)
            )
            
            # Model loaded successfully - mark as downloaded
            if model_needs_download:
                download_complete = {
                    'type': 'progress',
                    'step': 'model_downloaded',
                    'status': f'Whisper model ({model_size}) downloaded successfully',
                    'progress': 5,
                    'model_size': model_size,
                    'model_type': 'whisper',  # Explicitly mark as Whisper model
                    'downloading': False
                }
                print(json.dumps(download_complete), flush=True)
        except Exception as e:
            if "SSL" in str(e) or "CERTIFICATE" in str(e).upper():
                print("\n✗ SSL Certificate Error!")
                print("Python can't verify SSL certificates. This is common on macOS.")
                raise
            else:
                raise
        
        # Initialize diarization pipeline
        self._init_diarization()
    
    def _check_model_exists(self, model_size: str, model_type: str) -> bool:
        """
        Check if model exists in cache.
        
        Args:
            model_size: Model size (e.g., 'base', 'large-v3')
            model_type: Model type ('whisper' or 'faster-whisper')
            
        Returns:
            True if model needs to be downloaded, False if it exists
        """
        try:
            if model_type == "whisper":
                # Check custom models directory
                model_path = get_model_path("whisper", model_size)
                model_file = model_path / f"{model_size}.pt"
                return not model_file.exists()
            elif model_type == "faster-whisper":
                import os
                # Faster-Whisper stores models in Hugging Face cache
                # Pattern: ~/.cache/huggingface/hub/models--guillaumekln--faster-whisper-{model_size}
                cache_dir = os.path.expanduser("~/.cache/huggingface/hub")
                # Faster-Whisper uses a specific model identifier format
                model_identifier = f"guillaumekln--faster-whisper-{model_size}"
                model_dir = os.path.join(cache_dir, f"models--{model_identifier.replace('--', '--')}")
                
                # Check if model directory exists and contains model files
                if os.path.exists(model_dir):
                    # Check for common Faster-Whisper model files
                    for root, dirs, files in os.walk(model_dir):
                        # Look for model files (typically .bin or similar)
                        if any(f.endswith(('.bin', '.safetensors')) for f in files):
                            return False  # Model exists
                    # Directory exists but no model files found
                    return True
                return True  # Model directory doesn't exist, needs download
        except Exception:
            # If we can't check, assume download is needed
            return True
    
    def _init_diarization(self):
        """Initialize speaker diarization pipeline."""
        # Try to import pyannote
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
        
        # Check for Hugging Face token
        token = os.getenv("HUGGING_FACE_TOKEN") or os.getenv("HF_TOKEN")
        if not token:
            token_path = Path.home() / ".huggingface" / "token"
            if token_path.exists():
                token = token_path.read_text().strip()
        
        self.use_local_diarization = False
        self.diarization_pipeline = None
        
        # Try local diarization first (simpler, no token needed)
        if LOCAL_DIARIZATION_AVAILABLE:
            try:
                self.voice_encoder = VoiceEncoder()
                self.diarization_pipeline = "local"
                self.use_local_diarization = True
                print("  ✓ Local speaker diarization ready")
            except Exception:
                pass
        
        # Fallback to Hugging Face if local not available
        if not self.use_local_diarization and PYANNOTE_AVAILABLE:
            try:
                import torch
                pipeline_kwargs = {"token": token} if token else {}
                self.diarization_pipeline = Pipeline.from_pretrained(
                    "pyannote/speaker-diarization-3.1",
                    **pipeline_kwargs
                )
                if self.device != "cpu":
                    try:
                        self.diarization_pipeline = self.diarization_pipeline.to(torch.device(self.device))
                    except Exception:
                        pass
                print("  ✓ Hugging Face speaker diarization ready")
            except Exception:
                print("  ⚠️  Speaker diarization not available")
    
    def transcribe(self, audio_path: str, audio_duration: float = None, time_offset: float = 0.0) -> Dict:
        """Transcribe audio using Whisper."""
        # Get audio duration for progress tracking
        if audio_duration is None:
            try:
                audio_duration = librosa.get_duration(path=audio_path)
            except Exception:
                audio_duration = None
        
        # Transcription happens silently - progress is tracked by BaseTranscriber
        
        # Set initial prompt based on language
        language_prompts = {
            "tr": "Bu bir Türkçe konuşma transkripsiyonudur.",
            "en": "This is an English speech transcription.",
        }
        initial_prompt = language_prompts.get(self.language or "tr", "")
        
        # Configure transcription parameters
        is_small_model = self.model_size in ["base", "small"]
        
        if self.fast_mode:
            if is_small_model:
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 1,
                    "best_of": 1,
                    "patience": 0.3,
                    "condition_on_previous_text": False,
                    "word_timestamps": False,
                    "fp16": True,
                }
            else:
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 2,
                    "best_of": 2,
                    "patience": 0.4,
                    "condition_on_previous_text": True,
                    "word_timestamps": False,
                    "fp16": True,
                }
        else:
            if is_small_model:
                transcription_params = {
                    "temperature": 0.0,
                    "beam_size": 2,
                    "best_of": 2,
                    "patience": 0.4,
                    "condition_on_previous_text": True,
                    "word_timestamps": False,
                    "fp16": True,
                }
            else:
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
        
        result = self.whisper_model.transcribe(
            audio_path,
            language=self.language,
            task="transcribe",
            verbose=False,
            **transcription_params
        )
        
        # Adjust timestamps if processing a chunk
        if time_offset > 0:
            for segment in result['segments']:
                segment['start'] += time_offset
                segment['end'] += time_offset
        
        return result
    
    def get_speaker_diarization(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """Perform speaker diarization."""
        if self.diarization_pipeline is None:
            return []
        
        if self.use_local_diarization:
            return self._diarize_local(audio_path, transcription)
        else:
            return self._diarize_pyannote(audio_path)
    
    def _diarize_local(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """Perform local speaker diarization using resemblyzer."""
        from resemblyzer import preprocess_wav  # type: ignore
        import numpy as np  # type: ignore
        from sklearn.cluster import KMeans  # type: ignore
        
        try:
            wav = preprocess_wav(audio_path)
            embeddings = []
            segment_times = []
            
            for segment in transcription['segments']:
                start_time = segment['start']
                end_time = segment['end']
                duration = end_time - start_time
                
                if duration < 0.5:
                    continue
                
                sample_rate = 16000
                start_sample = int(start_time * sample_rate)
                end_sample = int(end_time * sample_rate)
                
                if start_sample < len(wav) and end_sample <= len(wav):
                    segment_wav = wav[start_sample:end_sample]
                    embedding = self.voice_encoder.embed_utterance(segment_wav)
                    embeddings.append(embedding)
                    segment_times.append((start_time, end_time))
            
            if len(embeddings) < 2:
                return []
            
            embeddings_array = np.array(embeddings)
            kmeans = KMeans(n_clusters=2, random_state=42, n_init=10)
            labels = kmeans.fit_predict(embeddings_array)
            
            segments = []
            for i, (start_time, end_time) in enumerate(segment_times):
                speaker_label = f"SPEAKER_{labels[i]:02d}"
                segments.append((start_time, end_time, speaker_label))
            
            return normalize_speaker_labels(segments)
        except Exception as e:
            print(f"⚠️  Error during local speaker diarization: {e}")
            return []
    
    def _diarize_pyannote(self, audio_path: str) -> List[Tuple[float, float, str]]:
        """Perform speaker diarization using pyannote."""
        print("Status: Using Hugging Face speaker diarization...")
        
        try:
            import torch  # type: ignore
            audio_array, sample_rate = librosa.load(audio_path, sr=16000, mono=True)
            audio_tensor = torch.from_numpy(audio_array).unsqueeze(0)
            audio_dict = {"waveform": audio_tensor, "sample_rate": sample_rate}
            diarization = self.diarization_pipeline(audio_dict)
            
            segments = []
            annotation = diarization.speaker_diarization
            for turn, _, speaker in annotation.itertracks(yield_label=True):
                segments.append((turn.start, turn.end, speaker))
            
            return normalize_speaker_labels(segments)
        except Exception as e:
            print(f"⚠️  Error during speaker diarization: {e}")
            return []


class FasterWhisperStrategy(TranscriptionStrategy):
    """
    Strategy for Faster-Whisper model (CTranslate2-based).
    """
    
    def __init__(self, model_size: str = "base", fast_mode: bool = False,
                 language: str = "tr", compute_type: str = "auto", device: str = "auto"):
        """
        Initialize Faster-Whisper strategy.
        
        Args:
            model_size: Model size - "tiny", "base", "small", "medium", "large-v3"
            fast_mode: If True, use faster transcription settings
            language: Language code for transcription
            compute_type: Computation type ("auto", "int8", "float16", "float32")
            device: Device to use ("auto", "cpu", "cuda")
        """
        from faster_whisper import WhisperModel  # type: ignore
        
        self.model_size = model_size
        self.fast_mode = fast_mode
        self.language = language if language != "auto" else None
        
        # Determine device and compute type
        if device == "auto":
            try:
                import torch
                if torch.cuda.is_available():
                    device = "cuda"
                else:
                    device = "cpu"
            except ImportError:
                device = "cpu"
        
        self.device = device
        
        if compute_type == "auto":
            compute_type = "float16" if device == "cuda" else "int8"
        
        # Check if model needs to be downloaded
        import json
        
        model_needs_download = self._check_model_exists(model_size, "faster-whisper")
        
        if model_needs_download:
            # Send download progress update
            download_update = {
                'type': 'progress',
                'step': 'downloading_model',
                'status': f'Downloading Faster-Whisper model ({model_size})...',
                'progress': 0,
                'model_size': model_size,
                'model_type': 'faster-whisper',  # Explicitly mark as Faster-Whisper model
                'downloading': True
            }
            print(json.dumps(download_update), flush=True)
        else:
            # Model exists, send loading update
            loading_update = {
                'type': 'progress',
                'step': 'loading_model',
                'status': f'Loading Faster-Whisper model ({model_size})...',
                'progress': 2,
                'model_size': model_size,
                'model_type': 'faster-whisper',
                'downloading': False
            }
            print(json.dumps(loading_update), flush=True)
        
        print(f"Status: Loading Faster-Whisper model ({model_size})...")
        print(f"  Device: {device}, Compute type: {compute_type}")
        
        try:
            # Use custom models directory
            model_path = get_model_path("faster-whisper", model_size)
            print(f"  Model path: {model_path}")
            
            # Faster-Whisper accepts download_root parameter
            self.whisper_model = WhisperModel(
                model_size, 
                device=device, 
                compute_type=compute_type,
                download_root=str(model_path)
            )
            
            # Model loaded successfully - mark as downloaded
            if model_needs_download:
                download_complete = {
                    'type': 'progress',
                    'step': 'model_downloaded',
                    'status': f'Faster-Whisper model ({model_size}) downloaded successfully',
                    'progress': 5,
                    'model_size': model_size,
                    'model_type': 'faster-whisper',  # Explicitly mark as Faster-Whisper model
                    'downloading': False
                }
                print(json.dumps(download_complete), flush=True)
        except Exception as e:
            print(f"\n✗ Error loading Faster-Whisper model: {e}")
            raise
        
        # Initialize diarization (same as WhisperStrategy)
        self._init_diarization()
    
    def _check_model_exists(self, model_size: str, model_type: str) -> bool:
        """
        Check if model exists in cache.
        
        Args:
            model_size: Model size (e.g., 'base', 'large-v3')
            model_type: Model type ('whisper' or 'faster-whisper')
            
        Returns:
            True if model needs to be downloaded, False if it exists
        """
        try:
            if model_type == "faster-whisper":
                # Check custom models directory
                model_path = get_model_path("faster-whisper", model_size)
                
                # Check if model directory exists and contains model files
                if model_path.exists():
                    # Check for common Faster-Whisper model files
                    for file in model_path.iterdir():
                        if file.is_file() and file.suffix in ('.bin', '.safetensors', '.onnx', '.json'):
                            return False  # Model exists
                    # Directory exists but no model files found
                    return True
                return True  # Model directory doesn't exist, needs download
            elif model_type == "whisper":
                import os
                # Whisper stores models in ~/.cache/whisper/{model_size}.pt
                cache_dir = os.path.expanduser("~/.cache/whisper")
                model_file = os.path.join(cache_dir, f"{model_size}.pt")
                return not os.path.exists(model_file)
        except Exception:
            # If we can't check, assume download is needed
            return True
    
    def _init_diarization(self):
        """Initialize speaker diarization pipeline."""
        # Similar to WhisperStrategy - can be refactored further if needed
        try:
            from pyannote.audio import Pipeline  # type: ignore
            PYANNOTE_AVAILABLE = True
        except ImportError:
            PYANNOTE_AVAILABLE = False
        
        try:
            from resemblyzer import VoiceEncoder, preprocess_wav  # type: ignore
            LOCAL_DIARIZATION_AVAILABLE = True
        except ImportError:
            LOCAL_DIARIZATION_AVAILABLE = False
        
        token = os.getenv("HUGGING_FACE_TOKEN") or os.getenv("HF_TOKEN")
        if not token:
            token_path = Path.home() / ".huggingface" / "token"
            if token_path.exists():
                token = token_path.read_text().strip()
        
        self.use_local_diarization = False
        self.diarization_pipeline = None
        
        if LOCAL_DIARIZATION_AVAILABLE:
            try:
                self.voice_encoder = VoiceEncoder()
                self.diarization_pipeline = "local"
                self.use_local_diarization = True
            except Exception:
                pass
        
        if not self.use_local_diarization and PYANNOTE_AVAILABLE:
            try:
                import torch
                pipeline_kwargs = {"token": token} if token else {}
                self.diarization_pipeline = Pipeline.from_pretrained(
                    "pyannote/speaker-diarization-3.1",
                    **pipeline_kwargs
                )
                if self.device != "cpu" and self.device == "cuda":
                    try:
                        self.diarization_pipeline = self.diarization_pipeline.to(torch.device(self.device))
                    except Exception:
                        pass
            except Exception:
                pass
    
    def transcribe(self, audio_path: str, audio_duration: float = None, time_offset: float = 0.0) -> Dict:
        """Transcribe audio using Faster-Whisper."""
        if audio_duration is None:
            try:
                audio_duration = librosa.get_duration(path=audio_path)
            except Exception:
                audio_duration = None
        
        # Transcription happens silently - progress is tracked by BaseTranscriber
        
        language_prompts = {
            "tr": "Bu bir Türkçe konuşma transkripsiyonudur.",
            "en": "This is an English speech transcription.",
        }
        initial_prompt = language_prompts.get(self.language or "tr", "")
        
        transcribe_kwargs = {
            "language": self.language,
            "task": "transcribe",
            "word_timestamps": False,
        }
        
        if initial_prompt:
            transcribe_kwargs["initial_prompt"] = initial_prompt
        
        if self.fast_mode:
            transcribe_kwargs["beam_size"] = 1
            transcribe_kwargs["best_of"] = 1
            transcribe_kwargs["patience"] = 0.5
            transcribe_kwargs["condition_on_previous_text"] = False
        else:
            transcribe_kwargs["beam_size"] = 5
            transcribe_kwargs["best_of"] = 5
            transcribe_kwargs["patience"] = 1.0
            transcribe_kwargs["condition_on_previous_text"] = True
        
        segments_gen, info = self.whisper_model.transcribe(audio_path, **transcribe_kwargs)
        
        segments = []
        full_text = []
        
        for segment in segments_gen:
            seg_dict = {
                'id': segment.id,
                'start': segment.start + time_offset,
                'end': segment.end + time_offset,
                'text': segment.text.strip()
            }
            segments.append(seg_dict)
            full_text.append(segment.text.strip())
        
        result = {
            'text': ' '.join(full_text),
            'segments': segments,
            'language': info.language if info.language else self.language or 'tr'
        }
        
        return result
    
    def get_speaker_diarization(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """Perform speaker diarization."""
        if self.diarization_pipeline is None:
            return []
        
        if self.use_local_diarization:
            return self._diarize_local(audio_path, transcription)
        else:
            return self._diarize_pyannote(audio_path)
    
    def _diarize_local(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """Perform local speaker diarization."""
        print("Status: Starting speaker diarization...")
        
        from resemblyzer import preprocess_wav  # type: ignore
        import numpy as np  # type: ignore
        from sklearn.cluster import KMeans  # type: ignore
        
        try:
            wav = preprocess_wav(audio_path)
            embeddings = []
            segment_times = []
            
            for segment in transcription['segments']:
                start_time = segment['start']
                end_time = segment['end']
                duration = end_time - start_time
                
                if duration < 0.5:
                    continue
                
                sample_rate = 16000
                start_sample = int(start_time * sample_rate)
                end_sample = int(end_time * sample_rate)
                
                if start_sample < len(wav) and end_sample <= len(wav):
                    segment_wav = wav[start_sample:end_sample]
                    embedding = self.voice_encoder.embed_utterance(segment_wav)
                    embeddings.append(embedding)
                    segment_times.append((start_time, end_time))
            
            if len(embeddings) < 2:
                return []
            
            embeddings_array = np.array(embeddings)
            kmeans = KMeans(n_clusters=2, random_state=42, n_init=10)
            labels = kmeans.fit_predict(embeddings_array)
            
            segments = []
            for i, (start_time, end_time) in enumerate(segment_times):
                speaker_label = f"SPEAKER_{labels[i]:02d}"
                segments.append((start_time, end_time, speaker_label))
            
            return normalize_speaker_labels(segments)
        except Exception as e:
            # Silently return empty list on error - progress tracker will show status
            return []
    
    def _diarize_pyannote(self, audio_path: str) -> List[Tuple[float, float, str]]:
        """Perform speaker diarization using pyannote."""
        try:
            import torch  # type: ignore
            audio_array, sample_rate = librosa.load(audio_path, sr=16000, mono=True)
            audio_tensor = torch.from_numpy(audio_array).unsqueeze(0)
            audio_dict = {"waveform": audio_tensor, "sample_rate": sample_rate}
            diarization = self.diarization_pipeline(audio_dict)
            
            segments = []
            annotation = diarization.speaker_diarization
            for turn, _, speaker in annotation.itertracks(yield_label=True):
                segments.append((turn.start, turn.end, speaker))
            
            return normalize_speaker_labels(segments)
        except Exception as e:
            # Silently return empty list on error - progress tracker will show status
            return []


class GoogleCloudStrategy(TranscriptionStrategy):
    """
    Strategy for Google Cloud Speech-to-Text API.
    """
    
    def __init__(self, credentials_path: str, language_code: str = "tr-TR", speaker_count: int = 2):
        """
        Initialize Google Cloud strategy.
        
        Args:
            credentials_path: Path to Google Cloud service account JSON credentials file
            language_code: Language code for transcription (e.g., 'tr-TR', 'en-US')
            speaker_count: Number of speakers for diarization
        """
        try:
            from google.cloud import speech
            from google.cloud import storage
            from google.oauth2 import service_account
        except ImportError:
            raise ImportError(
                "Google Cloud Speech-to-Text libraries not installed. "
                "Install with: pip3 install google-cloud-speech google-cloud-storage google-auth"
            )
        
        if not os.path.exists(credentials_path):
            raise FileNotFoundError(f"Credentials file not found: {credentials_path}")
        
        # Load credentials and create clients
        try:
            credentials = service_account.Credentials.from_service_account_file(
                credentials_path,
                scopes=['https://www.googleapis.com/auth/cloud-platform']
            )
            self.client = speech.SpeechClient(credentials=credentials)
            self.storage_client = storage.Client(credentials=credentials)
            
            import json
            with open(credentials_path, 'r') as f:
                creds_data = json.load(f)
                self.project_id = creds_data.get('project_id')
        except Exception as e:
            raise ValueError(f"Failed to load Google Cloud credentials: {e}")
        
        self.language_code = language_code
        self.speaker_count = speaker_count
        print(f"✓ Google Cloud Speech-to-Text client initialized")
        print(f"  Language: {language_code}")
        print(f"  Speaker diarization: {speaker_count} speaker(s)")
    
    def transcribe(self, audio_path: str, audio_duration: float = None, time_offset: float = 0.0) -> Dict:
        """Transcribe audio using Google Cloud Speech-to-Text."""
        # Read audio file
        try:
            audio_data, sample_rate = librosa.load(audio_path, sr=None)
            duration = len(audio_data) / sample_rate
        except Exception as e:
            raise RuntimeError(f"Failed to read audio file: {e}")
        
        # Convert to mono and resample to 16kHz
        if len(audio_data.shape) > 1:
            audio_data = librosa.to_mono(audio_data)
        
        target_sample_rate = 16000
        if sample_rate != target_sample_rate:
            audio_data = librosa.resample(audio_data, orig_sr=sample_rate, target_sr=target_sample_rate)
            sample_rate = target_sample_rate
        
        # For files longer than 60 seconds, use batch recognition with GCS
        if duration > 60:
            return self._transcribe_batch_gcs(audio_path, audio_data, sample_rate, time_offset)
        else:
            return self._transcribe_inline(audio_data, sample_rate, time_offset)
    
    def _transcribe_batch_gcs(self, audio_path: str, audio_data, sample_rate: int, time_offset: float) -> Dict:
        """Transcribe using batch recognition with GCS."""
        import tempfile
        import soundfile as sf
        import uuid
        from google.cloud import speech
        
        # Save processed audio to temporary file
        temp_audio_path = tempfile.NamedTemporaryFile(delete=False, suffix='.wav')
        sf.write(temp_audio_path.name, audio_data, sample_rate)
        temp_audio_path.close()
        
        try:
            # Upload to GCS
            gcs_uri, bucket_name, blob_name = self._upload_to_gcs(temp_audio_path.name)
            
            # Configure speaker diarization
            diarization_config = speech.SpeakerDiarizationConfig(
                enable_speaker_diarization=True,
                min_speaker_count=1,
                max_speaker_count=self.speaker_count
            )
            
            config = speech.RecognitionConfig(
                encoding=speech.RecognitionConfig.AudioEncoding.LINEAR16,
                sample_rate_hertz=16000,
                language_code=self.language_code,
                enable_automatic_punctuation=True,
                enable_word_time_offsets=True,
                diarization_config=diarization_config,
                model='latest_long',
            )
            
            audio = speech.RecognitionAudio(uri=gcs_uri)
            
            print("  Starting long-running recognition...")
            operation = self.client.long_running_recognize(config=config, audio=audio)
            
            # Poll for completion
            import time
            start_time = time.time()
            while not operation.done():
                time.sleep(1)
            
            response = operation.result(timeout=1)
            
            # Process results
            all_words = []
            transcript_parts = []
            
            if response.results:
                last_result = response.results[-1]
                alternative = last_result.alternatives[0]
                transcript_parts.append(alternative.transcript)
                
                if alternative.words:
                    for word_info in alternative.words:
                        speaker_tag = getattr(word_info, 'speaker_tag', None)
                        all_words.append({
                            'word': word_info.word,
                            'start_time': word_info.start_time.total_seconds() + time_offset if word_info.start_time else None,
                            'end_time': word_info.end_time.total_seconds() + time_offset if word_info.end_time else None,
                            'speaker_tag': speaker_tag
                        })
            
            # Convert to segments format
            segments = self._words_to_segments(all_words)
            
            return {
                'text': ' '.join(transcript_parts),
                'segments': segments,
                'language': self.language_code,
                'words': all_words
            }
        finally:
            # Clean up
            if os.path.exists(temp_audio_path.name):
                os.remove(temp_audio_path.name)
            if 'bucket_name' in locals() and 'blob_name' in locals():
                self._delete_from_gcs(bucket_name, blob_name)
    
    def _transcribe_inline(self, audio_data, sample_rate: int, time_offset: float) -> Dict:
        """Transcribe using inline recognition."""
        from google.cloud import speech
        import numpy as np
        
        audio_int16 = (audio_data * 32767).astype(np.int16)
        audio_content = audio_int16.tobytes()
        
        diarization_config = speech.SpeakerDiarizationConfig(
            enable_speaker_diarization=True,
            min_speaker_count=self.speaker_count,
            max_speaker_count=self.speaker_count
        )
        
        config = speech.RecognitionConfig(
            encoding=speech.RecognitionConfig.AudioEncoding.LINEAR16,
            sample_rate_hertz=sample_rate,
            language_code=self.language_code,
            enable_automatic_punctuation=True,
            enable_word_time_offsets=True,
            diarization_config=diarization_config,
            model='latest_long',
        )
        
        audio = speech.RecognitionAudio(content=audio_content)
        
        response = self.client.recognize(config=config, audio=audio)
        
        all_words = []
        transcript_parts = []
        
        if response.results:
            last_result = response.results[-1]
            alternative = last_result.alternatives[0]
            transcript_parts.append(alternative.transcript)
            
            if alternative.words:
                for word_info in alternative.words:
                    speaker_tag = getattr(word_info, 'speaker_tag', None)
                    all_words.append({
                        'word': word_info.word,
                        'start_time': word_info.start_time.total_seconds() + time_offset if word_info.start_time else None,
                        'end_time': word_info.end_time.total_seconds() + time_offset if word_info.end_time else None,
                        'speaker_tag': speaker_tag
                    })
        
        segments = self._words_to_segments(all_words)
        
        return {
            'text': ' '.join(transcript_parts),
            'segments': segments,
            'language': self.language_code,
            'words': all_words
        }
    
    def _words_to_segments(self, words: List[Dict]) -> List[Dict]:
        """Convert word-level data to segment format."""
        if not words:
            return []
        
        segments = []
        current_segment = {
            'start': words[0].get('start_time', 0),
            'end': words[0].get('end_time', 0),
            'text': words[0].get('word', '')
        }
        
        for word in words[1:]:
            # Simple grouping - can be improved
            current_segment['end'] = word.get('end_time', current_segment['end'])
            current_segment['text'] += ' ' + word.get('word', '')
        
        segments.append(current_segment)
        return segments
    
    def _upload_to_gcs(self, audio_path: str) -> tuple:
        """Upload audio file to Google Cloud Storage."""
        import uuid
        
        bucket_name = f"speech-transcription-{self.project_id}"
        try:
            bucket = self.storage_client.bucket(bucket_name)
            if not bucket.exists():
                bucket = self.storage_client.create_bucket(bucket_name, location='us')
        except Exception:
            bucket_name = f"speech-transcription-{uuid.uuid4().hex[:8]}"
            bucket = self.storage_client.create_bucket(bucket_name, location='us')
        
        blob_name = f"audio/{uuid.uuid4().hex}.wav"
        blob = bucket.blob(blob_name)
        blob.upload_from_filename(audio_path)
        
        gcs_uri = f"gs://{bucket_name}/{blob_name}"
        return gcs_uri, bucket_name, blob_name
    
    def _delete_from_gcs(self, bucket_name: str, blob_name: str):
        """Delete file from GCS."""
        try:
            bucket = self.storage_client.bucket(bucket_name)
            blob = bucket.blob(blob_name)
            blob.delete()
        except Exception:
            pass
    
    def get_speaker_diarization(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """
        Extract speaker diarization from Google Cloud transcription.
        Google Cloud includes speaker tags in the transcription itself.
        """
        words = transcription.get('words', [])
        if not words:
            return []
        
        # Group words by speaker tag
        speaker_segments = []
        current_speaker = None
        current_start = None
        current_end = None
        
        for word in words:
            speaker_tag = word.get('speaker_tag')
            if speaker_tag is None:
                continue
            
            speaker_label = f"SPEAKER_{speaker_tag:02d}"
            start_time = word.get('start_time')
            end_time = word.get('end_time')
            
            if speaker_label != current_speaker:
                if current_speaker is not None and current_start is not None:
                    speaker_segments.append((current_start, current_end or current_start, current_speaker))
                current_speaker = speaker_label
                current_start = start_time
                current_end = end_time
            else:
                current_end = end_time
        
        # Add final segment
        if current_speaker is not None and current_start is not None:
            speaker_segments.append((current_start, current_end or current_start, current_speaker))
        
        return normalize_speaker_labels(speaker_segments)

