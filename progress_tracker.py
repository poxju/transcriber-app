#!/usr/bin/env python3
"""
Progress tracking system for transcription pipeline.
Provides a unified progress bar and status messages.
"""

try:
    from tqdm import tqdm
    TQDM_AVAILABLE = True
except ImportError:
    TQDM_AVAILABLE = False
    # Fallback: create a simple mock tqdm class
    class tqdm:
        def __init__(self, *args, **kwargs):
            self.total = kwargs.get('total', 100)
            self.n = 0
            self.desc = kwargs.get('desc', '')
        
        def update(self, n=1):
            self.n += n
        
        def set_description(self, desc):
            self.desc = desc
            if TQDM_AVAILABLE == False:
                print(f"  {desc}")
        
        def close(self):
            pass
        
        def __enter__(self):
            return self
        
        def __exit__(self, *args):
            self.close()


class ProgressTracker:
    """
    Tracks progress through the transcription pipeline.
    Shows a single progress bar for the entire process with status messages.
    """
    
    def __init__(self, total_steps: int = 100):
        """
        Initialize progress tracker.
        
        Args:
            total_steps: Total number of progress steps (default: 100)
        """
        self.total_steps = total_steps
        self.current_step = 0
        self.pbar = None
        self._start()
    
    def _start(self):
        """Start the progress bar."""
        self.pbar = tqdm(
            total=self.total_steps,
            desc="Initializing...",
            unit="%",
            bar_format='{l_bar}{bar}| {n_fmt}/{total_fmt}% [{elapsed}<{remaining}]',
            ncols=100
        )
    
    def update_status(self, status: str, progress: int = None):
        """
        Update status message and optionally progress.
        
        Args:
            status: Status message to display
            progress: Optional progress value (0-100). If None, increments by 1.
        """
        if self.pbar is None:
            return
        
        # Update description
        self.pbar.set_description(f"  {status}")
        
        # Update progress
        if progress is not None:
            self.current_step = progress
            self.pbar.n = progress
        else:
            self.current_step += 1
            self.pbar.update(1)
        
        self.pbar.refresh()
    
    def set_progress(self, progress: int):
        """
        Set progress to a specific value.
        
        Args:
            progress: Progress value (0-100)
        """
        if self.pbar is None:
            return
        
        delta = progress - self.current_step
        if delta > 0:
            self.pbar.update(delta)
            self.current_step = progress
    
    def close(self):
        """Close the progress bar."""
        if self.pbar:
            self.pbar.set_description("  Completed!")
            self.pbar.n = self.total_steps
            self.pbar.refresh()
            self.pbar.close()
            self.pbar = None
    
    def __enter__(self):
        return self
    
    def __exit__(self, *args):
        self.close()

