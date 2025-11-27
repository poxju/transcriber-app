const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = require('docx');

let mainWindow;
let currentTranscriptionProcess = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    icon: path.join(__dirname, 'assets', 'icon.png'), // Optional icon
    titleBarStyle: 'default',
    backgroundColor: '#f6f6f8'
  });

  mainWindow.loadFile('index.html');

  // Open DevTools in development
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle('select-video-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Video Files', extensions: ['mp4', 'avi', 'mov', 'mkv'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('select-document-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Document Files', extensions: ['txt', 'docx'] },
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'Word Documents', extensions: ['docx'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

// Unified file selection for both video and document files
ipcMain.handle('select-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'All Supported Files', extensions: ['mp4', 'avi', 'mov', 'mkv', 'txt', 'docx'] },
      { name: 'Video Files', extensions: ['mp4', 'avi', 'mov', 'mkv'] },
      { name: 'Document Files', extensions: ['txt', 'docx'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('transcribe-video', async (event, options) => {
  return new Promise((resolve, reject) => {
    const bridgeScript = path.join(__dirname, '..', 'electron_bridge.py');
    
    // Verify script exists
    if (!fs.existsSync(bridgeScript)) {
      reject({
        success: false,
        error: `Bridge script not found at: ${bridgeScript}`
      });
      return;
    }
    
    // Determine mode: 'whisper', 'faster-whisper', or 'google-cloud'
    let mode = options.mode;
    
    // Normalize old 'local' mode to 'whisper' for backward compatibility
    if (mode === 'local') {
      mode = 'whisper';
    }
    
    // Default to whisper if mode is not set or invalid
    if (!mode || !['whisper', 'faster-whisper', 'google-cloud'].includes(mode)) {
      mode = 'whisper';
    }
    
    // Prepare configuration
    const config = {
      videoPath: options.videoPath,
      mode: mode,
      outputDir: options.outputDir || null,
      formats: options.formats || ['txt', 'docx'],
      model: options.model || 'base',
      fast: options.fast || false,
      language: options.language && options.language !== 'auto' ? options.language : 'tr',
      device: options.device || 'auto',
      chunkDuration: options.chunkDuration || null,
    };
    
    // Add mode-specific options
    if (mode === 'google-cloud') {
      const credentialsPath = getGCCredentialsPath();
      if (!credentialsPath || !fs.existsSync(credentialsPath)) {
        reject({
          success: false,
          error: 'Google Cloud credentials not configured. Please set up credentials in Settings.'
        });
        return;
      }
      config.credentials = credentialsPath;
      config.speakerCount = options.speakerCount || 2;
      // Convert language code format if needed
      if (config.language && config.language.length === 2) {
        config.language = `${config.language}-${config.language.toUpperCase()}`;
      }
    } else if (mode === 'faster-whisper') {
      config.computeType = options.computeType || 'auto';
    }
    
    // Spawn Python process with JSON input
    const pythonProcess = spawn('python3', [bridgeScript], {
      cwd: path.dirname(bridgeScript),
      detached: false
    });
    
    // Send configuration as JSON to stdin
    pythonProcess.stdin.write(JSON.stringify(config));
    pythonProcess.stdin.end();
    
    handleTranscriptionProcess(pythonProcess, event, options, resolve, reject);
  });
});

// Helper function to handle transcription process
function handleTranscriptionProcess(pythonProcess, event, options, resolve, reject) {
  // Store the process reference so we can kill it
  currentTranscriptionProcess = pythonProcess;

  let stdout = '';
  let stderr = '';
  let resultJson = null;

  pythonProcess.stdout.on('data', (data) => {
    const output = data.toString();
    stdout += output;
    
    // Parse JSON lines for progress updates and results
    const lines = output.split('\n').filter(l => l.trim());
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line.trim());
        
        // Handle progress updates
        if (parsed.type === 'progress') {
          // Send the entire JSON object as a string so renderer can parse it
          event.sender.send('transcription-progress', JSON.stringify(parsed));
        }
        
        // Handle final result
        if (parsed.success !== undefined) {
          resultJson = parsed;
        }
      } catch (e) {
        // Not JSON, send as plain progress message
        if (line.trim() && !line.includes('{')) {
          event.sender.send('transcription-progress', line);
        }
      }
    }
  });

  pythonProcess.stderr.on('data', (data) => {
    const output = data.toString();
    stderr += output;
    
    // Try to parse error JSON
    try {
      const parsed = JSON.parse(output.trim());
      if (parsed.error) {
        resultJson = parsed;
      }
    } catch (e) {
      // Not JSON, send as plain error message
      event.sender.send('transcription-progress', output);
    }
  });

  pythonProcess.on('close', (code) => {
    // Clear the process reference when it closes
    currentTranscriptionProcess = null;
    
    if (code === 0) {
      // Try to use parsed JSON result if available
      if (resultJson && resultJson.success) {
        // Find output files
        const videoDir = path.dirname(options.videoPath);
        const videoName = path.basename(options.videoPath, path.extname(options.videoPath));
        const txtPath = path.join(videoDir, `${videoName}_transcription.txt`);
        const docxPath = path.join(videoDir, `${videoName}_transcription.docx`);

        let transcriptionText = '';
        if (fs.existsSync(txtPath)) {
          transcriptionText = fs.readFileSync(txtPath, 'utf-8');
        }

        resolve({
          success: true,
          txtPath: fs.existsSync(txtPath) ? txtPath : null,
          docxPath: fs.existsSync(docxPath) ? docxPath : null,
          transcriptionText: transcriptionText,
          output: stdout
        });
      } else {
        // Fallback: try to parse result from stdout
        try {
          const lines = stdout.split('\n').filter(l => l.trim());
          for (const line of lines) {
            try {
              const parsed = JSON.parse(line.trim());
              if (parsed.success) {
                const videoDir = path.dirname(options.videoPath);
                const videoName = path.basename(options.videoPath, path.extname(options.videoPath));
                const txtPath = path.join(videoDir, `${videoName}_transcription.txt`);
                const docxPath = path.join(videoDir, `${videoName}_transcription.docx`);

                let transcriptionText = '';
                if (fs.existsSync(txtPath)) {
                  transcriptionText = fs.readFileSync(txtPath, 'utf-8');
                }

                resolve({
                  success: true,
                  txtPath: fs.existsSync(txtPath) ? txtPath : null,
                  docxPath: fs.existsSync(docxPath) ? docxPath : null,
                  transcriptionText: transcriptionText,
                  output: stdout
                });
                return;
              }
            } catch (e) {
              // Continue parsing
            }
          }
        } catch (e) {
          // Fall through to error handling
        }
        
        // If we get here, something went wrong
        reject({
          success: false,
          error: 'Transcription completed but no result received',
          stdout: stdout,
          stderr: stderr
        });
      }
    } else {
      // Process exited with error code
      // Try to parse error from stderr or stdout
      let errorMessage = stderr || stdout;
      try {
        const errorLines = (stderr || stdout).split('\n').filter(l => l.trim());
        for (const line of errorLines) {
          try {
            const parsed = JSON.parse(line.trim());
            if (parsed.error) {
              errorMessage = parsed.error;
              break;
            }
          } catch (e) {
            // Continue parsing
          }
        }
      } catch (e) {
        // Use raw error message
      }
      
      reject({
        success: false,
        error: errorMessage || 'Transcription failed',
        code: code,
        stdout: stdout,
        stderr: stderr
      });
    }
  });

  pythonProcess.on('error', (error) => {
    // Clear the process reference on error
    currentTranscriptionProcess = null;
    reject({
      success: false,
      error: error.message
    });
  });
}

// Helper function to get Google Cloud credentials path
function getGCCredentialsPath() {
  const configPath = path.join(__dirname, '..', '.gc-credentials.json');
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return config.credentialsPath;
  }
  return null;
}

// Stop transcription process
ipcMain.handle('stop-transcription', async () => {
  if (currentTranscriptionProcess) {
    try {
      const processToKill = currentTranscriptionProcess;
      currentTranscriptionProcess = null;
      
      // Kill the process
      if (process.platform === 'win32') {
        // Windows: kill the process tree
        spawn('taskkill', ['/pid', processToKill.pid, '/T', '/F']);
      } else {
        // Unix-like: kill the process and its children
        try {
          processToKill.kill('SIGTERM');
          // Force kill if it doesn't respond after 2 seconds
          setTimeout(() => {
            if (processToKill && !processToKill.killed) {
              try {
                processToKill.kill('SIGKILL');
              } catch (e) {
                // Process may already be dead
              }
            }
          }, 2000);
        } catch (e) {
          // Process may already be dead
        }
      }
      
      return { success: true, message: 'Transcription stopped' };
    } catch (error) {
      currentTranscriptionProcess = null;
      return { success: false, error: error.message };
    }
  }
  return { success: false, error: 'No transcription process running' };
});

// Get Whisper models info
ipcMain.handle('get-whisper-models', async () => {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, '..', 'transcribe.py');
    const checkScript = `
import os
from pathlib import Path
import json

# Standard Whisper models
whisper_models = ['base', 'small', 'medium', 'large']
# Faster-whisper models (CTranslate2 format)
faster_whisper_models = ['tiny', 'base', 'small', 'medium', 'large-v2', 'large-v3']

downloaded = []

# Check custom models directory first: .cache/transcriber_app/models/
models_dir = Path.home() / '.cache' / 'transcriber_app' / 'models'

if models_dir.exists():
    for model in whisper_models:
        model_dir = models_dir / f'whisper-{model}'
        model_file = model_dir / f'{model}.pt'
        if model_file.exists() and model_file.is_file():
            try:
                size = os.path.getsize(model_file)
                size_mb = size / (1024 * 1024)
                if size_mb > 1024:
                    size_str = f'{size_mb / 1024:.2f} GB'
                else:
                    size_str = f'{size_mb:.2f} MB'
                downloaded.append({
                    'name': model,
                    'type': 'whisper',
                    'size': size_str
                })
            except (OSError, FileNotFoundError) as e:
                pass

# Also check old cache directory for backward compatibility
cache_dir = Path.home() / '.cache' / 'whisper'
if cache_dir.exists():
    for model in whisper_models:
        # Skip if already found in new location
        if any(m['name'] == model for m in downloaded):
            continue
        model_file = cache_dir / f'{model}.pt'
        if model_file.exists() and model_file.is_file():
            try:
                size = os.path.getsize(model_file)
                size_mb = size / (1024 * 1024)
                if size_mb > 1024:
                    size_str = f'{size_mb / 1024:.2f} GB'
                else:
                    size_str = f'{size_mb:.2f} MB'
                downloaded.append({
                    'name': model,
                    'type': 'whisper',
                    'size': size_str
                })
            except (OSError, FileNotFoundError) as e:
                # Skip files that can't be accessed
                continue

# Check custom models directory for Faster-Whisper models
if models_dir.exists():
    for model in faster_whisper_models:
        # Skip if already found
        if any(m['name'] == model and m['type'] == 'faster-whisper' for m in downloaded):
            continue
        model_dir = models_dir / f'faster-whisper-{model}'
        if model_dir.exists():
            # Calculate total size of model directory
            total_size = 0
            file_count = 0
            for root, dirs, files in os.walk(model_dir):
                for f in files:
                    fp = os.path.join(root, f)
                    try:
                        if os.path.exists(fp) and os.path.isfile(fp):
                            total_size += os.path.getsize(fp)
                            file_count += 1
                    except (OSError, FileNotFoundError) as e:
                        # Skip files that can't be accessed
                        continue
            
            # Only add if we found at least one file (model is actually downloaded)
            if file_count > 0 and total_size > 0:
                size_mb = total_size / (1024 * 1024)
                if size_mb > 1024:
                    size_str = f'{size_mb / 1024:.2f} GB'
                else:
                    size_str = f'{size_mb:.2f} MB'
                downloaded.append({
                    'name': model,
                    'type': 'faster-whisper',
                    'size': size_str
                })

print(json.dumps(downloaded))
`;

    const pythonProcess = spawn('python3', ['-c', checkScript], {
      cwd: path.dirname(scriptPath)
    });

    let stdout = '';
    let stderr = '';

    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    pythonProcess.on('close', (code) => {
      if (code === 0) {
        try {
          const output = stdout.trim();
          console.log('Whisper models output:', output);
          const models = output ? JSON.parse(output) : [];
          console.log('Parsed models:', models);
          resolve(models);
        } catch (error) {
          console.error('Error parsing models JSON:', error, 'Output:', stdout, 'Stderr:', stderr);
          resolve([]);
        }
      } else {
        console.error('Python script error. Code:', code, 'Stderr:', stderr, 'Stdout:', stdout);
        resolve([]);
      }
    });

    pythonProcess.on('error', (error) => {
      console.error('Error spawning Python process:', error);
      resolve([]);
    });
  });
});

// Get diarization info
ipcMain.handle('get-diarization-info', async () => {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, '..', 'transcribe.py');
    const checkScript = `
import json
import os
from pathlib import Path

info = {
    'localAvailable': False,
    'hfAvailable': False,
    'hfModels': []
}

# Check local diarization
try:
    import resemblyzer
    import sklearn
    info['localAvailable'] = True
except ImportError:
    pass

# Check Hugging Face diarization
try:
    import pyannote.audio
    info['hfAvailable'] = True
    
    # Check for cached models
    hf_cache = Path.home() / '.cache' / 'huggingface' / 'hub'
    if hf_cache.exists():
        models = []
        for item in hf_cache.iterdir():
            if item.is_dir():
                if 'pyannote' in item.name.lower() or 'speaker' in item.name.lower() or 'segmentation' in item.name.lower():
                    models.append(item.name)
        info['hfModels'] = models[:5]  # Limit to 5 models
except ImportError:
    pass

print(json.dumps(info))
`;

    const pythonProcess = spawn('python3', ['-c', checkScript], {
      cwd: path.dirname(scriptPath)
    });

    let stdout = '';
    let stderr = '';

    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    pythonProcess.on('close', (code) => {
      try {
        const info = JSON.parse(stdout.trim() || '{}');
        resolve(info);
      } catch (error) {
        resolve({
          localAvailable: false,
          hfAvailable: false,
          hfModels: []
        });
      }
    });

    pythonProcess.on('error', (error) => {
      resolve({
        localAvailable: false,
        hfAvailable: false,
        hfModels: []
      });
    });
  });
});

// Get system info
ipcMain.handle('get-system-info', async () => {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, '..', 'transcribe.py');
    const checkScript = `
import json
import sys
from pathlib import Path

# Get models cache directory
models_dir = Path.home() / '.cache' / 'transcriber_app' / 'models'

info = {
    'pythonVersion': sys.version.split()[0],
    'whisperCacheDir': str(models_dir),
    'hfCacheDir': str(Path.home() / '.cache' / 'huggingface' / 'hub'),
    'modelsDir': str(models_dir),
    'gpuAvailable': False,
    'gpuDevice': 'CPU only',
    'gpuName': None
}

# Check for GPU availability
try:
    import torch
    if torch.cuda.is_available():
        info['gpuAvailable'] = True
        info['gpuDevice'] = 'CUDA'
        info['gpuName'] = torch.cuda.get_device_name(0)
    elif hasattr(torch.backends, 'mps') and torch.backends.mps.is_available():
        info['gpuAvailable'] = True
        info['gpuDevice'] = 'MPS (Apple Silicon)'
        info['gpuName'] = 'Apple Silicon GPU'
except ImportError:
    pass

print(json.dumps(info))
`;

    const pythonProcess = spawn('python3', ['-c', checkScript], {
      cwd: path.dirname(scriptPath)
    });

    let stdout = '';
    let stderr = '';

    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    pythonProcess.on('close', (code) => {
      try {
        const info = JSON.parse(stdout.trim() || '{}');
        resolve(info);
      } catch (error) {
        resolve({
          pythonVersion: 'Unknown',
          whisperCacheDir: 'Unknown',
          hfCacheDir: 'Unknown'
        });
      }
    });

    pythonProcess.on('error', (error) => {
      resolve({
        pythonVersion: 'Unknown',
        whisperCacheDir: 'Unknown',
        hfCacheDir: 'Unknown'
      });
    });
  });
});

ipcMain.handle('select-export-format', async () => {
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: ['TXT', 'DOCX', 'Cancel'],
    defaultId: 1,
    title: 'Export Format',
    message: 'Choose export format:',
    detail: 'Select how you want to export the transcription.'
  });
  
  if (result.response === 0) {
    return 'txt';
  } else if (result.response === 1) {
    return 'docx';
  } else {
    return 'cancel';
  }
});

ipcMain.handle('save-file', async (event, options) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: options.defaultPath,
    filters: options.filters || [
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'Word Documents', extensions: ['docx'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (!result.canceled && result.filePath) {
    try {
      if (options.format === 'docx') {
        // Create DOCX document
        const lines = options.content.split('\n');
        const paragraphs = [];
        
        // Helper function to add spaces after punctuation
        function addSpacesAfterPunctuation(text) {
          // Add space after punctuation marks if not already present
          return text
            .replace(/([.,!?;:])([^\s])/g, '$1 $2') // Add space after punctuation if followed by non-space
            .replace(/\s+/g, ' ') // Normalize multiple spaces to single space
            .trim();
        }
        
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const trimmed = line.trim();
          
          if (!trimmed) {
            // Empty line - add spacing
            if (paragraphs.length > 0) {
              paragraphs.push(new Paragraph({ 
                text: '',
                alignment: AlignmentType.JUSTIFIED
              }));
            }
            continue;
          }
          
          // Check if line matches format: **SpeakerName:** text content (all on one line)
          const speakerWithTextMatch = trimmed.match(/^\*\*(.+?):\*\*\s*(.+)$/);
          if (speakerWithTextMatch) {
            const speakerName = speakerWithTextMatch[1];
            const textContent = addSpacesAfterPunctuation(speakerWithTextMatch[2]);
            paragraphs.push(new Paragraph({
              children: [
                new TextRun({ 
                  text: speakerName + ': ', 
                  bold: true,
                  size: 28
                }),
                new TextRun({ 
                  text: textContent,
                  size: 28
                })
              ],
              spacing: { after: 120 },
              alignment: AlignmentType.JUSTIFIED
            }));
            continue;
          }
          
          // Check if line is just a speaker name (bold format **NAME**)
          const boldMatch = trimmed.match(/^\*\*(.+?)\*\*$/);
          if (boldMatch) {
            // Speaker name - check if next line has content to combine
            const speakerName = boldMatch[1];
            if (i + 1 < lines.length && lines[i + 1].trim()) {
              // Combine speaker name with next line's content
              const nextLine = addSpacesAfterPunctuation(lines[i + 1].trim());
              paragraphs.push(new Paragraph({
                children: [
                  new TextRun({ 
                    text: speakerName + ': ', 
                    bold: true,
                    size: 28
                  }),
                  new TextRun({ 
                    text: nextLine,
                    size: 28
                  })
                ],
                spacing: { after: 120 },
                alignment: AlignmentType.JUSTIFIED
              }));
              i++; // Skip the next line since we've combined it
            } else {
              // Speaker name alone
              paragraphs.push(new Paragraph({
                children: [new TextRun({ 
                  text: speakerName, 
                  bold: true,
                  size: 28
                })],
                spacing: { after: 120 },
                alignment: AlignmentType.JUSTIFIED
              }));
            }
            continue;
          }
          
          // Check if line matches format: SpeakerName: text content (without markdown)
          const plainSpeakerMatch = trimmed.match(/^([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+)?):\s*(.+)$/);
          if (plainSpeakerMatch) {
            const speakerName = plainSpeakerMatch[1];
            const textContent = addSpacesAfterPunctuation(plainSpeakerMatch[2]);
            paragraphs.push(new Paragraph({
              children: [
                new TextRun({ 
                  text: speakerName + ': ', 
                  bold: true,
                  size: 28
                }),
                new TextRun({ 
                  text: textContent,
                  size: 28
                })
              ],
              spacing: { after: 120 },
              alignment: AlignmentType.JUSTIFIED
            }));
            continue;
          }
          
          // Check if this looks like a speaker name (short line, capitalized, preceded by empty line)
          const isPotentialSpeaker = trimmed.length < 50 && 
            trimmed.match(/^[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+)?$/) &&
            (i === 0 || lines[i-1].trim() === '');
          
          if (isPotentialSpeaker && i + 1 < lines.length && lines[i + 1].trim()) {
            // Combine speaker name with next line's content
            const nextLine = addSpacesAfterPunctuation(lines[i + 1].trim());
            paragraphs.push(new Paragraph({
              children: [
                new TextRun({ 
                  text: trimmed + ': ', 
                  bold: true,
                  size: 28
                }),
                new TextRun({ 
                  text: nextLine,
                  size: 28
                })
              ],
              spacing: { after: 120 },
              alignment: AlignmentType.JUSTIFIED
            }));
            i++; // Skip the next line since we've combined it
          } else {
            // Regular text content
            paragraphs.push(new Paragraph({
              text: addSpacesAfterPunctuation(trimmed),
              spacing: { after: 80 },
              alignment: AlignmentType.JUSTIFIED
            }));
          }
        }
        
        const doc = new Document({
          sections: [{
            properties: {},
            children: paragraphs
          }]
        });
        
        // Generate DOCX buffer
        const buffer = await Packer.toBuffer(doc);
        fs.writeFileSync(result.filePath, buffer);
      } else {
        // Save as TXT
        fs.writeFileSync(result.filePath, options.content, 'utf-8');
      }
      
      return { success: true, path: result.filePath };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
  return { success: false, cancelled: true };
});

ipcMain.handle('read-file', async (event, filePath) => {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('read-document', async (event, filePath) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    
    if (ext === '.txt') {
      // Read text file
      const content = fs.readFileSync(filePath, 'utf-8');
      return { success: true, content };
    } else if (ext === '.docx') {
      // Read DOCX file - DOCX files are ZIP archives containing XML
      try {
        const AdmZip = require('adm-zip');
        const zip = new AdmZip(filePath);
        const xml = zip.readAsText('word/document.xml');
        
        // Extract text from XML - DOCX uses <w:t> tags for text
        // Preserve line breaks by detecting <w:p> (paragraph) tags
        let text = '';
        const paragraphs = xml.split(/<w:p[^>]*>/);
        
        for (let i = 1; i < paragraphs.length; i++) {
          const para = paragraphs[i].split('</w:p>')[0];
          const textMatches = para.match(/<w:t[^>]*>([^<]*)<\/w:t>/g);
          if (textMatches) {
            const paraText = textMatches
              .map(match => match.replace(/<w:t[^>]*>([^<]*)<\/w:t>/, '$1'))
              .join('')
              .trim();
            if (paraText) {
              text += paraText + '\n';
            }
          }
        }
        
        // If no paragraphs found, try simple extraction
        if (!text) {
          const textMatches = xml.match(/<w:t[^>]*>([^<]*)<\/w:t>/g);
          if (textMatches) {
            text = textMatches
              .map(match => match.replace(/<w:t[^>]*>([^<]*)<\/w:t>/, '$1'))
              .join('')
              .replace(/\s+/g, ' ')
              .trim();
          } else {
            // Fallback: remove all XML tags
            text = xml.replace(/<[^>]+>/g, ' ')
                      .replace(/\s+/g, ' ')
                      .trim();
          }
        }
        
        // Replace XML entities
        text = text.replace(/&lt;/g, '<')
                   .replace(/&gt;/g, '>')
                   .replace(/&amp;/g, '&')
                   .replace(/&quot;/g, '"')
                   .replace(/&apos;/g, "'");
        
        return { success: true, content: text.trim() };
      } catch (zipError) {
        // If adm-zip is not available, try reading as text (won't work well but won't crash)
        return { success: false, error: 'DOCX parsing requires adm-zip package. Please run: npm install adm-zip' };
      }
    } else {
      return { success: false, error: 'Unsupported file type. Please use .txt or .docx files.' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Helper function to calculate directory size
function getDirSize(dirPath) {
  let totalSize = 0;
  try {
    const files = fs.readdirSync(dirPath);
    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const stats = fs.statSync(filePath);
      if (stats.isDirectory()) {
        totalSize += getDirSize(filePath);
      } else {
        totalSize += stats.size;
      }
    }
  } catch (err) {
    // Ignore errors
  }
  return totalSize;
}

// Delete Whisper model
ipcMain.handle('delete-whisper-model', async (event, modelName) => {
  try {
    // Use custom models directory: .cache/transcriber_app/models/whisper-{modelName}/
    const modelsDir = path.join(os.homedir(), '.cache', 'transcriber_app', 'models');
    const modelDir = path.join(modelsDir, `whisper-${modelName}`);
    
    if (fs.existsSync(modelDir)) {
      fs.rmSync(modelDir, { recursive: true, force: true });
      return { success: true, message: `Model ${modelName} deleted successfully` };
    }
    
    // Also check old cache directory for backward compatibility
    const oldCacheDir = path.join(os.homedir(), '.cache', 'whisper');
    const oldModelFile = path.join(oldCacheDir, `${modelName}.pt`);
    if (fs.existsSync(oldModelFile)) {
      fs.unlinkSync(oldModelFile);
      return { success: true, message: `Model ${modelName} deleted successfully (from old cache)` };
    }
    
    return { success: false, error: `Model ${modelName} not found` };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Helper function to calculate directory size
function getDirSize(dirPath) {
  let totalSize = 0;
  try {
    const files = fs.readdirSync(dirPath);
    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const stats = fs.statSync(filePath);
      if (stats.isDirectory()) {
        totalSize += getDirSize(filePath);
      } else {
        totalSize += stats.size;
      }
    }
  } catch (err) {
    // Ignore errors
  }
  return totalSize;
}

// Clear cache
ipcMain.handle('clear-cache', async (event, cacheType) => {
  try {
    let deletedCount = 0;
    let totalSize = 0;
    
    if (cacheType === 'whisper' || cacheType === 'all') {
      // Use custom models directory: .cache/transcriber_app/models/
      const modelsDir = path.join(os.homedir(), '.cache', 'transcriber_app', 'models');
      
      if (fs.existsSync(modelsDir)) {
        const items = fs.readdirSync(modelsDir);
        for (const item of items) {
          const itemPath = path.join(modelsDir, item);
          try {
            const stats = fs.statSync(itemPath);
            if (stats.isDirectory() && (item.startsWith('whisper-') || item.startsWith('faster-whisper-'))) {
              // Delete entire model directory
              const dirSize = getDirSize(itemPath);
              totalSize += dirSize;
              fs.rmSync(itemPath, { recursive: true, force: true });
              deletedCount++;
            } else if (stats.isFile()) {
              // Also handle files in the models directory
              totalSize += stats.size;
              fs.unlinkSync(itemPath);
              deletedCount++;
            }
          } catch (err) {
            console.error(`Error deleting ${itemPath}:`, err);
          }
        }
      }
      
      // Also clear old cache directory if it exists (for migration/backward compatibility)
      const oldWhisperCacheDir = path.join(os.homedir(), '.cache', 'whisper');
      if (fs.existsSync(oldWhisperCacheDir)) {
        const files = fs.readdirSync(oldWhisperCacheDir);
        for (const file of files) {
          const filePath = path.join(oldWhisperCacheDir, file);
          try {
            const stats = fs.statSync(filePath);
            if (stats.isFile()) {
              totalSize += stats.size;
              fs.unlinkSync(filePath);
              deletedCount++;
            }
          } catch (err) {
            console.error(`Error deleting ${filePath}:`, err);
          }
        }
      }
    }
    
    if (cacheType === 'huggingface' || cacheType === 'all') {
      const hfCacheDir = path.join(os.homedir(), '.cache', 'huggingface', 'hub');
      if (fs.existsSync(hfCacheDir)) {
        const deleteDir = (dir) => {
          if (fs.existsSync(dir)) {
            const files = fs.readdirSync(dir);
            for (const file of files) {
              const filePath = path.join(dir, file);
              try {
                const stats = fs.statSync(filePath);
                if (stats.isDirectory()) {
                  deleteDir(filePath);
                  fs.rmdirSync(filePath);
                } else {
                  totalSize += stats.size;
                  fs.unlinkSync(filePath);
                  deletedCount++;
                }
              } catch (err) {
                console.error(`Error deleting ${filePath}:`, err);
              }
            }
          }
        };
        deleteDir(hfCacheDir);
      }
    }
    
    const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);
    const sizeGB = (totalSize / (1024 * 1024 * 1024)).toFixed(2);
    const sizeStr = totalSize > 1024 * 1024 * 1024 ? `${sizeGB} GB` : `${sizeMB} MB`;
    
    return { 
      success: true, 
      message: `Deleted ${deletedCount} file(s), freed ${sizeStr} of disk space` 
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Get Hugging Face token
ipcMain.handle('get-hf-token', async () => {
  try {
    // Check .env file first
    const envPath = path.join(__dirname, '..', '.env');
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      const tokenMatch = envContent.match(/HUGGING_FACE_TOKEN\s*=\s*(.+)/i) || envContent.match(/HF_TOKEN\s*=\s*(.+)/i);
      if (tokenMatch) {
        const token = tokenMatch[1].trim().replace(/^["']|["']$/g, '');
        if (token) {
          return { success: true, token: token, source: '.env file' };
        }
      }
    }

    // Check environment variables
    const envToken = process.env.HUGGING_FACE_TOKEN || process.env.HF_TOKEN;
    if (envToken) {
      return { success: true, token: envToken, source: 'environment variable' };
    }

    // Check default Hugging Face token file
    const tokenPath = path.join(os.homedir(), '.huggingface', 'token');
    if (fs.existsSync(tokenPath)) {
      const token = fs.readFileSync(tokenPath, 'utf-8').trim();
      if (token) {
        return { success: true, token: token, source: '~/.huggingface/token' };
      }
    }

    return { success: false, token: null, source: null };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Save Hugging Face token
ipcMain.handle('save-hf-token', async (event, token) => {
  try {
    // Save to .env file (create if doesn't exist)
    const envPath = path.join(__dirname, '..', '.env');
    let envContent = '';
    
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf-8');
      // Remove existing HUGGING_FACE_TOKEN or HF_TOKEN lines
      envContent = envContent.replace(/HUGGING_FACE_TOKEN\s*=.*/gi, '');
      envContent = envContent.replace(/HF_TOKEN\s*=.*/gi, '');
      envContent = envContent.trim();
    }
    
    // Add new token line
    if (envContent && !envContent.endsWith('\n')) {
      envContent += '\n';
    }
    envContent += `HUGGING_FACE_TOKEN=${token}\n`;
    
    // Write to .env file
    fs.writeFileSync(envPath, envContent, 'utf-8');
    
    return { success: true, message: 'Token saved to .env file' };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Google Cloud credentials handlers
ipcMain.handle('select-gc-credentials-file', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Google Cloud Credentials File',
      filters: [
        { name: 'JSON Files', extensions: ['json'] },
        { name: 'All Files', extensions: ['*'] }
      ],
      properties: ['openFile']
    });
    
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, cancelled: true };
    }
    
    return { success: true, filePath: result.filePaths[0] };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-gc-credentials', async () => {
  try {
    const credentialsPath = getGCCredentialsPath();
    if (credentialsPath && fs.existsSync(credentialsPath)) {
      return { success: true, path: credentialsPath };
    }
    return { success: false, path: null };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-gc-credentials', async (event, credentialsPath) => {
  try {
    // Validate that the file exists and is a JSON file
    if (!fs.existsSync(credentialsPath)) {
      return { success: false, error: 'Credentials file not found. Please select a valid JSON file.' };
    }
    
    // Try to parse the JSON to validate it
    try {
      const credentialsContent = fs.readFileSync(credentialsPath, 'utf-8');
      const credentials = JSON.parse(credentialsContent);
      
      // Validate it's a service account key
      if (!credentials.type || credentials.type !== 'service_account') {
        return { success: false, error: 'Invalid credentials file. Expected a service account JSON file.' };
      }
      
      if (!credentials.project_id || !credentials.private_key || !credentials.client_email) {
        return { success: false, error: 'Invalid credentials file. Missing required fields.' };
      }
    } catch (parseError) {
      return { success: false, error: 'Invalid JSON credentials file: ' + parseError.message };
    }
    
    // Save the absolute path to a config file
    const configPath = path.join(__dirname, '..', '.gc-credentials.json');
    const config = { credentialsPath: path.resolve(credentialsPath) };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    
    return { success: true, path: config.credentialsPath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Run benchmark test
ipcMain.handle('run-benchmark', async (event, options) => {
  return new Promise((resolve, reject) => {
    const benchmarkScript = `
import time
import json
import sys
import os
import tempfile
import numpy as np

def run_benchmark(model_name='base'):
    results = {
        'success': False,
        'audio_duration': 0,
        'processing_time': 0,
        'rtf': 0,
        'model': model_name,
        'error': None
    }
    
    try:
        # Send progress update
        print(json.dumps({'status': 'Generating test audio...', 'progress': 10}), flush=True)
        
        # Generate a 10-second test audio file with speech-like frequencies
        sample_rate = 16000
        duration = 10  # seconds
        t = np.linspace(0, duration, int(sample_rate * duration), dtype=np.float32)
        
        # Create a more complex audio signal that simulates speech patterns
        # Multiple frequencies to simulate speech formants
        audio = np.zeros_like(t)
        frequencies = [150, 300, 500, 800, 1200, 2000, 3000]
        for i, freq in enumerate(frequencies):
            # Add amplitude modulation to simulate speech rhythm
            modulation = 0.5 + 0.5 * np.sin(2 * np.pi * (2 + i * 0.3) * t)
            audio += modulation * np.sin(2 * np.pi * freq * t) / (i + 1)
        
        # Normalize
        audio = audio / np.max(np.abs(audio)) * 0.8
        
        # Add some noise for realism
        audio += np.random.randn(len(audio)).astype(np.float32) * 0.02
        
        results['audio_duration'] = duration
        
        print(json.dumps({'status': 'Loading Whisper model...', 'progress': 30}), flush=True)
        
        # Load whisper model
        import whisper
        model = whisper.load_model(model_name)
        
        print(json.dumps({'status': 'Running transcription benchmark...', 'progress': 50}), flush=True)
        
        # Run transcription and measure time
        start_time = time.time()
        result = model.transcribe(audio, fp16=False)
        end_time = time.time()
        
        processing_time = end_time - start_time
        rtf = processing_time / duration  # Real-Time Factor
        
        results['processing_time'] = round(processing_time, 2)
        results['rtf'] = round(rtf, 3)
        results['success'] = True
        
        print(json.dumps({'status': 'Benchmark complete!', 'progress': 100}), flush=True)
        
    except ImportError as e:
        results['error'] = f'Missing dependency: {str(e)}. Please ensure whisper is installed.'
    except Exception as e:
        results['error'] = str(e)
    
    return results

if __name__ == '__main__':
    model = sys.argv[1] if len(sys.argv) > 1 else 'base'
    results = run_benchmark(model)
    print('BENCHMARK_RESULT:' + json.dumps(results), flush=True)
`;

    const model = options.model || 'base';
    const pythonProcess = spawn('python3', ['-c', benchmarkScript, model], {
      cwd: path.join(__dirname, '..'),
      detached: false
    });

    let stdout = '';
    let stderr = '';

    pythonProcess.stdout.on('data', (data) => {
      const output = data.toString();
      stdout += output;
      
      // Parse progress updates
      const lines = output.split('\n');
      for (const line of lines) {
        if (line.trim() && !line.includes('BENCHMARK_RESULT:')) {
          try {
            const progress = JSON.parse(line.trim());
            if (progress.status) {
              event.sender.send('benchmark-progress', progress);
            }
          } catch (e) {
            // Not a JSON line, ignore
          }
        }
      }
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    pythonProcess.on('close', (code) => {
      // Extract the benchmark result from stdout
      const resultMatch = stdout.match(/BENCHMARK_RESULT:(.+)/);
      if (resultMatch) {
        try {
          const results = JSON.parse(resultMatch[1]);
          resolve(results);
        } catch (e) {
          resolve({
            success: false,
            error: 'Failed to parse benchmark results'
          });
        }
      } else if (code !== 0) {
        resolve({
          success: false,
          error: stderr || 'Benchmark failed with exit code ' + code
        });
      } else {
        resolve({
          success: false,
          error: 'No benchmark results received'
        });
      }
    });

    pythonProcess.on('error', (error) => {
      resolve({
        success: false,
        error: error.message
      });
    });
  });
});

