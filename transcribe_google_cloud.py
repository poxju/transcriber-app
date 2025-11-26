#!/usr/bin/env python3
"""
Google Cloud Speech-to-Text Transcription
Transcribes audio/video files using Google Cloud Speech-to-Text API.
"""

import argparse
import os
import sys
import json
from pathlib import Path
from typing import List, Dict, Optional
import tempfile
import time

# Core dependencies
try:
    from google.cloud import speech
    from google.cloud import storage
    from google.oauth2 import service_account
    GOOGLE_CLOUD_AVAILABLE = True
except ImportError:
    GOOGLE_CLOUD_AVAILABLE = False

from moviepy.editor import VideoFileClip  # type: ignore
from docx import Document  # type: ignore
from docx.shared import RGBColor  # type: ignore
import librosa  # type: ignore
import soundfile as sf  # type: ignore
import uuid
import re


def normalize_speaker_labels_from_tags(words: List[Dict]) -> Dict[int, str]:
    """
    Create a mapping from speaker tag numbers to normalized speaker labels.
    Maps based on first appearance order to ensure consistency.
    
    Args:
        words: List of word dictionaries with speaker_tag keys
        
    Returns:
        Dictionary mapping speaker_tag (int) to normalized label (str) like "Speaker 1", "Speaker 2"
    """
    # Track unique tags in order of first appearance
    seen_tags = []
    unique_tags = set()
    for word_info in words:
        speaker_tag = word_info.get('speaker_tag')
        if speaker_tag is not None and speaker_tag not in unique_tags:
            seen_tags.append(speaker_tag)
            unique_tags.add(speaker_tag)
    
    # Create mapping: tag -> "Speaker N" based on first appearance order
    speaker_map = {}
    for idx, tag in enumerate(seen_tags, start=1):
        speaker_map[tag] = f"Speaker {idx}"
    
    return speaker_map


class GoogleCloudTranscriber:
    """Transcription class using Google Cloud Speech-to-Text API."""
    
    def __init__(self, credentials_path: str, language_code: str = "tr-TR", speaker_count: int = 2):
        """
        Initialize the Google Cloud transcriber.
        
        Args:
            credentials_path: Path to Google Cloud service account JSON credentials file
            language_code: Language code for transcription (e.g., 'tr-TR', 'en-US')
            speaker_count: Number of speakers for diarization (default: 2)
        """
        if not GOOGLE_CLOUD_AVAILABLE:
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
            
            # Get project ID from credentials
            with open(credentials_path, 'r') as f:
                creds_data = json.load(f)
                self.project_id = creds_data.get('project_id')
        except Exception as e:
            raise ValueError(f"Failed to load Google Cloud credentials: {e}")
        
        self.language_code = language_code
        self.speaker_count = speaker_count
        self.credentials_path = credentials_path
        print(f"✓ Google Cloud Speech-to-Text client initialized")
        print(f"  Language: {language_code}")
        print(f"  Speaker diarization: {speaker_count} speaker(s)")
        print(f"  Project ID: {self.project_id}")
    
    def extract_audio(self, video_path: str) -> str:
        """Extract audio from video file."""
        print(f"\n📹 Extracting audio from video...")
        print(f"  Input: {video_path}")
        
        try:
            video = VideoFileClip(video_path)
            audio = video.audio
            
            # Create temporary audio file
            temp_audio = tempfile.NamedTemporaryFile(delete=False, suffix='.wav')
            temp_audio_path = temp_audio.name
            temp_audio.close()
            
            # Write audio to WAV file
            audio.write_audiofile(temp_audio_path, verbose=False, logger=None)
            
            # Clean up
            audio.close()
            video.close()
            
            print(f"  ✓ Audio extracted: {temp_audio_path}")
            return temp_audio_path
            
        except Exception as e:
            raise RuntimeError(f"Failed to extract audio: {e}")
    
    def _upload_to_gcs(self, audio_path: str) -> tuple:
        """
        Upload audio file to Google Cloud Storage.
        
        Args:
            audio_path: Path to local audio file
            
        Returns:
            Tuple of (gcs_uri, bucket_name, blob_name)
        """
        print(f"  Status: Preparing to upload audio to Google Cloud Storage...")
        
        # Try to use an existing bucket first (common bucket name pattern)
        # If that fails, try to create a new one
        bucket_names_to_try = [
            f"speech-transcription-{self.project_id}",  # Project-specific bucket
            f"transcription-temp-{self.project_id}",    # Alternative name
            f"speech-transcription-{uuid.uuid4().hex[:8]}"  # Fallback unique name
        ]
        
        bucket = None
        bucket_name = None
        
        for name in bucket_names_to_try:
            try:
                bucket = self.storage_client.bucket(name)
                if bucket.exists():
                    bucket_name = name
                    print(f"  Using existing bucket: {bucket_name}")
                    break
            except Exception:
                continue
        
        # If no existing bucket found, try to create one
        if bucket_name is None:
            # Try a project-specific bucket name first
            bucket_name = f"speech-transcription-{self.project_id}"
            try:
                bucket = self.storage_client.create_bucket(bucket_name, location='us')
                print(f"  Created bucket: {bucket_name}")
            except Exception as create_error:
                # If that fails, try a unique name
                bucket_name = f"speech-transcription-{uuid.uuid4().hex[:8]}"
                try:
                    bucket = self.storage_client.create_bucket(bucket_name, location='us')
                    print(f"  Created bucket: {bucket_name}")
                except Exception as e:
                    # If creation fails, provide helpful error message with instructions
                    error_msg = (
                        f"Failed to create GCS bucket. Your service account needs 'Storage Admin' role.\n"
                        f"Options:\n"
                        f"1. Grant 'Storage Admin' role to your service account in Google Cloud Console\n"
                        f"2. Create a bucket manually:\n"
                        f"   - Go to: https://console.cloud.google.com/storage/create-bucket?project={self.project_id}\n"
                        f"   - Create bucket named: speech-transcription-{self.project_id}\n"
                        f"   - Location: us (or your preferred region)\n"
                        f"3. Or install gsutil and run:\n"
                        f"   gsutil mb -p {self.project_id} -l us gs://speech-transcription-{self.project_id}\n"
                        f"\nError details: {e}"
                    )
                    raise RuntimeError(error_msg)
        
        # Upload file
        try:
            blob_name = f"audio/{uuid.uuid4().hex}.wav"
            blob = bucket.blob(blob_name)
            blob.upload_from_filename(audio_path)
            
            gcs_uri = f"gs://{bucket_name}/{blob_name}"
            print(f"  ✓ Uploaded to: {gcs_uri}")
            
            return gcs_uri, bucket_name, blob_name
        except Exception as e:
            raise RuntimeError(f"Failed to upload file to GCS: {e}")
    
    def _delete_from_gcs(self, bucket_name: str, blob_name: str):
        """Delete file from GCS and optionally delete bucket."""
        try:
            bucket = self.storage_client.bucket(bucket_name)
            blob = bucket.blob(blob_name)
            blob.delete()
            print(f"  ✓ Deleted from GCS: gs://{bucket_name}/{blob_name}")
            
            # Try to delete bucket if it's empty (optional)
            try:
                # Check if bucket is empty
                blobs = list(bucket.list_blobs(max_results=1))
                if not blobs:
                    bucket.delete()
                    print(f"  ✓ Deleted empty bucket: {bucket_name}")
            except Exception:
                pass  # Ignore bucket deletion errors
        except Exception as e:
            print(f"  ⚠️  Warning: Failed to clean up GCS: {e}")
    
    def transcribe(self, audio_path: str) -> Dict:
        """
        Transcribe audio file using Google Cloud Speech-to-Text.
        For files >60s, uses batch recognition with GCS.
        For files <=60s, uses inline recognition.
        
        Args:
            audio_path: Path to audio file
            
        Returns:
            Dictionary with transcription results
        """
        print(f"\n🎤 Transcribing with Google Cloud Speech-to-Text...")
        print(f"  Audio file: {audio_path}")
        
        # Read audio file and get sample rate
        try:
            audio_data, sample_rate = librosa.load(audio_path, sr=None)
            duration = len(audio_data) / sample_rate
            print(f"  Audio duration: {duration:.1f}s")
            print(f"  Sample rate: {sample_rate} Hz")
        except Exception as e:
            raise RuntimeError(f"Failed to read audio file: {e}")
        
        # Convert to mono if stereo
        if len(audio_data.shape) > 1:
            audio_data = librosa.to_mono(audio_data)
        
        # Resample to 16kHz if needed
        target_sample_rate = 16000
        if sample_rate != target_sample_rate:
            print(f"  Resampling from {sample_rate} Hz to {target_sample_rate} Hz...")
            audio_data = librosa.resample(audio_data, orig_sr=sample_rate, target_sr=target_sample_rate)
            sample_rate = target_sample_rate
        
        # Save processed audio to temporary file for GCS upload (if needed)
        temp_audio_path = None
        gcs_uri = None
        bucket_name = None
        blob_name = None
        
        try:
            # For files longer than 60 seconds, use batch recognition with GCS
            if duration > 60:
                print(f"  File is longer than 60s, using batch recognition with GCS...")
                
                # Save processed audio to temporary file
                import numpy as np
                import soundfile as sf
                temp_audio_path = tempfile.NamedTemporaryFile(delete=False, suffix='.wav')
                sf.write(temp_audio_path.name, audio_data, target_sample_rate)
                temp_audio_path.close()
                
                # Upload to GCS
                gcs_uri, bucket_name, blob_name = self._upload_to_gcs(temp_audio_path.name)
                
                # Use batch recognition API (v2)
                return self._transcribe_batch_gcs(gcs_uri, bucket_name, blob_name)
            else:
                # For short files, use inline recognition
                return self._transcribe_inline(audio_path, audio_data, sample_rate)
                
        finally:
            # Clean up temporary files
            if temp_audio_path and os.path.exists(temp_audio_path.name):
                try:
                    os.remove(temp_audio_path.name)
                except Exception:
                    pass
            
            # Clean up GCS
            if bucket_name and blob_name:
                self._delete_from_gcs(bucket_name, blob_name)
    
    def _transcribe_batch_gcs(self, gcs_uri: str, bucket_name: str, blob_name: str) -> Dict:
        """Transcribe using batch recognition with GCS (for files >60s)."""
        print(f"  Using batch recognition API...")
        
        # Note: The v2 API uses different imports
        # For now, we'll use v1 API with long_running_recognize which also supports GCS
        try:
            # Configure speaker diarization
            # Note: min_speaker_count and max_speaker_count help guide the API
            # but it may detect fewer speakers if the audio doesn't have clear separation
            diarization_config = speech.SpeakerDiarizationConfig(
                enable_speaker_diarization=True,
                min_speaker_count=1,  # Allow at least 1 speaker
                max_speaker_count=self.speaker_count  # Up to requested count
            )
            
            print(f"  Speaker diarization config: min={diarization_config.min_speaker_count}, max={diarization_config.max_speaker_count}")
            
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
            print("  Status: Uploaded to GCS, starting transcription operation...")
            operation = self.client.long_running_recognize(config=config, audio=audio)
            
            print("  Status: Transcription operation started, waiting for Google Cloud to process...")
            print("  Note: This may take several minutes depending on audio length.")
            print("  Progress: Processing...", end='', flush=True)
            
            # Poll for completion with progress updates
            import time
            start_time = time.time()
            last_update = start_time
            
            # Poll for completion (timeout after 10 minutes)
            try:
                # Check operation status periodically
                while not operation.done():
                    elapsed = time.time() - start_time
                    if time.time() - last_update > 5:  # Update every 5 seconds
                        elapsed_min = int(elapsed // 60)
                        elapsed_sec = int(elapsed % 60)
                        print(f"\r  Status: Processing audio... ({elapsed_min}m {elapsed_sec}s elapsed)", end='', flush=True)
                        last_update = time.time()
                    time.sleep(1)  # Check every second
                
                response = operation.result(timeout=1)  # Get result immediately since done() returned True
                elapsed = time.time() - start_time
                elapsed_min = int(elapsed // 60)
                elapsed_sec = int(elapsed % 60)
                print(f"\r  Status: Transcription completed! ({elapsed_min}m {elapsed_sec}s total)")
            except Exception as e:
                elapsed = time.time() - start_time
                elapsed_min = int(elapsed // 60)
                elapsed_sec = int(elapsed % 60)
                print(f"\r  Status: Error after {elapsed_min}m {elapsed_sec}s")
                raise
            
            print("  Status: Processing results and extracting speaker information...")
            print(f"  Total results: {len(response.results)}")
            
            # Process results - speaker tags are only in the last result
            all_words = []
            transcript_parts = []
            
            if response.results:
                # Check all results to see which ones have speaker tags
                for idx, result in enumerate(response.results):
                    if result.alternatives:
                        alt = result.alternatives[0]
                        if alt.words:
                            tags_in_result = set()
                            for word_info in alt.words:
                                tag = getattr(word_info, 'speaker_tag', None)
                                if tag is not None:
                                    tags_in_result.add(tag)
                            if tags_in_result:
                                print(f"  Result {idx + 1}: Found speaker tags {sorted(tags_in_result)}")
                            else:
                                print(f"  Result {idx + 1}: No speaker tags")
                
                # Use the last result (should have speaker tags if diarization worked)
                last_result = response.results[-1]
                alternative = last_result.alternatives[0]
                transcript_parts.append(alternative.transcript)
                
                speaker_tags_found = set()
                words_with_tags = 0
                words_without_tags = 0
                
                if alternative.words:
                    print(f"  Processing {len(alternative.words)} words from last result...")
                    for word_info in alternative.words:
                        speaker_tag = getattr(word_info, 'speaker_tag', None)
                        if speaker_tag is not None:
                            speaker_tags_found.add(speaker_tag)
                            words_with_tags += 1
                        else:
                            words_without_tags += 1
                            
                        all_words.append({
                            'word': word_info.word,
                            'start_time': word_info.start_time.total_seconds() if word_info.start_time else None,
                            'end_time': word_info.end_time.total_seconds() if word_info.end_time else None,
                            'speaker_tag': speaker_tag
                        })
                    
                    print(f"  Words with speaker tags: {words_with_tags}")
                    print(f"  Words without speaker tags: {words_without_tags}")
                    if speaker_tags_found:
                        print(f"  ✓ Found {len(speaker_tags_found)} unique speaker(s): {sorted(speaker_tags_found)}")
                    else:
                        print(f"  ⚠️  WARNING: No speaker tags found! Speaker diarization may not be working.")
                        print(f"     This could mean:")
                        print(f"     1. The audio doesn't have clear speaker separation")
                        print(f"     2. Speaker diarization configuration issue")
                        print(f"     3. The API didn't return speaker tags")
            
            # Format transcription with speaker labels
            formatted_segments = self._format_with_speakers(all_words, transcript_parts)
            
            print(f"\n  ✓ Transcription completed")
            print(f"  Text length: {len(' '.join(transcript_parts))} characters")
            
            return {
                'text': formatted_segments,
                'words': all_words,
                'language_code': self.language_code
            }
            
        except Exception as e:
            raise RuntimeError(f"Batch recognition failed: {e}")
    
    def _transcribe_inline(self, audio_path: str, audio_data, sample_rate: int) -> Dict:
        """Transcribe using inline recognition (for files <=60s)."""
        print(f"  Using inline recognition...")
        
        # Convert to int16 format
        import numpy as np
        audio_int16 = (audio_data * 32767).astype(np.int16)
        audio_content = audio_int16.tobytes()
        
        # Configure speaker diarization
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
        
        print("  Starting transcription...")
        
        try:
            response = self.client.recognize(config=config, audio=audio)
            
            # Process results - speaker tags are only in the last result
            all_words = []
            transcript_parts = []
            
            if response.results:
                last_result = response.results[-1]
                alternative = last_result.alternatives[0]
                transcript_parts.append(alternative.transcript)
                
                speaker_tags_found = set()
                if alternative.words:
                    for word_info in alternative.words:
                        speaker_tag = getattr(word_info, 'speaker_tag', None)
                        if speaker_tag is not None:
                            speaker_tags_found.add(speaker_tag)
                        all_words.append({
                            'word': word_info.word,
                            'start_time': word_info.start_time.total_seconds() if word_info.start_time else None,
                            'end_time': word_info.end_time.total_seconds() if word_info.end_time else None,
                            'speaker_tag': speaker_tag
                        })
                    
                    if speaker_tags_found:
                        print(f"  Found {len(speaker_tags_found)} speaker(s): {sorted(speaker_tags_found)}")
                    else:
                        print(f"  ⚠️  No speaker tags found in response")
            
            # Format transcription with speaker labels
            formatted_segments = self._format_with_speakers(all_words, transcript_parts)
            
            print(f"\n  ✓ Transcription completed")
            print(f"  Text length: {len(' '.join(transcript_parts))} characters")
            
            return {
                'text': formatted_segments,
                'words': all_words,
                'language_code': self.language_code
            }
            
        except Exception as e:
            raise RuntimeError(f"Google Cloud transcription failed: {e}")
    
            # Short file - process directly
            print("  Starting transcription...")
            audio_content = audio_int16.tobytes()
            audio = speech.RecognitionAudio(content=audio_content)
            
            try:
                response = self.client.recognize(config=config, audio=audio)
                
                # When speaker diarization is enabled, speaker tags are only in the last result
                # Process only the last result to avoid duplication
                if response.results:
                    # Get the last result (contains speaker tags)
                    last_result = response.results[-1]
                    alternative = last_result.alternatives[0]
                    
                    # Only add transcript from last result (it contains the full transcript with speaker tags)
                    transcript_parts.append(alternative.transcript)
                    
                    # Collect word timestamps and speaker tags from the last result
                    if alternative.words:
                        speaker_tags_found = set()
                        for word_info in alternative.words:
                            # Google Cloud provides speaker_tag as an integer attribute
                            speaker_tag = getattr(word_info, 'speaker_tag', None)
                            if speaker_tag is not None:
                                speaker_tags_found.add(speaker_tag)
                            all_words.append({
                                'word': word_info.word,
                                'start_time': word_info.start_time.total_seconds() if word_info.start_time else None,
                                'end_time': word_info.end_time.total_seconds() if word_info.end_time else None,
                                'speaker_tag': speaker_tag
                            })
                        if speaker_tags_found:
                            print(f"\n  Found {len(speaker_tags_found)} speaker(s): {sorted(speaker_tags_found)}")
                        else:
                            print(f"\n  ⚠️  No speaker tags found in response")
            except Exception as e:
                raise RuntimeError(f"Google Cloud transcription failed: {e}")
        else:
            # Long file - split into chunks
            total_chunks = int(np.ceil(len(audio_int16) / chunk_samples))
            print(f"  File is too long for inline processing. Splitting into {total_chunks} chunks...")
            print("  Starting transcription...")
            
            for chunk_idx in range(total_chunks):
                start_idx = chunk_idx * chunk_samples
                end_idx = min(start_idx + chunk_samples, len(audio_int16))
                chunk_audio = audio_int16[start_idx:end_idx]
                chunk_duration = len(chunk_audio) / sample_rate
                chunk_start_time = start_idx / sample_rate
                
                print(f"  Processing chunk {chunk_idx + 1}/{total_chunks} ({chunk_duration:.1f}s, starts at {chunk_start_time:.1f}s)...", end='', flush=True)
                
                audio_content = chunk_audio.tobytes()
                audio = speech.RecognitionAudio(content=audio_content)
                
                try:
                    response = self.client.recognize(config=config, audio=audio)
                    
                    # When speaker diarization is enabled, speaker tags are only in the last result
                    # Process only the last result to avoid duplication
                    if response.results:
                        # Get the last result (contains speaker tags)
                        last_result = response.results[-1]
                        alternative = last_result.alternatives[0]
                        
                        # Only add transcript from last result (it contains the full transcript with speaker tags)
                        transcript_parts.append(alternative.transcript)
                        
                        # Collect word timestamps and speaker tags from the last result (adjust for chunk offset)
                        if alternative.words:
                            chunk_speaker_tags = set()
                            for word_info in alternative.words:
                                start_time = word_info.start_time.total_seconds() if word_info.start_time else None
                                end_time = word_info.end_time.total_seconds() if word_info.end_time else None
                                # Google Cloud provides speaker_tag as an integer attribute (1-indexed)
                                speaker_tag = getattr(word_info, 'speaker_tag', None)
                                if speaker_tag is not None:
                                    chunk_speaker_tags.add(speaker_tag)
                                
                                # Adjust timestamps to account for chunk offset
                                if start_time is not None:
                                    start_time += chunk_start_time
                                if end_time is not None:
                                    end_time += chunk_start_time
                                
                                all_words.append({
                                    'word': word_info.word,
                                    'start_time': start_time,
                                    'end_time': end_time,
                                    'speaker_tag': speaker_tag
                                })
                            if chunk_speaker_tags:
                                print(f" (speakers: {sorted(chunk_speaker_tags)})", end='', flush=True)
                    
                    print(" ✓")
                except Exception as e:
                    print(f" ✗")
                    raise RuntimeError(f"Google Cloud transcription failed on chunk {chunk_idx + 1}: {e}")
        
        # Debug: Check if we have speaker tags
        words_with_tags = [w for w in all_words if w.get('speaker_tag') is not None]
        unique_speakers = set(w.get('speaker_tag') for w in words_with_tags if w.get('speaker_tag') is not None)
        
        if words_with_tags:
            print(f"\n  Speaker tags found: {len(words_with_tags)} words with tags, {len(unique_speakers)} unique speaker(s): {sorted(unique_speakers)}")
        else:
            print(f"\n  ⚠️  Warning: No speaker tags found in any words. Speaker diarization may not be working.")
        
        # Format transcription with speaker labels
        formatted_segments = self._format_with_speakers(all_words, transcript_parts)
        
        print(f"\n  ✓ Transcription completed")
        print(f"  Text length: {len(' '.join(transcript_parts))} characters")
        
        return {
            'text': formatted_segments,
            'words': all_words,
            'language_code': self.language_code
        }
    
    def _format_time(self, seconds: float) -> str:
        """Format seconds to HH:MM:SS format."""
        hours = int(seconds // 3600)
        minutes = int((seconds % 3600) // 60)
        secs = int(seconds % 60)
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    
    def _format_with_speakers(self, words: List[Dict], transcript_parts: List[str]) -> str:
        """
        Format transcription with speaker labels based on speaker tags.
        
        Args:
            words: List of word dictionaries with speaker tags
            transcript_parts: List of transcript text parts
            
        Returns:
            Formatted transcription string with speaker labels
        """
        if not words or not any(w.get('speaker_tag') for w in words):
            # No speaker diarization data, return plain transcript
            return ' '.join(transcript_parts)
        
        # Group words by speaker and time segments
        segments = []
        current_speaker = None
        current_text = []
        current_start_time = None
        
        for word_info in words:
            speaker_tag = word_info.get('speaker_tag')
            word = word_info.get('word', '')
            start_time = word_info.get('start_time')
            
            if speaker_tag is None:
                # No speaker tag, add to current segment or create new one
                if current_speaker is not None:
                    current_text.append(word)
                continue
            
            # Normalize speaker tag to "Speaker 1", "Speaker 2", etc.
            # First, we need to build the speaker map from all words
            # For now, use a simple mapping based on tag value
            # We'll normalize properly after collecting all segments
            speaker_label = f"SPEAKER_{speaker_tag:02d}"
            
            if speaker_label != current_speaker:
                # New speaker detected, save previous segment
                if current_speaker is not None and current_text:
                    segments.append({
                        'speaker': current_speaker,
                        'text': ' '.join(current_text),
                        'start': current_start_time or 0
                    })
                
                # Start new segment
                current_speaker = speaker_label
                current_text = [word]
                current_start_time = start_time
            else:
                # Same speaker, continue text
                current_text.append(word)
                if current_start_time is None and start_time is not None:
                    current_start_time = start_time
        
        # Add final segment
        if current_speaker is not None and current_text:
            segments.append({
                'speaker': current_speaker,
                'text': ' '.join(current_text),
                'start': current_start_time or 0
            })
        
        # Normalize speaker labels to "Speaker 1", "Speaker 2", etc.
        speaker_map = normalize_speaker_labels_from_tags(words)
        for segment in segments:
            # Extract speaker tag from label like "SPEAKER_01"
            original_label = segment['speaker']
            if original_label.startswith('SPEAKER_'):
                try:
                    tag_num = int(original_label.replace('SPEAKER_', ''))
                    if tag_num in speaker_map:
                        segment['speaker'] = speaker_map[tag_num]
                except ValueError:
                    pass  # Keep original if parsing fails
        
        # Format output similar to local transcription: [HH:MM:SS] Speaker 1: text
        formatted_lines = []
        for segment in segments:
            time_str = self._format_time(segment['start'])
            formatted_lines.append(f"[{time_str}] {segment['speaker']}: {segment['text']}")
        
        return '\n\n'.join(formatted_lines) if formatted_lines else ' '.join(transcript_parts)
    
    def save_txt(self, transcription_text: str, output_path: str):
        """Save transcription to TXT file."""
        with open(output_path, 'w', encoding='utf-8') as f:
            f.write(transcription_text)
        print(f"  ✓ Saved TXT: {output_path}")
    
    def save_docx(self, transcription_text: str, output_path: str):
        """Save transcription to DOCX file with formatting."""
        doc = Document()
        doc.add_heading('Video Transcription', 0)
        
        # Parse transcription text to extract timestamps, speakers, and text
        # Format: [HH:MM:SS] Speaker 1: text
        import re
        pattern = r'\[(\d{2}:\d{2}:\d{2})\]\s+(Speaker\s+\d+):\s+(.+?)(?=\n\[|\Z)'
        matches = re.findall(pattern, transcription_text, re.DOTALL)
        
        if not matches:
            # Fallback: just add paragraphs as-is
            paragraphs = transcription_text.split('\n\n')
            for para_text in paragraphs:
                if para_text.strip():
                    doc.add_paragraph(para_text.strip())
        else:
            for time_str, speaker, text in matches:
                para = doc.add_paragraph()
                para.add_run(f"[{time_str}] ").bold = True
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
                
                # Add text with proper spacing after punctuation
                text_with_spaces = re.sub(r'([.,!?;:])([^\s])', r'\1 \2', text.strip())
                para.add_run(text_with_spaces)
                para.alignment = 3  # Justify alignment
        
        doc.save(output_path)
        print(f"  ✓ Saved DOCX: {output_path}")


def main():
    """Main entry point."""
    parser = argparse.ArgumentParser(
        description="Transcribe audio/video files using Google Cloud Speech-to-Text"
    )
    parser.add_argument(
        "video",
        type=str,
        help="Path to input video/audio file"
    )
    parser.add_argument(
        "--credentials",
        type=str,
        required=True,
        help="Path to Google Cloud service account JSON credentials file"
    )
    parser.add_argument(
        "--language",
        type=str,
        default="tr-TR",
        help="Language code (default: tr-TR). Examples: tr-TR, en-US, de-DE, fr-FR, es-ES"
    )
    parser.add_argument(
        "--speaker-count",
        type=int,
        default=2,
        help="Number of speakers for diarization (default: 2)"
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
    
    args = parser.parse_args()
    
    # Validate credentials file
    if not os.path.exists(args.credentials):
        print(f"ERROR: Credentials file not found: {args.credentials}")
        sys.exit(1)
    
    # Convert language code if needed (e.g., 'tr' -> 'tr-TR')
    language_code = args.language
    if len(language_code) == 2:
        # Add region code (default to same as language)
        language_code = f"{language_code}-{language_code.upper()}"
    
    try:
        # Initialize transcriber
        transcriber = GoogleCloudTranscriber(
            credentials_path=args.credentials,
            language_code=language_code,
            speaker_count=args.speaker_count
        )
        
        # Extract audio if video
        video_extensions = ['.mp4', '.avi', '.mov', '.mkv', '.webm']
        file_ext = Path(args.video).suffix.lower()
        
        if file_ext in video_extensions:
            audio_path = transcriber.extract_audio(args.video)
            temp_audio = True
        else:
            audio_path = args.video
            temp_audio = False
        
        try:
            # Transcribe
            result = transcriber.transcribe(audio_path)
            transcription_text = result['text']
            
            # Determine output directory
            if args.output:
                output_dir = Path(args.output)
                output_dir.mkdir(parents=True, exist_ok=True)
            else:
                output_dir = Path(args.video).parent
            
            base_name = Path(args.video).stem
            
            # Save outputs
            if 'txt' in args.formats:
                txt_path = output_dir / f"{base_name}_transcription.txt"
                transcriber.save_txt(transcription_text, str(txt_path))
            
            if 'docx' in args.formats:
                docx_path = output_dir / f"{base_name}_transcription.docx"
                transcriber.save_docx(transcription_text, str(docx_path))
            
            print("\n✓ Transcription completed successfully!")
            print(f"Output files saved in: {output_dir}")
            
        finally:
            # Clean up temporary audio file
            if temp_audio and os.path.exists(audio_path):
                try:
                    os.remove(audio_path)
                except Exception:
                    pass
        
    except Exception as e:
        print(f"\n✗ ERROR: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()

