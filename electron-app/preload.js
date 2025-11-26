const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  selectVideoFile: () => ipcRenderer.invoke('select-video-file'),
  selectDocumentFile: () => ipcRenderer.invoke('select-document-file'),
  selectFile: () => ipcRenderer.invoke('select-file'),
  transcribeVideo: (options) => ipcRenderer.invoke('transcribe-video', options),
  stopTranscription: () => ipcRenderer.invoke('stop-transcription'),
  saveFile: (options) => ipcRenderer.invoke('save-file', options),
  readFile: (filePath) => ipcRenderer.invoke('read-file', filePath),
  readDocument: (filePath) => ipcRenderer.invoke('read-document', filePath),
  selectExportFormat: () => ipcRenderer.invoke('select-export-format'),
  onTranscriptionProgress: (callback) => {
    ipcRenderer.on('transcription-progress', (event, data) => callback(data));
  },
  removeTranscriptionProgressListener: () => {
    ipcRenderer.removeAllListeners('transcription-progress');
  },
  getWhisperModels: () => ipcRenderer.invoke('get-whisper-models'),
  getDiarizationInfo: () => ipcRenderer.invoke('get-diarization-info'),
  getSystemInfo: () => ipcRenderer.invoke('get-system-info'),
  deleteWhisperModel: (modelName) => ipcRenderer.invoke('delete-whisper-model', modelName),
  clearCache: (cacheType) => ipcRenderer.invoke('clear-cache', cacheType),
    getHFToken: () => ipcRenderer.invoke('get-hf-token'),
    saveHFToken: (token) => ipcRenderer.invoke('save-hf-token', token),
    getGCCredentials: () => ipcRenderer.invoke('get-gc-credentials'),
    selectGCCredentialsFile: () => ipcRenderer.invoke('select-gc-credentials-file'),
    saveGCCredentials: (path) => ipcRenderer.invoke('save-gc-credentials', path),
    runBenchmark: (options) => ipcRenderer.invoke('run-benchmark', options),
    onBenchmarkProgress: (callback) => {
        ipcRenderer.on('benchmark-progress', (event, data) => callback(data));
    },
    removeBenchmarkProgressListener: () => {
        ipcRenderer.removeAllListeners('benchmark-progress');
    },
});

