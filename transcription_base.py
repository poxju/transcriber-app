#!/usr/bin/env python3
"""
Base Template Method class for transcription pipeline.
This class defines the common transcription workflow that all models follow.
"""

from abc import ABC, abstractmethod
from pathlib import Path
from typing import List, Tuple, Dict, Optional
import os
import tempfile
import time

from moviepy.editor import VideoFileClip  # type: ignore
from docx import Document  # type: ignore
from docx.shared import RGBColor  # type: ignore
import librosa  # type: ignore

from progress_tracker import ProgressTracker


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


class TranscriptionStrategy(ABC):
    """
    Strategy interface for transcription models.
    Each concrete strategy implements how to perform model inference.
    """
    
    @abstractmethod
    def transcribe(self, audio_path: str, audio_duration: float = None, time_offset: float = 0.0) -> Dict:
        """
        Perform transcription on audio file.
        
        Args:
            audio_path: Path to audio file
            audio_duration: Optional audio duration in seconds
            time_offset: Time offset to add to all timestamps (for chunked processing)
            
        Returns:
            Dictionary with transcription results. Must contain:
            - 'text': Full transcription text
            - 'segments': List of segment dicts with 'start', 'end', 'text' keys
            - 'language': Language code (optional)
        """
        pass
    
    @abstractmethod
    def get_speaker_diarization(self, audio_path: str, transcription: Dict) -> List[Tuple[float, float, str]]:
        """
        Perform speaker diarization on audio.
        
        Args:
            audio_path: Path to audio file
            transcription: Transcription result dictionary
            
        Returns:
            List of tuples: (start_time, end_time, speaker_label)
        """
        pass


class BaseTranscriber:
    """
    Template Method base class for transcription pipeline.
    
    This class defines the common workflow:
    1. Load audio (extract from video)
    2. Preprocess (chunking if needed)
    3. Call model (via strategy)
    4. Postprocess (merge with speakers, save files)
    
    The only step that varies is step 3, which is handled by the TranscriptionStrategy.
    """
    
    def __init__(self, strategy: TranscriptionStrategy, chunk_duration: float = None):
        """
        Initialize the transcriber with a transcription strategy.
        
        Args:
            strategy: TranscriptionStrategy instance to use for model inference
            chunk_duration: Duration in seconds for each chunk (None = no segmentation)
        """
        self.strategy = strategy
        self.chunk_duration = chunk_duration
    
    def extract_audio(self, video_path: str, output_path: str = None, video_duration: float = None) -> str:
        """
        Extract audio from MP4 video file with improved quality.
        
        Args:
            video_path: Path to input MP4 file
            output_path: Optional path for output audio file
            video_duration: Optional video duration (will be calculated if not provided)
            
        Returns:
            Path to extracted audio file
        """
        if output_path is None:
            output_path = os.path.join(
                tempfile.gettempdir(),
                f"{Path(video_path).stem}_audio.wav"
            )
        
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
        duration_str = f"{int(video_duration//60)}m {int(video_duration%60)}s"
        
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
        
        base_name = Path(audio_path).stem
        temp_dir = tempfile.gettempdir()
        
        try:
            from pydub import AudioSegment  # type: ignore
            audio = AudioSegment.from_file(audio_path)
            
            for i in range(num_chunks):
                start_time = i * chunk_duration
                end_time = min((i + 1) * chunk_duration, audio_duration)
                
                # Extract chunk - ensure values are within safe integer range
                # Python int can handle large values, but pydub might have limits
                start_ms = max(0, int(start_time * 1000))
                end_ms = min(len(audio), int(end_time * 1000))
                
                # Ensure end_ms is greater than start_ms
                if end_ms <= start_ms:
                    end_ms = min(len(audio), start_ms + 1)
                
                chunk_audio = audio[start_ms:end_ms]
                
                # Save chunk
                chunk_path = os.path.join(temp_dir, f"{base_name}_chunk_{i:03d}.wav")
                chunk_audio.export(chunk_path, format="wav")
                
                chunks.append((chunk_path, start_time, end_time))
                
                # Show progress
                percentage = int(((i + 1) / num_chunks) * 100)
                if percentage % 25 == 0 or i + 1 == num_chunks:
                    print(f"\r  Status: Splitting audio into chunks... {percentage}%", end='', flush=True)
            
            print()  # New line after progress
            print(f"✓ Created {len(chunks)} audio chunks")
            
        except ImportError:
            # Fallback: use ffmpeg directly
            import subprocess
            for i in range(num_chunks):
                start_time = i * chunk_duration
                end_time = min((i + 1) * chunk_duration, audio_duration)
                duration = end_time - start_time
                
                # Ensure time values are reasonable (prevent overflow)
                start_time_safe = max(0.0, min(start_time, 86400.0 * 365))  # Max 1 year
                duration_safe = max(0.1, min(duration, 86400.0 * 365))  # Max 1 year, min 0.1s
                
                chunk_path = os.path.join(temp_dir, f"{base_name}_chunk_{i:03d}.wav")
                
                # Use ffmpeg to extract chunk
                subprocess.run([
                    'ffmpeg', '-i', audio_path,
                    '-ss', str(start_time_safe),
                    '-t', str(duration_safe),
                    '-ar', '16000',
                    '-ac', '1',
                    '-y',  # Overwrite output file
                    chunk_path
                ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
                
                chunks.append((chunk_path, start_time, end_time))
                
                # Show progress
                percentage = int(((i + 1) / num_chunks) * 100)
                if percentage % 25 == 0 or i + 1 == num_chunks:
                    print(f"\r  Status: Splitting audio into chunks... {percentage}%", end='', flush=True)
            
            print()  # New line after progress
            print(f"✓ Created {len(chunks)} audio chunks")
        
        return chunks
    
    def merge_transcription_with_speakers(
        self,
        transcription: Dict,
        speaker_segments: List[Tuple[float, float, str]]
    ) -> List[Dict]:
        """
        Merge transcription segments with speaker labels.
        Combines consecutive segments from the same speaker into single entries.
        
        Args:
            transcription: Transcription result dictionary
            speaker_segments: List of (start, end, speaker) tuples
            
        Returns:
            List of merged segments with text and speaker info
        """
        merged_segments = []
        
        if not speaker_segments:
            # No speaker diarization, just return transcription segments
            for segment in transcription['segments']:
                # Validate and clamp segment timestamps to prevent overflow
                seg_start = max(0.0, min(float(segment.get('start', 0.0)), 86400.0 * 365))  # Max 1 year
                seg_end = max(seg_start, min(float(segment.get('end', seg_start)), 86400.0 * 365))  # Max 1 year, >= start
                
                merged_segments.append({
                    'start': seg_start,
                    'end': seg_end,
                    'speaker': 'Speaker 1',
                    'text': segment.get('text', '').strip()
                })
            # Still combine consecutive segments from same speaker
            return self._combine_consecutive_speakers(merged_segments)
        
        # Create speaker mapping for each time point
        for segment in transcription['segments']:
            # Validate and clamp segment timestamps to prevent overflow
            seg_start = max(0.0, min(float(segment.get('start', 0.0)), 86400.0 * 365))  # Max 1 year
            seg_end = max(seg_start, min(float(segment.get('end', seg_start)), 86400.0 * 365))  # Max 1 year, >= start
            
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
        with open(output_path, 'w', encoding='utf-8') as f:
            for segment in merged_segments:
                try:
                    speaker = segment.get('speaker', 'Speaker 1')
                    text = segment.get('text', '')
                    # Validate timestamp before formatting
                    start_seconds = max(0.0, min(float(segment.get('start', 0.0)), 86400.0 * 365))
                    start_time = self._format_time(start_seconds)
                    
                    f.write(f"[{start_time}] {speaker}: {text}\n\n")
                except (ValueError, TypeError, OverflowError) as e:
                    # Skip segments with invalid timestamps
                    print(f"Warning: Skipping segment with invalid timestamp: {e}")
                    continue
    
    def save_docx(self, merged_segments: List[Dict], output_path: str):
        """
        Save transcription to DOCX file with formatting.
        
        Args:
            merged_segments: List of merged segments
            output_path: Path for output DOCX file
        """
        doc = Document()
        doc.add_heading('Video Transcription', 0)
        
        for segment in merged_segments:
            try:
                speaker = segment.get('speaker', 'Speaker 1')
                text = segment.get('text', '')
                # Validate timestamp before formatting
                start_seconds = max(0.0, min(float(segment.get('start', 0.0)), 86400.0 * 365))
                start_time = self._format_time(start_seconds)
                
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
            except (ValueError, TypeError, OverflowError) as e:
                # Skip segments with invalid timestamps
                print(f"Warning: Skipping segment with invalid timestamp: {e}")
                continue
        
        doc.save(output_path)
    
    def _format_time(self, seconds: float) -> str:
        """Format seconds to HH:MM:SS format."""
        # Clamp values to prevent overflow and ensure they're within reasonable range
        seconds = max(0.0, min(seconds, 86400.0 * 365))  # Max 1 year (safety limit)
        
        try:
            hours = int(seconds // 3600)
            minutes = int((seconds % 3600) // 60)
            secs = int(seconds % 60)
            return f"{hours:02d}:{minutes:02d}:{secs:02d}"
        except (OverflowError, ValueError) as e:
            # Fallback for very large values
            return f"{int(seconds // 3600):d}:{int((seconds % 3600) // 60):02d}:{int(seconds % 60):02d}"
    
    def process(self, video_path: str, output_dir: str = None, formats: List[str] = None, transcription_mode: str = 'raw'):
        """
        Main processing function - Template Method.
        
        This method defines the common workflow:
        1. Load audio (extract from video)
        2. Preprocess (chunking if needed)
        3. Call model (via strategy)
        4. Postprocess (merge with speakers, save files)
        
        Args:
            video_path: Path to input MP4 file
            output_dir: Directory for output files (default: same as input)
            formats: List of output formats (default: ['txt', 'docx'])
            transcription_mode: Transcription mode - 'raw' (verbatim) or 'fluent' (spelling corrected)
        """
        if formats is None:
            formats = ['txt', 'docx']
        
        # Store transcription mode for potential future use
        self.transcription_mode = transcription_mode
        
        video_path = Path(video_path)
        if not video_path.exists():
            raise FileNotFoundError(f"Video file not found: {video_path}")
        
        if output_dir is None:
            output_dir = video_path.parent
        else:
            output_dir = Path(output_dir)
            output_dir.mkdir(parents=True, exist_ok=True)
        
        base_name = video_path.stem
        
        # Initialize progress tracker
        with ProgressTracker(total_steps=100, send_json=True) as progress:
            # Get video duration first for time estimation
            progress.update_status("Loading video file...", 5, step='loading_video')
            video = VideoFileClip(str(video_path))
            video_duration = video.duration
            video.close()
            
            # Step 1: Load audio (extract from video)
            progress.update_status("Extracting audio from video...", 10, step='extracting_audio')
            audio_path = self.extract_audio(str(video_path), video_duration=video_duration)
            
            # List to track temporary files for cleanup
            temp_files = [audio_path]
            
            try:
                # Step 2: Preprocess (chunking if needed)
                if self.chunk_duration and video_duration > self.chunk_duration:
                    num_chunks = int(video_duration / self.chunk_duration) + (1 if video_duration % self.chunk_duration > 0 else 0)
                    progress.update_status(
                        f"Splitting audio into {num_chunks} chunks...", 
                        15, 
                        step='splitting_audio',
                        num_chunks=num_chunks
                    )
                    chunks = self.split_audio_into_chunks(audio_path, self.chunk_duration, video_duration)
                    temp_files.extend([chunk_path for chunk_path, _, _ in chunks])
                    
                    # Process each chunk
                    all_segments = []
                    all_speaker_segments = []
                    total_chunks = len(chunks)
                    
                    # Calculate progress allocation: 15% for setup, 70% for transcription (distributed across chunks), 10% for merging, 5% for saving
                    transcription_start = 20
                    transcription_end = 85
                    progress_per_chunk = (transcription_end - transcription_start) / total_chunks
                    
                    for i, (chunk_path, chunk_start, chunk_end) in enumerate(chunks):
                        chunk_num = i + 1
                        chunk_progress = transcription_start + (i * progress_per_chunk)
                        
                        progress.update_status(
                            f"Transcribing chunk {chunk_num}/{total_chunks} ({chunk_start/60:.1f}m - {chunk_end/60:.1f}m)...",
                            int(chunk_progress),
                            step='transcribing_chunk',
                            chunk_num=chunk_num,
                            total_chunks=total_chunks,
                            chunk_start=chunk_start,
                            chunk_end=chunk_end
                        )
                        
                        chunk_duration = chunk_end - chunk_start
                        
                        # Step 3: Call model (via strategy)
                        chunk_transcription = self.strategy.transcribe(
                            chunk_path, 
                            audio_duration=chunk_duration, 
                            time_offset=chunk_start
                        )
                        
                        progress.update_status(
                            f"Identifying speakers in chunk {chunk_num}/{total_chunks}...",
                            int(chunk_progress + progress_per_chunk * 0.6),
                            step='identifying_speakers',
                            chunk_num=chunk_num,
                            total_chunks=total_chunks
                        )
                        
                        # Get speaker diarization for chunk
                        chunk_speaker_segments = self.strategy.get_speaker_diarization(
                            chunk_path, 
                            transcription=chunk_transcription
                        )
                        
                        # Adjust speaker segment timestamps
                        adjusted_speaker_segments = [
                            (start + chunk_start, end + chunk_start, speaker) 
                            for start, end, speaker in chunk_speaker_segments
                        ]
                        
                        all_segments.extend(chunk_transcription['segments'])
                        all_speaker_segments.extend(adjusted_speaker_segments)
                    
                    # Combine all chunks into single transcription result
                    progress.update_status("Combining chunks...", 85, step='combining_chunks')
                    transcription = {
                        'text': ' '.join(seg.get('text', '') for seg in all_segments),
                        'segments': all_segments,
                        'language': chunk_transcription.get('language', 'tr')
                    }
                    
                    speaker_segments = all_speaker_segments
                    
                else:
                    # Process entire audio file without segmentation
                    progress.update_status("Transcribing audio...", 30, step='transcribing_audio')
                    # Step 3: Call model (via strategy)
                    transcription = self.strategy.transcribe(audio_path, audio_duration=video_duration)
                    
                    progress.update_status("Identifying speakers...", 70, step='identifying_speakers')
                    speaker_segments = self.strategy.get_speaker_diarization(audio_path, transcription=transcription)
                
                # Step 4: Postprocess (merge with speakers, save files)
                progress.update_status("Merging transcription segments with speaker labels...", 88, step='merging_segments')
                merged_segments = self.merge_transcription_with_speakers(
                    transcription,
                    speaker_segments
                )
                
                # Save outputs
                progress.update_status("Saving transcription files...", 92, step='saving_files', formats=formats)
                if 'txt' in formats:
                    txt_path = output_dir / f"{base_name}_transcription.txt"
                    self.save_txt(merged_segments, str(txt_path))
                
                if 'docx' in formats:
                    docx_path = output_dir / f"{base_name}_transcription.docx"
                    self.save_docx(merged_segments, str(docx_path))
                
                progress.update_status("Completed!", 100, step='completed')
            
            finally:
                # Clean up all temporary files
                progress.update_status("Cleaning up temporary files...", 99, step='cleaning_up')
                for temp_file in temp_files:
                    if os.path.exists(temp_file):
                        try:
                            os.remove(temp_file)
                        except Exception:
                            pass  # Ignore errors during cleanup
        
        print("\n✓ Transcription completed successfully!")
        print(f"Output files saved in: {output_dir}")