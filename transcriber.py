#!/usr/bin/env python3
"""
Unified Transcription System using Template Method and Strategy patterns.

This module provides a single unified interface for transcription that works
with multiple underlying models (Whisper, Faster-Whisper, Google Cloud).

Usage:
    from transcriber import Transcriber
    from transcription_strategies import WhisperStrategy
    
    # Create strategy
    strategy = WhisperStrategy(model_size="base", language="tr")
    
    # Create transcriber with strategy
    transcriber = Transcriber(strategy=strategy)
    
    # Process video
    transcriber.process("video.mp4", output_dir="./output")
"""

from transcription_base import BaseTranscriber
from transcription_strategies import (
    WhisperStrategy,
    FasterWhisperStrategy,
    GoogleCloudStrategy
)


class Transcriber(BaseTranscriber):
    """
    Unified transcription class that uses the Template Method pattern.
    
    This class doesn't know about specific models - it only knows about
    the TranscriptionStrategy interface. The actual model inference is
    handled by the strategy object.
    
    Example:
        # Using Whisper
        strategy = WhisperStrategy(model_size="base")
        transcriber = Transcriber(strategy=strategy)
        transcriber.process("video.mp4")
        
        # Using Faster-Whisper
        strategy = FasterWhisperStrategy(model_size="large-v3")
        transcriber = Transcriber(strategy=strategy)
        transcriber.process("video.mp4")
        
        # Using Google Cloud
        strategy = GoogleCloudStrategy(credentials_path="credentials.json")
        transcriber = Transcriber(strategy=strategy)
        transcriber.process("video.mp4")
    """
    
    def __init__(self, strategy, chunk_duration: float = None):
        """
        Initialize transcriber with a transcription strategy.
        
        Args:
            strategy: TranscriptionStrategy instance (WhisperStrategy, 
                     FasterWhisperStrategy, or GoogleCloudStrategy)
            chunk_duration: Duration in seconds for each chunk (None = no segmentation)
        """
        super().__init__(strategy=strategy, chunk_duration=chunk_duration)
        self.strategy = strategy

